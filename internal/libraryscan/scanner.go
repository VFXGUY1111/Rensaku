package libraryscan

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

const (
	DefaultMaxDepth       = 4
	DefaultMaxFiles       = 10000
	DefaultMaxDirectories = 2000
)

type Options struct {
	Recursive      bool `json:"recursive"`
	MaxDepth       int  `json:"maxDepth"`
	MaxFiles       int  `json:"maxFiles"`
	MaxDirectories int  `json:"maxDirectories"`
}

type Entry struct {
	Path                 string               `json:"path"`
	Name                 string               `json:"name"`
	RelativeDirectory    string               `json:"relativeDirectory"`
	Folder               FolderClassification `json:"folder"`
	DetectedFolderSeason int                  `json:"detectedFolderSeason,omitempty"`
	Kind                 string               `json:"kind"`
}

type Summary struct {
	DirectoriesScanned int      `json:"directoriesScanned"`
	VideosFound        int      `json:"videosFound"`
	SubtitlesFound     int      `json:"subtitlesFound"`
	SkippedDirectories int      `json:"skippedDirectories"`
	LinksSkipped       int      `json:"linksSkipped"`
	Warnings           []string `json:"warnings"`
}

type Result struct {
	Root        string   `json:"root"`
	Entries     []Entry  `json:"entries"`
	Directories []string `json:"directories"`
	Summary     Summary  `json:"summary"`
}

var ErrLimitReached = errors.New("library scan limit reached")

func normalizeOptions(options Options) Options {
	if options.MaxDepth <= 0 {
		options.MaxDepth = DefaultMaxDepth
	}
	if options.MaxFiles <= 0 {
		options.MaxFiles = DefaultMaxFiles
	}
	if options.MaxDirectories <= 0 {
		options.MaxDirectories = DefaultMaxDirectories
	}
	return options
}

func Scan(root string, options Options) (Result, error) {
	options = normalizeOptions(options)
	absoluteRoot, err := filepath.Abs(strings.TrimSpace(root))
	if err != nil {
		return Result{}, err
	}
	absoluteRoot = filepath.Clean(absoluteRoot)
	info, err := os.Lstat(absoluteRoot)
	if err != nil {
		return Result{}, err
	}
	if !info.IsDir() {
		return Result{}, errors.New("library scan root must be a directory")
	}
	if info.Mode()&os.ModeSymlink != 0 || isReparsePoint(info) {
		return Result{}, errors.New("library scan root cannot be a symbolic link, junction, or reparse point")
	}

	result := Result{Root: absoluteRoot, Directories: []string{}, Summary: Summary{Warnings: []string{}}}
	walkErr := filepath.WalkDir(absoluteRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			if entry != nil && entry.IsDir() {
				result.Summary.SkippedDirectories++
				result.Summary.Warnings = append(result.Summary.Warnings, fmt.Sprintf("Skipped %s: %v", relativeDisplay(absoluteRoot, path), walkErr))
				return fs.SkipDir
			}
			return nil
		}
		relative, err := filepath.Rel(absoluteRoot, path)
		if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
			return errors.New("library scan attempted to leave the selected root")
		}
		depth := 0
		if relative != "." {
			depth = len(strings.Split(filepath.Clean(relative), string(os.PathSeparator)))
		}
		if relative != "." && entry.Type()&os.ModeSymlink != 0 {
			result.Summary.LinksSkipped++
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if entry.IsDir() {
			if relative != "." && (!options.Recursive || depth > options.MaxDepth || ShouldSkipDirectory(entry.Name())) {
				result.Summary.SkippedDirectories++
				return fs.SkipDir
			}
			fileInfo, err := entry.Info()
			if err != nil {
				result.Summary.SkippedDirectories++
				result.Summary.Warnings = append(result.Summary.Warnings, fmt.Sprintf("Skipped %s: %v", relativeDisplay(absoluteRoot, path), err))
				return fs.SkipDir
			}
			if relative != "." && isReparsePoint(fileInfo) {
				result.Summary.LinksSkipped++
				return fs.SkipDir
			}
			result.Summary.DirectoriesScanned++
			if result.Summary.DirectoriesScanned > options.MaxDirectories {
				return fmt.Errorf("%w: more than %d directories", ErrLimitReached, options.MaxDirectories)
			}
			result.Directories = append(result.Directories, path)
			return nil
		}
		if !options.Recursive && depth > 1 {
			return nil
		}
		kind := mediaKind(entry.Name())
		if kind == "" {
			return nil
		}
		if len(result.Entries) >= options.MaxFiles {
			return fmt.Errorf("%w: more than %d media files", ErrLimitReached, options.MaxFiles)
		}
		directory := filepath.Dir(path)
		relativeDirectory, _ := filepath.Rel(absoluteRoot, directory)
		if relativeDirectory == "." {
			relativeDirectory = ""
		}
		classification := ClassifyRelativeDirectory(relativeDirectory)
		result.Entries = append(result.Entries, Entry{
			Path:                 path,
			Name:                 entry.Name(),
			RelativeDirectory:    relativeDirectory,
			Folder:               classification,
			DetectedFolderSeason: classification.Season,
			Kind:                 kind,
		})
		if kind == "video" {
			result.Summary.VideosFound++
		} else {
			result.Summary.SubtitlesFound++
		}
		return nil
	})
	if walkErr != nil {
		return Result{}, walkErr
	}
	sort.Slice(result.Entries, func(i, j int) bool {
		return normalizedPathLess(result.Entries[i].Path, result.Entries[j].Path)
	})
	sort.Slice(result.Directories, func(i, j int) bool {
		return normalizedPathLess(result.Directories[i], result.Directories[j])
	})
	if result.Summary.VideosFound == 0 {
		if options.Recursive {
			return Result{}, errors.New("no supported video files were found in the selected folder or its scanned subfolders")
		}
		return Result{}, errors.New("no supported video files were found in the selected folder")
	}
	return result, nil
}

func normalizedPathLess(left, right string) bool {
	leftNormalized := filepath.ToSlash(left)
	rightNormalized := filepath.ToSlash(right)
	leftFolded := strings.ToLower(leftNormalized)
	rightFolded := strings.ToLower(rightNormalized)
	if leftFolded == rightFolded {
		return leftNormalized < rightNormalized
	}
	return leftFolded < rightFolded
}

func relativeDisplay(root, path string) string {
	relative, err := filepath.Rel(root, path)
	if err != nil || relative == "." {
		return filepath.Base(path)
	}
	return filepath.ToSlash(relative)
}

func mediaKind(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".mkv", ".mp4", ".m4v", ".avi", ".mov", ".webm", ".ts", ".m2ts":
		return "video"
	case ".srt", ".ass", ".ssa", ".vtt", ".sub":
		return "subtitle"
	default:
		return ""
	}
}

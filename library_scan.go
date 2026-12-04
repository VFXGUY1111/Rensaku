package main

import (
	"errors"
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"rensaku/internal/libraryscan"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type LibraryScanEvidence struct {
	FullPath             string `json:"fullPath"`
	RelativeDirectory    string `json:"relativeDirectory,omitempty"`
	FolderKind           string `json:"folderKind,omitempty"`
	DetectedFolderSeason int    `json:"detectedFolderSeason,omitempty"`
	ScanWarning          string `json:"scanWarning,omitempty"`
}

type LibraryScanPreview struct {
	Root       string                `json:"root"`
	ScanResult ScanResult            `json:"scanResult"`
	Summary    libraryscan.Summary   `json:"summary"`
	Evidence   []LibraryScanEvidence `json:"evidence"`
}

func (a *App) PickLibraryFolder(recursive bool) (LibraryScanPreview, error) {
	dir, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Select anime library folder",
	})
	if err != nil || strings.TrimSpace(dir) == "" {
		return LibraryScanPreview{}, err
	}
	preview, err := buildLibraryScanPreview(dir, libraryscan.Options{Recursive: recursive})
	if err != nil {
		return LibraryScanPreview{}, err
	}
	return preview, nil
}

func (a *App) PreviewLibraryFolder(dir string, recursive bool) (LibraryScanPreview, error) {
	return buildLibraryScanPreview(dir, libraryscan.Options{Recursive: recursive})
}

func buildLibraryScanPreview(root string, options libraryscan.Options) (LibraryScanPreview, error) {
	scanned, err := libraryscan.Scan(root, options)
	if err != nil {
		return LibraryScanPreview{}, err
	}

	videosByDirectory := map[string][]libraryscan.Entry{}
	subtitlesByDirectory := map[string][]string{}
	for _, entry := range scanned.Entries {
		directoryKey := normalizedLibraryDirectory(entry.RelativeDirectory)
		if entry.Kind == "video" {
			videosByDirectory[directoryKey] = append(videosByDirectory[directoryKey], entry)
		} else if entry.Kind == "subtitle" {
			subtitlesByDirectory[directoryKey] = append(subtitlesByDirectory[directoryKey], entry.Path)
		}
	}

	directoryKeys := make([]string, 0, len(videosByDirectory))
	for key := range videosByDirectory {
		directoryKeys = append(directoryKeys, key)
	}
	sort.Strings(directoryKeys)

	allRows := make([]FileRow, 0, scanned.Summary.VideosFound)
	evidence := make([]LibraryScanEvidence, 0, scanned.Summary.VideosFound)
	matchedSubtitles := 0
	unmatchedSubtitles := 0
	fallbackTitle := filepath.Base(filepath.Clean(scanned.Root))

	for _, key := range directoryKeys {
		entries := videosByDirectory[key]
		paths := make([]string, 0, len(entries))
		names := make([]string, 0, len(entries))
		for _, entry := range entries {
			paths = append(paths, entry.Path)
			names = append(names, entry.Name)
		}
		group := buildScanResult(paths, names, fallbackTitle)
		matchedRows, groupMatched, groupUnmatched := matchSubtitleRows(
			group.Rows,
			subtitlesByDirectory[key],
			"und",
		)
		group.Rows = matchedRows
		matchedSubtitles += groupMatched
		_ = groupUnmatched
		allRows = append(allRows, group.Rows...)
		rowsByPath := make(map[string]FileRow, len(group.Rows))
		for _, row := range group.Rows {
			rowsByPath[normalizedLibraryPath(row.FullPath)] = row
		}
		for _, entry := range entries {
			warning := ""
			row := rowsByPath[normalizedLibraryPath(entry.Path)]
			if entry.Folder.Kind == "season" && entry.DetectedFolderSeason > 0 && row.DetectedSeason > 0 && row.DetectedSeason != entry.DetectedFolderSeason {
				warning = fmt.Sprintf(
					"Filename indicates Season %d, but the source folder indicates Season %d.",
					row.DetectedSeason,
					entry.DetectedFolderSeason,
				)
			}
			evidence = append(evidence, LibraryScanEvidence{
				FullPath:             entry.Path,
				RelativeDirectory:    entry.RelativeDirectory,
				FolderKind:           entry.Folder.Kind,
				DetectedFolderSeason: entry.DetectedFolderSeason,
				ScanWarning:          warning,
			})
		}
	}

	unmatchedSubtitles = scanned.Summary.SubtitlesFound - matchedSubtitles
	if unmatchedSubtitles < 0 {
		unmatchedSubtitles = 0
	}
	combined := buildLibraryCombinedResult(allRows, evidence, fallbackTitle)
	combined.SubtitleMatched = matchedSubtitles
	combined.SubtitleUnmatched = unmatchedSubtitles
	return LibraryScanPreview{
		Root:       scanned.Root,
		ScanResult: combined,
		Summary:    scanned.Summary,
		Evidence:   evidence,
	}, nil
}

func buildLibraryCombinedResult(rows []FileRow, evidence []LibraryScanEvidence, fallbackTitle string) ScanResult {
	seasons := map[int]bool{}
	selectedSeason := 1
	title := ""
	needsMetadata := false
	evidenceByPath := make(map[string]LibraryScanEvidence, len(evidence))
	for _, item := range evidence {
		evidenceByPath[normalizedLibraryPath(item.FullPath)] = item
	}
	for _, row := range rows {
		effectiveSeason := row.DetectedSeason
		if effectiveSeason == 0 {
			item := evidenceByPath[normalizedLibraryPath(row.FullPath)]
			if item.FolderKind == "season" && item.DetectedFolderSeason > 0 {
				effectiveSeason = item.DetectedFolderSeason
			}
		}
		if effectiveSeason > 0 {
			seasons[effectiveSeason] = true
		}
		parsed := parseReleaseFilename(row.Original)
		if title == "" && parsed.Title != "" {
			title = parsed.Title
		}
		if row.NumberingConfidence == "metadata-required" || row.NumberingConfidence == "unresolved" {
			needsMetadata = true
		}
	}
	if title == "" {
		title = fallbackTitle
	}
	seasonList := make([]int, 0, len(seasons))
	for season := range seasons {
		seasonList = append(seasonList, season)
	}
	if len(seasonList) == 0 {
		seasonList = []int{1}
		selectedSeason = 1
	} else if len(seasonList) == 1 {
		selectedSeason = seasonList[0]
	} else {
		selectedSeason = 0
	}
	sort.Ints(seasonList)
	return ScanResult{
		Rows:           rows,
		Title:          title,
		Seasons:        seasonList,
		SelectedSeason: selectedSeason,
		NeedsMetadata:  needsMetadata,
	}
}

func normalizedLibraryDirectory(value string) string {
	return strings.ToLower(filepath.ToSlash(filepath.Clean(value)))
}

func normalizedLibraryPath(value string) string {
	cleaned := filepath.Clean(value)
	if absolute, err := filepath.Abs(cleaned); err == nil {
		cleaned = absolute
	}
	return strings.ToLower(filepath.ToSlash(cleaned))
}

func (a *App) StartLibraryPreviewWatcher(root string, recursive bool) error {
	root = filepath.Clean(strings.TrimSpace(root))
	if root == "." || root == "" {
		return errors.New("library watch root is required")
	}
	scanned, err := libraryscan.Scan(root, libraryscan.Options{Recursive: recursive})
	if err != nil {
		return err
	}
	a.watcherMu.Lock()
	watcher := a.libraryWatcher
	a.watcherMu.Unlock()
	if watcher == nil {
		return errors.New("library preview watcher is unavailable")
	}
	return startLibraryPreviewWatcher(watcher, scanned.Root, scanned.Directories)
}

func (a *App) StopLibraryPreviewWatcher() {
	a.watcherMu.Lock()
	defer a.watcherMu.Unlock()
	if a.libraryWatcher != nil {
		a.libraryWatcher.Stop()
	}
}

func startLibraryPreviewWatcher(watcher interface {
	StartFolders(string, []string) error
}, root string, directories []string) error {
	if watcher == nil {
		return errors.New("folder watcher is unavailable")
	}
	return watcher.StartFolders(root, directories)
}

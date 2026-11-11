package libraryscan

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"testing"
)

func writeFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("test"), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestScanRecursiveLibrary(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "Season 01", "Show S01E01.mkv"))
	writeFile(t, filepath.Join(root, "Season 01", "Show S01E01.en.srt"))
	writeFile(t, filepath.Join(root, "S02", "Show S02E01.mp4"))
	writeFile(t, filepath.Join(root, "Specials", "Show SP01.mkv"))
	writeFile(t, filepath.Join(root, ".cache", "Ignored.mkv"))

	result, err := Scan(root, Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if result.Summary.VideosFound != 3 || result.Summary.SubtitlesFound != 1 {
		t.Fatalf("summary = %#v", result.Summary)
	}
	if result.Summary.SkippedDirectories == 0 {
		t.Fatal("expected hidden directory to be skipped")
	}
	if len(result.Entries) != 4 {
		t.Fatalf("entries = %d", len(result.Entries))
	}
	if result.Entries[0].Path > result.Entries[len(result.Entries)-1].Path {
		t.Fatal("entries are not deterministic")
	}
}

func TestScanDirectModeDoesNotDescend(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "Show E01.mkv"))
	writeFile(t, filepath.Join(root, "Season 02", "Show S02E01.mkv"))
	result, err := Scan(root, Options{Recursive: false})
	if err != nil {
		t.Fatal(err)
	}
	if result.Summary.VideosFound != 1 {
		t.Fatalf("videos = %d", result.Summary.VideosFound)
	}
}

func TestScanRejectsMediaLimit(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "A.mkv"))
	writeFile(t, filepath.Join(root, "B.mkv"))
	_, err := Scan(root, Options{Recursive: true, MaxFiles: 1})
	if !errors.Is(err, ErrLimitReached) {
		t.Fatalf("error = %v", err)
	}
}

func TestScanRespectsDepthLimit(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "A", "B", "C", "Deep.mkv"))
	writeFile(t, filepath.Join(root, "A", "Near.mkv"))
	result, err := Scan(root, Options{Recursive: true, MaxDepth: 1})
	if err != nil {
		t.Fatal(err)
	}
	if result.Summary.VideosFound != 1 {
		t.Fatalf("videos = %d", result.Summary.VideosFound)
	}
}

func TestScanSkipsSymlinkDirectories(t *testing.T) {
	root := t.TempDir()
	external := t.TempDir()
	writeFile(t, filepath.Join(root, "Show E01.mkv"))
	writeFile(t, filepath.Join(external, "Escaped.mkv"))
	link := filepath.Join(root, "Linked")
	if err := os.Symlink(external, link); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	result, err := Scan(root, Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if result.Summary.VideosFound != 1 {
		t.Fatalf("videos = %d", result.Summary.VideosFound)
	}
	if result.Summary.LinksSkipped != 1 {
		t.Fatalf("links skipped = %d", result.Summary.LinksSkipped)
	}
}

func TestScanUsesNearestMeaningfulAncestor(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "Season 02", "Subbed", "Show S02E01.mkv"))
	writeFile(t, filepath.Join(root, "Specials", "English", "Show SP01.mkv"))
	writeFile(t, filepath.Join(root, "Movies", "Dubbed", "Show Movie.mkv"))
	result, err := Scan(root, Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]FolderClassification{}
	for _, entry := range result.Entries {
		got[entry.Name] = entry.Folder
	}
	if got["Show S02E01.mkv"].Kind != "season" || got["Show S02E01.mkv"].Season != 2 {
		t.Fatalf("season classification = %#v", got["Show S02E01.mkv"])
	}
	if got["Show SP01.mkv"].Kind != "special" {
		t.Fatalf("special classification = %#v", got["Show SP01.mkv"])
	}
	if got["Show Movie.mkv"].Kind != "movie" {
		t.Fatalf("movie classification = %#v", got["Show Movie.mkv"])
	}
}

func TestScanOrdersEntriesCaseInsensitively(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "Season 02", "c.mkv"))
	writeFile(t, filepath.Join(root, "Season 01", "B.mkv"))
	writeFile(t, filepath.Join(root, "Season 01", "a.mkv"))
	result, err := Scan(root, Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	got := make([]string, 0, len(result.Entries))
	for _, entry := range result.Entries {
		relative, err := filepath.Rel(root, entry.Path)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, filepath.ToSlash(relative))
	}
	want := []string{"Season 01/a.mkv", "Season 01/B.mkv", "Season 02/c.mkv"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ordered entries = %#v, want %#v", got, want)
	}
}

func TestScanDirectoryLimitIncludesRoot(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "Season 01", "Show S01E01.mkv"))
	result, err := Scan(root, Options{Recursive: true, MaxDirectories: 2})
	if err != nil {
		t.Fatal(err)
	}
	if result.Summary.DirectoriesScanned != 2 {
		t.Fatalf("directories scanned = %d, want root plus one child", result.Summary.DirectoriesScanned)
	}
}

func TestScanRejectsExceededDirectoryLimitWithoutPartialResult(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "A", "A.mkv"))
	writeFile(t, filepath.Join(root, "B", "B.mkv"))
	result, err := Scan(root, Options{Recursive: true, MaxDirectories: 2})
	if !errors.Is(err, ErrLimitReached) {
		t.Fatalf("error = %v", err)
	}
	if len(result.Entries) != 0 || len(result.Directories) != 0 {
		t.Fatalf("partial result escaped on limit failure: %#v", result)
	}
}

func TestNormalizedPathLessUsesOriginalPathAsCaseTieBreaker(t *testing.T) {
	paths := []string{
		filepath.Join("Season 01", "a.mkv"),
		filepath.Join("Season 01", "A.mkv"),
		filepath.Join("Season 01", "b.mkv"),
	}
	sort.Slice(paths, func(i, j int) bool {
		return normalizedPathLess(paths[i], paths[j])
	})
	want := []string{
		filepath.Join("Season 01", "A.mkv"),
		filepath.Join("Season 01", "a.mkv"),
		filepath.Join("Season 01", "b.mkv"),
	}
	if !reflect.DeepEqual(paths, want) {
		t.Fatalf("case-tied order = %#v, want %#v", paths, want)
	}
}

func TestScanEmptyLibraryMessages(t *testing.T) {
	root := t.TempDir()
	_, directErr := Scan(root, Options{Recursive: false})
	if directErr == nil || directErr.Error() != "no supported video files were found in the selected folder" {
		t.Fatalf("direct error = %v", directErr)
	}
	_, recursiveErr := Scan(root, Options{Recursive: true})
	if recursiveErr == nil || recursiveErr.Error() != "no supported video files were found in the selected folder or its scanned subfolders" {
		t.Fatalf("recursive error = %v", recursiveErr)
	}
}

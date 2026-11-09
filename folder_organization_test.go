package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRenderFolderTemplateSeriesSeason(t *testing.T) {
	got, err := renderFolderTemplate(
		"{series_title}/Season {season:02}",
		map[string]string{"series_title": "Jujutsu Kaisen"},
		2,
	)
	if err != nil {
		t.Fatal(err)
	}
	want := filepath.Join("Jujutsu Kaisen", "Season 02")
	if got != want {
		t.Fatalf("renderFolderTemplate() = %q, want %q", got, want)
	}
}

func TestRenderFolderTemplateSanitizesSegments(t *testing.T) {
	got, err := renderFolderTemplate(
		"{series_title}/Season {season:02}",
		map[string]string{"series_title": `Show: Name?`},
		1,
	)
	if err != nil {
		t.Fatal(err)
	}
	if got != filepath.Join("Show Name", "Season 01") {
		t.Fatalf("sanitized folder = %q", got)
	}
}

func TestRenderFolderTemplateRejectsUnsafePaths(t *testing.T) {
	cases := []string{
		"../Outside",
		"Series/../../Outside",
		`C:\Outside`,
		"C:/Outside",
		`z:\Media`,
		"/{series_title}",
		"{unknown}",
	}
	for _, format := range cases {
		if got, err := renderFolderTemplate(format, map[string]string{"series_title": "Show"}, 1); err == nil {
			t.Fatalf("unsafe template %q rendered as %q", format, got)
		}
	}
}

func TestEnsureDestinationDirectoryAndCleanup(t *testing.T) {
	root := t.TempDir()
	destination := filepath.Join(root, "Show", "Season 01")
	created, err := ensureDestinationDirectory(root, destination)
	if err != nil {
		t.Fatal(err)
	}
	if len(created) != 2 {
		t.Fatalf("created = %v", created)
	}
	if info, err := os.Stat(destination); err != nil || !info.IsDir() {
		t.Fatalf("destination was not created: %v", err)
	}
	removeCreatedEmptyDirectories(created)
	if _, err := os.Stat(filepath.Join(root, "Show")); !os.IsNotExist(err) {
		t.Fatalf("empty created folders were not removed: %v", err)
	}
}

func TestCleanupKeepsNonEmptyCreatedDirectory(t *testing.T) {
	root := t.TempDir()
	destination := filepath.Join(root, "Show", "Season 01")
	created, err := ensureDestinationDirectory(root, destination)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(destination, "episode.mkv"), []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	removeCreatedEmptyDirectories(created)
	if _, err := os.Stat(destination); err != nil {
		t.Fatalf("non-empty destination was removed: %v", err)
	}
}

func TestEnsureDestinationDirectoryRejectsOutsideRoot(t *testing.T) {
	root := t.TempDir()
	outside := filepath.Join(filepath.Dir(root), "outside")
	_, err := ensureDestinationDirectory(root, outside)
	if err == nil || !strings.Contains(err.Error(), "inside the selected folder") {
		t.Fatalf("outside destination error = %v", err)
	}
}

func TestRenameKeepsFilesInPlaceWhenOrganizationDisabled(t *testing.T) {
	root := t.TempDir()
	oldPath := filepath.Join(root, "Show E01.mkv")
	if err := os.WriteFile(oldPath, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	app.folder = root
	result, err := app.Rename([]FileRow{{Original: "Show E01.mkv", NewName: "Show S01E01.mkv", FullPath: oldPath, Included: true}}, "stop")
	if err != nil || len(result.Renamed) != 1 {
		t.Fatalf("Rename() = %+v, %v", result, err)
	}
	if _, err := os.Stat(filepath.Join(root, "Show S01E01.mkv")); err != nil {
		t.Fatalf("in-place target missing: %v", err)
	}
}

func TestRenameOrganizedMovesVideoAndSubtitleAndUndoCleansFolders(t *testing.T) {
	root := t.TempDir()
	video := filepath.Join(root, "Show E01.mkv")
	subtitle := filepath.Join(root, "Show E01.en.ass")
	if err := os.WriteFile(video, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(subtitle, []byte("subtitle"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	app.folder = root
	rows := []FileRow{{
		Original: "Show E01.mkv", NewName: "Show S01E01 - Pilot.mkv", FullPath: video, Included: true,
		SubtitleSidecars: []SubtitleSidecar{{Original: "Show E01.en.ass", NewName: "Show S01E01 - Pilot.en.ass", FullPath: subtitle, Matched: true, Language: "en"}},
	}}
	result, err := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Show")
	if err != nil || len(result.Renamed) != 2 {
		t.Fatalf("RenameOrganized() = %+v, %v", result, err)
	}
	destination := filepath.Join(root, "Show", "Season 01")
	for _, name := range []string{"Show S01E01 - Pilot.mkv", "Show S01E01 - Pilot.en.ass"} {
		if _, err := os.Stat(filepath.Join(destination, name)); err != nil {
			t.Fatalf("organized target %q missing: %v", name, err)
		}
	}
	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{video, subtitle} {
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("original path was not restored: %v", err)
		}
	}
	if _, err := os.Stat(filepath.Join(root, "Show")); !os.IsNotExist(err) {
		t.Fatalf("empty organized folders were not removed: %v", err)
	}
}

func TestRenameOrganizedDetectsConflictBeforeCreatingFolders(t *testing.T) {
	root := t.TempDir()
	video := filepath.Join(root, "Show E01.mkv")
	if err := os.WriteFile(video, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	destination := filepath.Join(root, "Show", "Season 01")
	if err := os.MkdirAll(destination, 0755); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(destination, "Show S01E01.mkv")
	if err := os.WriteFile(target, []byte("existing"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	app.folder = root
	_, err := app.RenameOrganized([]FileRow{{Original: "Show E01.mkv", NewName: "Show S01E01.mkv", FullPath: video, Included: true}}, "stop", "{series_title}/Season {season:02}", 1, "Show")
	if err == nil || !strings.Contains(err.Error(), "target already exists") {
		t.Fatalf("conflict error = %v", err)
	}
	if data, readErr := os.ReadFile(video); readErr != nil || string(data) != "video" {
		t.Fatalf("source changed after conflict: %q, %v", data, readErr)
	}
}

func TestDefaultSettingsKeepFolderOrganizationDisabled(t *testing.T) {
	settings := defaultSettings()
	if settings.FolderOrganizationEnabled {
		t.Fatal("folder organization must be disabled by default")
	}
	if settings.FolderOrganizationTemplate != "{series_title}/Season {season:02}" {
		t.Fatalf("folder template = %q", settings.FolderOrganizationTemplate)
	}
}

func TestOrganizedDestinationDirectoryReusesMatchingSeriesFolder(t *testing.T) {
	root := filepath.Join(t.TempDir(), "Jujutsu Kaisen")
	if err := os.MkdirAll(root, 0755); err != nil {
		t.Fatal(err)
	}
	got := organizedDestinationDirectory(root, filepath.Join("Jujutsu Kaisen", "Season 02"))
	want := filepath.Join(root, "Season 02")
	if got != want {
		t.Fatalf("organizedDestinationDirectory() = %q, want %q", got, want)
	}
}

func TestRenameOrganizedReusesMatchingSeriesFolderAndRestoresFolderOnUndo(t *testing.T) {
	parent := t.TempDir()
	root := filepath.Join(parent, "Jujutsu Kaisen")
	if err := os.MkdirAll(root, 0755); err != nil {
		t.Fatal(err)
	}
	video := filepath.Join(root, "Jujutsu Kaisen E01.mkv")
	if err := os.WriteFile(video, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	app.folder = root
	result, err := app.RenameOrganized(
		[]FileRow{{Original: filepath.Base(video), NewName: "Jujutsu Kaisen S02 E01.mkv", FullPath: video, Included: true}},
		"stop",
		"{series_title}/Season {season:02}",
		2,
		"Jujutsu Kaisen",
	)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(filepath.Clean(result.Renamed[0].New), filepath.Join("Jujutsu Kaisen", "Jujutsu Kaisen")) {
		t.Fatalf("duplicate series folder created: %q", result.Renamed[0].New)
	}
	wantDestination := filepath.Join(root, "Season 02")
	if !sameCleanPath(app.folder, wantDestination) {
		t.Fatalf("active folder = %q, want %q", app.folder, wantDestination)
	}
	if _, err := os.Stat(filepath.Join(wantDestination, "Jujutsu Kaisen S02 E01.mkv")); err != nil {
		t.Fatalf("organized file missing: %v", err)
	}
	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	if !sameCleanPath(app.folder, root) {
		t.Fatalf("folder after Undo = %q, want %q", app.folder, root)
	}
	if _, err := os.Stat(video); err != nil {
		t.Fatalf("original file was not restored: %v", err)
	}
	if _, err := os.Stat(wantDestination); !os.IsNotExist(err) {
		t.Fatalf("empty Season 02 folder was not removed: %v", err)
	}
}

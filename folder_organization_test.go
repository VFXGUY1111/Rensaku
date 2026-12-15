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
func TestOrganizedDestinationDirectorySegmentOverlapAndSafeguards(t *testing.T) {
	sep := string(filepath.Separator)
	base := t.TempDir()

	// 1. Existing Jujutsu Kaisen/Season 01 with template Jujutsu Kaisen/Season 01 -> reuse exact directory
	alreadyOrganized := filepath.Join(base, "Jujutsu Kaisen", "Season 01")
	if got := organizedDestinationDirectory(alreadyOrganized, filepath.Join("Jujutsu Kaisen", "Season 01")); got != alreadyOrganized {
		t.Fatalf("already organized = %q, want %q", got, alreadyOrganized)
	}
	// Case-insensitive segment match
	if got := organizedDestinationDirectory(filepath.Join(base, "jujutsu kaisen", "season 01"), filepath.Join("Jujutsu Kaisen", "Season 01")); got != filepath.Join(base, "jujutsu kaisen", "season 01") {
		t.Fatalf("case-insensitive overlap = %q", got)
	}

	// 2. Existing Downloads/Season 01 with Jujutsu Kaisen/Season 01 must NOT discard Jujutsu Kaisen
	downloadsSeason := filepath.Join(base, "Downloads", "Season 01")
	wantDownloads := filepath.Join(downloadsSeason, "Jujutsu Kaisen", "Season 01")
	if got := organizedDestinationDirectory(downloadsSeason, filepath.Join("Jujutsu Kaisen", "Season 01")); got != wantDownloads {
		t.Fatalf("Downloads/Season 01 = %q, want %q", got, wantDownloads)
	}

	// 3. Partial series name My Jujutsu Kaisen/Season 01 must NOT match Jujutsu Kaisen
	partial := filepath.Join(base, "My Jujutsu Kaisen", "Season 01")
	wantPartial := filepath.Join(partial, "Jujutsu Kaisen", "Season 01")
	if got := organizedDestinationDirectory(partial, filepath.Join("Jujutsu Kaisen", "Season 01")); got != wantPartial {
		t.Fatalf("partial series = %q, want %q", got, wantPartial)
	}

	// 4. Three-segment template overlap: TVmaze/Jujutsu Kaisen -> appends only Season 02; TVmaze/Jujutsu Kaisen/Season 02 -> reuses
	threePartial := filepath.Join(base, "TVmaze", "Jujutsu Kaisen")
	if got := organizedDestinationDirectory(threePartial, filepath.Join("TVmaze", "Jujutsu Kaisen", "Season 02")); got != filepath.Join(threePartial, "Season 02") {
		t.Fatalf("3-segment partial = %q", got)
	}
	threeFull := filepath.Join(base, "TVmaze", "Jujutsu Kaisen", "Season 02")
	if got := organizedDestinationDirectory(threeFull, filepath.Join("TVmaze", "Jujutsu Kaisen", "Season 02")); got != threeFull {
		t.Fatalf("3-segment full = %q", got)
	}

	// 5. Windows drive root & UNC share prefix isolation (never treated as folder segments)
	if overlap := folderSegmentOverlap(directoryTailSegments(`C:\`), []string{"C", "Season 01"}); overlap != 0 {
		t.Fatalf("drive root overlap = %d, want 0", overlap)
	}
	if overlap := folderSegmentOverlap(directoryTailSegments(`\\NAS\Anime`), []string{"Anime", "Season 01"}); overlap != 0 {
		t.Fatalf("UNC share overlap = %d, want 0", overlap)
	}
	if segs := directoryTailSegments(`\\NAS\Anime\Jujutsu Kaisen\Season 01`); len(segs) != 2 || segs[0] != "Jujutsu Kaisen" || segs[1] != "Season 01" {
		t.Fatalf("UNC tail segments = %#v", segs)
	}
	_ = sep
}

func TestRenameOrganizedInAlreadyOrganizedSeasonFolderAndUndo(t *testing.T) {
	parent := t.TempDir()
	seasonDir := filepath.Join(parent, "Jujutsu Kaisen", "Season 01")
	if err := os.MkdirAll(seasonDir, 0755); err != nil {
		t.Fatal(err)
	}
	video := filepath.Join(seasonDir, "S01E01 - Ryomen Sukuna.mkv")
	sub := filepath.Join(seasonDir, "S01E01.en.srt")
	if err := os.WriteFile(video, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(sub, []byte("sub"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	app.folder = seasonDir
	rows := []FileRow{{
		Original: filepath.Base(video),
		NewName:  "Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv",
		FullPath: video,
		Included: true,
		SubtitleSidecars: []SubtitleSidecar{{
			Original: filepath.Base(sub),
			NewName:  "Jujutsu Kaisen S01 E01 - Ryomen Sukuna.en.srt",
			FullPath: sub,
			Language: "en",
			Matched:  true,
		}},
	}}
	res, err := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Jujutsu Kaisen")
	if err != nil || len(res.Renamed) != 2 {
		t.Fatalf("RenameOrganized() = %+v, %v", res, err)
	}
	wantVideo := filepath.Join(seasonDir, "Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv")
	wantSub := filepath.Join(seasonDir, "Jujutsu Kaisen S01 E01 - Ryomen Sukuna.en.srt")
	if res.Renamed[0].New != wantVideo || res.Renamed[1].New != wantSub {
		t.Fatalf("unexpected duplicated path: %+v", res.Renamed)
	}
	if !sameCleanPath(app.folder, seasonDir) {
		t.Fatalf("app.folder = %q, want %q", app.folder, seasonDir)
	}
	if len(app.undoCreatedDirectories) != 0 {
		t.Fatalf("expected zero created directories, got %#v", app.undoCreatedDirectories)
	}
	if _, err := os.Stat(wantVideo); err != nil {
		t.Fatalf("renamed video missing: %v", err)
	}
	if _, err := os.Stat(wantSub); err != nil {
		t.Fatalf("renamed subtitle missing: %v", err)
	}
	if _, err := os.Stat(filepath.Join(seasonDir, "Jujutsu Kaisen")); !os.IsNotExist(err) {
		t.Fatalf("duplicated folder was created: %v", err)
	}
	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(video); err != nil {
		t.Fatalf("original video not restored: %v", err)
	}
	if _, err := os.Stat(sub); err != nil {
		t.Fatalf("original subtitle not restored: %v", err)
	}
}

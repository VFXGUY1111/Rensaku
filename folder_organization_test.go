package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"rensaku/internal/folderwatch"
	"rensaku/internal/settings"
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

func TestRenameOrganizedMultiSeasonSeparatesFoldersAndUndoCleansAll(t *testing.T) {
	root := t.TempDir()
	s1Video := filepath.Join(root, "Show.S01E01.mkv")
	s1Sub := filepath.Join(root, "Show.S01E01.en.srt")
	s2Video := filepath.Join(root, "Show.S02E01.mkv")
	s2Sub := filepath.Join(root, "Show.S02E01.en.srt")
	for path, body := range map[string]string{
		s1Video: "s1-video",
		s1Sub:   "s1-sub",
		s2Video: "s2-video",
		s2Sub:   "s2-sub",
	} {
		if err := os.WriteFile(path, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}

	app := NewApp("test")
	app.folder = root
	rows := []FileRow{
		{
			Original:       "Show.S01E01.mkv",
			NewName:        "My Hero Academia S01 E01 - Episode 1.mkv",
			FullPath:       s1Video,
			Included:       true,
			DetectedSeason: 1,
			SubtitleSidecars: []SubtitleSidecar{{
				Original: "Show.S01E01.en.srt",
				NewName:  "My Hero Academia S01 E01 - Episode 1.en.srt",
				FullPath: s1Sub,
				Matched:  true,
			}},
		},
		{
			Original:       "Show.S02E01.mkv",
			NewName:        "My Hero Academia S02 E01 - Episode 1.mkv",
			FullPath:       s2Video,
			Included:       true,
			DetectedSeason: 2,
			SubtitleSidecars: []SubtitleSidecar{{
				Original: "Show.S02E01.en.srt",
				NewName:  "My Hero Academia S02 E01 - Episode 1.en.srt",
				FullPath: s2Sub,
				Matched:  true,
			}},
		},
	}

	// Dropdown season is 2; Season 1 row must still go to Season 01, never Season 02.
	res, err := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 2, "My Hero Academia")
	if err != nil {
		t.Fatalf("RenameOrganized multi-season failed: %v", err)
	}
	if len(res.Renamed) != 4 {
		t.Fatalf("expected 4 renamed pairs, got %d: %+v", len(res.Renamed), res.Renamed)
	}
	if app.folder != root {
		t.Fatalf("multi-season organize changed app.folder to %q, want %q", app.folder, root)
	}
	if app.undoDestinationFolder != root {
		t.Fatalf("multi-season undoDestinationFolder = %q, want %q", app.undoDestinationFolder, root)
	}
	for _, expected := range []string{
		filepath.Join(root, "My Hero Academia", "Season 01", "My Hero Academia S01 E01 - Episode 1.mkv"),
		filepath.Join(root, "My Hero Academia", "Season 01", "My Hero Academia S01 E01 - Episode 1.en.srt"),
		filepath.Join(root, "My Hero Academia", "Season 02", "My Hero Academia S02 E01 - Episode 1.mkv"),
		filepath.Join(root, "My Hero Academia", "Season 02", "My Hero Academia S02 E01 - Episode 1.en.srt"),
	} {
		if _, statErr := os.Stat(expected); statErr != nil {
			t.Fatalf("expected organized file missing: %s (%v)", expected, statErr)
		}
	}
	if _, statErr := os.Stat(filepath.Join(root, "My Hero Academia", "Season 02", "My Hero Academia S01 E01 - Episode 1.mkv")); !os.IsNotExist(statErr) {
		t.Fatalf("Season 01 file was wrongly placed inside Season 02: %v", statErr)
	}

	if err := app.Undo(); err != nil {
		t.Fatalf("Undo multi-season failed: %v", err)
	}
	for _, original := range []string{s1Video, s1Sub, s2Video, s2Sub} {
		if _, statErr := os.Stat(original); statErr != nil {
			t.Fatalf("expected restored original missing: %s (%v)", original, statErr)
		}
	}
	if _, statErr := os.Stat(filepath.Join(root, "My Hero Academia")); !os.IsNotExist(statErr) {
		t.Fatalf("empty created folders were not removed after Undo: %v", statErr)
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
	defaults := settings.Defaults()
	if defaults.FolderOrganizationEnabled {
		t.Fatal("folder organization must be disabled by default")
	}
	if defaults.FolderOrganizationTemplate != "{series_title}/Season {season:02}" {
		t.Fatalf("folder template = %q", defaults.FolderOrganizationTemplate)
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

func createTestJunction(t *testing.T, link, target string) {
	t.Helper()
	if runtime.GOOS != "windows" {
		t.Skip("Windows NTFS junction test runs only on Windows")
	}
	if err := os.MkdirAll(filepath.Dir(link), 0755); err != nil {
		t.Fatal(err)
	}
	command := exec.Command("cmd.exe", "/c", "mklink", "/J", link, target)
	if output, err := command.CombinedOutput(); err != nil {
		t.Skipf("junction creation unavailable: %v (%s)", err, string(output))
	}
}

func TestEnsureDestinationDirectoryRejectsSymlinksAndBlockers(t *testing.T) {
	t.Run("intermediate_symlink", func(t *testing.T) {
		root := t.TempDir()
		outside := t.TempDir()
		link := filepath.Join(root, "Show")
		if err := os.Symlink(outside, link); err != nil {
			t.Skipf("symlink unavailable: %v", err)
		}
		created, err := ensureDestinationDirectory(root, filepath.Join(link, "Season 01"))
		if err == nil || !strings.Contains(err.Error(), "symbolic link") {
			t.Fatalf("expected symlink rejection, got created=%v err=%v", created, err)
		}
		if len(created) != 0 {
			t.Fatalf("expected zero created directories, got %v", created)
		}
		assertMissing(t, filepath.Join(outside, "Season 01"))
	})

	t.Run("leaf_symlink", func(t *testing.T) {
		root := t.TempDir()
		outside := t.TempDir()
		showDir := filepath.Join(root, "Show")
		if err := os.MkdirAll(showDir, 0755); err != nil {
			t.Fatal(err)
		}
		leaf := filepath.Join(showDir, "Season 01")
		if err := os.Symlink(outside, leaf); err != nil {
			t.Skipf("symlink unavailable: %v", err)
		}
		created, err := ensureDestinationDirectory(root, leaf)
		if err == nil || !strings.Contains(err.Error(), "symbolic link") {
			t.Fatalf("expected leaf symlink rejection, got created=%v err=%v", created, err)
		}
		if len(created) != 0 {
			t.Fatalf("expected zero created directories, got %v", created)
		}
	})

	t.Run("dangling_symlink", func(t *testing.T) {
		root := t.TempDir()
		showDir := filepath.Join(root, "Show")
		if err := os.MkdirAll(showDir, 0755); err != nil {
			t.Fatal(err)
		}
		dangling := filepath.Join(showDir, "Season 01")
		if err := os.Symlink(filepath.Join(root, "MissingTarget"), dangling); err != nil {
			t.Skipf("symlink unavailable: %v", err)
		}
		created, err := ensureDestinationDirectory(root, filepath.Join(dangling, "Nested"))
		if err == nil || !strings.Contains(err.Error(), "symbolic link") {
			t.Fatalf("expected dangling symlink rejection, got created=%v err=%v", created, err)
		}
		if len(created) != 0 {
			t.Fatalf("expected zero created directories, got %v", created)
		}
	})

	t.Run("symlinked_root", func(t *testing.T) {
		base := t.TempDir()
		realRoot := filepath.Join(base, "RealRoot")
		if err := os.MkdirAll(realRoot, 0755); err != nil {
			t.Fatal(err)
		}
		linkRoot := filepath.Join(base, "LinkRoot")
		if err := os.Symlink(realRoot, linkRoot); err != nil {
			t.Skipf("symlink unavailable: %v", err)
		}
		created, err := ensureDestinationDirectory(linkRoot, filepath.Join(linkRoot, "Show", "Season 01"))
		if err == nil || (!strings.Contains(err.Error(), "symbolic link") && !strings.Contains(err.Error(), "library organization root must be a directory")) {
			t.Fatalf("expected symlinked root rejection, got created=%v err=%v", created, err)
		}
		if len(created) != 0 {
			t.Fatalf("expected zero created directories, got %v", created)
		}
		assertMissing(t, filepath.Join(realRoot, "Show"))
	})

	t.Run("regular_file_intermediate_blocker", func(t *testing.T) {
		root := t.TempDir()
		blocker := filepath.Join(root, "Show")
		writeTestFile(t, blocker, "file-not-dir")
		created, err := ensureDestinationDirectory(root, filepath.Join(blocker, "Season 01"))
		if err == nil || !strings.Contains(err.Error(), "destination path is not a folder: Show") {
			t.Fatalf("expected regular-file blocker error, got created=%v err=%v", created, err)
		}
		if len(created) != 0 {
			t.Fatalf("expected zero created directories, got %v", created)
		}
		assertFileContent(t, blocker, "file-not-dir")
	})

	t.Run("windows_intermediate_and_leaf_junctions", func(t *testing.T) {
		root := t.TempDir()
		outside := t.TempDir()
		inter := filepath.Join(root, "Show")
		createTestJunction(t, inter, outside)
		created, err := ensureDestinationDirectory(root, filepath.Join(inter, "Season 01"))
		if err == nil || !strings.Contains(err.Error(), "junction") {
			t.Fatalf("expected intermediate junction rejection, got created=%v err=%v", created, err)
		}
		if len(created) != 0 {
			t.Fatalf("expected zero created directories, got %v", created)
		}
		assertMissing(t, filepath.Join(outside, "Season 01"))

		rootLeaf := t.TempDir()
		showDir := filepath.Join(rootLeaf, "Show")
		if err := os.MkdirAll(showDir, 0755); err != nil {
			t.Fatal(err)
		}
		leaf := filepath.Join(showDir, "Season 01")
		createTestJunction(t, leaf, outside)
		createdLeaf, leafErr := ensureDestinationDirectory(rootLeaf, leaf)
		if leafErr == nil || !strings.Contains(leafErr.Error(), "junction") {
			t.Fatalf("expected leaf junction rejection, got created=%v err=%v", createdLeaf, leafErr)
		}
		if len(createdLeaf) != 0 {
			t.Fatalf("expected zero created directories, got %v", createdLeaf)
		}
	})
}

func TestRenameOrganizedPrevalidatesSymlinksJunctionsAndBlockers(t *testing.T) {
	runOrganizedAllBehaviors := func(t *testing.T, watched bool, setup func(t *testing.T) (root, outside, v, s string, rows []FileRow), wantErrSub string) {
		t.Helper()
		for _, behavior := range []string{"stop", "skip", "suffix"} {
			t.Run(behavior, func(t *testing.T) {
				root, outside, v, s, rows := setup(t)
				outsideSentinel := filepath.Join(outside, "Season 01", "Pilot.mkv")
				writeTestFile(t, outsideSentinel, "external-existing")

				app := NewApp("test")
				app.folder = root
				if watched {
					app.watcher = folderwatch.New(50*time.Millisecond, nil)
					t.Cleanup(func() { app.stopFolderWatcher() })
					if err := app.startFolderWatcher(root); err != nil {
						t.Fatal(err)
					}
				}

				res, err := app.RenameOrganized(rows, behavior, "{series_title}/Season {season:02}", 1, "Show")
				if err == nil || !strings.Contains(err.Error(), wantErrSub) {
					t.Fatalf("behavior=%s expected error containing %q, got res=%+v err=%v", behavior, wantErrSub, res, err)
				}
				if len(res.Renamed) != 0 || len(res.Skipped) != 0 || res.ResolvedConflicts != 0 {
					t.Fatalf("behavior=%s expected empty RenameResult on prevalidation error, got %+v", behavior, res)
				}
				assertFileContent(t, v, "video")
				assertFileContent(t, s, "sub")
				assertFileContent(t, outsideSentinel, "external-existing")
				assertMissing(t, filepath.Join(outside, "Season 01", "Pilot (2).mkv"))
				if app.directRecoveryUnresolved {
					t.Fatal("pre-mutation validation failure must not lock recovery")
				}
				if watched && !sameCleanPath(app.watcher.Folder(), root) {
					t.Fatalf("watcher unexpectedly altered: %q", app.watcher.Folder())
				}
			})
		}
	}

	newFixture := func(t *testing.T, linkKind string, linkIntermediate bool) (string, string, string, string, []FileRow) {
		t.Helper()
		base := t.TempDir()
		root := filepath.Join(base, "Library")
		outside := filepath.Join(base, "Outside")
		if err := os.MkdirAll(root, 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(outside, 0755); err != nil {
			t.Fatal(err)
		}
		v := filepath.Join(root, "Ep1.mkv")
		s := filepath.Join(root, "Ep1.en.srt")
		writeTestFile(t, v, "video")
		writeTestFile(t, s, "sub")

		linkPath := filepath.Join(root, "Show")
		if !linkIntermediate {
			if err := os.MkdirAll(linkPath, 0755); err != nil {
				t.Fatal(err)
			}
			linkPath = filepath.Join(linkPath, "Season 01")
		}
		if linkKind == "junction" {
			createTestJunction(t, linkPath, outside)
		} else {
			target := outside
			if linkKind == "dangling" {
				target = filepath.Join(base, "MissingTarget")
			}
			if err := os.Symlink(target, linkPath); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
		}

		rows := []FileRow{{
			Original: "Ep1.mkv",
			NewName:  "Pilot.mkv",
			FullPath: v,
			Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
			},
		}}
		return root, outside, v, s, rows
	}

	t.Run("watched_intermediate_symlink", func(t *testing.T) {
		runOrganizedAllBehaviors(t, true, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "symlink", true)
		}, "symbolic link")
	})
	t.Run("unwatched_intermediate_symlink", func(t *testing.T) {
		runOrganizedAllBehaviors(t, false, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "symlink", true)
		}, "symbolic link")
	})
	t.Run("watched_leaf_symlink", func(t *testing.T) {
		runOrganizedAllBehaviors(t, true, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "symlink", false)
		}, "symbolic link")
	})
	t.Run("unwatched_leaf_symlink", func(t *testing.T) {
		runOrganizedAllBehaviors(t, false, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "symlink", false)
		}, "symbolic link")
	})
	t.Run("dangling_intermediate_symlink", func(t *testing.T) {
		runOrganizedAllBehaviors(t, false, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "dangling", true)
		}, "symbolic link")
	})
	t.Run("watched_windows_intermediate_junction", func(t *testing.T) {
		runOrganizedAllBehaviors(t, true, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "junction", true)
		}, "junction")
	})
	t.Run("unwatched_windows_intermediate_junction", func(t *testing.T) {
		runOrganizedAllBehaviors(t, false, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "junction", true)
		}, "junction")
	})
	t.Run("watched_windows_leaf_junction", func(t *testing.T) {
		runOrganizedAllBehaviors(t, true, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "junction", false)
		}, "junction")
	})
	t.Run("unwatched_windows_leaf_junction", func(t *testing.T) {
		runOrganizedAllBehaviors(t, false, func(t *testing.T) (string, string, string, string, []FileRow) {
			return newFixture(t, "junction", false)
		}, "junction")
	})

	t.Run("symlinked_selected_root", func(t *testing.T) {
		base := t.TempDir()
		realRoot := filepath.Join(base, "RealRoot")
		if err := os.MkdirAll(realRoot, 0755); err != nil {
			t.Fatal(err)
		}
		linkRoot := filepath.Join(base, "LinkRoot")
		if err := os.Symlink(realRoot, linkRoot); err != nil {
			t.Skipf("symlink unavailable: %v", err)
		}
		v := filepath.Join(linkRoot, "Ep1.mkv")
		s := filepath.Join(linkRoot, "Ep1.en.srt")
		writeTestFile(t, filepath.Join(realRoot, "Ep1.mkv"), "video")
		writeTestFile(t, filepath.Join(realRoot, "Ep1.en.srt"), "sub")

		app := NewApp("test")
		app.folder = linkRoot
		_, err := app.RenameOrganized([]FileRow{{
			Original: "Ep1.mkv",
			NewName:  "Pilot.mkv",
			FullPath: v,
			Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
			},
		}}, "stop", "{series_title}/Season {season:02}", 1, "Show")
		if err == nil || (!strings.Contains(err.Error(), "symbolic link") && !strings.Contains(err.Error(), "library organization root must be a directory")) {
			t.Fatalf("expected symlinked root rejection, got %v", err)
		}
		assertFileContent(t, filepath.Join(realRoot, "Ep1.mkv"), "video")
		assertFileContent(t, filepath.Join(realRoot, "Ep1.en.srt"), "sub")
		assertMissing(t, filepath.Join(realRoot, "Show"))
	})

	t.Run("regular_file_intermediate_blocker", func(t *testing.T) {
		root := t.TempDir()
		v := filepath.Join(root, "Ep1.mkv")
		s := filepath.Join(root, "Ep1.en.srt")
		writeTestFile(t, v, "video")
		writeTestFile(t, s, "sub")
		blocker := filepath.Join(root, "Show")
		writeTestFile(t, blocker, "blocker-file")

		app := NewApp("test")
		app.folder = root
		_, err := app.RenameOrganized([]FileRow{{
			Original: "Ep1.mkv",
			NewName:  "Pilot.mkv",
			FullPath: v,
			Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
			},
		}}, "stop", "{series_title}/Season {season:02}", 1, "Show")
		if err == nil || !strings.Contains(err.Error(), "destination path is not a folder: Show") {
			t.Fatalf("expected intermediate file blocker error, got %v", err)
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
		assertFileContent(t, blocker, "blocker-file")
	})
}

func TestRenameOrganizedPhase2TargetRevalidationAndRecovery(t *testing.T) {
	t.Run("real_symlink_swap_after_staging_rolls_back_cleanly", func(t *testing.T) {
		base := t.TempDir()
		root := filepath.Join(base, "Library")
		outside := filepath.Join(base, "Outside")
		if err := os.MkdirAll(root, 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(outside, 0755); err != nil {
			t.Fatal(err)
		}
		v := filepath.Join(root, "Ep1.mkv")
		s := filepath.Join(root, "Ep1.en.srt")
		writeTestFile(t, v, "video")
		writeTestFile(t, s, "sub")

		destDir := filepath.Join(root, "Show", "Season 01")
		app := NewApp("test")
		app.folder = root
		fs := defaultDirectRenameFS()
		origRename := fs.rename
		swapped := false
		fs.rename = func(oldPath, newPath string) error {
			if err := origRename(oldPath, newPath); err != nil {
				return err
			}
			if !swapped && sameCleanPath(oldPath, s) {
				swapped = true
				if err := os.Remove(destDir); err != nil {
					return err
				}
				if err := os.Symlink(outside, destDir); err != nil {
					return err
				}
			}
			return nil
		}

		probeLink := filepath.Join(base, "ProbeLink")
		if err := os.Symlink(outside, probeLink); err != nil {
			t.Skipf("symlink unavailable: %v", err)
		}
		_ = os.Remove(probeLink)

		_, err := app.renameFilesWithFS([]FileRow{{
			Original: "Ep1.mkv",
			NewName:  "Pilot.mkv",
			FullPath: v,
			Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
			},
		}}, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil || !strings.Contains(err.Error(), "revalidate target") || !strings.Contains(err.Error(), "symbolic link") {
			t.Fatalf("expected Phase-2 revalidation symlink error, got %v", err)
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
		assertMissing(t, filepath.Join(outside, "Pilot.mkv"))
		assertMissing(t, filepath.Join(outside, "Pilot.en.srt"))
		if linkInfo, lerr := os.Lstat(destDir); lerr != nil || linkInfo.Mode()&os.ModeSymlink == 0 {
			t.Fatalf("expected planted symlink preserved at %q, info=%v err=%v", destDir, linkInfo, lerr)
		}
		if app.directRecoveryUnresolved {
			t.Fatal("clean Phase-2 rollback must not lock recovery")
		}
	})

	t.Run("phase2_validation_failure_with_occupied_rollback_locks_recovery", func(t *testing.T) {
		root := t.TempDir()
		v := filepath.Join(root, "Ep1.mkv")
		s := filepath.Join(root, "Ep1.en.srt")
		writeTestFile(t, v, "video")
		writeTestFile(t, s, "sub")

		app := NewApp("test")
		app.folder = root
		fs := defaultDirectRenameFS()
		checks := 0
		fs.validateTarget = func(target string) error {
			checks++
			// Fail on the second file (Pilot.en.srt) after Pilot.mkv finalized, with an intruder blocking Ep1.mkv rollback.
			if checks == 2 {
				writeTestFile(t, v, "intruder")
				return errors.New("simulated phase-2 reparse link")
			}
			return nil
		}

		_, err := app.renameFilesWithFS([]FileRow{{
			Original: "Ep1.mkv",
			NewName:  "Pilot.mkv",
			FullPath: v,
			Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
			},
		}}, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil ||
			!strings.Contains(err.Error(), "recovery is incomplete") ||
			!strings.Contains(err.Error(), "simulated phase-2 reparse link") ||
			!strings.Contains(err.Error(), "Pilot.mkv") {
			t.Fatalf("expected unresolved recovery lockout with artifact, got %v", err)
		}
		if !app.directRecoveryUnresolved || len(app.directRecoveryArtifacts) == 0 {
			t.Fatalf("expected directRecoveryUnresolved=true and artifacts, got unresolved=%v artifacts=%v", app.directRecoveryUnresolved, app.directRecoveryArtifacts)
		}
		assertFileContent(t, v, "intruder")
		assertFileContent(t, filepath.Join(root, "Show", "Season 01", "Pilot.mkv"), "video")
		assertFileContent(t, s, "sub")
		if _, renErr := app.RenameOrganized([]FileRow{{Original: "Ep1.mkv", NewName: "Other.mkv", FullPath: v, Included: true}}, "stop", "{series_title}/Season {season:02}", 1, "Show"); renErr == nil || !strings.Contains(renErr.Error(), "recovery is incomplete") {
			t.Fatalf("expected subsequent RenameOrganized blocked during unresolved recovery, got %v", renErr)
		}
	})

	t.Run("ordinary_rename_external_subtitles_remain_unrestricted", func(t *testing.T) {
		base := t.TempDir()
		videoDir := filepath.Join(base, "Videos")
		subsDir := filepath.Join(base, "ExternalSubs")
		v := filepath.Join(videoDir, "Ep1.mkv")
		s := filepath.Join(subsDir, "Ep1.en.srt")
		writeTestFile(t, v, "video")
		writeTestFile(t, s, "sub")

		app := NewApp("test")
		app.folder = videoDir
		res, err := app.Rename([]FileRow{{
			Original: "Ep1.mkv",
			NewName:  "Pilot.mkv",
			FullPath: v,
			Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
			},
		}}, "stop")
		if err != nil || len(res.Renamed) != 2 {
			t.Fatalf("expected ordinary external-subtitle Rename to succeed, got res=%+v err=%v", res, err)
		}
		assertFileContent(t, filepath.Join(videoDir, "Pilot.mkv"), "video")
		assertFileContent(t, filepath.Join(subsDir, "Pilot.en.srt"), "sub")
		if err := app.Undo(); err != nil {
			t.Fatal(err)
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
	})
}

func TestPR64DirectoryCleanupOwnershipAndWatcherReliability(t *testing.T) {
	watcherFolderOf := func(app *App) string {
		app.watcherMu.Lock()
		defer app.watcherMu.Unlock()
		if app.watcher == nil {
			return ""
		}
		return app.watcher.Folder()
	}

	makeOrganizedFixture := func(t *testing.T, watched bool) (string, string, string, string, *App, []FileRow) {
		t.Helper()
		root := t.TempDir()
		destDir := filepath.Join(root, "Show", "Season 01")
		v := filepath.Join(root, "Ep1.mkv")
		s := filepath.Join(root, "Ep1.en.srt")
		writeTestFile(t, v, "video")
		writeTestFile(t, s, "sub")

		app := NewApp("test")
		app.folder = root
		if watched {
			app.watcher = folderwatch.New(50*time.Millisecond, nil)
			t.Cleanup(func() { app.stopFolderWatcher() })
			if err := app.startFolderWatcher(root); err != nil {
				t.Fatal(err)
			}
		}
		rows := []FileRow{{
			Original: "Ep1.mkv",
			NewName:  "Pilot.mkv",
			FullPath: v,
			Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
			},
		}}
		return root, destDir, v, s, app, rows
	}

	t.Run("partial_mkdir_failure_clean_and_failed_cleanup", func(t *testing.T) {
		root, _, v, s, app, rows := makeOrganizedFixture(t, false)
		fs := defaultDirectRenameFS()
		mkdirCalls := 0
		fs.mkdir = func(path string, perm os.FileMode) error {
			mkdirCalls++
			if mkdirCalls == 2 {
				return errors.New("injected mkdir failure")
			}
			return os.Mkdir(path, perm)
		}
		_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil || !strings.Contains(err.Error(), "injected mkdir failure") || strings.Contains(err.Error(), "directory cleanup warnings") {
			t.Fatalf("unexpected clean partial mkdir error: %v", err)
		}
		assertMissing(t, filepath.Join(root, "Show"))
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")

		rootFail, destDirFail, vFail, sFail, appFail, rowsFail := makeOrganizedFixture(t, false)
		fsFail := defaultDirectRenameFS()
		mkdirCallsFail := 0
		fsFail.mkdir = func(path string, perm os.FileMode) error {
			mkdirCallsFail++
			if mkdirCallsFail == 2 {
				return errors.New("injected mkdir failure")
			}
			return os.Mkdir(path, perm)
		}
		fsFail.remove = func(path string) error {
			if sameCleanPath(path, filepath.Join(rootFail, "Show")) {
				return os.ErrPermission
			}
			return os.Remove(path)
		}
		_, errFail := appFail.renameFilesWithFS(rowsFail, "stop", "{series_title}/Season {season:02}", 1, "Show", fsFail)
		if errFail == nil ||
			!strings.Contains(errFail.Error(), "injected mkdir failure") ||
			!strings.Contains(errFail.Error(), "directory cleanup warnings:") ||
			!strings.Contains(errFail.Error(), "Show") {
			t.Fatalf("expected mkdir error with cleanup warning, got %v", errFail)
		}
		if appFail.directRecoveryUnresolved {
			t.Fatal("empty directory cleanup failure must not set directRecoveryUnresolved")
		}
		if info, statErr := os.Lstat(filepath.Join(rootFail, "Show")); statErr != nil || !info.IsDir() {
			t.Fatalf("expected Show retained after remove failure, info=%v err=%v", info, statErr)
		}
		assertMissing(t, destDirFail)
		assertFileContent(t, vFail, "video")
		assertFileContent(t, sFail, "sub")
	})

	t.Run("mkdir_identity_capture_failure_preserves_directory", func(t *testing.T) {
		root, _, v, s, app, rows := makeOrganizedFixture(t, false)
		showDir := filepath.Join(root, "Show")
		fs := defaultDirectRenameFS()
		createdShow := false
		failedCapture := false
		fs.mkdir = func(path string, perm os.FileMode) error {
			if err := os.Mkdir(path, perm); err != nil {
				return err
			}
			if sameCleanPath(path, showDir) {
				createdShow = true
			}
			return nil
		}
		fs.lstat = func(path string) (os.FileInfo, error) {
			if createdShow && !failedCapture && sameCleanPath(path, showDir) {
				failedCapture = true
				return nil, errors.New("injected identity capture failure")
			}
			return os.Lstat(path)
		}

		_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil ||
			!strings.Contains(err.Error(), "capture created directory identity") ||
			!strings.Contains(err.Error(), "directory cleanup warnings:") ||
			!strings.Contains(err.Error(), "without recorded ownership") {
			t.Fatalf("expected fail-closed identity capture error and warning, got %v", err)
		}
		if info, statErr := os.Lstat(showDir); statErr != nil || !info.IsDir() {
			t.Fatalf("expected directory preserved when identity capture fails, info=%v err=%v", info, statErr)
		}
		if app.directRecoveryUnresolved {
			t.Fatal("directory identity capture failure must not set directRecoveryUnresolved")
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
	})

	t.Run("staging_and_finalization_rollback_cleanup_warnings", func(t *testing.T) {
		for _, phase := range []string{"staging", "finalize"} {
			t.Run(phase, func(t *testing.T) {
				_, destDir, v, s, app, rows := makeOrganizedFixture(t, false)
				fs := defaultDirectRenameFS()
				origRename := fs.rename
				fs.rename = func(oldPath, newPath string) error {
					if phase == "staging" && sameCleanPath(oldPath, s) {
						return errors.New("injected staging failure")
					}
					if phase == "finalize" && sameCleanPath(newPath, filepath.Join(destDir, "Pilot.en.srt")) {
						return errors.New("injected finalize failure")
					}
					return origRename(oldPath, newPath)
				}
				fs.remove = func(path string) error {
					if sameCleanPath(path, destDir) {
						return os.ErrPermission
					}
					return os.Remove(path)
				}
				_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
				wantCause := "injected staging failure"
				if phase == "finalize" {
					wantCause = "injected finalize failure"
				}
				if err == nil ||
					!strings.Contains(err.Error(), wantCause) ||
					!strings.Contains(err.Error(), "directory cleanup warnings:") ||
					!strings.Contains(err.Error(), "Season 01") {
					t.Fatalf("phase=%s expected cause + cleanup warning, got %v", phase, err)
				}
				if app.directRecoveryUnresolved {
					t.Fatalf("phase=%s empty-dir cleanup failure must not lock recovery", phase)
				}
				assertFileContent(t, v, "video")
				assertFileContent(t, s, "sub")
			})
		}
	})

	t.Run("watcher_rollback_cleanup_warnings_preserve_pr62_contract", func(t *testing.T) {
		t.Run("watcher_restored", func(t *testing.T) {
			root, destDir, v, s, app, rows := makeOrganizedFixture(t, true)
			fs := defaultDirectRenameFS()
			fs.startWatcher = func(dir string) error {
				if sameCleanPath(dir, destDir) {
					return errors.New("simulated dest watcher failure")
				}
				return app.startFolderWatcher(dir)
			}
			fs.remove = func(path string) error {
				if sameCleanPath(path, destDir) {
					return os.ErrPermission
				}
				return os.Remove(path)
			}
			_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
			if err == nil ||
				!strings.HasPrefix(err.Error(), "watch organized destination: simulated dest watcher failure") ||
				!strings.Contains(err.Error(), "directory cleanup warnings:") ||
				strings.Contains(err.Error(), "failed to restore original folder watcher") {
				t.Fatalf("unexpected error: %v", err)
			}
			if !sameCleanPath(watcherFolderOf(app), root) {
				t.Fatalf("expected original watcher kept active, got %q", watcherFolderOf(app))
			}
			if app.directRecoveryUnresolved {
				t.Fatal("clean watcher rollback with empty-dir warning must not lock recovery")
			}
			assertFileContent(t, v, "video")
			assertFileContent(t, s, "sub")
		})

		t.Run("watcher_restore_failed", func(t *testing.T) {
			_, destDir, v, s, app, rows := makeOrganizedFixture(t, true)
			fs := defaultDirectRenameFS()
			fs.startWatcher = func(dir string) error {
				if sameCleanPath(dir, destDir) {
					return errors.New("simulated dest watcher failure")
				}
				return errors.New("simulated original watcher failure")
			}
			fs.remove = func(path string) error {
				if sameCleanPath(path, destDir) {
					return os.ErrPermission
				}
				return os.Remove(path)
			}
			_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
			msg := ""
			if err != nil {
				msg = err.Error()
			}
			warnIdx := strings.Index(msg, "(directory cleanup warnings:")
			restoreIdx := strings.Index(msg, " (and failed to restore original folder watcher: simulated original watcher failure)")
			if err == nil ||
				!strings.HasPrefix(msg, "watch organized destination: simulated dest watcher failure") ||
				warnIdx < 0 ||
				restoreIdx < 0 ||
				warnIdx >= restoreIdx ||
				!strings.HasSuffix(msg, ")") {
				t.Fatalf("PR #62 trailing clause broken by cleanup warning: %q", msg)
			}
			if watcherFolderOf(app) != "" {
				t.Fatalf("expected stale watcher stopped, got %q", watcherFolderOf(app))
			}
			if app.directRecoveryUnresolved {
				t.Fatal("clean watcher rollback with empty-dir warning must not lock recovery")
			}
			assertFileContent(t, v, "video")
			assertFileContent(t, s, "sub")
		})
	})

	t.Run("watched_rename_organized_then_undo_releases_watcher_first", func(t *testing.T) {
		root, destDir, v, s, app, rows := makeOrganizedFixture(t, true)
		if _, err := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Show"); err != nil {
			t.Fatal(err)
		}
		if !sameCleanPath(watcherFolderOf(app), destDir) {
			t.Fatalf("expected watcher on %q after RenameOrganized, got %q", destDir, watcherFolderOf(app))
		}

		watcherDuringRemove := []string{}
		fs := defaultDirectRenameFS()
		fs.remove = func(path string) error {
			watcherDuringRemove = append(watcherDuringRemove, watcherFolderOf(app))
			return os.Remove(path)
		}
		if err := app.undoWithFS(fs); err != nil {
			t.Fatalf("watched Undo failed: %v", err)
		}
		if len(watcherDuringRemove) != 2 {
			t.Fatalf("expected 2 directory removals, got %d (%v)", len(watcherDuringRemove), watcherDuringRemove)
		}
		for _, wf := range watcherDuringRemove {
			if sameCleanPath(wf, destDir) || !sameCleanPath(wf, root) {
				t.Fatalf("expected watcher switched to %q before removing dirs, saw %q", root, wf)
			}
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
		assertMissing(t, filepath.Join(root, "Show"))
		if !sameCleanPath(app.folder, root) || !sameCleanPath(watcherFolderOf(app), root) {
			t.Fatalf("unexpected post-Undo state: folder=%q watcher=%q", app.folder, watcherFolderOf(app))
		}
		if app.undo != nil || app.undoCreatedDirectories != nil || app.undoCreatedDirectoryRecords != nil {
			t.Fatal("expected Undo metadata cleared after successful restoration")
		}
	})

	t.Run("watched_undo_restore_failure_stops_stale_watcher_before_cleanup", func(t *testing.T) {
		root, destDir, v, s, app, rows := makeOrganizedFixture(t, true)
		if _, err := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Show"); err != nil {
			t.Fatal(err)
		}
		if !sameCleanPath(watcherFolderOf(app), destDir) {
			t.Fatalf("expected watcher on %q, got %q", destDir, watcherFolderOf(app))
		}

		watcherDuringRemove := []string{}
		fs := defaultDirectRenameFS()
		fs.startWatcher = func(dir string) error {
			return errors.New("unavailable")
		}
		fs.remove = func(path string) error {
			watcherDuringRemove = append(watcherDuringRemove, watcherFolderOf(app))
			return os.Remove(path)
		}
		err := app.undoWithFS(fs)
		if err == nil || !strings.HasPrefix(err.Error(), "all files were restored, but failed to restore original folder watcher: unavailable") {
			t.Fatalf("expected PR #61 watcher restart error, got %v", err)
		}
		if len(watcherDuringRemove) != 2 {
			t.Fatalf("expected 2 directory removals, got %d", len(watcherDuringRemove))
		}
		for _, wf := range watcherDuringRemove {
			if wf != "" {
				t.Fatalf("expected stale watcher stopped before removing dirs, saw %q", wf)
			}
		}
		if watcherFolderOf(app) != "" {
			t.Fatalf("expected watcher stopped, got %q", watcherFolderOf(app))
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
		assertMissing(t, filepath.Join(root, "Show"))
		if !sameCleanPath(app.folder, root) || app.undo != nil || app.undoCreatedDirectories != nil || app.undoCreatedDirectoryRecords != nil {
			t.Fatal("expected restored folder and cleared Undo metadata")
		}
	})

	t.Run("undo_does_not_close_unrelated_watcher_on_failure", func(t *testing.T) {
		_, _, v, s, app, rows := makeOrganizedFixture(t, true)
		if _, err := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Show"); err != nil {
			t.Fatal(err)
		}
		otherRoot := t.TempDir()
		if err := app.startFolderWatcher(otherRoot); err != nil {
			t.Fatal(err)
		}
		fs := defaultDirectRenameFS()
		fs.startWatcher = func(dir string) error {
			return errors.New("unavailable")
		}
		err := app.undoWithFS(fs)
		if err == nil || !strings.HasPrefix(err.Error(), "all files were restored, but failed to restore original folder watcher: unavailable") {
			t.Fatalf("expected PR #61 watcher restart error, got %v", err)
		}
		if !sameCleanPath(watcherFolderOf(app), otherRoot) {
			t.Fatalf("unrelated watcher must remain active on %q, got %q", otherRoot, watcherFolderOf(app))
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
	})

	t.Run("undo_leftover_empty_dir_returns_nil_and_clears_undo", func(t *testing.T) {
		root, destDir, v, s, app, rows := makeOrganizedFixture(t, false)
		if _, err := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Show"); err != nil {
			t.Fatal(err)
		}
		fs := defaultDirectRenameFS()
		fs.remove = func(path string) error {
			if sameCleanPath(path, destDir) {
				return os.ErrPermission
			}
			return os.Remove(path)
		}
		if err := app.undoWithFS(fs); err != nil {
			t.Fatalf("expected nil on completed Undo despite leftover empty dir, got %v", err)
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
		if info, statErr := os.Lstat(destDir); statErr != nil || !info.IsDir() {
			t.Fatalf("expected empty dir retained after permission failure, info=%v err=%v", info, statErr)
		}
		if !sameCleanPath(app.folder, root) || app.undo != nil || app.undoCreatedDirectories != nil || app.undoCreatedDirectoryRecords != nil {
			t.Fatal("expected completed Undo metadata cleared")
		}
		if app.directRecoveryUnresolved {
			t.Fatal("leftover empty dir on Undo must not lock recovery")
		}
	})

	t.Run("unowned_replacements_preserved", func(t *testing.T) {
		t.Run("regular_file", func(t *testing.T) {
			root := t.TempDir()
			destDir := filepath.Join(root, "Show", "Season 01")
			records, err := ensureDestinationDirectoryWithFS(root, destDir, defaultDirectRenameFS())
			if err != nil {
				t.Fatal(err)
			}
			if err := os.Remove(destDir); err != nil {
				t.Fatal(err)
			}
			writeTestFile(t, destDir, "user-file")
			warnings := cleanupCreatedDirectories(root, records, defaultDirectRenameFS(), true)
			if len(warnings) == 0 {
				t.Fatal("expected warning when skipping regular file replacement")
			}
			assertFileContent(t, destDir, "user-file")
		})

		t.Run("symlink", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			destDir := filepath.Join(root, "Show", "Season 01")
			records, err := ensureDestinationDirectoryWithFS(root, destDir, defaultDirectRenameFS())
			if err != nil {
				t.Fatal(err)
			}
			movedAside := filepath.Join(root, "MovedOldLeaf")
			if err := os.Rename(destDir, movedAside); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, destDir); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			warnings := cleanupCreatedDirectories(root, records, defaultDirectRenameFS(), true)
			if len(warnings) == 0 {
				t.Fatal("expected warning when skipping symlink replacement")
			}
			if info, lerr := os.Lstat(destDir); lerr != nil || info.Mode()&os.ModeSymlink == 0 {
				t.Fatalf("symlink replacement was altered: info=%v err=%v", info, lerr)
			}
			if info, serr := os.Stat(outside); serr != nil || !info.IsDir() {
				t.Fatalf("outside target was altered: info=%v err=%v", info, serr)
			}
		})

		t.Run("windows_junction", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			destDir := filepath.Join(root, "Show", "Season 01")
			records, err := ensureDestinationDirectoryWithFS(root, destDir, defaultDirectRenameFS())
			if err != nil {
				t.Fatal(err)
			}
			movedAside := filepath.Join(root, "MovedOldLeaf")
			if err := os.Rename(destDir, movedAside); err != nil {
				t.Fatal(err)
			}
			createTestJunction(t, destDir, outside)
			warnings := cleanupCreatedDirectories(root, records, defaultDirectRenameFS(), true)
			if len(warnings) == 0 {
				t.Fatal("expected warning when skipping junction replacement")
			}
			if _, lerr := os.Lstat(destDir); lerr != nil {
				t.Fatalf("junction replacement was deleted: %v", lerr)
			}
			if _, serr := os.Stat(outside); serr != nil {
				t.Fatalf("junction target was altered: %v", serr)
			}
		})

		t.Run("parent_symlink_traversal", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			outsideSeason := filepath.Join(outside, "Season 01")
			if err := os.MkdirAll(outsideSeason, 0755); err != nil {
				t.Fatal(err)
			}
			showDir := filepath.Join(root, "Show")
			destDir := filepath.Join(showDir, "Season 01")
			records, err := ensureDestinationDirectoryWithFS(root, destDir, defaultDirectRenameFS())
			if err != nil {
				t.Fatal(err)
			}
			movedAside := filepath.Join(root, "MovedOldShow")
			if err := os.Rename(showDir, movedAside); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(outside, showDir); err != nil {
				t.Skipf("symlink unavailable: %v", err)
			}
			warnings := cleanupCreatedDirectories(root, records, defaultDirectRenameFS(), true)
			if len(warnings) == 0 {
				t.Fatal("expected warning when blocking parent symlink traversal")
			}
			if info, serr := os.Stat(outsideSeason); serr != nil || !info.IsDir() {
				t.Fatalf("outside child directory was deleted through parent symlink: info=%v err=%v", info, serr)
			}
			if info, lerr := os.Lstat(showDir); lerr != nil || info.Mode()&os.ModeSymlink == 0 {
				t.Fatalf("parent symlink was altered: info=%v err=%v", info, lerr)
			}
		})

		t.Run("parent_windows_junction_traversal", func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			outsideSeason := filepath.Join(outside, "Season 01")
			if err := os.MkdirAll(outsideSeason, 0755); err != nil {
				t.Fatal(err)
			}
			showDir := filepath.Join(root, "Show")
			destDir := filepath.Join(showDir, "Season 01")
			records, err := ensureDestinationDirectoryWithFS(root, destDir, defaultDirectRenameFS())
			if err != nil {
				t.Fatal(err)
			}
			movedAside := filepath.Join(root, "MovedOldShow")
			if err := os.Rename(showDir, movedAside); err != nil {
				t.Fatal(err)
			}
			createTestJunction(t, showDir, outside)
			warnings := cleanupCreatedDirectories(root, records, defaultDirectRenameFS(), true)
			if len(warnings) == 0 {
				t.Fatal("expected warning when blocking parent junction traversal")
			}
			if info, serr := os.Stat(outsideSeason); serr != nil || !info.IsDir() {
				t.Fatalf("outside child directory was deleted through parent junction: info=%v err=%v", info, serr)
			}
			if _, lerr := os.Lstat(showDir); lerr != nil {
				t.Fatalf("parent junction was deleted: %v", lerr)
			}
		})

		t.Run("different_identity_directory", func(t *testing.T) {
			root := t.TempDir()
			destDir := filepath.Join(root, "Show", "Season 01")
			records, err := ensureDestinationDirectoryWithFS(root, destDir, defaultDirectRenameFS())
			if err != nil {
				t.Fatal(err)
			}
			// Move the original directory aside so the OS cannot reuse its inode/file index.
			movedAside := filepath.Join(root, "MovedOriginalLeaf")
			if err := os.Rename(destDir, movedAside); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(destDir, 0755); err != nil {
				t.Fatal(err)
			}
			warnings := cleanupCreatedDirectories(root, records, defaultDirectRenameFS(), true)
			if len(warnings) == 0 {
				t.Fatal("expected warning when skipping replaced directory")
			}
			if info, statErr := os.Lstat(destDir); statErr != nil || !info.IsDir() {
				t.Fatalf("replacement directory was deleted: info=%v err=%v", info, statErr)
			}
			if info, statErr := os.Lstat(movedAside); statErr != nil || !info.IsDir() {
				t.Fatalf("moved original directory missing: info=%v err=%v", info, statErr)
			}
		})

		t.Run("missing_ownership_record_in_production", func(t *testing.T) {
			root := t.TempDir()
			dir := filepath.Join(root, "Show")
			if err := os.Mkdir(dir, 0755); err != nil {
				t.Fatal(err)
			}
			warnings := cleanupCreatedDirectories(root, []createdDirectoryRecord{{path: dir, info: nil}}, defaultDirectRenameFS(), true)
			if len(warnings) == 0 || !strings.Contains(strings.Join(warnings, "; "), "without recorded ownership") {
				t.Fatalf("expected missing-ownership warning, got %v", warnings)
			}
			if info, statErr := os.Lstat(dir); statErr != nil || !info.IsDir() {
				t.Fatalf("directory without ownership record was deleted: info=%v err=%v", info, statErr)
			}
		})
	})

	t.Run("non_empty_and_missing_directories_handled_silently", func(t *testing.T) {
		root, destDir, v, s, app, rows := makeOrganizedFixture(t, false)
		fs := defaultDirectRenameFS()
		origRename := fs.rename
		fs.rename = func(oldPath, newPath string) error {
			if sameCleanPath(oldPath, s) {
				writeTestFile(t, filepath.Join(destDir, "keep.txt"), "keep")
				return errors.New("injected staging failure")
			}
			return origRename(oldPath, newPath)
		}
		_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil || !strings.Contains(err.Error(), "injected staging failure") || strings.Contains(err.Error(), "directory cleanup warnings") {
			t.Fatalf("expected clean silent preservation of non-empty dir, got %v", err)
		}
		assertFileContent(t, filepath.Join(destDir, "keep.txt"), "keep")
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")

		if err := os.RemoveAll(filepath.Join(root, "Show")); err != nil {
			t.Fatal(err)
		}
		records, recErr := ensureDestinationDirectoryWithFS(root, destDir, defaultDirectRenameFS())
		if recErr != nil {
			t.Fatal(recErr)
		}
		if len(records) != 2 {
			t.Fatalf("expected 2 newly created directory records, got %d", len(records))
		}
		if err := os.RemoveAll(filepath.Join(root, "Show")); err != nil {
			t.Fatal(err)
		}
		if warnings := cleanupCreatedDirectories(root, records, defaultDirectRenameFS(), true); len(warnings) != 0 {
			t.Fatalf("expected zero warnings for already-missing directories, got %v", warnings)
		}
	})

	t.Run("incomplete_file_recovery_not_polluted_by_non_empty_artifact_dir", func(t *testing.T) {
		_, destDir, v, s, app, rows := makeOrganizedFixture(t, true)
		fs := defaultDirectRenameFS()
		fs.startWatcher = func(dir string) error {
			if sameCleanPath(dir, destDir) {
				writeTestFile(t, v, "intruder")
				return errors.New("simulated dest watcher failure")
			}
			return app.startFolderWatcher(dir)
		}
		_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil ||
			!strings.Contains(err.Error(), "recovery is incomplete") ||
			!strings.Contains(err.Error(), "Pilot.mkv") ||
			strings.Contains(err.Error(), "directory cleanup warnings") {
			t.Fatalf("unexpected incomplete recovery error: %v", err)
		}
		if !app.directRecoveryUnresolved {
			t.Fatal("expected directRecoveryUnresolved=true for incomplete file rollback")
		}
		assertFileContent(t, v, "intruder")
		assertFileContent(t, filepath.Join(destDir, "Pilot.mkv"), "video")
		assertFileContent(t, s, "sub")
	})
}

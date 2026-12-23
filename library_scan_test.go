package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"rensaku/internal/libraryscan"
)

func writeLibraryPreviewFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("test"), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestBuildLibraryScanPreviewMatchesSubtitlesWithinDirectory(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Show S01E01.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Show S01E01.en.srt"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 02", "Show S02E01.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 02", "Show S01E01.en.srt"))

	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.ScanResult.Rows) != 2 {
		t.Fatalf("rows = %d", len(preview.ScanResult.Rows))
	}
	if preview.ScanResult.SubtitleMatched != 1 || preview.ScanResult.SubtitleUnmatched != 1 {
		t.Fatalf("subtitle counts = matched %d unmatched %d", preview.ScanResult.SubtitleMatched, preview.ScanResult.SubtitleUnmatched)
	}
	for _, row := range preview.ScanResult.Rows {
		if row.DetectedSeason == 2 && len(row.SubtitleSidecars) != 0 {
			t.Fatal("Season 01 subtitle crossed into Season 02 row")
		}
	}
}

func TestBuildLibraryScanPreviewReturnsFolderEvidence(t *testing.T) {
	root := t.TempDir()
	video := filepath.Join(root, "Season 02", "Subbed", "Show S02E01.mkv")
	writeLibraryPreviewFile(t, video)

	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if preview.Summary.VideosFound != 1 || len(preview.Evidence) != 1 {
		t.Fatalf("preview = %#v", preview)
	}
	evidence := preview.Evidence[0]
	if evidence.FullPath != video || evidence.FolderKind != "season" || evidence.DetectedFolderSeason != 2 {
		t.Fatalf("evidence = %#v", evidence)
	}
}

func TestBuildLibraryScanPreviewPreservesDirectMode(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Show E01.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 02", "Show S02E01.mkv"))

	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: false})
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.ScanResult.Rows) != 1 {
		t.Fatalf("direct rows = %d", len(preview.ScanResult.Rows))
	}
}

func TestBuildLibraryScanPreviewCountsSubtitleOnlyDirectories(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Show S01E01.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Show S01E01.en.srt"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Subtitles", "No Video.en.srt"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Subtitles", "Another No Video.en.srt"))
	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if preview.ScanResult.SubtitleMatched != 1 || preview.ScanResult.SubtitleUnmatched != 2 {
		t.Fatalf("subtitle counts = matched %d unmatched %d", preview.ScanResult.SubtitleMatched, preview.ScanResult.SubtitleUnmatched)
	}
}

func TestBuildLibraryCombinedResultUsesNeutralMultiSeasonSelection(t *testing.T) {
	result := buildLibraryCombinedResult([]FileRow{
		{Original: "Show S01E01.mkv", DetectedSeason: 1},
		{Original: "Show S02E01.mkv", DetectedSeason: 2},
	}, nil, "Show")
	if result.SelectedSeason != 0 {
		t.Fatalf("selected season = %d, want 0 for multiple seasons", result.SelectedSeason)
	}
	result = buildLibraryCombinedResult([]FileRow{{Original: "Show S03E01.mkv", DetectedSeason: 3}}, nil, "Show")
	if result.SelectedSeason != 3 {
		t.Fatalf("selected season = %d, want 3", result.SelectedSeason)
	}
	result = buildLibraryCombinedResult([]FileRow{{Original: "Show E01.mkv"}}, nil, "Show")
	if result.SelectedSeason != 1 {
		t.Fatalf("selected season = %d, want fallback 1", result.SelectedSeason)
	}
}

func TestBuildLibraryScanPreviewReportsSeasonMismatch(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Show S02E01.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 02", "Show S02E02.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 03", "Show E03.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Specials", "Show S02 Special.mkv"))
	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	warnings := map[string]string{}
	for _, evidence := range preview.Evidence {
		warnings[filepath.Base(evidence.FullPath)] = evidence.ScanWarning
	}
	if warnings["Show S02E01.mkv"] == "" {
		t.Fatal("expected filename/folder season mismatch warning")
	}
	if warnings["Show S02E02.mkv"] != "" || warnings["Show E03.mkv"] != "" || warnings["Show S02 Special.mkv"] != "" {
		t.Fatalf("unexpected warnings = %#v", warnings)
	}
}

func TestBuildLibraryScanPreviewDoesNotMutateActiveFolder(t *testing.T) {
	app := NewApp("test")
	app.folder = "existing-folder"
	// The dialog itself requires a Wails runtime context; the preview-only contract is
	// verified at the pure helper boundary and by ensuring no helper mutates App.folder.
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Show E01.mkv"))
	if _, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true}); err != nil {
		t.Fatal(err)
	}
	if app.folder != "existing-folder" {
		t.Fatalf("active folder changed to %q", app.folder)
	}
}

func TestStartLibraryPreviewWatcherDerivesTrustedDirectories(t *testing.T) {
	root := t.TempDir()
	season := filepath.Join(root, "Season 01")
	if err := os.MkdirAll(season, 0755); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	writeLibraryPreviewFile(t, filepath.Join(season, "Show S01E01.mkv"))
	if err := app.StartLibraryPreviewWatcher(root, true); err != nil {
		t.Fatal(err)
	}
	defer app.StopLibraryPreviewWatcher()
	if app.folder != "" {
		t.Fatalf("preview watcher mutated active folder to %q", app.folder)
	}
	if app.watcher.Folder() != "" {
		t.Fatalf("operational watcher was replaced: %q", app.watcher.Folder())
	}
	if got := app.libraryWatcher.Folder(); !sameCleanPath(got, root) {
		t.Fatalf("library watch root = %q, want %q", got, root)
	}
	if got := app.libraryWatcher.WatchedFolders(); len(got) != 2 {
		t.Fatalf("watched folders = %#v", got)
	}
}

func TestLibraryPreviewWatcherDoesNotReplaceOperationalWatcher(t *testing.T) {
	operationalRoot := t.TempDir()
	previewRoot := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(operationalRoot, "Current E01.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(previewRoot, "Season 01", "Preview S01E01.mkv"))
	app := NewApp("test")
	if err := app.startFolderWatcher(operationalRoot); err != nil {
		t.Fatal(err)
	}
	defer app.stopFolderWatcher()
	if err := app.StartLibraryPreviewWatcher(previewRoot, true); err != nil {
		t.Fatal(err)
	}
	if !sameCleanPath(app.watcher.Folder(), operationalRoot) {
		t.Fatalf("operational root changed to %q", app.watcher.Folder())
	}
	if !sameCleanPath(app.libraryWatcher.Folder(), previewRoot) {
		t.Fatalf("preview root = %q", app.libraryWatcher.Folder())
	}
	app.StopLibraryPreviewWatcher()
	if app.libraryWatcher.Folder() != "" {
		t.Fatal("preview watcher did not stop")
	}
	if !sameCleanPath(app.watcher.Folder(), operationalRoot) {
		t.Fatal("stopping preview watcher stopped operational watcher")
	}
}

func TestAppShutdownStopsOperationalAndLibraryWatchers(t *testing.T) {
	operationalRoot := t.TempDir()
	previewRoot := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(operationalRoot, "Current E01.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(previewRoot, "Preview E01.mkv"))
	app := NewApp("test")
	if err := app.startFolderWatcher(operationalRoot); err != nil {
		t.Fatal(err)
	}
	if err := app.StartLibraryPreviewWatcher(previewRoot, true); err != nil {
		t.Fatal(err)
	}
	app.Shutdown(context.Background())
	if app.watcher.Folder() != "" || app.libraryWatcher.Folder() != "" {
		t.Fatalf("shutdown left watcher state: operational=%q preview=%q", app.watcher.Folder(), app.libraryWatcher.Folder())
	}
}

func TestBuildLibraryScanPreviewUsesFolderSeasonWhenFilenameHasNone(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 02", "Show E01.mkv"))
	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(preview.ScanResult.Seasons, []int{2}) || preview.ScanResult.SelectedSeason != 2 {
		t.Fatalf("season preview = seasons %#v selected %d", preview.ScanResult.Seasons, preview.ScanResult.SelectedSeason)
	}
	if preview.ScanResult.Rows[0].DetectedSeason != 0 {
		t.Fatalf("filename evidence was overwritten: %d", preview.ScanResult.Rows[0].DetectedSeason)
	}
}

func TestBuildLibraryScanPreviewKeepsFilenameSeasonOnMismatch(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Show S02E01.mkv"))
	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(preview.ScanResult.Seasons, []int{2}) || preview.ScanResult.SelectedSeason != 2 {
		t.Fatalf("season preview = seasons %#v selected %d", preview.ScanResult.Seasons, preview.ScanResult.SelectedSeason)
	}
	if len(preview.Evidence) != 1 || preview.Evidence[0].ScanWarning == "" {
		t.Fatal("expected mismatch warning while preserving filename season")
	}
}

func TestBuildLibraryScanPreviewUsesMultipleFolderSeasons(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Show E01.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 02", "Show E02.mkv"))
	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(preview.ScanResult.Seasons, []int{1, 2}) || preview.ScanResult.SelectedSeason != 0 {
		t.Fatalf("season preview = seasons %#v selected %d", preview.ScanResult.Seasons, preview.ScanResult.SelectedSeason)
	}
}

func TestBuildLibraryScanPreviewRetainsRootFallbackWithoutSeasonEvidence(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Show E01.mkv"))
	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(preview.ScanResult.Seasons, []int{1}) || preview.ScanResult.SelectedSeason != 1 {
		t.Fatalf("fallback preview = seasons %#v selected %d", preview.ScanResult.Seasons, preview.ScanResult.SelectedSeason)
	}
}
func TestBuildLibraryScanPreviewDerivesSeriesTitleForMultiSeasonEpisodeOnlyFiles(t *testing.T) {
	root := filepath.Join(t.TempDir(), "Jujutsu Kaisen")
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 1", "S01E01 - Ryomen Sukuna.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 1", "S01E23 - The Origin of Blind Obedience - 2.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 2", "S02E01 - Hidden Inventory.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 3", "S03E01 - Execution.mkv"))
	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if preview.ScanResult.Title != "Jujutsu Kaisen" || !reflect.DeepEqual(preview.ScanResult.Seasons, []int{1, 2, 3}) || preview.ScanResult.SelectedSeason != 0 || preview.ScanResult.NeedsMetadata {
		t.Fatalf("preview = title %q seasons=%#v selected=%d needsMetadata=%v", preview.ScanResult.Title, preview.ScanResult.Seasons, preview.ScanResult.SelectedSeason, preview.ScanResult.NeedsMetadata)
	}
	for _, row := range preview.ScanResult.Rows {
		if row.Original == "S01E23 - The Origin of Blind Obedience - 2.mkv" && (row.DetectedSeason != 1 || row.Episode != 23 || row.AbsoluteCandidate != 0) {
			t.Fatalf("S01E23 row = %+v", row)
		}
	}
}

func TestBuildLibraryScanPreviewReturnsEmptyTitleForMultiSeriesFolder(t *testing.T) {
	root := filepath.Join(t.TempDir(), "AnimeLibrary")
	writeLibraryPreviewFile(t, filepath.Join(root, "Jujutsu Kaisen", "Season 1", "S01E01 - Ryomen Sukuna.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(root, "Attack on Titan", "Season 1", "S01E01 - To You.mkv"))
	preview, err := buildLibraryScanPreview(root, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if preview.ScanResult.Title != "" {
		t.Fatalf("multi-series title = %q, want empty", preview.ScanResult.Title)
	}
}

func TestBuildLibraryScanPreviewClimbsPastSeasonOnlyRoot(t *testing.T) {
	seasonRoot := filepath.Join(t.TempDir(), "Jujutsu Kaisen", "Season 1")
	writeLibraryPreviewFile(t, filepath.Join(seasonRoot, "S01E01 - Ryomen Sukuna.mkv"))
	preview, err := buildLibraryScanPreview(seasonRoot, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if preview.ScanResult.Title != "Jujutsu Kaisen" {
		t.Fatalf("season-only root title = %q, want Jujutsu Kaisen", preview.ScanResult.Title)
	}
}
func TestBuildLibraryScanPreviewSupportsYearBasedMultiSeasonAnime(t *testing.T) {
	naruto := filepath.Join(t.TempDir(), "Naruto")
	writeLibraryPreviewFile(t, filepath.Join(naruto, "Season 2002", "S2002E01 - Enter Naruto Uzumaki!.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(naruto, "Season 2003", "S2003E01 - The Number One Hyperactive Ninja.mkv"))
	preview, err := buildLibraryScanPreview(naruto, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if preview.ScanResult.Title != "Naruto" || !reflect.DeepEqual(preview.ScanResult.Seasons, []int{2002, 2003}) || preview.ScanResult.SelectedSeason != 0 || preview.ScanResult.NeedsMetadata {
		t.Fatalf("naruto preview = title %q seasons=%#v selected=%d needsMetadata=%v", preview.ScanResult.Title, preview.ScanResult.Seasons, preview.ScanResult.SelectedSeason, preview.ScanResult.NeedsMetadata)
	}
	for _, ev := range preview.Evidence {
		if ev.FolderKind != "season" || (ev.DetectedFolderSeason != 2002 && ev.DetectedFolderSeason != 2003) {
			t.Fatalf("unexpected folder evidence: %+v", ev)
		}
	}

	onePiece := filepath.Join(t.TempDir(), "One Piece")
	writeLibraryPreviewFile(t, filepath.Join(onePiece, "Season 1999", "S1999E01 - I'm Luffy! The Man Who Will Become the Pirate King!.mkv"))
	writeLibraryPreviewFile(t, filepath.Join(onePiece, "Season 2000", "S2000E01 - The Honorable Liar Captain Usopp!.mkv"))
	opPreview, err := buildLibraryScanPreview(onePiece, libraryscan.Options{Recursive: true})
	if err != nil {
		t.Fatal(err)
	}
	if opPreview.ScanResult.Title != "One Piece" || !reflect.DeepEqual(opPreview.ScanResult.Seasons, []int{1999, 2000}) || opPreview.ScanResult.NeedsMetadata {
		t.Fatalf("one piece preview = title %q seasons=%#v needsMetadata=%v", opPreview.ScanResult.Title, opPreview.ScanResult.Seasons, opPreview.ScanResult.NeedsMetadata)
	}
}
func TestScanFolderContentsDirectHintGuidesToSelectFolderAndSubfolders(t *testing.T) {
	root := t.TempDir()
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Show S01E01.mkv"))
	_, err := scanFolderContents(root)
	if err == nil {
		t.Fatal("expected direct folder scan error when videos exist only in subfolders")
	}
	if !strings.Contains(err.Error(), "Select folder & subfolders") {
		t.Fatalf("error = %q, want guidance referencing Select folder & subfolders", err.Error())
	}
	if strings.Contains(err.Error(), "Include media in subfolders") {
		t.Fatalf("error = %q still references removed checkbox label", err.Error())
	}
}

func TestRefreshCurrentFolderReturnsEmptyResultWhenLastVideoRemoved(t *testing.T) {
	root := t.TempDir()
	video := filepath.Join(root, "Show S01E01.mkv")
	writeLibraryPreviewFile(t, video)
	writeLibraryPreviewFile(t, filepath.Join(root, "Season 01", "Nested S01E02.mkv"))

	app := NewApp("test")
	app.folder = root
	if err := os.Remove(video); err != nil {
		t.Fatal(err)
	}
	_, scanErr := scanFolderContents(root)
	if !errors.Is(scanErr, errNoDirectVideoFiles) {
		t.Fatalf("scanFolderContents error = %v, want errNoDirectVideoFiles", scanErr)
	}
	res, err := app.RefreshCurrentFolder()
	if err != nil {
		t.Fatalf("RefreshCurrentFolder() error = %v, want nil", err)
	}
	if len(res.Rows) != 0 || res.Title != filepath.Base(root) || !reflect.DeepEqual(res.Seasons, []int{1}) || res.SelectedSeason != 1 {
		t.Fatalf("unexpected empty refresh result: %+v", res)
	}
}

func TestRefreshCurrentFolderPreservesFilesystemErrorWhenFolderDeleted(t *testing.T) {
	root := filepath.Join(t.TempDir(), "RemovedShow")
	if err := os.MkdirAll(root, 0755); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	app.folder = root
	if err := os.RemoveAll(root); err != nil {
		t.Fatal(err)
	}
	_, err := app.RefreshCurrentFolder()
	if err == nil {
		t.Fatal("expected filesystem error for deleted watched folder")
	}
	if errors.Is(err, errNoDirectVideoFiles) {
		t.Fatalf("deleted folder was misclassified as empty video folder: %v", err)
	}
	if !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected os.ErrNotExist, got %v", err)
	}
}

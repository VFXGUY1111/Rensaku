package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"rensaku/internal/folderwatch"
)

func TestMatchSubtitleRowsTrackSuffixAndLanguage(t *testing.T) {
	dir := t.TempDir()
	video := filepath.Join(dir, "Jujutsu Kaisen - S01E24 - Accomplices.mkv")
	sub := filepath.Join(dir, "Jujutsu Kaisen S01 E24 - Accomplices_Track05.ass")
	rows := []FileRow{{Original: filepath.Base(video), NewName: filepath.Base(video), FullPath: video, Included: true, Episode: 24}}
	updated, matched, unmatched := matchSubtitleRows(rows, []string{sub}, "en")
	if matched != 1 || unmatched != 0 || len(updated[0].SubtitleSidecars) != 1 {
		t.Fatalf("match failed: %#v %d %d", updated, matched, unmatched)
	}
	if got := updated[0].SubtitleSidecars[0].NewName; got != "Jujutsu Kaisen - S01E24 - Accomplices.en.ass" {
		t.Fatalf("new name=%q", got)
	}
}
func TestSubtitleDoesNotMatchAmbiguousVideos(t *testing.T) {
	rows := []FileRow{{Original: "Show S01E01.mkv", NewName: "Show S01E01.mkv"}, {Original: "Show S01 E01.mp4", NewName: "Show S01 E01.mp4"}}
	_, matched, unmatched := matchSubtitleRows(rows, []string{"Show S01E01_Track02.srt"}, "en")
	if matched != 0 || unmatched != 1 {
		t.Fatalf("matched=%d unmatched=%d", matched, unmatched)
	}
}

func TestMatchSubtitleRowsBySeasonEpisodeAndThreeLetterLanguage(t *testing.T) {
	dir := t.TempDir()
	video := filepath.Join(dir, "Jujutsu Kaisen S02 E01 - Hidden Inventory.mkv")
	subtitle := filepath.Join(dir, "Jujutsu Kaisen S02 E01.eng.ass")
	rows := []FileRow{{Original: filepath.Base(video), NewName: filepath.Base(video), FullPath: video, Included: true, Episode: 1}}
	updated, matched, unmatched := matchSubtitleRows(rows, []string{subtitle}, "und")
	if matched != 1 || unmatched != 0 {
		t.Fatalf("matched=%d unmatched=%d", matched, unmatched)
	}
	sidecar := updated[0].SubtitleSidecars[0]
	if sidecar.Language != "en" {
		t.Fatalf("language=%q", sidecar.Language)
	}
	if sidecar.NewName != "Jujutsu Kaisen S02 E01 - Hidden Inventory.en.ass" {
		t.Fatalf("new name=%q", sidecar.NewName)
	}
}
func TestSubtitleLanguageAliases(t *testing.T) {
	cases := map[string]string{"eng": "en", "jpn": "ja", "hin": "hi", "spa": "es", "fra": "fr", "ger": "de", "por": "pt", "ara": "ar", "zho": "zh", "kor": "ko"}
	for token, expected := range cases {
		if got := subtitleLanguage("Show S01E01."+token+".ass", "und"); got != expected {
			t.Fatalf("%s=%s, want %s", token, got, expected)
		}
	}
}

func TestSubtitleOnlyRowsCleanTrackAndPreserveEpisode(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "Jujutsu Kaisen S01 E24 - Accomplices_Track05.ass")
	result := subtitleOnlyRows([]string{path}, "en")
	if len(result.Rows) != 1 || !result.Rows[0].SubtitleOnly {
		t.Fatalf("unexpected rows: %#v", result.Rows)
	}
	if result.Rows[0].Episode != 24 {
		t.Fatalf("episode=%d", result.Rows[0].Episode)
	}
	if result.Rows[0].NewName != "Jujutsu Kaisen S01 E24 - Accomplices.en.ass" {
		t.Fatalf("name=%q", result.Rows[0].NewName)
	}
}
func TestSubtitleOnlyGenericTrackRemainsUnchanged(t *testing.T) {
	result := subtitleOnlyRows([]string{"Track05.ass"}, "en")
	if result.Rows[0].NewName != "Track05.ass" {
		t.Fatalf("name=%q", result.Rows[0].NewName)
	}
}

func TestSubtitleOnlyTrailingNumericTitlePart(t *testing.T) {
	result := subtitleOnlyRows([]string{"Jujutsu Kaisen S01 E23 - The Origin of Blind Obedience - 2.en.ass"}, "en")
	if got := result.Rows[0].NewName; got != "Jujutsu Kaisen S01 E23 - The Origin of Blind Obedience 2.en.ass" {
		t.Fatalf("name=%q", got)
	}
}
func TestSubtitleOnlyPreservesInternalTitleDashes(t *testing.T) {
	result := subtitleOnlyRows([]string{"Show S01 E01 - Part A - Final Battle.en.ass"}, "en")
	if got := result.Rows[0].NewName; got != "Show S01 E01 - Part A - Final Battle.en.ass" {
		t.Fatalf("name=%q", got)
	}
}

func TestMediaEpisodeKeySupportsOneXAndLongForm(t *testing.T) {
	for _, name := range []string{"Show 1x02.mkv", "Show Season 01 Episode 02.mkv", "Show S1 EP2.mkv"} {
		if got := mediaEpisodeKey(name); got != "show:s1:e2" {
			t.Fatalf("%s => %q", name, got)
		}
	}
}

func TestRenameProcessesSubtitleWhenVideoNameIsAlreadyCorrect(t *testing.T) {
	dir := t.TempDir()
	video := filepath.Join(dir, "Jujutsu Kaisen S02 E01 - Hidden Inventory.mkv")
	subtitle := filepath.Join(dir, "Jujutsu Kaisen S02 E01.eng.ass")
	if err := os.WriteFile(video, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(subtitle, []byte("subtitle"), 0600); err != nil {
		t.Fatal(err)
	}
	app := NewApp("test")
	app.folder = dir
	rows := []FileRow{{
		Original: filepath.Base(video), NewName: filepath.Base(video), FullPath: video, Included: true,
		SubtitleSidecars: []SubtitleSidecar{{
			Original: filepath.Base(subtitle), NewName: "Jujutsu Kaisen S02 E01 - Hidden Inventory.en.ass",
			FullPath: subtitle, Matched: true, Language: "en",
		}},
	}}
	result, err := app.Rename(rows, "stop")
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Renamed) != 1 || result.Renamed[0].Old != subtitle {
		t.Fatalf("renamed = %#v", result.Renamed)
	}
	if _, err := os.Stat(video); err != nil {
		t.Fatalf("unchanged video missing: %v", err)
	}
	target := filepath.Join(dir, "Jujutsu Kaisen S02 E01 - Hidden Inventory.en.ass")
	if data, err := os.ReadFile(target); err != nil || string(data) != "subtitle" {
		t.Fatalf("subtitle target = %q, %v", data, err)
	}
	if _, err := os.Stat(subtitle); !os.IsNotExist(err) {
		t.Fatalf("subtitle source still exists: %v", err)
	}
	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(subtitle); err != nil || string(data) != "subtitle" {
		t.Fatalf("subtitle was not restored: %q, %v", data, err)
	}
}
func TestLoadSubtitleFolderDistinguishesEmptyFolderFromFilesystemErrors(t *testing.T) {
	emptyDir := t.TempDir()
	// Put a video and a nested directory with subtitles (direct scan should treat emptyDir as having no supported subtitles).
	if err := os.WriteFile(filepath.Join(emptyDir, "Episode.mkv"), []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(emptyDir, "Nested"), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(emptyDir, "Nested", "Show.en.srt"), []byte("sub"), 0600); err != nil {
		t.Fatal(err)
	}

	_, emptyErr := loadSubtitleFolder(emptyDir, nil, "und")
	if emptyErr == nil || emptyErr.Error() != emptySubtitleFolderErrorMessage {
		t.Fatalf("empty folder error = %v, want %q", emptyErr, emptySubtitleFolderErrorMessage)
	}

	// Non-existent folder preserves OS error rather than returning empty-folder sentinel.
	missingDir := filepath.Join(t.TempDir(), "DoesNotExist")
	_, missingErr := loadSubtitleFolder(missingDir, nil, "und")
	if missingErr == nil || strings.Contains(missingErr.Error(), emptySubtitleFolderErrorMessage) {
		t.Fatalf("missing folder error = %v, should preserve OS error", missingErr)
	}

	// Regular file instead of directory preserves OS error.
	fileAsDir := filepath.Join(t.TempDir(), "not-a-dir.txt")
	if err := os.WriteFile(fileAsDir, []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	_, notDirErr := loadSubtitleFolder(fileAsDir, nil, "und")
	if notDirErr == nil || strings.Contains(notDirErr.Error(), emptySubtitleFolderErrorMessage) {
		t.Fatalf("file-as-dir error = %v, should preserve OS error", notDirErr)
	}

	// Valid subtitle-only folder loads cleanly.
	subDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(subDir, "Jujutsu Kaisen S01E01.en.srt"), []byte("sub"), 0600); err != nil {
		t.Fatal(err)
	}
	res, err := loadSubtitleFolder(subDir, nil, "und")
	if err != nil || len(res.Rows) != 1 || !res.Rows[0].SubtitleOnly {
		t.Fatalf("valid subtitle-only result = %+v, %v", res, err)
	}
}

func TestMatchSubtitleRowsPrefersExactStemOverPrefixOverlap(t *testing.T) {
	dir := t.TempDir()
	ep1 := filepath.Join(dir, "Show E1.mkv")
	ep10 := filepath.Join(dir, "Show E10.mkv")
	sub1 := filepath.Join(dir, "Show E1.en.srt")
	sub1Track := filepath.Join(dir, "Show E1_Track05.ass")
	sub10 := filepath.Join(dir, "Show E10.en.srt")
	rows := []FileRow{
		{Original: filepath.Base(ep1), NewName: filepath.Base(ep1), FullPath: ep1, Included: true, Episode: 1},
		{Original: filepath.Base(ep10), NewName: filepath.Base(ep10), FullPath: ep10, Included: true, Episode: 10},
	}
	updated, matched, unmatched := matchSubtitleRows(rows, []string{sub1, sub1Track, sub10}, "und")
	if matched != 3 || unmatched != 0 {
		t.Fatalf("matched=%d unmatched=%d, want 3/0", matched, unmatched)
	}
	if len(updated[0].SubtitleSidecars) != 2 || len(updated[1].SubtitleSidecars) != 1 {
		t.Fatalf("unexpected pairing: E1=%#v E10=%#v", updated[0].SubtitleSidecars, updated[1].SubtitleSidecars)
	}
	if updated[1].SubtitleSidecars[0].FullPath != sub10 {
		t.Fatalf("E10 subtitle = %q, want %q", updated[1].SubtitleSidecars[0].FullPath, sub10)
	}
}

func writeTestFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
}

func assertFileContent(t *testing.T, path, want string) {
	t.Helper()
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %q failed: %v", path, err)
	}
	if string(got) != want {
		t.Fatalf("content of %q = %q, want %q", path, string(got), want)
	}
}

func assertMissing(t *testing.T, path string) {
	t.Helper()
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("expected %q to be absent, err=%v", path, err)
	}
}

func TestRenamePropagatesVideoSuffixToSubtitlesAndUndo(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "Pilot.mkv"), "existing-video")
	writeTestFile(t, filepath.Join(dir, "Pilot.en.srt"), "existing-en")
	writeTestFile(t, filepath.Join(dir, "Pilot.en.forced.ass"), "existing-forced")

	videoSrc := filepath.Join(dir, "Ep1.mkv")
	subEnSrc := filepath.Join(dir, "Ep1.en.srt")
	subForcedSrc := filepath.Join(dir, "Ep1.en.forced.ass")
	writeTestFile(t, videoSrc, "new-video")
	writeTestFile(t, subEnSrc, "new-en")
	writeTestFile(t, subForcedSrc, "new-forced")

	app := NewApp("test")
	app.folder = dir
	res, err := app.Rename([]FileRow{{
		Original: "Ep1.mkv",
		NewName:  "Pilot.mkv",
		FullPath: videoSrc,
		Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: subEnSrc, Language: "en", Matched: true},
			{Original: "Ep1.en.forced.ass", NewName: "Pilot.en.forced.ass", FullPath: subForcedSrc, Language: "en", Flags: "forced", Matched: true},
		},
	}}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 1 || len(res.Renamed) != 3 || len(res.Skipped) != 0 {
		t.Fatalf("unexpected result: %+v", res)
	}
	assertFileContent(t, filepath.Join(dir, "Pilot.mkv"), "existing-video")
	assertFileContent(t, filepath.Join(dir, "Pilot.en.srt"), "existing-en")
	assertFileContent(t, filepath.Join(dir, "Pilot.en.forced.ass"), "existing-forced")
	assertFileContent(t, filepath.Join(dir, "Pilot (2).mkv"), "new-video")
	assertFileContent(t, filepath.Join(dir, "Pilot (2).en.srt"), "new-en")
	assertFileContent(t, filepath.Join(dir, "Pilot (2).en.forced.ass"), "new-forced")

	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	assertFileContent(t, videoSrc, "new-video")
	assertFileContent(t, subEnSrc, "new-en")
	assertFileContent(t, subForcedSrc, "new-forced")
	assertMissing(t, filepath.Join(dir, "Pilot (2).mkv"))
	assertMissing(t, filepath.Join(dir, "Pilot (2).en.srt"))
	assertMissing(t, filepath.Join(dir, "Pilot (2).en.forced.ass"))
}

func TestRenameInBatchDuplicateVideosSyncSubtitlesAndUndo(t *testing.T) {
	dir := t.TempDir()
	v1, s1e, s1f := filepath.Join(dir, "a.mkv"), filepath.Join(dir, "a.en.srt"), filepath.Join(dir, "a.en.forced.ass")
	v2, s2e, s2f := filepath.Join(dir, "b.mkv"), filepath.Join(dir, "b.en.srt"), filepath.Join(dir, "b.en.forced.ass")
	writeTestFile(t, v1, "v1")
	writeTestFile(t, s1e, "s1e")
	writeTestFile(t, s1f, "s1f")
	writeTestFile(t, v2, "v2")
	writeTestFile(t, s2e, "s2e")
	writeTestFile(t, s2f, "s2f")

	app := NewApp("test")
	app.folder = dir
	res, err := app.Rename([]FileRow{
		{
			Original: "a.mkv", NewName: "Pilot.mkv", FullPath: v1, Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "a.en.srt", NewName: "Pilot.en.srt", FullPath: s1e, Language: "en", Matched: true},
				{Original: "a.en.forced.ass", NewName: "Pilot.en.forced.ass", FullPath: s1f, Language: "en", Flags: "forced", Matched: true},
			},
		},
		{
			Original: "b.mkv", NewName: "Pilot.mkv", FullPath: v2, Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "b.en.srt", NewName: "Pilot.en.srt", FullPath: s2e, Language: "en", Matched: true},
				{Original: "b.en.forced.ass", NewName: "Pilot.en.forced.ass", FullPath: s2f, Language: "en", Flags: "forced", Matched: true},
			},
		},
	}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 1 || len(res.Renamed) != 6 {
		t.Fatalf("unexpected result: %+v", res)
	}
	assertFileContent(t, filepath.Join(dir, "Pilot.mkv"), "v1")
	assertFileContent(t, filepath.Join(dir, "Pilot.en.srt"), "s1e")
	assertFileContent(t, filepath.Join(dir, "Pilot.en.forced.ass"), "s1f")
	assertFileContent(t, filepath.Join(dir, "Pilot (2).mkv"), "v2")
	assertFileContent(t, filepath.Join(dir, "Pilot (2).en.srt"), "s2e")
	assertFileContent(t, filepath.Join(dir, "Pilot (2).en.forced.ass"), "s2f")

	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	assertFileContent(t, v1, "v1")
	assertFileContent(t, s1e, "s1e")
	assertFileContent(t, s1f, "s1f")
	assertFileContent(t, v2, "v2")
	assertFileContent(t, s2e, "s2e")
	assertFileContent(t, s2f, "s2f")
}

func TestRenameCoordinatedSuffixSkipsOccupiedSubtitleCandidate(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "Pilot.mkv"), "existing-1")
	writeTestFile(t, filepath.Join(dir, "Pilot (2).en.srt"), "orphan-2")

	v := filepath.Join(dir, "Ep1.mkv")
	s := filepath.Join(dir, "Ep1.en.srt")
	writeTestFile(t, v, "new-v")
	writeTestFile(t, s, "new-s")

	app := NewApp("test")
	app.folder = dir
	res, err := app.Rename([]FileRow{{
		Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
		},
	}}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 1 || len(res.Renamed) != 2 {
		t.Fatalf("unexpected result: %+v", res)
	}
	assertMissing(t, filepath.Join(dir, "Pilot (2).mkv"))
	assertFileContent(t, filepath.Join(dir, "Pilot (2).en.srt"), "orphan-2")
	assertFileContent(t, filepath.Join(dir, "Pilot (3).mkv"), "new-v")
	assertFileContent(t, filepath.Join(dir, "Pilot (3).en.srt"), "new-s")

	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	assertFileContent(t, v, "new-v")
	assertFileContent(t, s, "new-s")
}

func TestRenameSubtitleOnlyCollisionsPreserveLanguageAndFlags(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "Pilot.en.forced.ass"), "existing-forced")
	writeTestFile(t, filepath.Join(dir, "Pilot.pt-br.default.sdh.srt"), "existing-pt")

	src1 := filepath.Join(dir, "Track1.en.forced.ass")
	src2 := filepath.Join(dir, "Track2.pt-br.default.sdh.srt")
	writeTestFile(t, src1, "new-forced")
	writeTestFile(t, src2, "new-pt")

	app := NewApp("test")
	app.folder = dir
	res, err := app.Rename([]FileRow{
		{Original: "Track1.en.forced.ass", NewName: "Pilot.en.forced.ass", FullPath: src1, Included: true, SubtitleOnly: true, SubtitleLanguage: "en", SubtitleFlags: "forced"},
		{Original: "Track2.pt-br.default.sdh.srt", NewName: "Pilot.pt-br.default.sdh.srt", FullPath: src2, Included: true, SubtitleOnly: true, SubtitleLanguage: "pt-br", SubtitleFlags: "default.sdh"},
	}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 2 || len(res.Renamed) != 2 {
		t.Fatalf("unexpected result: %+v", res)
	}
	assertFileContent(t, filepath.Join(dir, "Pilot (2).en.forced.ass"), "new-forced")
	assertFileContent(t, filepath.Join(dir, "Pilot (2).pt-br.default.sdh.srt"), "new-pt")

	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	assertFileContent(t, src1, "new-forced")
	assertFileContent(t, src2, "new-pt")
}

func TestRenameUnchangedVideoWithCollidingSubtitleHonorsAllBehaviors(t *testing.T) {
	makeFixture := func(t *testing.T) (string, string, string, []FileRow, *App) {
		t.Helper()
		dir := t.TempDir()
		video := filepath.Join(dir, "Pilot.mkv")
		existingSub := filepath.Join(dir, "Pilot.en.srt")
		srcSub := filepath.Join(dir, "Track01.en.srt")
		writeTestFile(t, video, "video")
		writeTestFile(t, existingSub, "existing-sub")
		writeTestFile(t, srcSub, "new-sub")
		app := NewApp("test")
		app.folder = dir
		rows := []FileRow{{
			Original: "Pilot.mkv", NewName: "Pilot.mkv", FullPath: video, Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "Track01.en.srt", NewName: "Pilot.en.srt", FullPath: srcSub, Language: "en", Matched: true},
			},
		}}
		return dir, existingSub, srcSub, rows, app
	}

	t.Run("stop", func(t *testing.T) {
		_, existingSub, srcSub, rows, app := makeFixture(t)
		_, err := app.Rename(rows, "stop")
		if err == nil || !strings.Contains(err.Error(), "target already exists: Pilot.en.srt") {
			t.Fatalf("expected target already exists error, got %v", err)
		}
		assertFileContent(t, existingSub, "existing-sub")
		assertFileContent(t, srcSub, "new-sub")
	})

	t.Run("skip", func(t *testing.T) {
		_, existingSub, srcSub, rows, app := makeFixture(t)
		res, err := app.Rename(rows, "skip")
		if err != nil {
			t.Fatal(err)
		}
		if len(res.Renamed) != 0 || len(res.Skipped) != 1 || res.Skipped[0] != "Track01.en.srt" {
			t.Fatalf("unexpected skip result: %+v", res)
		}
		assertFileContent(t, existingSub, "existing-sub")
		assertFileContent(t, srcSub, "new-sub")
	})

	t.Run("suffix", func(t *testing.T) {
		dir, existingSub, srcSub, rows, app := makeFixture(t)
		res, err := app.Rename(rows, "suffix")
		if err != nil {
			t.Fatal(err)
		}
		if res.ResolvedConflicts != 1 || len(res.Renamed) != 1 {
			t.Fatalf("unexpected suffix result: %+v", res)
		}
		assertFileContent(t, existingSub, "existing-sub")
		assertFileContent(t, filepath.Join(dir, "Pilot (2).en.srt"), "new-sub")
		if err := app.Undo(); err != nil {
			t.Fatal(err)
		}
		assertFileContent(t, srcSub, "new-sub")
	})
}

func TestRenameDuplicateErrorMessagesAndDuplicateSourceGuard(t *testing.T) {
	dir := t.TempDir()
	video := filepath.Join(dir, "Pilot.mkv")
	s1, s2 := filepath.Join(dir, "t1.en.ass"), filepath.Join(dir, "t2.en.ass")
	writeTestFile(t, video, "video")
	writeTestFile(t, s1, "s1")
	writeTestFile(t, s2, "s2")

	app := NewApp("test")
	app.folder = dir
	_, err := app.Rename([]FileRow{{
		Original: "Pilot.mkv", NewName: "Pilot.mkv", FullPath: video, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "t1.en.ass", NewName: "Pilot.en.ass", FullPath: s1, Language: "en", Matched: true},
			{Original: "t2.en.ass", NewName: "Pilot.en.ass", FullPath: s2, Language: "en", Matched: true},
		},
	}}, "stop")
	if err == nil || !strings.Contains(err.Error(), "duplicate target filename: Pilot.en.ass") {
		t.Fatalf("expected duplicate target filename error, got %v", err)
	}

	_, dupSrcErr := app.Rename([]FileRow{{
		Original: "Pilot.mkv", NewName: "Pilot.mkv", FullPath: video, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "t1.en.ass", NewName: "Pilot.en.ass", FullPath: s1, Language: "en", Matched: true},
			{Original: "t1.en.ass", NewName: "Pilot.ja.ass", FullPath: s1, Language: "ja", Matched: true},
		},
	}}, "stop")
	if dupSrcErr == nil || !strings.Contains(dupSrcErr.Error(), "duplicate source file in rename plan") {
		t.Fatalf("expected duplicate source guard error, got %v", dupSrcErr)
	}
	assertFileContent(t, s1, "s1")
	assertMissing(t, filepath.Join(dir, "Pilot.en.ass"))
	assertMissing(t, filepath.Join(dir, "Pilot.ja.ass"))
}

func TestRenameDuplicateSiblingSubtitleTracksKeepVideoSuffixAndSeparateCleanly(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "Pilot.mkv"), "existing")

	v := filepath.Join(dir, "Ep1.mkv")
	s1 := filepath.Join(dir, "a1.en.ass")
	s2 := filepath.Join(dir, "a2.en.ass")
	writeTestFile(t, v, "new-v")
	writeTestFile(t, s1, "track-1")
	writeTestFile(t, s2, "track-2")

	app := NewApp("test")
	app.folder = dir
	res, err := app.Rename([]FileRow{{
		Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "a1.en.ass", NewName: "Pilot.en.ass", FullPath: s1, Language: "en", Matched: true},
			{Original: "a2.en.ass", NewName: "Pilot.en.ass", FullPath: s2, Language: "en", Matched: true},
		},
	}}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 2 || len(res.Renamed) != 3 {
		t.Fatalf("unexpected result: %+v", res)
	}
	assertFileContent(t, filepath.Join(dir, "Pilot (2).mkv"), "new-v")
	assertFileContent(t, filepath.Join(dir, "Pilot (2).en.ass"), "track-1")
	assertFileContent(t, filepath.Join(dir, "Pilot (2) (2).en.ass"), "track-2")

	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	assertFileContent(t, v, "new-v")
	assertFileContent(t, s1, "track-1")
	assertFileContent(t, s2, "track-2")
}

func TestRenameDottedAndUnicodeVideoStemSuffixPropagation(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "Show.en.mkv"), "existing-dot")
	writeTestFile(t, filepath.Join(dir, "Café.mkv"), "existing-uni")

	vDot := filepath.Join(dir, "src-dot.mkv")
	sDot := filepath.Join(dir, "src-dot.ass")
	vUni := filepath.Join(dir, "src-uni.mkv")
	sUni := filepath.Join(dir, "src-uni.srt")
	writeTestFile(t, vDot, "dot-v")
	writeTestFile(t, sDot, "dot-s")
	writeTestFile(t, vUni, "uni-v")
	writeTestFile(t, sUni, "uni-s")

	app := NewApp("test")
	app.folder = dir
	res, err := app.Rename([]FileRow{
		{
			Original: "src-dot.mkv", NewName: "Show.en.mkv", FullPath: vDot, Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "src-dot.ass", NewName: "Show.en.en.forced.ass", FullPath: sDot, Language: "en", Flags: "forced", Matched: true},
			},
		},
		{
			Original: "src-uni.mkv", NewName: "Café.mkv", FullPath: vUni, Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "src-uni.srt", NewName: "CAFÉ.fr.forced.srt", FullPath: sUni, Language: "fr", Flags: "forced", Matched: true},
			},
		},
	}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 2 || len(res.Renamed) != 4 {
		t.Fatalf("unexpected result: %+v", res)
	}
	assertFileContent(t, filepath.Join(dir, "Show.en (2).mkv"), "dot-v")
	assertFileContent(t, filepath.Join(dir, "Show.en (2).en.forced.ass"), "dot-s")
	assertFileContent(t, filepath.Join(dir, "Café (2).mkv"), "uni-v")
	assertFileContent(t, filepath.Join(dir, "Café (2).fr.forced.srt"), "uni-s")

	if got := propagateSubtitleName("İstanbul.mkv", "İstanbul (2).mkv", "İstanbul.tr.forced.srt"); got != "İstanbul (2).tr.forced.srt" {
		t.Fatalf("Turkish exact rune prefix propagation = %q", got)
	}
	if got := propagateSubtitleName("Pilot.mkv", "Pilot (2).mkv", "İ.en.srt"); got != "Pilot (2).en.srt" {
		t.Fatalf("unmatched multi-byte rune fallback = %q", got)
	}
}

func TestRenameExternalSubtitleDirectoryPreservedWithVideoSuffix(t *testing.T) {
	base := t.TempDir()
	videoDir := filepath.Join(base, "Videos")
	subsDir := filepath.Join(base, "Subs")
	writeTestFile(t, filepath.Join(videoDir, "Pilot.mkv"), "existing-video")

	v := filepath.Join(videoDir, "Ep1.mkv")
	s := filepath.Join(subsDir, "Ep1.en.srt")
	writeTestFile(t, v, "new-v")
	writeTestFile(t, s, "new-s")

	app := NewApp("test")
	app.folder = videoDir
	res, err := app.Rename([]FileRow{{
		Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
		},
	}}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 1 || len(res.Renamed) != 2 {
		t.Fatalf("unexpected result: %+v", res)
	}
	assertFileContent(t, filepath.Join(videoDir, "Pilot (2).mkv"), "new-v")
	assertFileContent(t, filepath.Join(subsDir, "Pilot (2).en.srt"), "new-s")
	assertMissing(t, filepath.Join(videoDir, "Pilot (2).en.srt"))

	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	assertFileContent(t, v, "new-v")
	assertFileContent(t, s, "new-s")
}

func TestRenameOrganizedVideoSuffixSyncsSubtitlesAndUndo(t *testing.T) {
	root := t.TempDir()
	destDir := filepath.Join(root, "Show", "Season 01")
	writeTestFile(t, filepath.Join(destDir, "Pilot.mkv"), "existing-org")

	v := filepath.Join(root, "a.mkv")
	se := filepath.Join(root, "a.en.srt")
	sf := filepath.Join(root, "a.en.forced.ass")
	writeTestFile(t, v, "new-v")
	writeTestFile(t, se, "new-en")
	writeTestFile(t, sf, "new-forced")

	app := NewApp("test")
	app.folder = root
	rows := []FileRow{{
		Original: "a.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "a.en.srt", NewName: "Pilot.en.srt", FullPath: se, Language: "en", Matched: true},
			{Original: "a.en.forced.ass", NewName: "Pilot.en.forced.ass", FullPath: sf, Language: "en", Flags: "forced", Matched: true},
		},
	}}

	if _, err := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Show"); err == nil || !strings.Contains(err.Error(), "target already exists: Pilot.mkv") {
		t.Fatalf("stop organized error = %v", err)
	}

	res, err := app.RenameOrganized(rows, "suffix", "{series_title}/Season {season:02}", 1, "Show")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 1 || len(res.Renamed) != 3 {
		t.Fatalf("unexpected organized result: %+v", res)
	}
	assertFileContent(t, filepath.Join(destDir, "Pilot (2).mkv"), "new-v")
	assertFileContent(t, filepath.Join(destDir, "Pilot (2).en.srt"), "new-en")
	assertFileContent(t, filepath.Join(destDir, "Pilot (2).en.forced.ass"), "new-forced")

	if err := app.Undo(); err != nil {
		t.Fatal(err)
	}
	assertFileContent(t, v, "new-v")
	assertFileContent(t, se, "new-en")
	assertFileContent(t, sf, "new-forced")
	assertFileContent(t, filepath.Join(destDir, "Pilot.mkv"), "existing-org")

	freshRoot := t.TempDir()
	fv := filepath.Join(freshRoot, "a.mkv")
	writeTestFile(t, fv, "v")
	freshDest := filepath.Join(freshRoot, "Show", "Season 01")
	writeTestFile(t, filepath.Join(freshDest, "Pilot.en.srt"), "existing-sub")
	fs := filepath.Join(freshRoot, "a.en.srt")
	writeTestFile(t, fs, "sub")
	freshApp := NewApp("test")
	freshApp.folder = freshRoot
	if _, err := freshApp.RenameOrganized([]FileRow{{
		Original: "a.mkv", NewName: "Pilot.mkv", FullPath: fv, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "a.en.srt", NewName: "Pilot.en.srt", FullPath: fs, Language: "en", Matched: true},
		},
	}}, "stop", "{series_title}/Season {season:02}", 1, "Show"); err == nil || !strings.Contains(err.Error(), "target already exists: Pilot.en.srt") {
		t.Fatalf("fresh organized subtitle stop error = %v", err)
	}
	assertMissing(t, filepath.Join(freshDest, "Pilot.mkv"))
}

func TestRenameSuffixPropagatesUnexpectedStatError(t *testing.T) {
	dir := t.TempDir()
	badDest := filepath.Join(dir, "Bad\x00Name.en.srt")
	if _, err := availableConflictDestination(badDest, map[string]bool{}, "subtitle"); err == nil || os.IsNotExist(err) {
		t.Fatalf("expected non-IsNotExist stat error, got %v", err)
	}
}

func TestUndoPrevalidationPreventsPartialRestoreAndStaysRetryable(t *testing.T) {
	dir := t.TempDir()
	v := filepath.Join(dir, "Ep1.mkv")
	s := filepath.Join(dir, "Ep1.en.srt")
	writeTestFile(t, v, "video")
	writeTestFile(t, s, "sub")

	app := NewApp("test")
	app.folder = dir
	if _, err := app.Rename([]FileRow{{
		Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
		},
	}}, "stop"); err != nil {
		t.Fatal(err)
	}

	writeTestFile(t, v, "intruder")
	if err := app.Undo(); err == nil || !strings.Contains(err.Error(), "original filename already exists: Ep1.mkv") {
		t.Fatalf("expected occupied original error, got %v", err)
	}
	assertFileContent(t, filepath.Join(dir, "Pilot.mkv"), "video")
	assertFileContent(t, filepath.Join(dir, "Pilot.en.srt"), "sub")
	if app.directRecoveryUnresolved {
		t.Fatal("pre-validation failure must not lock recovery")
	}

	if err := os.Remove(v); err != nil {
		t.Fatal(err)
	}
	if err := app.Undo(); err != nil {
		t.Fatalf("retry Undo failed: %v", err)
	}
	assertFileContent(t, v, "video")
	assertFileContent(t, s, "sub")
	assertMissing(t, filepath.Join(dir, "Pilot.mkv"))
	assertMissing(t, filepath.Join(dir, "Pilot.en.srt"))
}

func TestUndoMidOperationFailureForwardRecoversAndRemainsRetryable(t *testing.T) {
	dir := t.TempDir()
	v := filepath.Join(dir, "Ep1.mkv")
	s := filepath.Join(dir, "Ep1.en.srt")
	writeTestFile(t, v, "video")
	writeTestFile(t, s, "sub")

	app := NewApp("test")
	app.folder = dir
	if _, err := app.Rename([]FileRow{{
		Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
		},
	}}, "stop"); err != nil {
		t.Fatal(err)
	}

	fs := defaultDirectRenameFS()
	origRename := fs.rename
	injected := false
	fs.rename = func(oldPath, newPath string) error {
		if !injected && filepath.Base(newPath) == "Ep1.mkv" {
			injected = true
			return errors.New("simulated finalize failure")
		}
		return origRename(oldPath, newPath)
	}
	if err := app.undoWithFS(fs); err == nil || !strings.Contains(err.Error(), "simulated finalize failure") {
		t.Fatalf("expected injected finalize error, got %v", err)
	}
	if app.directRecoveryUnresolved {
		t.Fatal("complete forward recovery must not lock further ops")
	}
	assertFileContent(t, filepath.Join(dir, "Pilot.mkv"), "video")
	assertFileContent(t, filepath.Join(dir, "Pilot.en.srt"), "sub")
	assertMissing(t, v)
	assertMissing(t, s)

	if err := app.Undo(); err != nil {
		t.Fatalf("retry Undo after forward recovery failed: %v", err)
	}
	assertFileContent(t, v, "video")
	assertFileContent(t, s, "sub")
}

func TestRenameIncompleteRecoveryReportsArtifactsAndLocksFurtherOps(t *testing.T) {
	dir := t.TempDir()
	v := filepath.Join(dir, "Ep1.mkv")
	s := filepath.Join(dir, "Ep1.en.srt")
	writeTestFile(t, v, "video")
	writeTestFile(t, s, "sub")

	app := NewApp("test")
	app.folder = dir
	fs := defaultDirectRenameFS()
	origRename := fs.rename
	failTarget := filepath.Join(dir, "Pilot.en.srt")
	fs.rename = func(oldPath, newPath string) error {
		if sameCleanPath(newPath, failTarget) {
			writeTestFile(t, v, "intruder")
			return errors.New("simulated phase-2 failure")
		}
		return origRename(oldPath, newPath)
	}

	_, err := app.renameFilesWithFS([]FileRow{{
		Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
		},
	}}, "stop", "", 1, "", fs)
	if err == nil || !strings.Contains(err.Error(), "recovery is incomplete") || !strings.Contains(err.Error(), "Pilot.mkv") {
		t.Fatalf("expected detailed incomplete recovery error, got %v", err)
	}
	if !app.directRecoveryUnresolved || len(app.directRecoveryArtifacts) == 0 {
		t.Fatalf("expected unresolved recovery lockout with artifacts, got unresolved=%v artifacts=%v", app.directRecoveryUnresolved, app.directRecoveryArtifacts)
	}
	assertFileContent(t, v, "intruder")
	assertFileContent(t, filepath.Join(dir, "Pilot.mkv"), "video")
	assertFileContent(t, s, "sub")

	if _, err := app.Rename([]FileRow{{Original: "Ep1.mkv", NewName: "Other.mkv", FullPath: v, Included: true}}, "stop"); err == nil || !strings.Contains(err.Error(), "recovery is incomplete") {
		t.Fatalf("expected Rename to remain blocked during unresolved recovery, got %v", err)
	}
	if _, err := app.RenameOrganized([]FileRow{{Original: "Ep1.mkv", NewName: "Other.mkv", FullPath: v, Included: true}}, "stop", "{series_title}/Season {season:02}", 1, "Show"); err == nil || !strings.Contains(err.Error(), "recovery is incomplete") {
		t.Fatalf("expected RenameOrganized to remain blocked during unresolved recovery, got %v", err)
	}
	if err := app.Undo(); err == nil || !strings.Contains(err.Error(), "recovery is incomplete") {
		t.Fatalf("expected Undo to remain blocked during unresolved recovery, got %v", err)
	}
}

func TestUndoWatcherRestartFailureClearsUndoAndPreservesRestoredFiles(t *testing.T) {
	root := t.TempDir()
	v := filepath.Join(root, "Ep1.mkv")
	writeTestFile(t, v, "video")

	app := NewApp("test")
	app.folder = root
	if _, err := app.RenameOrganized([]FileRow{{Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true}}, "stop", "{series_title}/Season {season:02}", 1, "Show"); err != nil {
		t.Fatal(err)
	}
	app.undoWatcherActive = true
	app.watcher = nil
	err := app.Undo()
	if err == nil || !strings.Contains(err.Error(), "all files were restored") || !strings.Contains(err.Error(), "restore original folder watcher") {
		t.Fatalf("expected explicit restored-but-watcher-failed error, got %v", err)
	}
	assertFileContent(t, v, "video")
	if len(app.undo) != 0 {
		t.Fatalf("expected a.undo cleared after full file restore, got %+v", app.undo)
	}
	if err := app.Undo(); err == nil || !strings.Contains(err.Error(), "there is no rename to undo") {
		t.Fatalf("subsequent Undo should report nothing to undo, got %v", err)
	}
}

func TestReserveUniqueTempPathSkipsExistingFileAndDanglingSymlink(t *testing.T) {
	dir := t.TempDir()
	occupied := filepath.Join(dir, "existing.tmp")
	dangling := filepath.Join(dir, "dangling.tmp")
	free := filepath.Join(dir, "fresh.tmp")
	writeTestFile(t, occupied, "do-not-overwrite")
	if err := os.Symlink(filepath.Join(dir, "missing-target.tmp"), dangling); err != nil {
		t.Fatal(err)
	}

	fs := defaultDirectRenameFS()
	fs.tempCandidate = func(d string, index, attempt int) (string, error) {
		switch attempt {
		case 0:
			return occupied, nil
		case 1:
			return dangling, nil
		default:
			return free, nil
		}
	}
	got, info, err := reserveUniqueTempPath(dir, 0, fs)
	if err != nil {
		t.Fatal(err)
	}
	if got != free || info == nil {
		t.Fatalf("unexpected reserved path: %q info=%v", got, info)
	}
	assertFileContent(t, occupied, "do-not-overwrite")
	if linfo, lerr := os.Lstat(dangling); lerr != nil || linfo.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("dangling temp symlink altered: info=%v err=%v", linfo, lerr)
	}
	if !removeOwnedPlaceholder(got, info, fs) {
		t.Fatalf("failed to clean owned placeholder %q", got)
	}
}

func TestExternalSubtitleStagesInSourceDirAndRejectsCrossVolumeOrganized(t *testing.T) {
	base := t.TempDir()
	videoDir := filepath.Join(base, "Videos")
	subsDir := filepath.Join(base, "Subs")
	v := filepath.Join(videoDir, "Ep1.mkv")
	s := filepath.Join(subsDir, "Ep1.en.srt")
	writeTestFile(t, v, "video")
	writeTestFile(t, s, "sub")

	createdDirs := []string{}
	fs := defaultDirectRenameFS()
	origCreate := fs.createExclusive
	fs.createExclusive = func(path string) (os.FileInfo, error) {
		createdDirs = append(createdDirs, filepath.Dir(path))
		return origCreate(path)
	}
	app := NewApp("test")
	app.folder = videoDir
	if _, err := app.renameFilesWithFS([]FileRow{{
		Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: s, Language: "en", Matched: true},
		},
	}}, "stop", "", 1, "", fs); err != nil {
		t.Fatal(err)
	}
	if len(createdDirs) != 2 || !sameCleanPath(createdDirs[0], videoDir) || !sameCleanPath(createdDirs[1], subsDir) {
		t.Fatalf("expected temps in source dirs [%q, %q], got %#v", videoDir, subsDir, createdDirs)
	}

	noExistLstat := func(string) (os.FileInfo, error) { return nil, os.ErrNotExist }
	if ok, err := defaultSameVolume(`C:\Videos\a.mkv`, `D:\Subs\a.en.srt`, noExistLstat); err != nil || ok {
		t.Fatalf("expected C: vs D: mismatch, got ok=%v err=%v", ok, err)
	}
	if ok, err := defaultSameVolume(`\\NAS\ShareA\a.mkv`, `\\NAS\ShareB\a.mkv`, noExistLstat); err != nil || ok {
		t.Fatalf("expected UNC share mismatch, got ok=%v err=%v", ok, err)
	}
	if ok, err := defaultSameVolume(`\\NAS\ShareA\a.mkv`, `//nas/sharea/b.mkv`, noExistLstat); err != nil || !ok {
		t.Fatalf("expected matching UNC share across slash/case, got ok=%v err=%v", ok, err)
	}

	// Deterministic Linux path-normalization regression (host filepath.VolumeName returns "").
	for _, tc := range []struct {
		src, dst string
		wantSame bool
	}{
		{`C:\Videos\a.mkv`, `D:\Subs\a.en.srt`, false},
		{`\\NAS\ShareA\a.mkv`, `\\NAS\ShareB\a.mkv`, false},
		{`C:\Videos\a.mkv`, `/tmp/a.mkv`, false},
		{`\\NAS\ShareA\a.mkv`, `//nas/sharea/b.mkv`, true},
	} {
		same, handled := compareNonHostVolumes(tc.src, tc.dst, "", "")
		if !handled || same != tc.wantSame {
			t.Fatalf("compareNonHostVolumes(%q, %q) = (%v, %v), want (%v, true)", tc.src, tc.dst, same, handled, tc.wantSame)
		}
	}

	// Fail closed when ancestor lstat hits an unexpected error rather than ErrNotExist.
	permLstat := func(string) (os.FileInfo, error) { return nil, os.ErrPermission }
	if ok, err := defaultSameVolume(filepath.Join(base, "Videos", "a.mkv"), filepath.Join(base, "Subs", "a.en.srt"), permLstat); ok || !errors.Is(err, os.ErrPermission) {
		t.Fatalf("expected fail-closed permission error, got ok=%v err=%v", ok, err)
	}

	orgRoot := t.TempDir()
	ov := filepath.Join(orgRoot, "Ep1.mkv")
	osub := filepath.Join(base, "OtherSubs", "Ep1.en.srt")
	writeTestFile(t, ov, "ov")
	writeTestFile(t, osub, "osub")
	crossApp := NewApp("test")
	crossApp.folder = orgRoot
	crossFS := defaultDirectRenameFS()
	crossFS.sameVolume = func(srcPath, dstPath string) (bool, error) {
		if sameCleanPath(srcPath, osub) {
			return false, nil
		}
		return true, nil
	}
	if _, err := crossApp.renameFilesWithFS([]FileRow{{
		Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: ov, Included: true,
		SubtitleSidecars: []SubtitleSidecar{
			{Original: "Ep1.en.srt", NewName: "Pilot.en.srt", FullPath: osub, Language: "en", Matched: true},
		},
	}}, "stop", "{series_title}/Season {season:02}", 1, "Show", crossFS); err == nil || !strings.Contains(err.Error(), "different filesystem volumes") {
		t.Fatalf("expected cross-volume rejection, got %v", err)
	}
	assertMissing(t, filepath.Join(orgRoot, "Show"))
	assertFileContent(t, ov, "ov")
	assertFileContent(t, osub, "osub")
}

func TestRenameCaseOnlyVideoAndSubtitleAndUndo(t *testing.T) {
	dir := t.TempDir()
	vLow := filepath.Join(dir, "pilot.mkv")
	sLow := filepath.Join(dir, "pilot.en.srt")
	writeTestFile(t, vLow, "video")
	writeTestFile(t, sLow, "sub")

	app := NewApp("test")
	app.folder = dir
	srcInfo, srcErr := os.Lstat(vLow)
	dstInfo, dstErr := os.Lstat(filepath.Join(dir, "Pilot.mkv"))
	if srcErr != nil || dstErr != nil || !isCaseOnlySelfMatch(vLow, filepath.Join(dir, "Pilot.mkv"), srcInfo, dstInfo) {
		t.Skip("filesystem is case-sensitive; case-only self-match test applies to case-insensitive FS")
	}

	for _, behavior := range []string{"stop", "skip", "suffix"} {
		res, err := app.Rename([]FileRow{{
			Original: "pilot.mkv", NewName: "Pilot.mkv", FullPath: vLow, Included: true,
			SubtitleSidecars: []SubtitleSidecar{
				{Original: "pilot.en.srt", NewName: "Pilot.en.srt", FullPath: sLow, Language: "en", Matched: true},
			},
		}}, behavior)
		if err != nil {
			t.Fatalf("behavior=%s failed: %v", behavior, err)
		}
		if res.ResolvedConflicts != 0 || len(res.Skipped) != 0 || len(res.Renamed) != 2 {
			t.Fatalf("behavior=%s unexpected result: %+v", behavior, res)
		}
		entries, readErr := os.ReadDir(dir)
		if readErr != nil {
			t.Fatal(readErr)
		}
		names := []string{}
		for _, e := range entries {
			names = append(names, e.Name())
		}
		if !strings.Contains(strings.Join(names, "|"), "Pilot.mkv") || !strings.Contains(strings.Join(names, "|"), "Pilot.en.srt") {
			t.Fatalf("behavior=%s expected exact casing in %v", behavior, names)
		}
		if err := app.Undo(); err != nil {
			t.Fatalf("behavior=%s Undo failed: %v", behavior, err)
		}
	}

	// A competing row targeting pilot.mkv must still collide with pilot.mkv -> Pilot.mkv.
	other := filepath.Join(dir, "other.mkv")
	writeTestFile(t, other, "other")
	if _, err := app.Rename([]FileRow{
		{Original: "pilot.mkv", NewName: "Pilot.mkv", FullPath: vLow, Included: true},
		{Original: "other.mkv", NewName: "pilot.mkv", FullPath: other, Included: true},
	}, "stop"); err == nil || !strings.Contains(err.Error(), "duplicate target filename: pilot.mkv") {
		t.Fatalf("expected competing case-variant duplicate error, got %v", err)
	}
}

func TestRenameAndUndoTreatDanglingSymlinkAsOccupied(t *testing.T) {
	dir := t.TempDir()
	v := filepath.Join(dir, "Ep1.mkv")
	writeTestFile(t, v, "video")
	dangling := filepath.Join(dir, "Pilot.mkv")
	if err := os.Symlink(filepath.Join(dir, "DeletedTarget.mkv"), dangling); err != nil {
		t.Fatal(err)
	}

	app := NewApp("test")
	app.folder = dir
	if _, err := app.Rename([]FileRow{{Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true}}, "stop"); err == nil || !strings.Contains(err.Error(), "target already exists: Pilot.mkv") {
		t.Fatalf("expected stop conflict on dangling symlink, got %v", err)
	}
	res, err := app.Rename([]FileRow{{Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true}}, "suffix")
	if err != nil {
		t.Fatal(err)
	}
	if res.ResolvedConflicts != 1 || filepath.Base(res.Renamed[0].New) != "Pilot (2).mkv" {
		t.Fatalf("expected suffix past dangling symlink, got %+v", res)
	}
	if info, lerr := os.Lstat(dangling); lerr != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("dangling symlink should remain untouched, info=%v err=%v", info, lerr)
	}

	if err := os.Symlink(filepath.Join(dir, "DeletedAgain.mkv"), v); err != nil {
		t.Fatal(err)
	}
	if err := app.Undo(); err == nil || !strings.Contains(err.Error(), "original filename already exists: Ep1.mkv") {
		t.Fatalf("expected Undo to refuse dangling symlink destination, got %v", err)
	}
	assertFileContent(t, filepath.Join(dir, "Pilot (2).mkv"), "video")
}

func TestRenamePhase2TOCTOUAbortsAndRollsBackCleanly(t *testing.T) {
	dir := t.TempDir()
	v := filepath.Join(dir, "Ep1.mkv")
	writeTestFile(t, v, "video")

	app := NewApp("test")
	app.folder = dir
	target := filepath.Join(dir, "Pilot.mkv")
	fs := defaultDirectRenameFS()
	origRename := fs.rename
	raced := false
	fs.rename = func(oldPath, newPath string) error {
		if !raced && sameCleanPath(oldPath, v) {
			raced = true
			if err := origRename(oldPath, newPath); err != nil {
				return err
			}
			writeTestFile(t, target, "race-intruder")
			return nil
		}
		return origRename(oldPath, newPath)
	}

	if _, err := app.renameFilesWithFS([]FileRow{{Original: "Ep1.mkv", NewName: "Pilot.mkv", FullPath: v, Included: true}}, "stop", "", 1, "", fs); err == nil || !strings.Contains(err.Error(), "final target became occupied") {
		t.Fatalf("expected Phase-2 TOCTOU error, got %v", err)
	}
	if app.directRecoveryUnresolved {
		t.Fatal("clean rollback must not lock recovery")
	}
	assertFileContent(t, v, "video")
	assertFileContent(t, target, "race-intruder")
}

func TestRenameOrganizedWatcherRollbackOutcomes(t *testing.T) {
	makeCase := func(t *testing.T) (string, string, string, string, *App, []FileRow) {
		t.Helper()
		root := t.TempDir()
		destDir := filepath.Join(root, "Show", "Season 01")
		v := filepath.Join(root, "Ep1.mkv")
		s := filepath.Join(root, "Ep1.en.srt")
		writeTestFile(t, v, "video")
		writeTestFile(t, s, "sub")

		app := NewApp("test")
		app.folder = root
		app.watcher = folderwatch.New(50*time.Millisecond, nil)
		t.Cleanup(func() { app.stopFolderWatcher() })
		if err := app.startFolderWatcher(root); err != nil {
			t.Fatal(err)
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

	t.Run("clean_rollback_watcher_restored", func(t *testing.T) {
		root, destDir, v, s, app, rows := makeCase(t)
		fs := defaultDirectRenameFS()
		fs.startWatcher = func(dir string) error {
			if sameCleanPath(dir, destDir) {
				return errors.New("simulated destination watcher failure")
			}
			return app.startFolderWatcher(dir)
		}

		_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil || !strings.Contains(err.Error(), "watch organized destination: simulated destination watcher failure") {
			t.Fatalf("unexpected error: %v", err)
		}
		if strings.Contains(err.Error(), "failed to restore original folder watcher") {
			t.Fatalf("did not expect restore failure clause in %v", err)
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
		assertMissing(t, filepath.Join(root, "Show"))
		if !sameCleanPath(app.folder, root) {
			t.Fatalf("app.folder = %q, want %q", app.folder, root)
		}
		if !sameCleanPath(app.watcher.Folder(), root) {
			t.Fatalf("watcher.Folder() = %q, want %q", app.watcher.Folder(), root)
		}
		if app.directRecoveryUnresolved || len(app.directRecoveryArtifacts) != 0 {
			t.Fatalf("clean rollback should not lock recovery: unresolved=%v artifacts=%v", app.directRecoveryUnresolved, app.directRecoveryArtifacts)
		}
	})

	t.Run("clean_rollback_watcher_restore_failed", func(t *testing.T) {
		root, destDir, v, s, app, rows := makeCase(t)
		fs := defaultDirectRenameFS()
		fs.startWatcher = func(dir string) error {
			if sameCleanPath(dir, destDir) {
				return errors.New("simulated destination watcher failure")
			}
			return errors.New("simulated original watcher restore failure")
		}

		_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil ||
			!strings.Contains(err.Error(), "watch organized destination: simulated destination watcher failure") ||
			!strings.Contains(err.Error(), "(and failed to restore original folder watcher: simulated original watcher restore failure)") {
			t.Fatalf("unexpected error: %v", err)
		}
		assertFileContent(t, v, "video")
		assertFileContent(t, s, "sub")
		assertMissing(t, filepath.Join(root, "Show"))
		if !sameCleanPath(app.folder, root) {
			t.Fatalf("app.folder = %q, want %q", app.folder, root)
		}
		if got := app.watcher.Folder(); got != "" {
			t.Fatalf("expected watcher stopped after restore failure, got Folder()=%q", got)
		}
		if app.directRecoveryUnresolved || len(app.directRecoveryArtifacts) != 0 {
			t.Fatalf("clean rollback should not lock recovery: unresolved=%v artifacts=%v", app.directRecoveryUnresolved, app.directRecoveryArtifacts)
		}
	})

	t.Run("incomplete_rollback_watcher_restored", func(t *testing.T) {
		root, destDir, v, s, app, rows := makeCase(t)
		fs := defaultDirectRenameFS()
		fs.startWatcher = func(dir string) error {
			if sameCleanPath(dir, destDir) {
				writeTestFile(t, v, "intruder")
				return errors.New("simulated destination watcher failure")
			}
			return app.startFolderWatcher(dir)
		}

		_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil ||
			!strings.Contains(err.Error(), "rename failed and recovery is incomplete: watch organized destination: simulated destination watcher failure") ||
			!strings.Contains(err.Error(), "remaining paths:") ||
			!strings.Contains(err.Error(), "Pilot.mkv") ||
			!strings.Contains(err.Error(), "further direct Rename and Undo operations are blocked until resolved") {
			t.Fatalf("unexpected incomplete recovery error: %v", err)
		}
		if strings.Contains(err.Error(), "failed to restore original folder watcher") {
			t.Fatalf("did not expect restore failure clause in %v", err)
		}
		assertFileContent(t, v, "intruder")
		assertFileContent(t, filepath.Join(destDir, "Pilot.mkv"), "video")
		assertFileContent(t, s, "sub")
		if !sameCleanPath(app.folder, root) {
			t.Fatalf("app.folder = %q, want %q", app.folder, root)
		}
		if !sameCleanPath(app.watcher.Folder(), root) {
			t.Fatalf("watcher.Folder() = %q, want %q", app.watcher.Folder(), root)
		}
		if !app.directRecoveryUnresolved || !strings.Contains(strings.Join(app.directRecoveryArtifacts, "|"), "Pilot.mkv") {
			t.Fatalf("expected unresolved recovery lockout with Pilot.mkv artifact, got unresolved=%v artifacts=%v", app.directRecoveryUnresolved, app.directRecoveryArtifacts)
		}
		if _, renErr := app.Rename(rows, "stop"); renErr == nil || !strings.Contains(renErr.Error(), "recovery is incomplete") {
			t.Fatalf("expected Rename blocked during unresolved recovery, got %v", renErr)
		}
		if _, orgErr := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Show"); orgErr == nil || !strings.Contains(orgErr.Error(), "recovery is incomplete") {
			t.Fatalf("expected RenameOrganized blocked during unresolved recovery, got %v", orgErr)
		}
		if undoErr := app.Undo(); undoErr == nil || !strings.Contains(undoErr.Error(), "recovery is incomplete") {
			t.Fatalf("expected Undo blocked during unresolved recovery, got %v", undoErr)
		}
	})

	t.Run("incomplete_rollback_watcher_restore_failed", func(t *testing.T) {
		root, destDir, v, s, app, rows := makeCase(t)
		fs := defaultDirectRenameFS()
		fs.startWatcher = func(dir string) error {
			if sameCleanPath(dir, destDir) {
				writeTestFile(t, v, "intruder")
				return errors.New("simulated destination watcher failure")
			}
			return errors.New("simulated original watcher restore failure")
		}

		_, err := app.renameFilesWithFS(rows, "stop", "{series_title}/Season {season:02}", 1, "Show", fs)
		if err == nil ||
			!strings.Contains(err.Error(), "rename failed and recovery is incomplete: watch organized destination: simulated destination watcher failure") ||
			!strings.Contains(err.Error(), "(and failed to restore original folder watcher: simulated original watcher restore failure)") ||
			!strings.Contains(err.Error(), "remaining paths:") ||
			!strings.Contains(err.Error(), "Pilot.mkv") ||
			!strings.Contains(err.Error(), "further direct Rename and Undo operations are blocked until resolved") {
			t.Fatalf("unexpected incomplete recovery + watcher error: %v", err)
		}
		assertFileContent(t, v, "intruder")
		assertFileContent(t, filepath.Join(destDir, "Pilot.mkv"), "video")
		assertFileContent(t, s, "sub")
		if !sameCleanPath(app.folder, root) {
			t.Fatalf("app.folder = %q, want %q", app.folder, root)
		}
		if got := app.watcher.Folder(); got != "" {
			t.Fatalf("expected watcher stopped after restore failure, got Folder()=%q", got)
		}
		if !app.directRecoveryUnresolved || !strings.Contains(strings.Join(app.directRecoveryArtifacts, "|"), "Pilot.mkv") {
			t.Fatalf("expected unresolved recovery lockout with Pilot.mkv artifact, got unresolved=%v artifacts=%v", app.directRecoveryUnresolved, app.directRecoveryArtifacts)
		}
		if _, renErr := app.Rename(rows, "stop"); renErr == nil || !strings.Contains(renErr.Error(), "recovery is incomplete") {
			t.Fatalf("expected Rename blocked during unresolved recovery, got %v", renErr)
		}
		if _, orgErr := app.RenameOrganized(rows, "stop", "{series_title}/Season {season:02}", 1, "Show"); orgErr == nil || !strings.Contains(orgErr.Error(), "recovery is incomplete") {
			t.Fatalf("expected RenameOrganized blocked during unresolved recovery, got %v", orgErr)
		}
		if undoErr := app.Undo(); undoErr == nil || !strings.Contains(undoErr.Error(), "recovery is incomplete") {
			t.Fatalf("expected Undo blocked during unresolved recovery, got %v", undoErr)
		}
	})
}

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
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

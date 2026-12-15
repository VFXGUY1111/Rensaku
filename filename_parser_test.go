package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseReleaseFilenameMatrix(t *testing.T) {
	cases := []struct {
		name                                               string
		season, episode, end, absolute, candidate, version int
		part, kind                                         string
	}{
		{"Show S01E01.mkv", 1, 1, 0, 0, 0, 0, "", "season-episode"},
		{"Show Season 04 Episode 27.mkv", 4, 27, 0, 0, 0, 0, "", "season-episode"},
		{"Show 4x03.mkv", 4, 3, 0, 0, 0, 0, "", "season-episode"},
		{"Show S2 - 07 (32).mkv", 2, 7, 0, 32, 0, 0, "", "season-shorthand"},
		{"Show S01E01-E03.mkv", 1, 1, 3, 0, 0, 0, "", "season-episode"},
		{"Show S01E01a.mkv", 1, 1, 0, 0, 0, 0, "a", "season-episode"},
		{"Show S01E03v2.mkv", 1, 3, 0, 0, 0, 2, "", "season-episode"},
		{"Show SP01.mkv", 0, 1, 0, 0, 0, 0, "", "special"},
		{"Show OVA 02.mkv", 0, 2, 0, 0, 0, 0, "", "special"},
		{"Attack on Titan - 82.mkv", 0, 0, 0, 0, 82, 0, "", "absolute-candidate"},
	}
	for _, c := range cases {
		p := parseReleaseFilename(c.name)
		if p.Season != c.season || p.Episode != c.episode || p.EpisodeEnd != c.end || p.Absolute != c.absolute || p.AbsoluteCandidate != c.candidate || p.Version != c.version || p.Part != c.part || p.Kind != c.kind {
			t.Errorf("%s => %+v", c.name, p)
		}
	}
}
func TestParseReleaseFilenameIgnoresNoise(t *testing.T) {
	p := parseReleaseFilename("[EMBER] Show.Name.S01E02.1080p.WEB-DL.x265.[17D04E6A].mkv")
	if p.Season != 1 || p.Episode != 2 {
		t.Fatalf("parsed=%+v", p)
	}
}

func TestParseReleaseFilenameDoesNotTreatQualityAsRangeEnd(t *testing.T) {
	for _, name := range []string{
		"Attack.on.Titan.S04E02.1080p.WEB-DL.x265.mkv",
		"Anime.Name.S01E02.720p.WEBRip.AV1.mkv",
		"Show S01E02 [2160p] [HEVC].mkv",
	} {
		parsed := parseReleaseFilename(name)
		if parsed.EpisodeEnd != 0 {
			t.Fatalf("%s incorrectly parsed quality as range end: %+v", name, parsed)
		}
	}
}

func TestParseReleaseFilenameKeepsExplicitRanges(t *testing.T) {
	for _, name := range []string{
		"Show S01E01-E03.mkv",
		"Show S01E01 to E03.mkv",
		"Show S01E01E03.mkv",
	} {
		parsed := parseReleaseFilename(name)
		if parsed.Episode != 1 || parsed.EpisodeEnd != 3 {
			t.Fatalf("%s did not retain explicit range: %+v", name, parsed)
		}
	}
}

func TestParseReleaseFilenameRequiresDashForAbsoluteCandidate(t *testing.T) {
	unsafe := []string{
		"Mob Psycho 100.mkv",
		"86 Eighty-Six Part 2.mkv",
		"91 Days.mkv",
		"One Piece Film Red (2022).mkv",
	}
	for _, name := range unsafe {
		parsed := parseReleaseFilename(name)
		if parsed.AbsoluteCandidate != 0 || parsed.Kind == "absolute-candidate" {
			t.Fatalf("%s was treated as an absolute episode: %+v", name, parsed)
		}
	}

	valid := map[string]int{
		"Attack on Titan - 82.mkv":   82,
		"Naruto Shippuden - 250.mkv": 250,
		"One Piece - 1125.mkv":       1125,
	}
	for name, expected := range valid {
		parsed := parseReleaseFilename(name)
		if parsed.AbsoluteCandidate != expected || parsed.Kind != "absolute-candidate" {
			t.Fatalf("%s did not retain absolute candidate %d: %+v", name, expected, parsed)
		}
	}
}

func TestRenderFilenameTemplateDoesNotDuplicateExplicitSuffixTokens(t *testing.T) {
	values := map[string]string{
		"episode_end":  "3",
		"episode_part": "a",
		"version":      "2",
	}
	got := renderFilenameTemplate(
		"S{season:02}E{episode:02}-{episode_end:02}{episode_part}{version}",
		values,
		1,
		1,
	)
	if got != "S01E01-03av2" {
		t.Fatalf("rendered=%q", got)
	}
}

func TestRenderAbsoluteTemplatePreservesImplicitSuffixes(t *testing.T) {
	values := map[string]string{
		"absolute_episode":     "86",
		"absolute_episode_end": "88",
		"episode_part":         "a",
		"version":              "2",
		"episode_title":        "Episode Title",
	}
	got := renderFilenameTemplate(
		"Show - {absolute_episode:03} - {episode_title}",
		values,
		4,
		27,
	)
	if got != "Show - 086a-088v2 - Episode Title" {
		t.Fatalf("rendered=%q", got)
	}
}

func TestRenderAbsoluteTemplateHonorsExplicitSuffixTokens(t *testing.T) {
	values := map[string]string{
		"absolute_episode":     "86",
		"absolute_episode_end": "88",
		"episode_part":         "a",
		"version":              "2",
	}
	got := renderFilenameTemplate(
		"{absolute_episode:03}-{absolute_episode_end:03}{episode_part}{version}",
		values,
		4,
		27,
	)
	if got != "086-088av2" {
		t.Fatalf("rendered=%q", got)
	}
}

func TestBuildPreviewUsesEachRowsDetectedSeasonForVideosAndSubtitles(t *testing.T) {
	app := NewApp("test")
	rows := []FileRow{
		{
			Original:        "Test Series - S01E01.mkv",
			DetectedSeason:  1,
			DetectedEpisode: 1,
			Episode:         1,
			EpisodeTitle:    "Episode 1",
			SubtitleSidecars: []SubtitleSidecar{{
				Original: "Test Series - S01E01.en.srt",
				Language: "en",
			}},
		},
		{
			Original:        "Test Series - S02E01.mkv",
			DetectedSeason:  2,
			DetectedEpisode: 1,
			Episode:         1,
			EpisodeTitle:    "Episode 1",
			SubtitleSidecars: []SubtitleSidecar{{
				Original: "Test Series - S02E01.en.srt",
				Language: "en",
			}},
		},
	}
	preview := app.BuildPreview(rows, "Test Series", 1, 1, "{series_title} S{season:02} E{episode:02} - {episode_title}", false)
	if preview[0].NewName != "Test Series S01 E01 - Episode 1.mkv" {
		t.Fatalf("season 1 video = %q", preview[0].NewName)
	}
	if preview[1].NewName != "Test Series S02 E01 - Episode 1.mkv" {
		t.Fatalf("season 2 video = %q", preview[1].NewName)
	}
	if preview[0].SubtitleSidecars[0].NewName != "Test Series S01 E01 - Episode 1.en.srt" {
		t.Fatalf("season 1 subtitle = %q", preview[0].SubtitleSidecars[0].NewName)
	}
	if preview[1].SubtitleSidecars[0].NewName != "Test Series S02 E01 - Episode 1.en.srt" {
		t.Fatalf("season 2 subtitle = %q", preview[1].SubtitleSidecars[0].NewName)
	}
}

func TestBuildPreviewCleansTrailingNumericTitlePartAndSeparator(t *testing.T) {
	app := NewApp("test")
	rows := []FileRow{{Original: "Jujutsu Kaisen S01 E23.mkv", DetectedSeason: 1, DetectedEpisode: 23, Episode: 23, EpisodeTitle: "The Origin of Blind Obedience - 2 -"}}
	preview := app.BuildPreview(rows, "Jujutsu Kaisen", 1, 23, "{series_title} S{season:02} E{episode:02} - {episode_title}", false)
	if preview[0].EpisodeTitle != "The Origin of Blind Obedience 2" {
		t.Fatalf("episode title=%q", preview[0].EpisodeTitle)
	}
	if preview[0].NewName != "Jujutsu Kaisen S01 E23 - The Origin of Blind Obedience 2.mkv" {
		t.Fatalf("new name=%q", preview[0].NewName)
	}
}

func TestBuildPreviewRemovesDanglingSeparatorBeforeExtension(t *testing.T) {
	app := NewApp("test")
	rows := []FileRow{{Original: "Show S01 E01.mkv", Episode: 1, DetectedEpisode: 1, EpisodeTitle: "Group Battle 2"}}
	preview := app.BuildPreview(rows, "Show", 1, 1, "{series_title} S{season:02} E{episode:02} - {episode_title} - {episode_part}", false)
	if preview[0].NewName != "Show S01 E01 - Group Battle 2.mkv" {
		t.Fatalf("new name=%q", preview[0].NewName)
	}
}
func TestParseReleaseFilenameLeadingSeasonEpisodeMarkers(t *testing.T) {
	cases := []struct {
		name                      string
		season, episode, absolute int
		kind, confidence, title   string
	}{
		{"S01E01 - Ryomen Sukuna.mkv", 1, 1, 0, "season-episode", "high", ""},
		{"S02E01 - Hidden Inventory.mkv", 2, 1, 0, "season-episode", "high", ""},
		{"S03E12 - Execution.mkv", 3, 12, 0, "season-episode", "high", ""},
		{"Season 01 Episode 04 - Curse Womb Must Die.mkv", 1, 4, 0, "season-episode", "high", ""},
		{"1x05 - Pilot.mkv", 1, 5, 0, "season-episode", "high", ""},
		{"S02 - 07 (32).mkv", 2, 7, 32, "season-shorthand", "high", ""},
		{"E01 - Ryomen Sukuna.mkv", 0, 1, 0, "episode-only", "medium", ""},
		{"Episode 02 - For Myself.mkv", 0, 2, 0, "episode-only", "medium", ""},
		{"SP01 - Special.mkv", 0, 1, 0, "special", "high", ""},
		{"OVA 02.mkv", 0, 2, 0, "special", "high", ""},
		{"[SubsPlease] S01E01 - Ryomen Sukuna.mkv", 1, 1, 0, "season-episode", "high", ""},
	}
	for _, c := range cases {
		p := parseReleaseFilename(c.name)
		if p.Season != c.season || p.Episode != c.episode || p.Absolute != c.absolute || p.Kind != c.kind || p.Confidence != c.confidence || p.Title != c.title || p.AbsoluteCandidate != 0 {
			t.Errorf("%s => %+v", c.name, p)
		}
	}
}

func TestParseReleaseFilenameDoesNotTreatTrailingTitleNumberAsAbsoluteOrRange(t *testing.T) {
	cases := []struct {
		name            string
		season, episode int
		kind            string
	}{
		{"S01E23 - The Origin of Blind Obedience - 2.mkv", 1, 23, "season-episode"},
		{"S01E23 - The Origin of Blind Obedience - 2 -.mkv", 1, 23, "season-episode"},
		{"S01E01 - 24 Hours.mkv", 1, 1, "season-episode"},
		{"E23 - The Origin of Blind Obedience - 2.mkv", 0, 23, "episode-only"},
	}
	for _, c := range cases {
		p := parseReleaseFilename(c.name)
		if p.Season != c.season || p.Episode != c.episode || p.EpisodeEnd != 0 || p.AbsoluteCandidate != 0 || p.Kind != c.kind || p.Title != "" {
			t.Fatalf("%s => %+v", c.name, p)
		}
	}
}

func TestResolveSeriesTitleFromFolderHierarchyAndConsensus(t *testing.T) {
	root := t.TempDir()
	write := func(rel string) string {
		full := filepath.Join(root, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("video"), 0600); err != nil {
			t.Fatal(err)
		}
		return full
	}
	s1Dir := filepath.Join(root, "Jujutsu Kaisen", "Season 1")
	ep1 := write(filepath.Join("Jujutsu Kaisen", "Season 1", "S01E01 - Ryomen Sukuna.mkv"))
	write(filepath.Join("Jujutsu Kaisen", "Season 1", "S01E23 - The Origin of Blind Obedience - 2.mkv"))
	if res, err := scanFolderContents(s1Dir); err != nil || res.Title != "Jujutsu Kaisen" || res.Rows[1].DetectedSeason != 1 || res.Rows[1].Episode != 23 || res.Rows[1].AbsoluteCandidate != 0 {
		t.Fatalf("direct Season 1 scan = %+v, %v", res, err)
	}
	if res := scanSelectedFiles([]string{ep1}); res.Title != "Jujutsu Kaisen" || res.NeedsMetadata {
		t.Fatalf("single selected episode = %+v", res)
	}
	write(filepath.Join("Frieren", "Season 01", "Subbed", "S01E01 - The Journey's End.mkv"))
	if res, err := scanFolderContents(filepath.Join(root, "Frieren", "Season 01", "Subbed")); err != nil || res.Title != "Frieren" {
		t.Fatalf("nested variant scan = %q, %v", res.Title, err)
	}
	write(filepath.Join("Bleach Season 1", "S01E01 - The Day I Became a Shinigami.mkv"))
	if res, err := scanFolderContents(filepath.Join(root, "Bleach Season 1")); err != nil || res.Title != "Bleach" {
		t.Fatalf("titled season scan = %q, %v", res.Title, err)
	}
	write(filepath.Join("Downloads", "Season 1", "S01E01 - Unknown.mkv"))
	if res, err := scanFolderContents(filepath.Join(root, "Downloads", "Season 1")); err != nil || res.Title != "" {
		t.Fatalf("generic folder scan = %q, %v", res.Title, err)
	}
	write(filepath.Join("MixedDownloads", "Jujutsu Kaisen S01E01.mkv"))
	write(filepath.Join("MixedDownloads", "Attack on Titan S01E01.mkv"))
	if res, err := scanFolderContents(filepath.Join(root, "MixedDownloads")); err != nil || res.Title != "" {
		t.Fatalf("multi-series scan = %q, %v", res.Title, err)
	}
	moviePath := write(filepath.Join("Movies", "One Piece Film Red (2022).mkv"))
	if res := scanSelectedFiles([]string{moviePath}); res.Title != "One Piece Film Red" || !res.NeedsMetadata {
		t.Fatalf("movie scan = %+v", res)
	}
	write(filepath.Join("Chainsaw Man", "Season 1", "01 - Dog and Chainsaw.mkv"))
	write(filepath.Join("Chainsaw Man", "Season 1", "02 - Arrival in Tokyo.mkv"))
	if res, err := scanFolderContents(filepath.Join(root, "Chainsaw Man", "Season 1")); err != nil || res.Title != "Chainsaw Man" {
		t.Fatalf("numbered episode scan = %q, %v", res.Title, err)
	}
}
func TestParseReleaseFilenameSupportsYearBasedSeasonsAndRejectsResolutions(t *testing.T) {
	cases := []struct {
		name            string
		season, episode int
	}{
		{"S1999E01 - I'm Luffy! The Man Who Will Become the Pirate King!.mkv", 1999, 1},
		{"S2002E01 - Enter Naruto Uzumaki!.mkv", 2002, 1},
		{"S2007E01 - Homecoming.mkv", 2007, 1},
		{"Naruto S2003E14 - Title.mkv", 2003, 14},
	}
	for _, c := range cases {
		p := parseReleaseFilename(c.name)
		if p.Season != c.season || p.Episode != c.episode || p.Kind != "season-episode" || p.Confidence != "high" {
			t.Fatalf("%s => %+v", c.name, p)
		}
	}
	res := parseReleaseFilename("Show 1920x1080.mkv")
	if res.Season != 0 || res.Kind == "season-episode" {
		t.Fatalf("1920x1080 misparsed as season: %+v", res)
	}
}
func TestBuildPreviewPreservesPerSeasonEpisodeNumbersAcrossMixedSeasons(t *testing.T) {
	app := NewApp("test")
	format := "{series_title} S{season:02} E{episode:02} - {episode_title}"

	mixed := func() []FileRow {
		return []FileRow{
			{Original: "S01E23.mkv", DetectedSeason: 1, DetectedEpisode: 23, Episode: 23},
			{Original: "S01E24.mkv", DetectedSeason: 1, DetectedEpisode: 24, Episode: 24},
			{Original: "S02E01.mkv", DetectedSeason: 2, DetectedEpisode: 1, Episode: 1},
			{Original: "S02E02.mkv", DetectedSeason: 2, DetectedEpisode: 2, Episode: 2},
			{Original: "S03E05.mkv", DetectedSeason: 3, DetectedEpisode: 5, Episode: 5},
			{Original: "S03E07.mkv", DetectedSeason: 3, DetectedEpisode: 7, Episode: 7},
		}
	}

	// Season 1 first (starts at 23), first=1 must NOT shift or clamp S02/S03 to E01.
	got := app.BuildPreview(mixed(), "Jujutsu Kaisen", 1, 1, format, false)
	want := []string{
		"Jujutsu Kaisen S01 E23 - Episode 23.mkv",
		"Jujutsu Kaisen S01 E24 - Episode 24.mkv",
		"Jujutsu Kaisen S02 E01 - Episode 1.mkv",
		"Jujutsu Kaisen S02 E02 - Episode 2.mkv",
		"Jujutsu Kaisen S03 E05 - Episode 5.mkv",
		"Jujutsu Kaisen S03 E07 - Episode 7.mkv",
	}
	for i, w := range want {
		if got[i].NewName != w {
			t.Fatalf("S01-first row %d = %q, want %q", i, got[i].NewName, w)
		}
	}

	// Reordered with Season 2 first and first=5 must preserve every row's own episode.
	reordered := []FileRow{
		{Original: "S02E01.mkv", DetectedSeason: 2, DetectedEpisode: 1, Episode: 1},
		{Original: "S02E02.mkv", DetectedSeason: 2, DetectedEpisode: 2, Episode: 2},
		{Original: "S01E23.mkv", DetectedSeason: 1, DetectedEpisode: 23, Episode: 23},
		{Original: "S03E07.mkv", DetectedSeason: 3, DetectedEpisode: 7, Episode: 7},
		{Original: "S03E05.mkv", DetectedSeason: 3, DetectedEpisode: 5, Episode: 5},
	}
	gotReordered := app.BuildPreview(reordered, "Jujutsu Kaisen", 2, 5, format, false)
	wantReordered := []int{1, 2, 23, 7, 5}
	for i, ep := range wantReordered {
		if gotReordered[i].Episode != ep {
			t.Fatalf("reordered row %d episode = %d, want %d (%q)", i, gotReordered[i].Episode, ep, gotReordered[i].NewName)
		}
	}

	// Year-based multi-season preview preserves each season's episodes across boundary.
	yearRows := []FileRow{
		{Original: "S2002E13.mkv", DetectedSeason: 2002, DetectedEpisode: 13, Episode: 13},
		{Original: "S2003E01.mkv", DetectedSeason: 2003, DetectedEpisode: 1, Episode: 1},
	}
	gotYear := app.BuildPreview(yearRows, "Naruto", 2002, 1, format, false)
	if gotYear[0].NewName != "Naruto S2002 E13 - Episode 13.mkv" || gotYear[1].NewName != "Naruto S2003 E01 - Episode 1.mkv" {
		t.Fatalf("year-based preview = %q, %q", gotYear[0].NewName, gotYear[1].NewName)
	}

	// Single-season import MUST preserve manual First Episode offset and gaps.
	single := []FileRow{
		{Original: "S01E15.mkv", DetectedSeason: 1, DetectedEpisode: 15, Episode: 15},
		{Original: "S01E16.mkv", DetectedSeason: 1, DetectedEpisode: 16, Episode: 16},
		{Original: "S01E18.mkv", DetectedSeason: 1, DetectedEpisode: 18, Episode: 18},
	}
	gotSingle := app.BuildPreview(single, "Show", 1, 1, format, false)
	if gotSingle[0].Episode != 1 || gotSingle[1].Episode != 2 || gotSingle[2].Episode != 4 {
		t.Fatalf("single-season manual offset broken: %+v", gotSingle)
	}
}

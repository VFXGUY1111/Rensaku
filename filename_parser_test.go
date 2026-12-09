package main

import "testing"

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

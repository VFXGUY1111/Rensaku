package metadata

import "testing"

func TestResolveVerifiedTVmazeFallbackAcceptsOneStrictMatch(t *testing.T) {
	request := episodeTitleFallbackRequest{
		Titles:       []string{"Jujutsu Kaisen", "Sorcery Fight"},
		Year:         "2020",
		EpisodeCount: 24,
	}
	hits := []SearchHit{
		{ID: "100", Title: "Jujutsu Kaisen", Year: "2020", Provider: "TVmaze"},
		{ID: "200", Title: "Jujutsu Kaisen", Year: "2023", Provider: "TVmaze"},
	}
	seasons := map[string][]SeasonDetail{
		"100": {{Season: 1, Episodes: 24}},
		"200": {{Season: 1, Episodes: 47}},
	}

	match, err := resolveVerifiedTVmazeFallback(request, hits, seasons)
	if err != nil {
		t.Fatalf("resolve fallback: %v", err)
	}
	if match.Hit.ID != "100" || match.Season.Season != 1 {
		t.Fatalf("match = %+v", match)
	}
}

func TestResolveVerifiedTVmazeFallbackAcceptsAlternativeTitle(t *testing.T) {
	request := episodeTitleFallbackRequest{Titles: []string{"Shingeki no Kyojin", "Attack on Titan"}, Year: "2013", EpisodeCount: 25}
	hits := []SearchHit{{ID: "10", Title: "Attack on Titan", Year: "2013", Provider: "TVmaze"}}
	seasons := map[string][]SeasonDetail{"10": {{Season: 1, Episodes: 25}}}

	if _, err := resolveVerifiedTVmazeFallback(request, hits, seasons); err != nil {
		t.Fatalf("alternative title should match: %v", err)
	}
}

func TestResolveVerifiedTVmazeFallbackRejectsWrongYear(t *testing.T) {
	request := episodeTitleFallbackRequest{Titles: []string{"Example"}, Year: "2020", EpisodeCount: 12}
	hits := []SearchHit{{ID: "10", Title: "Example", Year: "2021", Provider: "TVmaze"}}
	seasons := map[string][]SeasonDetail{"10": {{Season: 1, Episodes: 12}}}

	if _, err := resolveVerifiedTVmazeFallback(request, hits, seasons); err == nil {
		t.Fatal("expected wrong year to be rejected")
	}
}

func TestResolveVerifiedTVmazeFallbackRejectsWrongEpisodeCount(t *testing.T) {
	request := episodeTitleFallbackRequest{Titles: []string{"Example"}, Year: "2020", EpisodeCount: 12}
	hits := []SearchHit{{ID: "10", Title: "Example", Year: "2020", Provider: "TVmaze"}}
	seasons := map[string][]SeasonDetail{"10": {{Season: 1, Episodes: 24}}}

	if _, err := resolveVerifiedTVmazeFallback(request, hits, seasons); err == nil {
		t.Fatal("expected wrong episode count to be rejected")
	}
}

func TestResolveVerifiedTVmazeFallbackRejectsAmbiguousMatches(t *testing.T) {
	request := episodeTitleFallbackRequest{Titles: []string{"Example"}, Year: "2020", EpisodeCount: 12}
	hits := []SearchHit{
		{ID: "10", Title: "Example", Year: "2020", Provider: "TVmaze"},
		{ID: "20", Title: "Example", Year: "2020", Provider: "TVmaze"},
	}
	seasons := map[string][]SeasonDetail{
		"10": {{Season: 1, Episodes: 12}},
		"20": {{Season: 1, Episodes: 12}},
	}

	if _, err := resolveVerifiedTVmazeFallback(request, hits, seasons); err == nil {
		t.Fatal("expected ambiguity to be rejected")
	}
}

func TestValidateCompleteEpisodeTitles(t *testing.T) {
	complete := []EpisodeInfo{{Number: 1, Title: "One"}, {Number: 2, Title: "Two"}}
	if err := validateCompleteEpisodeTitles(complete, 2); err != nil {
		t.Fatalf("complete titles rejected: %v", err)
	}

	incomplete := []EpisodeInfo{{Number: 1, Title: "One"}, {Number: 3, Title: "Three"}}
	if err := validateCompleteEpisodeTitles(incomplete, 3); err == nil {
		t.Fatal("expected missing episode to be rejected")
	}
}

func TestNormalizeEpisodeFallbackTitle(t *testing.T) {
	if got := normalizeEpisodeFallbackTitle("Jujutsu Kaisen: Season 1!"); got != "jujutsu kaisen season 1" {
		t.Fatalf("normalized title = %q", got)
	}
}

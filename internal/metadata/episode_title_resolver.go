package metadata

import (
	"fmt"
	"strings"
	"unicode"
)

type episodeTitleFallbackRequest struct {
	Titles       []string
	Year         string
	EpisodeCount int
}

type verifiedTVmazeFallback struct {
	Hit    SearchHit
	Season SeasonDetail
}

func resolveVerifiedTVmazeFallback(request episodeTitleFallbackRequest, hits []SearchHit, seasonsByShow map[string][]SeasonDetail) (verifiedTVmazeFallback, error) {
	if request.EpisodeCount <= 0 {
		return verifiedTVmazeFallback{}, fmt.Errorf("the source release has no verified episode count")
	}

	acceptedTitles := make(map[string]struct{})
	for _, title := range request.Titles {
		if normalized := normalizeEpisodeFallbackTitle(title); normalized != "" {
			acceptedTitles[normalized] = struct{}{}
		}
	}
	if len(acceptedTitles) == 0 {
		return verifiedTVmazeFallback{}, fmt.Errorf("the source release has no usable title")
	}

	matches := make([]verifiedTVmazeFallback, 0, 1)
	seen := make(map[string]struct{})
	for _, hit := range hits {
		if !strings.EqualFold(strings.TrimSpace(hit.Provider), "TVmaze") {
			continue
		}
		if _, ok := acceptedTitles[normalizeEpisodeFallbackTitle(hit.Title)]; !ok {
			continue
		}
		if request.Year != "" && hit.Year != "" && request.Year != hit.Year {
			continue
		}

		for _, season := range seasonsByShow[hit.ID] {
			if season.Season <= 0 || season.Episodes != request.EpisodeCount {
				continue
			}
			key := fmt.Sprintf("%s:%d", hit.ID, season.Season)
			if _, ok := seen[key]; ok {
				continue
			}
			seen[key] = struct{}{}
			matches = append(matches, verifiedTVmazeFallback{Hit: hit, Season: season})
		}
	}

	if len(matches) == 0 {
		return verifiedTVmazeFallback{}, fmt.Errorf("no TVmaze release matched the title, year, and episode count")
	}
	if len(matches) != 1 {
		return verifiedTVmazeFallback{}, fmt.Errorf("multiple TVmaze releases matched; no episode titles were applied")
	}
	return matches[0], nil
}

func validateCompleteEpisodeTitles(episodes []EpisodeInfo, expected int) error {
	if expected <= 0 || len(episodes) != expected {
		return fmt.Errorf("episode title coverage is incomplete: received %d of %d", len(episodes), expected)
	}
	seen := make(map[int]struct{}, len(episodes))
	for _, episode := range episodes {
		if episode.Number < 1 || episode.Number > expected || strings.TrimSpace(episode.Title) == "" {
			return fmt.Errorf("episode numbering or titles are incomplete")
		}
		if _, exists := seen[episode.Number]; exists {
			return fmt.Errorf("episode %d was returned more than once", episode.Number)
		}
		seen[episode.Number] = struct{}{}
	}
	for number := 1; number <= expected; number++ {
		if _, ok := seen[number]; !ok {
			return fmt.Errorf("episode %d is missing", number)
		}
	}
	return nil
}

func normalizeEpisodeFallbackTitle(value string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return unicode.ToLower(r)
		}
		return ' '
	}, value)), " ")
}

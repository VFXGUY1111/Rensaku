package metadata

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

const anilistGraphQLURL = "https://graphql.anilist.co"

var (
	anilistBreakPattern         = regexp.MustCompile(`(?i)<br\s*/?>`)
	anilistSeasonPattern        = regexp.MustCompile(`(?i)\bseason\s+(\d+)\b`)
	anilistOrdinalSeasonPattern = regexp.MustCompile(`(?i)\b(\d+)(?:st|nd|rd|th)\s+season\b`)
)

type AniList struct {
	client *Client
	url    string
}

func NewAniList(client *Client) *AniList {
	if client == nil {
		client = NewClient(nil)
	}
	return &AniList{client: client, url: anilistGraphQLURL}
}

func newAniListWithURL(client *Client, endpoint string) *AniList {
	provider := NewAniList(client)
	provider.url = endpoint
	return provider
}

func (p *AniList) Name() string { return "AniList" }

func (p *AniList) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true}
}

func (p *AniList) Validate(context.Context, Credentials) error { return nil }

func (p *AniList) Search(ctx context.Context, query string, _ Credentials) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	const graphql = `query ($search: String!) {
  Page(page: 1, perPage: 20) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
      id
      title { romaji english native }
      format status genres countryOfOrigin
      description(asHtml: false)
      seasonYear episodes duration
      startDate { year month day }
      endDate { year month day }
      coverImage { extraLarge large medium }
      streamingEpisodes { title thumbnail url site }
    }
  }
}`
	var response struct {
		Data struct {
			Page struct {
				Media []anilistMedia `json:"media"`
			} `json:"Page"`
		} `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := p.graphql(ctx, graphql, map[string]any{"search": query}, "search", &response); err != nil {
		return nil, err
	}
	if len(response.Errors) > 0 {
		return nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "search", Err: fmt.Errorf("%s", response.Errors[0].Message)}
	}
	result := make([]SearchHit, 0, len(response.Data.Page.Media))
	for _, item := range response.Data.Page.Media {
		if item.ID <= 0 || item.Format == "MOVIE" {
			continue
		}
		title := preferredAniListTitle(item.Title)
		if title == "" {
			continue
		}
		year := ""
		if item.SeasonYear > 0 {
			year = strconv.Itoa(item.SeasonYear)
		} else if item.StartDate.Year > 0 {
			year = strconv.Itoa(item.StartDate.Year)
		}
		result = append(result, SearchHit{
			ID:           strconv.Itoa(item.ID),
			Title:        title,
			Year:         year,
			Provider:     p.Name(),
			Poster:       item.CoverImage.best(),
			Summary:      cleanAniListDescription(item.Description),
			ContentType:  "Anime",
			MediaType:    formatAniListLabel(item.Format),
			Language:     strings.TrimSpace(item.CountryOfOrigin),
			Genres:       item.Genres,
			Status:       formatAniListLabel(item.Status),
			Premiered:    item.StartDate.String(),
			Ended:        item.EndDate.String(),
			SeasonCount:  1,
			EpisodeCount: item.Episodes,
			Runtime:      item.Duration,
		})
	}
	return result, nil
}

func (p *AniList) LoadSeasons(ctx context.Context, id string, credentials Credentials) ([]int, error) {
	item, err := p.loadMedia(ctx, id)
	if err != nil {
		return nil, err
	}
	if item.Episodes <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons", Err: fmt.Errorf("episode count is unavailable")}
	}
	return []int{aniListSeasonNumber(item.Title)}, nil
}

func (p *AniList) LoadSeasonDetails(ctx context.Context, id string, credentials Credentials) ([]SeasonDetail, error) {
	item, err := p.loadMedia(ctx, id)
	if err != nil {
		return nil, err
	}
	if item.Episodes <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details", Err: fmt.Errorf("episode count is unavailable")}
	}
	year := ""
	if item.SeasonYear > 0 {
		year = strconv.Itoa(item.SeasonYear)
	} else if item.StartDate.Year > 0 {
		year = strconv.Itoa(item.StartDate.Year)
	}
	seasonNumber := aniListSeasonNumber(item.Title)
	return []SeasonDetail{{
		Season:    seasonNumber,
		Name:      fmt.Sprintf("Season %d", seasonNumber),
		Episodes:  item.Episodes,
		Year:      year,
		Premiered: item.StartDate.String(),
		Ended:     item.EndDate.String(),
		Poster:    item.CoverImage.best(),
		Summary:   cleanAniListDescription(item.Description),
	}}, nil
}

func (p *AniList) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	item, err := p.loadMedia(ctx, id)
	if err != nil {
		return nil, err
	}
	expectedSeason := aniListSeasonNumber(item.Title)
	if season != expectedSeason {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("selected entry represents season %d", expectedSeason)}
	}

	result := make([]EpisodeInfo, 0, len(item.StreamingEpisodes))
	seen := make(map[int]struct{})
	for _, episode := range item.StreamingEpisodes {
		number, title, ok := parseAniListEpisodeTitle(episode.Title)
		if !ok || number <= 0 {
			continue
		}
		if _, duplicate := seen[number]; duplicate {
			continue
		}
		seen[number] = struct{}{}
		result = append(result, EpisodeInfo{Number: number, Title: title})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Number < result[j].Number })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("AniList has no legal-streaming episode titles for this entry")}
	}
	if item.Episodes > 0 && len(result) != item.Episodes {
		return nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: "load episodes",
			Err:       fmt.Errorf("AniList returned %d streaming episode titles, but this entry contains %d episodes", len(result), item.Episodes),
		}
	}
	for index, episode := range result {
		expected := index + 1
		if episode.Number != expected {
			return nil, &ProviderError{
				Code:      ErrorBadResponse,
				Provider:  p.Name(),
				Operation: "load episodes",
				Err:       fmt.Errorf("AniList episode numbering is incomplete: expected episode %d, received episode %d", expected, episode.Number),
			}
		}
	}
	return result, nil
}

func (p *AniList) loadMedia(ctx context.Context, id string) (anilistMedia, error) {
	mediaID, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || mediaID <= 0 {
		return anilistMedia{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load media", Err: fmt.Errorf("invalid AniList ID")}
	}
	const graphql = `query ($id: Int!) {
  Media(id: $id, type: ANIME) {
    id title { romaji english native }
    format status genres countryOfOrigin
    description(asHtml: false)
    seasonYear episodes duration
    startDate { year month day }
    endDate { year month day }
    coverImage { extraLarge large medium }
    streamingEpisodes { title thumbnail url site }
  }
}`
	var response struct {
		Data struct {
			Media anilistMedia `json:"Media"`
		} `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := p.graphql(ctx, graphql, map[string]any{"id": mediaID}, "load media", &response); err != nil {
		return anilistMedia{}, err
	}
	if len(response.Errors) > 0 {
		return anilistMedia{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load media", Err: fmt.Errorf("%s", response.Errors[0].Message)}
	}
	if response.Data.Media.ID <= 0 {
		return anilistMedia{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "load media"}
	}
	return response.Data.Media, nil
}

func (p *AniList) graphql(ctx context.Context, query string, variables map[string]any, operation string, target any) error {
	body := map[string]any{"query": query, "variables": variables}
	if err := p.client.DoJSONBody(ctx, http.MethodPost, p.url, p.Name()+" "+operation, nil, body, target); err != nil {
		if providerError, ok := err.(*ProviderError); ok {
			providerError.Provider = p.Name()
		}
		return err
	}
	return nil
}

type anilistMedia struct {
	ID    int `json:"id"`
	Title struct {
		Romaji  string `json:"romaji"`
		English string `json:"english"`
		Native  string `json:"native"`
	} `json:"title"`
	Format            string                    `json:"format"`
	Status            string                    `json:"status"`
	Genres            []string                  `json:"genres"`
	CountryOfOrigin   string                    `json:"countryOfOrigin"`
	Description       string                    `json:"description"`
	SeasonYear        int                       `json:"seasonYear"`
	Episodes          int                       `json:"episodes"`
	Duration          int                       `json:"duration"`
	StartDate         anilistDate               `json:"startDate"`
	EndDate           anilistDate               `json:"endDate"`
	CoverImage        anilistCoverImage         `json:"coverImage"`
	StreamingEpisodes []anilistStreamingEpisode `json:"streamingEpisodes"`
}

type anilistDate struct {
	Year  int `json:"year"`
	Month int `json:"month"`
	Day   int `json:"day"`
}

func (d anilistDate) String() string {
	if d.Year <= 0 {
		return ""
	}
	if d.Month <= 0 {
		return fmt.Sprintf("%04d", d.Year)
	}
	if d.Day <= 0 {
		return fmt.Sprintf("%04d-%02d", d.Year, d.Month)
	}
	return fmt.Sprintf("%04d-%02d-%02d", d.Year, d.Month, d.Day)
}

type anilistStreamingEpisode struct {
	Title     string `json:"title"`
	Thumbnail string `json:"thumbnail"`
	URL       string `json:"url"`
	Site      string `json:"site"`
}

var anilistEpisodeTitlePattern = regexp.MustCompile(`(?i)^\s*episode\s+(\d+)\s*(?:[-–—:]\s*)?(.*?)\s*$`)

func parseAniListEpisodeTitle(value string) (int, string, bool) {
	match := anilistEpisodeTitlePattern.FindStringSubmatch(strings.TrimSpace(value))
	if len(match) != 3 {
		return 0, "", false
	}
	number, err := strconv.Atoi(match[1])
	if err != nil || number <= 0 {
		return 0, "", false
	}
	title := strings.TrimSpace(match[2])
	if title == "" {
		title = fmt.Sprintf("Episode %d", number)
	}
	return number, title, true
}

type anilistCoverImage struct {
	ExtraLarge string `json:"extraLarge"`
	Large      string `json:"large"`
	Medium     string `json:"medium"`
}

func (image anilistCoverImage) best() string {
	for _, value := range []string{image.ExtraLarge, image.Large, image.Medium} {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}
	return ""
}

func preferredAniListTitle(title struct {
	Romaji  string `json:"romaji"`
	English string `json:"english"`
	Native  string `json:"native"`
}) string {
	english := strings.TrimSpace(title.English)
	romaji := strings.TrimSpace(title.Romaji)
	native := strings.TrimSpace(title.Native)

	if english != "" {
		if romaji != "" && isUppercaseAniListBaseTitle(english) {
			return mergeAniListEnglishTitleCasing(english, romaji)
		}
		return english
	}
	if romaji != "" {
		return romaji
	}
	return native
}

func aniListSeasonNumber(title struct {
	Romaji  string `json:"romaji"`
	English string `json:"english"`
	Native  string `json:"native"`
}) int {
	for _, value := range []string{title.English, title.Romaji} {
		value = strings.TrimSpace(value)
		for _, pattern := range []*regexp.Regexp{anilistSeasonPattern, anilistOrdinalSeasonPattern} {
			match := pattern.FindStringSubmatch(value)
			if len(match) == 2 {
				if number, err := strconv.Atoi(match[1]); err == nil && number > 0 {
					return number
				}
			}
		}
	}
	return 1
}

func mergeAniListEnglishTitleCasing(english, romaji string) string {
	english = strings.TrimSpace(english)
	romaji = strings.TrimSpace(romaji)

	englishBaseEnd := len(english)
	for _, pattern := range []*regexp.Regexp{
		anilistSeasonPattern,
		anilistOrdinalSeasonPattern,
	} {
		if location := pattern.FindStringIndex(english); location != nil &&
			location[0] < englishBaseEnd {
			englishBaseEnd = location[0]
		}
	}

	englishBase := strings.TrimSpace(english[:englishBaseEnd])
	englishSuffix := strings.TrimSpace(english[englishBaseEnd:])

	if englishBase == "" || romaji == "" {
		return english
	}

	casedBase := englishBase
	if len(romaji) >= len(englishBase) {
		romajiPrefix := romaji[:len(englishBase)]
		if strings.EqualFold(romajiPrefix, englishBase) {
			casedBase = romajiPrefix
		}
	}

	if englishSuffix == "" {
		return casedBase
	}

	return casedBase + " " + englishSuffix
}

func isUppercaseAniListBaseTitle(value string) bool {
	baseTitle := strings.TrimSpace(value)
	for _, pattern := range []*regexp.Regexp{anilistSeasonPattern, anilistOrdinalSeasonPattern} {
		if location := pattern.FindStringIndex(baseTitle); location != nil {
			baseTitle = strings.TrimSpace(baseTitle[:location[0]])
			break
		}
	}

	hasLetters := false
	for _, character := range baseTitle {
		if character >= 'A' && character <= 'Z' || character >= 'a' && character <= 'z' {
			hasLetters = true
			if character >= 'a' && character <= 'z' {
				return false
			}
		}
	}
	return hasLetters
}

func cleanAniListDescription(value string) string {
	value = anilistBreakPattern.ReplaceAllString(value, " ")
	return stripHTML(value)
}

func formatAniListLabel(value string) string {
	value = strings.TrimSpace(value)
	switch value {
	case "TV", "OVA", "ONA":
		return value
	}
	if value == "" {
		return ""
	}
	parts := strings.Split(strings.ToLower(value), "_")
	for index := range parts {
		if parts[index] != "" {
			parts[index] = strings.ToUpper(parts[index][:1]) + parts[index][1:]
		}
	}
	return strings.Join(parts, " ")
}

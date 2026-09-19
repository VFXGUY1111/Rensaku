package metadata

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

const kitsuAPIBaseURL = "https://kitsu.io/api/edge"

var (
	kitsuSeasonPattern  = regexp.MustCompile(`(?i)\bseason\s+(\d+)\b`)
	kitsuOrdinalPattern = regexp.MustCompile(`(?i)\b(\d+)(?:st|nd|rd|th)\s+season\b`)
	kitsuPartPattern    = regexp.MustCompile(`(?i)\b(?:part|cour)\s+(\d+)\b`)
)

type Kitsu struct {
	client  *Client
	baseURL string
}

func NewKitsu(client *Client) *Kitsu {
	if client == nil {
		client = NewClient(nil)
	}
	return &Kitsu{client: client, baseURL: kitsuAPIBaseURL}
}

func newKitsuWithBaseURL(client *Client, baseURL string) *Kitsu {
	provider := NewKitsu(client)
	provider.baseURL = strings.TrimRight(baseURL, "/")
	return provider
}

func (p *Kitsu) Name() string { return "Kitsu" }

func (p *Kitsu) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true}
}

func (p *Kitsu) Validate(context.Context, Credentials) error { return nil }

func (p *Kitsu) Search(ctx context.Context, query string, _ Credentials) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}

	values := url.Values{}
	values.Set("filter[text]", query)
	values.Set("page[limit]", "20")
	var response kitsuResponse
	if err := p.getJSON(ctx, "/anime?"+values.Encode(), "search", &response); err != nil {
		return nil, err
	}

	result := make([]SearchHit, 0, len(response.Data))
	for _, item := range response.Data {
		if strings.EqualFold(strings.TrimSpace(item.Attributes.Subtype), "movie") {
			continue
		}
		hit, ok := kitsuSearchHit(item)
		if ok {
			result = append(result, hit)
		}
	}
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "search"}
	}
	return result, nil
}

func (p *Kitsu) LoadSeasons(ctx context.Context, id string, _ Credentials) ([]int, error) {
	item, err := p.loadAnime(ctx, id, "load seasons")
	if err != nil {
		return nil, err
	}
	if item.Attributes.EpisodeCount <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons", Err: fmt.Errorf("episode count is unavailable")}
	}
	return []int{kitsuSeasonNumber(item.Attributes)}, nil
}

func (p *Kitsu) LoadSeasonDetails(ctx context.Context, id string, _ Credentials) ([]SeasonDetail, error) {
	item, err := p.loadAnime(ctx, id, "load season details")
	if err != nil {
		return nil, err
	}
	attributes := item.Attributes
	if attributes.EpisodeCount <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details", Err: fmt.Errorf("episode count is unavailable")}
	}
	season := kitsuSeasonNumber(attributes)
	return []SeasonDetail{{
		Season:    season,
		Name:      fmt.Sprintf("Season %d", season),
		Episodes:  attributes.EpisodeCount,
		Year:      kitsuYear(attributes.StartDate),
		Premiered: strings.TrimSpace(attributes.StartDate),
		Ended:     strings.TrimSpace(attributes.EndDate),
		Poster:    attributes.PosterImage.best(),
		Summary:   strings.TrimSpace(attributes.Synopsis),
	}}, nil
}

func (p *Kitsu) LoadEpisodes(ctx context.Context, id string, season int, _ Credentials) ([]EpisodeInfo, error) {
	item, err := p.loadAnime(ctx, id, "load episodes")
	if err != nil {
		return nil, err
	}
	expectedSeason := kitsuSeasonNumber(item.Attributes)
	if season != expectedSeason {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("selected entry represents season %d", expectedSeason)}
	}

	nextURL := p.baseURL + "/anime/" + url.PathEscape(strings.TrimSpace(id)) + "/episodes?page%5Blimit%5D=20&page%5Boffset%5D=0"
	result := make([]EpisodeInfo, 0, item.Attributes.EpisodeCount)
	seen := make(map[int]struct{})

	for nextURL != "" {
		var response kitsuEpisodeResponse
		if err := p.getAbsoluteJSON(ctx, nextURL, "load episodes", &response); err != nil {
			return nil, err
		}
		for _, episode := range response.Data {
			number := episode.Attributes.Number
			title := preferredKitsuEpisodeTitle(episode.Attributes)
			if number <= 0 || title == "" {
				continue
			}
			if _, duplicate := seen[number]; duplicate {
				return nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("Kitsu returned duplicate episode %d", number)}
			}
			seen[number] = struct{}{}
			result = append(result, EpisodeInfo{Number: number, Title: title})
		}
		nextURL = strings.TrimSpace(response.Links.Next)
	}

	sort.Slice(result, func(i, j int) bool { return result[i].Number < result[j].Number })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("Kitsu returned no titled episodes")}
	}
	if item.Attributes.EpisodeCount > 0 && len(result) != item.Attributes.EpisodeCount {
		return nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("Kitsu returned %d episode titles, but this entry contains %d episodes", len(result), item.Attributes.EpisodeCount)}
	}
	for index, episode := range result {
		expected := index + 1
		if episode.Number != expected {
			return nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("Kitsu episode numbering is incomplete: expected episode %d, received episode %d", expected, episode.Number)}
		}
	}
	return result, nil
}

func (p *Kitsu) loadAnime(ctx context.Context, id, operation string) (kitsuResource, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return kitsuResource{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: fmt.Errorf("invalid Kitsu ID")}
	}
	if _, err := strconv.ParseInt(id, 10, 64); err != nil {
		return kitsuResource{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: fmt.Errorf("invalid Kitsu ID")}
	}
	var response struct {
		Data kitsuResource `json:"data"`
	}
	if err := p.getJSON(ctx, "/anime/"+url.PathEscape(id), operation, &response); err != nil {
		return kitsuResource{}, err
	}
	if strings.TrimSpace(response.Data.ID) == "" {
		return kitsuResource{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: operation}
	}
	return response.Data, nil
}

func (p *Kitsu) getJSON(ctx context.Context, path, operation string, target any) error {
	return p.getAbsoluteJSON(ctx, p.baseURL+path, operation, target)
}

func (p *Kitsu) getAbsoluteJSON(ctx context.Context, requestURL, operation string, target any) error {
	headers := make(http.Header)
	headers.Set("Accept", "application/vnd.api+json")
	headers.Set("Content-Type", "application/vnd.api+json")
	if err := p.client.DoJSON(ctx, http.MethodGet, requestURL, "Kitsu "+operation, headers, target); err != nil {
		if providerError, ok := err.(*ProviderError); ok {
			providerError.Provider = p.Name()
			providerError.Operation = operation
		}
		return err
	}
	return nil
}

type kitsuResponse struct {
	Data []kitsuResource `json:"data"`
}

type kitsuEpisodeResponse struct {
	Data  []kitsuEpisodeResource `json:"data"`
	Links struct {
		Next string `json:"next"`
	} `json:"links"`
}

type kitsuEpisodeResource struct {
	ID         string                 `json:"id"`
	Attributes kitsuEpisodeAttributes `json:"attributes"`
}

type kitsuEpisodeAttributes struct {
	Number         int    `json:"number"`
	CanonicalTitle string `json:"canonicalTitle"`
	Titles         struct {
		English         string `json:"en"`
		EnglishJapanese string `json:"en_jp"`
		Japanese        string `json:"ja_jp"`
	} `json:"titles"`
}

type kitsuResource struct {
	ID         string          `json:"id"`
	Type       string          `json:"type"`
	Attributes kitsuAttributes `json:"attributes"`
}

type kitsuAttributes struct {
	CanonicalTitle string `json:"canonicalTitle"`
	Titles         struct {
		English         string `json:"en"`
		EnglishJapanese string `json:"en_jp"`
		Japanese        string `json:"ja_jp"`
	} `json:"titles"`
	Synopsis      string           `json:"synopsis"`
	StartDate     string           `json:"startDate"`
	EndDate       string           `json:"endDate"`
	Status        string           `json:"status"`
	Subtype       string           `json:"subtype"`
	EpisodeCount  int              `json:"episodeCount"`
	EpisodeLength int              `json:"episodeLength"`
	PosterImage   kitsuPosterImage `json:"posterImage"`
}

type kitsuPosterImage struct {
	Original string `json:"original"`
	Large    string `json:"large"`
	Medium   string `json:"medium"`
	Small    string `json:"small"`
	Tiny     string `json:"tiny"`
}

func (image kitsuPosterImage) best() string {
	for _, value := range []string{image.Original, image.Large, image.Medium, image.Small, image.Tiny} {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}
	return ""
}

func kitsuSearchHit(item kitsuResource) (SearchHit, bool) {
	attributes := item.Attributes
	title := preferredKitsuTitle(attributes)
	id := strings.TrimSpace(item.ID)
	if id == "" || title == "" {
		return SearchHit{}, false
	}
	return SearchHit{
		ID:           id,
		Title:        title,
		Year:         kitsuYear(attributes.StartDate),
		Provider:     "Kitsu",
		Poster:       attributes.PosterImage.best(),
		Summary:      strings.TrimSpace(attributes.Synopsis),
		ContentType:  "Anime",
		MediaType:    formatKitsuLabel(attributes.Subtype),
		Status:       formatKitsuLabel(attributes.Status),
		Premiered:    strings.TrimSpace(attributes.StartDate),
		Ended:        strings.TrimSpace(attributes.EndDate),
		SeasonCount:  1,
		EpisodeCount: attributes.EpisodeCount,
		Runtime:      attributes.EpisodeLength,
	}, true
}

func preferredKitsuTitle(attributes kitsuAttributes) string {
	for _, value := range []string{
		attributes.Titles.English,
		attributes.Titles.EnglishJapanese,
		attributes.CanonicalTitle,
		attributes.Titles.Japanese,
	} {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}
	return ""
}

func kitsuSeasonNumber(attributes kitsuAttributes) int {
	for _, value := range []string{
		attributes.Titles.English,
		attributes.Titles.EnglishJapanese,
		attributes.CanonicalTitle,
	} {
		for _, pattern := range []*regexp.Regexp{kitsuSeasonPattern, kitsuOrdinalPattern, kitsuPartPattern} {
			match := pattern.FindStringSubmatch(strings.TrimSpace(value))
			if len(match) == 2 {
				if number, err := strconv.Atoi(match[1]); err == nil && number > 0 {
					return number
				}
			}
		}
	}
	return 1
}

func kitsuYear(value string) string {
	value = strings.TrimSpace(value)
	if len(value) >= 4 {
		if _, err := strconv.Atoi(value[:4]); err == nil {
			return value[:4]
		}
	}
	return ""
}

func formatKitsuLabel(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	upper := strings.ToUpper(value)
	if upper == "TV" || upper == "OVA" || upper == "ONA" {
		return upper
	}
	return strings.ToUpper(value[:1]) + strings.ToLower(value[1:])
}

func preferredKitsuEpisodeTitle(attributes kitsuEpisodeAttributes) string {
	for _, value := range []string{
		attributes.Titles.English,
		attributes.Titles.EnglishJapanese,
		attributes.CanonicalTitle,
		attributes.Titles.Japanese,
	} {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}
	return ""
}

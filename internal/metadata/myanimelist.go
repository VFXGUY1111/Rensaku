package metadata

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

const myAnimeListAPIBaseURL = "https://api.myanimelist.net/v2"

type MyAnimeList struct {
	client  *Client
	baseURL string
	tvmaze  *TVmaze
}

func NewMyAnimeList(client *Client) *MyAnimeList {
	if client == nil {
		client = NewClient(nil)
	}
	return &MyAnimeList{client: client, baseURL: myAnimeListAPIBaseURL, tvmaze: NewTVmaze(client)}
}
func newMyAnimeListWithBaseURL(client *Client, baseURL string) *MyAnimeList {
	p := NewMyAnimeList(client)
	p.baseURL = strings.TrimRight(baseURL, "/")
	return p
}
func (p *MyAnimeList) Name() string { return "MyAnimeList" }
func (p *MyAnimeList) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, RequiresCredential: true}
}
func (p *MyAnimeList) Validate(ctx context.Context, c Credentials) error {
	if strings.TrimSpace(c.ClientID) == "" {
		return &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "validate"}
	}
	var response malListResponse
	return p.getJSON(ctx, "/anime?q=Naruto&limit=1", "validate", c, &response)
}
func (p *MyAnimeList) Search(ctx context.Context, query string, c Credentials) ([]SearchHit, error) {
	if strings.TrimSpace(c.ClientID) == "" {
		return nil, &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "search"}
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	values := url.Values{}
	values.Set("q", query)
	values.Set("limit", "20")
	values.Set("fields", "id,title,main_picture,alternative_titles,start_date,end_date,synopsis,media_type,status,genres,num_episodes,average_episode_duration,start_season,source")
	var response malListResponse
	if err := p.getJSON(ctx, "/anime?"+values.Encode(), "search", c, &response); err != nil {
		return nil, err
	}
	hits := make([]SearchHit, 0, len(response.Data))
	for _, entry := range response.Data {
		if hit, ok := malSearchHit(entry.Node); ok {
			hits = append(hits, hit)
		}
	}
	if len(hits) == 0 {
		return nil, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "search"}
	}
	return hits, nil
}
func (p *MyAnimeList) LoadSeasons(ctx context.Context, id string, c Credentials) ([]int, error) {
	item, err := p.loadAnime(ctx, id, c, "load seasons")
	if err != nil {
		return nil, err
	}
	if item.NumEpisodes <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons"}
	}
	return []int{malSeasonNumber(item)}, nil
}
func (p *MyAnimeList) LoadSeasonDetails(ctx context.Context, id string, c Credentials) ([]SeasonDetail, error) {
	item, err := p.loadAnime(ctx, id, c, "load season details")
	if err != nil {
		return nil, err
	}
	if item.NumEpisodes <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details"}
	}
	season := malSeasonNumber(item)
	return []SeasonDetail{{Season: season, Name: fmt.Sprintf("Season %d", season), Episodes: item.NumEpisodes, Year: malYear(item.StartDate), Premiered: item.StartDate, Ended: item.EndDate, Poster: item.MainPicture.best(), Summary: strings.TrimSpace(item.Synopsis)}}, nil
}
func (p *MyAnimeList) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	item, err := p.loadAnime(ctx, id, credentials, "load episode-title fallback")
	if err != nil {
		return nil, err
	}
	if season != malSeasonNumber(item) {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("selected season does not match the MyAnimeList release")}
	}
	return p.loadVerifiedTVmazeEpisodes(ctx, item)
}

func (p *MyAnimeList) loadVerifiedTVmazeEpisodes(ctx context.Context, item malAnime) ([]EpisodeInfo, error) {
	titles := append([]string{item.Title, item.AlternativeTitles.English, item.AlternativeTitles.Japanese}, item.AlternativeTitles.Synonyms...)
	uniqueQueries := make(map[string]string)
	for _, title := range titles {
		if normalized := normalizeEpisodeFallbackTitle(title); normalized != "" {
			uniqueQueries[normalized] = strings.TrimSpace(title)
		}
	}
	allHits := make([]SearchHit, 0)
	for _, query := range uniqueQueries {
		hits, searchErr := p.tvmaze.Search(ctx, query, Credentials{})
		if searchErr == nil {
			allHits = append(allHits, hits...)
		}
	}

	seasonsByShow := make(map[string][]SeasonDetail)
	seenShows := make(map[string]struct{})
	for _, hit := range allHits {
		if _, seen := seenShows[hit.ID]; seen {
			continue
		}
		seenShows[hit.ID] = struct{}{}
		details, detailErr := p.tvmaze.LoadSeasonDetails(ctx, hit.ID, Credentials{})
		if detailErr == nil {
			seasonsByShow[hit.ID] = details
		}
	}

	match, err := resolveVerifiedTVmazeFallback(episodeTitleFallbackRequest{
		Titles: titles, Year: malAnimeYear(item), EpisodeCount: item.NumEpisodes,
	}, allHits, seasonsByShow)
	if err != nil {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: err}
	}

	episodes, err := p.tvmaze.LoadEpisodes(ctx, match.Hit.ID, match.Season.Season, Credentials{})
	if err != nil {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("TVmaze fallback failed: %w", err)}
	}
	if err := validateCompleteEpisodeTitles(episodes, item.NumEpisodes); err != nil {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("TVmaze fallback was incomplete: %w", err)}
	}
	return episodes, nil
}
func (p *MyAnimeList) loadAnime(ctx context.Context, id string, c Credentials, operation string) (malAnime, error) {
	if strings.TrimSpace(c.ClientID) == "" {
		return malAnime{}, &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: operation}
	}
	id = strings.TrimSpace(id)
	number, err := strconv.Atoi(id)
	if err != nil || number <= 0 {
		return malAnime{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: fmt.Errorf("invalid MyAnimeList ID")}
	}
	fields := "id,title,main_picture,alternative_titles,start_date,end_date,synopsis,media_type,status,genres,num_episodes,average_episode_duration,start_season,source"
	var item malAnime
	if err := p.getJSON(ctx, "/anime/"+url.PathEscape(id)+"?fields="+url.QueryEscape(fields), operation, c, &item); err != nil {
		return malAnime{}, err
	}
	if item.ID <= 0 {
		return malAnime{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: operation}
	}
	return item, nil
}
func (p *MyAnimeList) getJSON(ctx context.Context, path, operation string, c Credentials, target any) error {
	headers := make(http.Header)
	headers.Set("X-MAL-CLIENT-ID", strings.TrimSpace(c.ClientID))
	err := p.client.DoJSON(ctx, http.MethodGet, p.baseURL+path, "MyAnimeList "+operation, headers, target)
	if pe, ok := err.(*ProviderError); ok {
		pe.Provider = p.Name()
		pe.Operation = operation
		if pe.Status == http.StatusUnauthorized || pe.Status == http.StatusForbidden {
			pe.Code = ErrorInvalidCredentials
		}
	}
	return err
}

type malListResponse struct {
	Data []struct {
		Node malAnime `json:"node"`
	} `json:"data"`
}
type malAnime struct {
	ID                int        `json:"id"`
	Title             string     `json:"title"`
	MainPicture       malPicture `json:"main_picture"`
	AlternativeTitles struct {
		Synonyms []string `json:"synonyms"`
		English  string   `json:"en"`
		Japanese string   `json:"ja"`
	} `json:"alternative_titles"`
	StartDate string `json:"start_date"`
	EndDate   string `json:"end_date"`
	Synopsis  string `json:"synopsis"`
	MediaType string `json:"media_type"`
	Status    string `json:"status"`
	Genres    []struct {
		Name string `json:"name"`
	} `json:"genres"`
	NumEpisodes            int `json:"num_episodes"`
	AverageEpisodeDuration int `json:"average_episode_duration"`
	StartSeason            struct {
		Year   int    `json:"year"`
		Season string `json:"season"`
	} `json:"start_season"`
	Source string `json:"source"`
}
type malPicture struct {
	Medium string `json:"medium"`
	Large  string `json:"large"`
}

func (p malPicture) best() string {
	if strings.TrimSpace(p.Large) != "" {
		return strings.TrimSpace(p.Large)
	}
	return strings.TrimSpace(p.Medium)
}
func malSearchHit(item malAnime) (SearchHit, bool) {
	if item.ID <= 0 || strings.TrimSpace(item.Title) == "" || strings.EqualFold(item.MediaType, "movie") {
		return SearchHit{}, false
	}
	title := strings.TrimSpace(item.AlternativeTitles.English)
	if title == "" {
		title = strings.TrimSpace(item.Title)
	}
	if title == "" {
		title = strings.TrimSpace(item.AlternativeTitles.Japanese)
	}
	genres := make([]string, 0, len(item.Genres))
	for _, genre := range item.Genres {
		if name := strings.TrimSpace(genre.Name); name != "" {
			genres = append(genres, name)
		}
	}
	return SearchHit{ID: strconv.Itoa(item.ID), Title: title, Year: malAnimeYear(item), Provider: "MyAnimeList", Poster: item.MainPicture.best(), Summary: strings.TrimSpace(item.Synopsis), ContentType: "Anime", MediaType: malLabel(item.MediaType), Language: malLabel(item.Source), Genres: genres, Status: malLabel(item.Status), Premiered: item.StartDate, Ended: item.EndDate, SeasonCount: 1, EpisodeCount: item.NumEpisodes, Runtime: item.AverageEpisodeDuration / 60}, true
}
func malAnimeYear(item malAnime) string {
	if item.StartSeason.Year > 0 {
		return strconv.Itoa(item.StartSeason.Year)
	}
	return malYear(item.StartDate)
}
func malYear(value string) string {
	value = strings.TrimSpace(value)
	if len(value) >= 4 {
		if _, err := strconv.Atoi(value[:4]); err == nil {
			return value[:4]
		}
	}
	return ""
}

var malSeasonPatterns = []*regexp.Regexp{regexp.MustCompile(`(?i)\bseason\s+(\d+)\b`), regexp.MustCompile(`(?i)\b(\d+)(?:st|nd|rd|th)\s+season\b`), regexp.MustCompile(`(?i)\b(?:part|cour)\s+(\d+)\b`)}

func malSeasonNumber(item malAnime) int {
	for _, value := range append([]string{item.AlternativeTitles.English, item.Title, item.AlternativeTitles.Japanese}, item.AlternativeTitles.Synonyms...) {
		for _, pattern := range malSeasonPatterns {
			if match := pattern.FindStringSubmatch(value); len(match) == 2 {
				if n, err := strconv.Atoi(match[1]); err == nil && n > 0 {
					return n
				}
			}
		}
	}
	return 1
}
func malLabel(value string) string {
	value = strings.TrimSpace(strings.ReplaceAll(value, "_", " "))
	if value == "" {
		return ""
	}
	words := strings.Fields(value)
	for i, word := range words {
		upper := strings.ToUpper(word)
		if upper == "TV" || upper == "OVA" || upper == "ONA" {
			words[i] = upper
		} else {
			words[i] = strings.ToUpper(word[:1]) + strings.ToLower(word[1:])
		}
	}
	return strings.Join(words, " ")
}

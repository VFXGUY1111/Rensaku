package metadata

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
)

const (
	tmdbBaseURL  = "https://api.themoviedb.org/3"
	tmdbImageURL = "https://image.tmdb.org/t/p/w342"
)

type TMDB struct {
	client   *Client
	baseURL  string
	imageURL string
}

func NewTMDB(client *Client) *TMDB {
	if client == nil {
		client = NewClient(nil)
	}
	return &TMDB{client: client, baseURL: tmdbBaseURL, imageURL: tmdbImageURL}
}

func newTMDBWithBaseURL(client *Client, baseURL string) *TMDB {
	provider := NewTMDB(client)
	provider.baseURL = strings.TrimRight(baseURL, "/")
	provider.imageURL = provider.baseURL + "/images"
	return provider
}

func (p *TMDB) Name() string { return "TheMovieDB" }

func (p *TMDB) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, RequiresCredential: true}
}

func (p *TMDB) Validate(ctx context.Context, credentials Credentials) error {
	return p.getJSON(ctx, "/authentication", "credential validation", credentials, &struct{}{})
}

func (p *TMDB) Search(ctx context.Context, query string, credentials Credentials) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	var response struct {
		Results []struct {
			ID               int    `json:"id"`
			Name             string `json:"name"`
			Title            string `json:"title"`
			MediaType        string `json:"media_type"`
			OriginalLanguage string `json:"original_language"`
			Overview         string `json:"overview"`
			PosterPath       string `json:"poster_path"`
			FirstAirDate     string `json:"first_air_date"`
			ReleaseDate      string `json:"release_date"`
		} `json:"results"`
	}
	path := "/search/multi?include_adult=false&language=en-US&page=1&query=" + url.QueryEscape(query)
	if err := p.getJSON(ctx, path, "search", credentials, &response); err != nil {
		return nil, err
	}
	hits := make([]SearchHit, 0, len(response.Results))
	for _, item := range response.Results {
		if item.ID <= 0 || (item.MediaType != "tv" && item.MediaType != "movie") {
			continue
		}
		title, date, contentType, mediaType := strings.TrimSpace(item.Name), item.FirstAirDate, "TV series", "TV"
		if item.MediaType == "movie" {
			title, date, contentType, mediaType = strings.TrimSpace(item.Title), item.ReleaseDate, "Movie", "Movie"
		}
		if title == "" {
			continue
		}
		year := ""
		if len(date) >= 4 {
			year = date[:4]
		}
		hits = append(hits, SearchHit{ID: strconv.Itoa(item.ID), Title: title, Year: year, Provider: p.Name(), Poster: p.posterURL(item.PosterPath), Summary: strings.TrimSpace(item.Overview), ContentType: contentType, MediaType: mediaType, Language: item.OriginalLanguage, Premiered: date})
	}
	return hits, nil
}

type tmdbSeriesDetails struct {
	Seasons []struct {
		AirDate      string `json:"air_date"`
		EpisodeCount int    `json:"episode_count"`
		Name         string `json:"name"`
		Overview     string `json:"overview"`
		PosterPath   string `json:"poster_path"`
		Number       int    `json:"season_number"`
	} `json:"seasons"`
}

func (p *TMDB) loadSeries(ctx context.Context, id string, credentials Credentials) (tmdbSeriesDetails, error) {
	var details tmdbSeriesDetails
	err := p.getJSON(ctx, "/tv/"+url.PathEscape(id)+"?language=en-US", "load series", credentials, &details)
	return details, err
}

func (p *TMDB) LoadSeasons(ctx context.Context, id string, credentials Credentials) ([]int, error) {
	details, err := p.loadSeries(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	result := make([]int, 0, len(details.Seasons))
	for _, season := range details.Seasons {
		if season.Number > 0 {
			result = append(result, season.Number)
		}
	}
	sort.Ints(result)
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons"}
	}
	return result, nil
}

func (p *TMDB) LoadSeasonDetails(ctx context.Context, id string, credentials Credentials) ([]SeasonDetail, error) {
	details, err := p.loadSeries(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	result := make([]SeasonDetail, 0, len(details.Seasons))
	for _, season := range details.Seasons {
		if season.Number <= 0 {
			continue
		}
		year := ""
		if len(season.AirDate) >= 4 {
			year = season.AirDate[:4]
		}
		result = append(result, SeasonDetail{Season: season.Number, Name: strings.TrimSpace(season.Name), Episodes: season.EpisodeCount, Year: year, Premiered: season.AirDate, Poster: p.posterURL(season.PosterPath), Summary: strings.TrimSpace(season.Overview)})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Season < result[j].Season })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details"}
	}
	return result, nil
}

func (p *TMDB) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	var response struct {
		Episodes []struct {
			Number int    `json:"episode_number"`
			Name   string `json:"name"`
		} `json:"episodes"`
	}
	path := "/tv/" + url.PathEscape(id) + "/season/" + strconv.Itoa(season) + "?language=en-US"
	if err := p.getJSON(ctx, path, "load episodes", credentials, &response); err != nil {
		return nil, err
	}
	result := make([]EpisodeInfo, 0, len(response.Episodes))
	for _, episode := range response.Episodes {
		if episode.Number > 0 {
			result = append(result, EpisodeInfo{Number: episode.Number, Title: strings.TrimSpace(episode.Name)})
		}
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Number < result[j].Number })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: p.Name(), Operation: "load episodes"}
	}
	return result, nil
}

func (p *TMDB) getJSON(ctx context.Context, path, operation string, credentials Credentials, target any) error {
	requestURL, headers, err := p.authenticatedRequest(path, credentials)
	if err != nil {
		return err
	}
	err = p.client.DoJSON(ctx, http.MethodGet, requestURL, p.Name()+" "+operation, headers, target)
	if providerError, ok := err.(*ProviderError); ok {
		providerError.Provider = p.Name()
		if providerError.Status == http.StatusUnauthorized || providerError.Status == http.StatusForbidden {
			providerError.Code = ErrorInvalidCredentials
		}
	}
	return err
}

func (p *TMDB) authenticatedRequest(path string, credentials Credentials) (string, http.Header, error) {
	requestURL := p.baseURL + path
	headers := make(http.Header)
	if token := strings.TrimSpace(credentials.AccessToken); token != "" {
		headers.Set("Authorization", "Bearer "+token)
		return requestURL, headers, nil
	}
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		return "", nil, &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "authentication", Err: fmt.Errorf("API key or access token is required")}
	}
	parsed, err := url.Parse(requestURL)
	if err != nil {
		return "", nil, err
	}
	query := parsed.Query()
	query.Set("api_key", key)
	parsed.RawQuery = query.Encode()
	return parsed.String(), headers, nil
}

func (p *TMDB) posterURL(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return ""
	}
	if strings.HasPrefix(path, "http://") || strings.HasPrefix(path, "https://") {
		return path
	}
	return strings.TrimRight(p.imageURL, "/") + "/" + strings.TrimLeft(path, "/")
}

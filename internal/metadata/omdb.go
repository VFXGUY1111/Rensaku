package metadata

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

const omdbBaseURL = "https://www.omdbapi.com/"

type OMDb struct {
	client  *Client
	baseURL string
}

func NewOMDb(client *Client) *OMDb {
	if client == nil {
		client = NewClient(nil)
	}
	return &OMDb{client: client, baseURL: omdbBaseURL}
}

func newOMDbWithBaseURL(client *Client, baseURL string) *OMDb {
	provider := NewOMDb(client)
	provider.baseURL = strings.TrimRight(baseURL, "/") + "/"
	return provider
}

func (p *OMDb) Name() string { return "OMDb" }

func (p *OMDb) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, RequiresCredential: true}
}

func (p *OMDb) Validate(ctx context.Context, credentials Credentials) error {
	var response omdbTitleResponse
	return p.getJSON(ctx, url.Values{"i": {"tt0111161"}}, "credential validation", credentials, &response)
}

func (p *OMDb) Search(ctx context.Context, query string, credentials Credentials) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	var response struct {
		Search []struct {
			Title  string `json:"Title"`
			Year   string `json:"Year"`
			IMDbID string `json:"imdbID"`
			Type   string `json:"Type"`
			Poster string `json:"Poster"`
		} `json:"Search"`
		Response string `json:"Response"`
		Error    string `json:"Error"`
	}
	values := url.Values{"s": {query}, "page": {"1"}}
	if err := p.getJSON(ctx, values, "search", credentials, &response); err != nil {
		return nil, err
	}
	result := make([]SearchHit, 0, len(response.Search))
	for _, item := range response.Search {
		id := strings.TrimSpace(item.IMDbID)
		title := strings.TrimSpace(item.Title)
		if id == "" || title == "" || (!strings.EqualFold(item.Type, "series") && !strings.EqualFold(item.Type, "movie")) {
			continue
		}
		contentType, mediaType := "TV series", "TV"
		if strings.EqualFold(item.Type, "movie") {
			contentType, mediaType = "Movie", "Movie"
		}
		hit := SearchHit{ID: id, Title: title, Year: firstYear(item.Year), Provider: p.Name(), Poster: omdbValue(item.Poster), ContentType: contentType, MediaType: mediaType}
		var details omdbTitleResponse
		if err := p.getJSON(ctx, url.Values{"i": {id}, "plot": {"short"}}, "load series details", credentials, &details); err == nil {
			hit.Summary = omdbValue(details.Plot)
			hit.Language = omdbValue(details.Language)
			hit.Genres = splitOMDbList(details.Genre)
			hit.Runtime = firstNumber(details.Runtime)
			hit.SeasonCount = firstNumber(details.TotalSeasons)
			if hit.Poster == "" {
				hit.Poster = omdbValue(details.Poster)
			}
			if hit.Year == "" {
				hit.Year = firstYear(details.Year)
			}
		}
		result = append(result, hit)
	}
	return result, nil
}

func (p *OMDb) LoadSeasons(ctx context.Context, id string, credentials Credentials) ([]int, error) {
	var response omdbTitleResponse
	if err := p.getJSON(ctx, url.Values{"i": {id}}, "load series", credentials, &response); err != nil {
		return nil, err
	}
	count := firstNumber(response.TotalSeasons)
	if count <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons"}
	}
	result := make([]int, count)
	for index := range result {
		result[index] = index + 1
	}
	return result, nil
}

func (p *OMDb) LoadSeasonDetails(ctx context.Context, id string, credentials Credentials) ([]SeasonDetail, error) {
	seasons, err := p.LoadSeasons(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	result := make([]SeasonDetail, 0, len(seasons))
	for _, number := range seasons {
		season, loadErr := p.loadSeason(ctx, id, number, credentials)
		if loadErr != nil {
			continue
		}
		first, last := episodeDateRange(season.Episodes)
		year := ""
		if len(first) >= 4 {
			year = first[:4]
		}
		result = append(result, SeasonDetail{Season: number, Name: fmt.Sprintf("Season %d", number), Episodes: len(season.Episodes), Year: year, Premiered: first, Ended: last})
	}
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details"}
	}
	return result, nil
}

func (p *OMDb) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	response, err := p.loadSeason(ctx, id, season, credentials)
	if err != nil {
		return nil, err
	}
	result := make([]EpisodeInfo, 0, len(response.Episodes))
	for _, episode := range response.Episodes {
		number := firstNumber(episode.Episode)
		if number <= 0 {
			continue
		}
		result = append(result, EpisodeInfo{Number: number, Title: omdbValue(episode.Title)})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Number < result[j].Number })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: p.Name(), Operation: "load episodes"}
	}
	return result, nil
}

type omdbTitleResponse struct {
	Title        string `json:"Title"`
	Year         string `json:"Year"`
	Plot         string `json:"Plot"`
	Language     string `json:"Language"`
	Genre        string `json:"Genre"`
	Runtime      string `json:"Runtime"`
	Poster       string `json:"Poster"`
	TotalSeasons string `json:"totalSeasons"`
	Response     string `json:"Response"`
	Error        string `json:"Error"`
}

type omdbSeasonResponse struct {
	Season   string `json:"Season"`
	Episodes []struct {
		Title    string `json:"Title"`
		Released string `json:"Released"`
		Episode  string `json:"Episode"`
	} `json:"Episodes"`
	Response string `json:"Response"`
	Error    string `json:"Error"`
}

func (p *OMDb) loadSeason(ctx context.Context, id string, season int, credentials Credentials) (omdbSeasonResponse, error) {
	var response omdbSeasonResponse
	err := p.getJSON(ctx, url.Values{"i": {id}, "Season": {strconv.Itoa(season)}}, "load season", credentials, &response)
	return response, err
}

func (p *OMDb) getJSON(ctx context.Context, values url.Values, operation string, credentials Credentials, target any) error {
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		return &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "authentication", Err: fmt.Errorf("API key is required")}
	}
	values = cloneValues(values)
	values.Set("apikey", key)
	values.Set("r", "json")
	requestURL := p.baseURL + "?" + values.Encode()
	if err := p.client.DoJSON(ctx, http.MethodGet, requestURL, p.Name()+" "+operation, nil, target); err != nil {
		if providerError, ok := err.(*ProviderError); ok {
			providerError.Provider = p.Name()
		}
		return err
	}
	var response, message string
	switch typed := target.(type) {
	case *omdbTitleResponse:
		response, message = typed.Response, typed.Error
	case *omdbSeasonResponse:
		response, message = typed.Response, typed.Error
	case *struct {
		Search []struct {
			Title  string `json:"Title"`
			Year   string `json:"Year"`
			IMDbID string `json:"imdbID"`
			Type   string `json:"Type"`
			Poster string `json:"Poster"`
		} `json:"Search"`
		Response string `json:"Response"`
		Error    string `json:"Error"`
	}:
		response, message = typed.Response, typed.Error
	}
	if strings.EqualFold(strings.TrimSpace(response), "False") {
		return omdbResponseError(p.Name(), operation, message)
	}
	return nil
}

func omdbResponseError(provider, operation, message string) error {
	lower := strings.ToLower(strings.TrimSpace(message))
	code := ErrorBadResponse
	switch {
	case strings.Contains(lower, "invalid api key"):
		code = ErrorInvalidCredentials
	case strings.Contains(lower, "request limit"), strings.Contains(lower, "too many requests"):
		code = ErrorRateLimited
	case strings.Contains(lower, "not found"), strings.Contains(lower, "incorrect imdb id"):
		code = ErrorNoResults
	}
	return &ProviderError{Code: code, Provider: provider, Operation: operation, Err: fmt.Errorf("%s", strings.TrimSpace(message))}
}

func cloneValues(source url.Values) url.Values {
	result := make(url.Values, len(source))
	for key, values := range source {
		result[key] = append([]string(nil), values...)
	}
	return result
}

func omdbValue(value string) string {
	value = strings.TrimSpace(value)
	if strings.EqualFold(value, "N/A") {
		return ""
	}
	return value
}

func firstYear(value string) string {
	for index := 0; index+4 <= len(value); index++ {
		candidate := value[index : index+4]
		if _, err := strconv.Atoi(candidate); err == nil {
			return candidate
		}
	}
	return ""
}

func firstNumber(value string) int {
	fields := strings.FieldsFunc(value, func(r rune) bool { return r < '0' || r > '9' })
	if len(fields) == 0 {
		return 0
	}
	number, _ := strconv.Atoi(fields[0])
	return number
}

func splitOMDbList(value string) []string {
	value = omdbValue(value)
	if value == "" {
		return nil
	}
	parts := strings.Split(value, ",")
	result := make([]string, 0, len(parts))
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			result = append(result, part)
		}
	}
	return result
}

func episodeDateRange(episodes []struct {
	Title    string `json:"Title"`
	Released string `json:"Released"`
	Episode  string `json:"Episode"`
}) (string, string) {
	var first, last string
	for _, episode := range episodes {
		value := omdbValue(episode.Released)
		if value == "" {
			continue
		}
		parsed, err := time.Parse("02 Jan 2006", value)
		if err != nil {
			continue
		}
		date := parsed.Format("2006-01-02")
		if first == "" || date < first {
			first = date
		}
		if last == "" || date > last {
			last = date
		}
	}
	return first, last
}

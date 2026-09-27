package metadata

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const tvdbBaseURL = "https://api4.thetvdb.com/v4"

type TVDB struct {
	client  *Client
	baseURL string
	mu      sync.Mutex
	tokens  map[string]tvdbToken
}

type tvdbToken struct {
	value     string
	expiresAt time.Time
}

func NewTVDB(client *Client) *TVDB {
	if client == nil {
		client = NewClient(nil)
	}
	return &TVDB{client: client, baseURL: tvdbBaseURL, tokens: make(map[string]tvdbToken)}
}

func newTVDBWithBaseURL(client *Client, baseURL string) *TVDB {
	provider := NewTVDB(client)
	provider.baseURL = strings.TrimRight(baseURL, "/")
	return provider
}

func (p *TVDB) Name() string { return "TheTVDB" }

func (p *TVDB) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, RequiresCredential: true}
}

func (p *TVDB) Validate(ctx context.Context, credentials Credentials) error {
	_, err := p.login(ctx, credentials, true)
	return err
}

func (p *TVDB) Search(ctx context.Context, query string, credentials Credentials) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	var response struct {
		Data []struct {
			TVDBID          string `json:"tvdb_id"`
			Name            string `json:"name"`
			Year            string `json:"year"`
			ImageURL        string `json:"image_url"`
			Overview        string `json:"overview"`
			PrimaryLanguage string `json:"primary_language"`
			Type            string `json:"type"`
			Status          string `json:"status"`
		} `json:"data"`
	}
	path := "/search?query=" + url.QueryEscape(query)
	if err := p.authorizedJSON(ctx, path, "search", credentials, &response); err != nil {
		return nil, err
	}
	result := make([]SearchHit, 0, len(response.Data))
	for _, item := range response.Data {
		id := strings.TrimSpace(item.TVDBID)
		name := strings.TrimSpace(item.Name)
		if id == "" || name == "" {
			continue
		}
		title := name
		summary := strings.TrimSpace(item.Overview)
		language := strings.TrimSpace(item.PrimaryLanguage)
		isMovie := strings.EqualFold(strings.TrimSpace(item.Type), "movie")
		if !isMovie {
			if translation, translationErr := p.loadEnglishTranslation(ctx, id, credentials); translationErr == nil {
				if translation.Name != "" {
					title = translation.Name
				}
				if translation.Overview != "" {
					summary = translation.Overview
				}
				if translation.Name != "" || translation.Overview != "" {
					language = "eng"
				}
			}
		}
		contentType, mediaType := "TV series", "TV"
		if isMovie {
			contentType, mediaType = "Movie", "Movie"
		}
		result = append(result, SearchHit{
			ID:          id,
			Title:       title,
			Year:        strings.TrimSpace(item.Year),
			Provider:    p.Name(),
			Poster:      strings.TrimSpace(item.ImageURL),
			Summary:     summary,
			ContentType: contentType,
			MediaType:   mediaType,
			Language:    language,
			Status:      strings.TrimSpace(item.Status),
		})
	}
	return result, nil
}

type tvdbTranslation struct {
	Name     string `json:"name"`
	Overview string `json:"overview"`
}

func (p *TVDB) loadEnglishTranslation(ctx context.Context, id string, credentials Credentials) (tvdbTranslation, error) {
	var response struct {
		Data tvdbTranslation `json:"data"`
	}
	path := "/series/" + url.PathEscape(id) + "/translations/eng"
	err := p.authorizedJSON(ctx, path, "load English translation", credentials, &response)
	response.Data.Name = strings.TrimSpace(response.Data.Name)
	response.Data.Overview = strings.TrimSpace(response.Data.Overview)
	return response.Data, err
}

type tvdbEpisode struct {
	ID           int    `json:"id"`
	SeasonNumber int    `json:"seasonNumber"`
	Number       int    `json:"number"`
	Name         string `json:"name"`
	Aired        string `json:"aired"`
	Overview     string `json:"overview"`
	Image        string `json:"image"`
}

func (p *TVDB) loadEpisodesByOrder(ctx context.Context, id, order, language string, credentials Credentials) ([]tvdbEpisode, error) {
	var all []tvdbEpisode
	page := 0
	for {
		var response struct {
			Data struct {
				Episodes []tvdbEpisode `json:"episodes"`
			} `json:"data"`
			Links struct {
				Next string `json:"next"`
			} `json:"links"`
		}
		path := "/series/" + url.PathEscape(id) + "/episodes/" + url.PathEscape(order)
		if language != "" {
			path += "/" + url.PathEscape(language)
		}
		path += "?page=" + strconv.Itoa(page)
		if err := p.authorizedJSON(ctx, path, "load episodes", credentials, &response); err != nil {
			return nil, err
		}
		all = append(all, response.Data.Episodes...)
		if strings.TrimSpace(response.Links.Next) == "" || len(response.Data.Episodes) == 0 {
			break
		}
		page++
		if page > 100 {
			return nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("pagination exceeded safety limit")}
		}
	}
	return all, nil
}

func (p *TVDB) loadAllEpisodes(ctx context.Context, id string, credentials Credentials) ([]tvdbEpisode, error) {
	return p.loadEpisodesByOrder(ctx, id, "default", "eng", credentials)
}
func (p *TVDB) LoadSeasons(ctx context.Context, id string, credentials Credentials) ([]int, error) {
	episodes, err := p.loadAllEpisodes(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	seen := make(map[int]struct{})
	for _, episode := range episodes {
		if episode.SeasonNumber > 0 {
			seen[episode.SeasonNumber] = struct{}{}
		}
	}
	result := make([]int, 0, len(seen))
	for season := range seen {
		result = append(result, season)
	}
	sort.Ints(result)
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons"}
	}
	return result, nil
}

func (p *TVDB) LoadSeasonDetails(ctx context.Context, id string, credentials Credentials) ([]SeasonDetail, error) {
	episodes, err := p.loadAllEpisodes(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	type aggregate struct {
		count int
		first string
		last  string
		image string
	}
	seasons := make(map[int]aggregate)
	for _, episode := range episodes {
		if episode.SeasonNumber <= 0 || episode.Number <= 0 {
			continue
		}
		current := seasons[episode.SeasonNumber]
		current.count++
		if episode.Aired != "" && (current.first == "" || episode.Aired < current.first) {
			current.first = episode.Aired
		}
		if episode.Aired != "" && (current.last == "" || episode.Aired > current.last) {
			current.last = episode.Aired
		}
		if current.image == "" {
			current.image = episode.Image
		}
		seasons[episode.SeasonNumber] = current
	}
	numbers := make([]int, 0, len(seasons))
	for season := range seasons {
		numbers = append(numbers, season)
	}
	sort.Ints(numbers)
	result := make([]SeasonDetail, 0, len(numbers))
	for _, number := range numbers {
		item := seasons[number]
		year := ""
		if len(item.first) >= 4 {
			year = item.first[:4]
		}
		result = append(result, SeasonDetail{Season: number, Name: fmt.Sprintf("Season %d", number), Episodes: item.count, Year: year, Premiered: item.first, Ended: item.last, Poster: item.image})
	}
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details"}
	}
	return result, nil
}

func (p *TVDB) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	episodes, err := p.loadAllEpisodes(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	absoluteByID := map[int]int{}
	if absoluteEpisodes, absoluteErr := p.loadEpisodesByOrder(ctx, id, "absolute", "", credentials); absoluteErr == nil {
		for _, episode := range absoluteEpisodes {
			if episode.ID > 0 && episode.Number > 0 {
				absoluteByID[episode.ID] = episode.Number
			}
		}
	}
	result := make([]EpisodeInfo, 0)
	for _, episode := range episodes {
		if episode.SeasonNumber == season && episode.Number > 0 {
			result = append(result, EpisodeInfo{Number: episode.Number, AbsoluteEpisode: absoluteByID[episode.ID], Title: strings.TrimSpace(episode.Name)})
		}
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Number < result[j].Number })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: p.Name(), Operation: "load episodes"}
	}
	return result, nil
}

func (p *TVDB) authorizedJSON(ctx context.Context, path, operation string, credentials Credentials, target any) error {
	token, err := p.login(ctx, credentials, false)
	if err != nil {
		return err
	}
	for attempt := 0; attempt < 2; attempt++ {
		headers := make(http.Header)
		headers.Set("Authorization", "Bearer "+token)
		err = p.client.DoJSON(ctx, http.MethodGet, p.baseURL+path, p.Name()+" "+operation, headers, target)
		providerError, ok := err.(*ProviderError)
		if !ok || (providerError.Status != http.StatusUnauthorized && providerError.Status != http.StatusForbidden) || attempt == 1 {
			if ok {
				providerError.Provider = p.Name()
				if providerError.Status == http.StatusUnauthorized || providerError.Status == http.StatusForbidden {
					providerError.Code = ErrorInvalidCredentials
				}
			}
			return err
		}
		p.forgetToken(credentials)
		token, err = p.login(ctx, credentials, true)
		if err != nil {
			return err
		}
	}
	return err
}

func (p *TVDB) login(ctx context.Context, credentials Credentials, force bool) (string, error) {
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		return "", &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "authentication", Err: fmt.Errorf("API key is required")}
	}
	cacheKey := key + "\x00" + strings.TrimSpace(credentials.PIN)
	p.mu.Lock()
	if !force {
		if cached, ok := p.tokens[cacheKey]; ok && time.Now().Before(cached.expiresAt) {
			p.mu.Unlock()
			return cached.value, nil
		}
	}
	p.mu.Unlock()

	body := map[string]string{"apikey": key}
	if pin := strings.TrimSpace(credentials.PIN); pin != "" {
		body["pin"] = pin
	}
	var response struct {
		Data struct {
			Token string `json:"token"`
		} `json:"data"`
	}
	err := p.client.DoJSONBody(ctx, http.MethodPost, p.baseURL+"/login", p.Name()+" login", nil, body, &response)
	if providerError, ok := err.(*ProviderError); ok {
		providerError.Provider = p.Name()
		if providerError.Status == http.StatusUnauthorized || providerError.Status == http.StatusForbidden {
			providerError.Code = ErrorInvalidCredentials
		}
	}
	if err != nil {
		return "", err
	}
	token := strings.TrimSpace(response.Data.Token)
	if token == "" {
		return "", &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "login", Err: fmt.Errorf("response did not include a token")}
	}
	p.mu.Lock()
	p.tokens[cacheKey] = tvdbToken{value: token, expiresAt: time.Now().Add(29 * 24 * time.Hour)}
	p.mu.Unlock()
	return token, nil
}

func (p *TVDB) forgetToken(credentials Credentials) {
	cacheKey := strings.TrimSpace(credentials.APIKey) + "\x00" + strings.TrimSpace(credentials.PIN)
	p.mu.Lock()
	delete(p.tokens, cacheKey)
	p.mu.Unlock()
}

package metadata

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const tvdbBaseURL = "https://api4.thetvdb.com/v4"

type TVDB struct {
	client         *Client
	baseURL        string
	mu             sync.Mutex
	tokens         map[string]tvdbToken
	localCredBytes []byte
	localCredGen   uint64
	localToken     tvdbToken
	tokenStore     *tvdbTokenStore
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
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, ShowPeople: true, ShowEpisodes: true, RequiresCredential: true}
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

const (
	tvdbArtworkBaseURL       = "https://artworks.thetvdb.com"
	tvdbShowEpisodesPageSize = 50
	tvdbMaxShowEpisodePages  = 20
	tvdbPeoplePageSize       = 24
	tvdbLicenseNote          = "Metadata provided by TheTVDB. Please consider adding missing information or subscribing."
)

var (
	tvdbSlugPattern      = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)
	tvdbIMDbPattern      = regexp.MustCompile(`^tt\d+$`)
	tvdbHandlePattern    = regexp.MustCompile(`^[A-Za-z0-9_]{1,15}$`)
	tvdbSubredditPattern = regexp.MustCompile(`^[A-Za-z0-9_]{2,32}$`)
	tvdbWikiPattern      = regexp.MustCompile(`^[A-Za-z0-9_.,()'%-]+$`)
)

type tvdbTokenStore struct {
	get func() (string, bool)
	set func(token string, expiresAt time.Time)
	del func()
}

func tvdbCredentialBytes(credentials Credentials) []byte {
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		return nil
	}
	pin := strings.TrimSpace(credentials.PIN)
	return []byte(strconv.Itoa(len(key)) + ":" + key + ":" + strconv.Itoa(len(pin)) + ":" + pin)
}

func zeroBytes(b []byte) {
	for i := range b {
		b[i] = 0
	}
}

func (p *TVDB) resolveShowTokenGen(credentials Credentials) uint64 {
	if p.tokenStore != nil {
		return 0
	}
	credBytes := tvdbCredentialBytes(credentials)
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(credBytes) == 0 {
		if len(p.localCredBytes) > 0 {
			zeroBytes(p.localCredBytes)
			p.localCredBytes = nil
			p.localToken = tvdbToken{}
			p.localCredGen++
		}
		return 0
	}
	if len(p.localCredBytes) == 0 {
		p.localCredGen++
		p.localCredBytes = credBytes
	} else if subtle.ConstantTimeCompare(p.localCredBytes, credBytes) != 1 {
		zeroBytes(p.localCredBytes)
		p.localToken = tvdbToken{}
		p.localCredGen++
		p.localCredBytes = credBytes
	} else {
		zeroBytes(credBytes)
	}
	return p.localCredGen
}

func normalizeTVDBArtworkURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || strings.ContainsAny(trimmed, "\r\n\t ") {
		return ""
	}
	lower := strings.ToLower(trimmed)
	if strings.Contains(lower, "%5c") || strings.Contains(trimmed, "\\") {
		return ""
	}
	if strings.HasPrefix(trimmed, "/banners/") {
		if strings.HasPrefix(trimmed, "//") || strings.Contains(trimmed, "..") || strings.Contains(lower, "%2e%2e") {
			return ""
		}
		parsed, err := url.Parse(tvdbArtworkBaseURL + trimmed)
		if err != nil || parsed.Scheme != "https" || !strings.EqualFold(parsed.Hostname(), "artworks.thetvdb.com") || parsed.User != nil || parsed.Port() != "" || !strings.HasPrefix(parsed.Path, "/banners/") || strings.Contains(parsed.Path, "..") || strings.Contains(parsed.Path, "\\") {
			return ""
		}
		return parsed.String()
	}
	safe := safeShowImageURL(trimmed)
	if safe == "" {
		return ""
	}
	parsed, err := url.Parse(safe)
	if err != nil || parsed.Scheme != "https" || !strings.EqualFold(parsed.Hostname(), "artworks.thetvdb.com") || parsed.User != nil || parsed.Port() != "" || strings.Contains(parsed.Path, "..") || strings.Contains(parsed.RawPath, "..") || strings.Contains(parsed.Path, "\\") {
		return ""
	}
	return safe
}

func tvdbWebSeriesURL(slug, fallbackID string) string {
	cleanSlug := strings.TrimSpace(slug)
	if cleanSlug != "" && tvdbSlugPattern.MatchString(cleanSlug) {
		return "https://thetvdb.com/series/" + url.PathEscape(cleanSlug)
	}
	return "https://thetvdb.com/dereferrer/series/" + url.PathEscape(strings.TrimSpace(fallbackID))
}

func tvdbYouTubeTrailerURL(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.User != nil {
		return ""
	}
	host := strings.ToLower(parsed.Hostname())
	var videoID string
	switch host {
	case "www.youtube.com", "youtube.com", "m.youtube.com":
		videoID = parsed.Query().Get("v")
		if videoID == "" && strings.HasPrefix(parsed.Path, "/embed/") {
			videoID = strings.TrimPrefix(parsed.Path, "/embed/")
		}
	case "youtu.be":
		videoID = strings.TrimPrefix(parsed.Path, "/")
	default:
		return ""
	}
	if idx := strings.IndexByte(videoID, '/'); idx >= 0 {
		videoID = videoID[:idx]
	}
	return safeShowTrailerURL("youtube", videoID)
}

func (p *TVDB) getCachedToken(credGen uint64) (string, bool) {
	if p.tokenStore != nil && p.tokenStore.get != nil {
		return p.tokenStore.get()
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if credGen == 0 || p.localCredGen != credGen || p.localToken.value == "" || !time.Now().Before(p.localToken.expiresAt) {
		return "", false
	}
	return p.localToken.value, true
}

func (p *TVDB) setCachedToken(credGen uint64, token string, expiresAt time.Time) {
	if p.tokenStore != nil && p.tokenStore.set != nil {
		p.tokenStore.set(token, expiresAt)
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if credGen == 0 || p.localCredGen != credGen || len(p.localCredBytes) == 0 {
		return
	}
	p.localToken = tvdbToken{value: token, expiresAt: expiresAt}
}

func (p *TVDB) deleteCachedToken(credGen uint64) {
	if p.tokenStore != nil && p.tokenStore.del != nil {
		p.tokenStore.del()
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if credGen == 0 || p.localCredGen != credGen {
		return
	}
	p.localToken = tvdbToken{}
}

func (p *TVDB) loginWithGate(ctx context.Context, credentials Credentials, credGen uint64, gate *showRateGate, force bool) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		p.resolveShowTokenGen(credentials)
		return "", &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "authentication", Err: fmt.Errorf("API key is required")}
	}
	if !force {
		if token, ok := p.getCachedToken(credGen); ok && token != "" {
			return token, nil
		}
	}
	if err := gate.Check(p.Name(), "login"); err != nil {
		return "", err
	}
	bodyMap := map[string]string{"apikey": key}
	if pin := strings.TrimSpace(credentials.PIN); pin != "" {
		bodyMap["pin"] = pin
	}
	encoded, err := json.Marshal(bodyMap)
	if err != nil {
		return "", &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "login", Err: fmt.Errorf("encode login request")}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.baseURL+"/login", bytes.NewReader(encoded))
	if err != nil {
		return "", &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "login", Err: sanitizeMetadataRequestError(err)}
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", p.client.userAgent)

	resp, err := p.client.httpClient.Do(req)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return "", ctxErr
		}
		return "", &ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: "login", Err: sanitizeMetadataRequestError(err)}
	}
	defer resp.Body.Close()

	retrySecs := gate.Observe(resp.Header, resp.StatusCode)
	if resp.StatusCode == http.StatusTooManyRequests {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		if retrySecs > 0 {
			return "", &ProviderError{Code: ErrorRateLimited, Provider: p.Name(), Operation: "login", Status: resp.StatusCode, Err: fmt.Errorf("rate limit active; retry in %d seconds", retrySecs)}
		}
		return "", &ProviderError{Code: ErrorRateLimited, Provider: p.Name(), Operation: "login", Status: resp.StatusCode}
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return "", &ProviderError{Code: ErrorInvalidCredentials, Provider: p.Name(), Operation: "login", Status: resp.StatusCode, Err: fmt.Errorf("TheTVDB rejected the configured API key")}
	}
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		code := ErrorBadResponse
		if resp.StatusCode >= http.StatusInternalServerError {
			code = ErrorUnavailable
		}
		return "", &ProviderError{Code: code, Provider: p.Name(), Operation: "login", Status: resp.StatusCode}
	}

	var response struct {
		Data struct {
			Token string `json:"token"`
		} `json:"data"`
	}
	if err := decodeBoundedJSONResponse(ctx, resp.Body, p.client, p.Name(), "login", &response); err != nil {
		return "", err
	}
	token := strings.TrimSpace(response.Data.Token)
	if token == "" {
		return "", &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "login", Err: fmt.Errorf("response did not include a token")}
	}
	p.setCachedToken(credGen, token, time.Now().Add(29*24*time.Hour))
	return token, nil
}

func (p *TVDB) authorizedShowGetWithGate(ctx context.Context, path, operation string, credentials Credentials, gate *showRateGate, target any) error {
	credGen := p.resolveShowTokenGen(credentials)
	token, err := p.loginWithGate(ctx, credentials, credGen, gate, false)
	if err != nil {
		return err
	}
	for attempt := 0; attempt < 2; attempt++ {
		headers := make(http.Header)
		headers.Set("Authorization", "Bearer "+token)
		err = doShowJSONGetWithOptions(ctx, p.client, p.baseURL+path, p.Name(), operation, gate, target, showJSONRequestOptions{
			Headers:                    headers,
			Treat401And403AsCredential: true,
		})
		if err == nil {
			return nil
		}
		pe, ok := err.(*ProviderError)
		if !ok || (pe.Status != http.StatusUnauthorized && pe.Status != http.StatusForbidden) || attempt == 1 {
			return err
		}
		p.deleteCachedToken(credGen)
		token, err = p.loginWithGate(ctx, credentials, credGen, gate, true)
		if err != nil {
			return err
		}
	}
	return err
}

type tvdbArtworkItem struct {
	Image        string `json:"image"`
	Language     string `json:"language"`
	Type         int    `json:"type"`
	Score        int    `json:"score"`
	IncludesText bool   `json:"includesText"`
}

type tvdbCompanyItem struct {
	Name        string `json:"name"`
	CompanyType struct {
		CompanyTypeName string `json:"companyTypeName"`
	} `json:"companyType"`
}

type tvdbCharacterItem struct {
	ID           int    `json:"id"`
	Name         string `json:"name"`
	PeopleID     int    `json:"peopleId"`
	Image        string `json:"image"`
	PersonImgURL string `json:"personImgURL"`
	Sort         int    `json:"sort"`
	IsFeatured   bool   `json:"isFeatured"`
	PeopleType   string `json:"peopleType"`
	PersonName   string `json:"personName"`
}

type tvdbAirsDays struct {
	Sunday    bool `json:"sunday"`
	Monday    bool `json:"monday"`
	Tuesday   bool `json:"tuesday"`
	Wednesday bool `json:"wednesday"`
	Thursday  bool `json:"thursday"`
	Friday    bool `json:"friday"`
	Saturday  bool `json:"saturday"`
}

type tvdbExtendedSeriesPayload struct {
	Data struct {
		ID                int          `json:"id"`
		Name              string       `json:"name"`
		Slug              string       `json:"slug"`
		Image             string       `json:"image"`
		Overview          string       `json:"overview"`
		FirstAired        string       `json:"firstAired"`
		LastAired         string       `json:"lastAired"`
		Year              string       `json:"year"`
		AverageRuntime    int          `json:"averageRuntime"`
		OriginalCountry   string       `json:"originalCountry"`
		OriginalLanguage  string       `json:"originalLanguage"`
		DefaultSeasonType int          `json:"defaultSeasonType"`
		AirsTime          string       `json:"airsTime"`
		AirsDays          tvdbAirsDays `json:"airsDays"`
		Status            struct {
			Name string `json:"name"`
		} `json:"status"`
		Aliases []struct {
			Language string `json:"language"`
			Name     string `json:"name"`
		} `json:"aliases"`
		Artworks        []tvdbArtworkItem `json:"artworks"`
		Companies       []tvdbCompanyItem `json:"companies"`
		OriginalNetwork *struct {
			Name string `json:"name"`
		} `json:"originalNetwork"`
		LatestNetwork *struct {
			Name string `json:"name"`
		} `json:"latestNetwork"`
		Genres []struct {
			Name string `json:"name"`
		} `json:"genres"`
		ContentRatings []struct {
			Name    string `json:"name"`
			Country string `json:"country"`
		} `json:"contentRatings"`
		Trailers []struct {
			URL      string `json:"url"`
			Language string `json:"language"`
		} `json:"trailers"`
		RemoteIDs []struct {
			ID         string `json:"id"`
			SourceName string `json:"sourceName"`
		} `json:"remoteIds"`
		Seasons []struct {
			ID     int    `json:"id"`
			Number int    `json:"number"`
			Image  string `json:"image"`
			Type   struct {
				ID   int    `json:"id"`
				Name string `json:"name"`
				Type string `json:"type"`
			} `json:"type"`
		} `json:"seasons"`
		Characters   []tvdbCharacterItem `json:"characters"`
		Translations struct {
			NameTranslations []struct {
				Name     string `json:"name"`
				Language string `json:"language"`
				IsAlias  bool   `json:"isAlias"`
			} `json:"nameTranslations"`
			OverviewTranslations []struct {
				Overview string `json:"overview"`
				Language string `json:"language"`
			} `json:"overviewTranslations"`
		} `json:"translations"`
	} `json:"data"`
}

func formatTVDBSchedule(days tvdbAirsDays, airsTime string) string {
	var names []string
	if days.Sunday {
		names = append(names, "Sundays")
	}
	if days.Monday {
		names = append(names, "Mondays")
	}
	if days.Tuesday {
		names = append(names, "Tuesdays")
	}
	if days.Wednesday {
		names = append(names, "Wednesdays")
	}
	if days.Thursday {
		names = append(names, "Thursdays")
	}
	if days.Friday {
		names = append(names, "Fridays")
	}
	if days.Saturday {
		names = append(names, "Saturdays")
	}
	t := strings.TrimSpace(airsTime)
	dayPart := ""
	switch len(names) {
	case 0:
	case 1:
		dayPart = names[0]
	case 2:
		dayPart = names[0] + " & " + names[1]
	default:
		dayPart = strings.Join(names[:len(names)-1], ", ") + " & " + names[len(names)-1]
	}
	if dayPart != "" && t != "" {
		return dayPart + " at " + t
	}
	if dayPart != "" {
		return dayPart
	}
	return t
}

func pickTVDBPoster(primary string, artworks []tvdbArtworkItem) string {
	if s := normalizeTVDBArtworkURL(primary); s != "" {
		return s
	}
	bestScore := -1
	bestURL := ""
	for _, a := range artworks {
		if a.Type != 2 {
			continue
		}
		u := normalizeTVDBArtworkURL(a.Image)
		if u == "" {
			continue
		}
		score := a.Score
		if strings.EqualFold(strings.TrimSpace(a.Language), "eng") {
			score += 100000
		}
		if score > bestScore {
			bestScore = score
			bestURL = u
		}
	}
	return bestURL
}

func pickTVDBBanner(artworks []tvdbArtworkItem) string {
	bestRank := -1
	bestScore := -1
	bestURL := ""
	for _, a := range artworks {
		if a.Type != 3 && a.Type != 1 {
			continue
		}
		u := normalizeTVDBArtworkURL(a.Image)
		if u == "" {
			continue
		}
		rank := 1
		if a.Type == 3 && !a.IncludesText {
			rank = 3
		} else if a.Type == 3 {
			rank = 2
		}
		if rank > bestRank || (rank == bestRank && a.Score > bestScore) {
			bestRank = rank
			bestScore = a.Score
			bestURL = u
		}
	}
	return bestURL
}

func splitTVDBPeople(items []tvdbCharacterItem) ([]ShowPerson, []ShowPerson) {
	sorted := make([]tvdbCharacterItem, len(items))
	copy(sorted, items)
	sort.SliceStable(sorted, func(i, j int) bool {
		if sorted[i].Sort != sorted[j].Sort {
			return sorted[i].Sort < sorted[j].Sort
		}
		return sorted[i].ID < sorted[j].ID
	})

	cast := make([]ShowPerson, 0)
	crew := make([]ShowPerson, 0)
	seenCast := make(map[string]bool)
	seenCrew := make(map[string]bool)

	for _, c := range sorted {
		peopleType := strings.TrimSpace(c.PeopleType)
		personName := strings.TrimSpace(c.PersonName)
		charName := strings.TrimSpace(c.Name)
		personID := strconv.Itoa(c.PeopleID)
		if c.PeopleID <= 0 {
			personID = strconv.Itoa(c.ID)
		}
		if strings.EqualFold(peopleType, "Actor") {
			rowID := strconv.Itoa(c.ID)
			if c.ID <= 0 {
				rowID = personID
			}
			if rowID == "0" || (charName == "" && personName == "") || seenCast[rowID] {
				continue
			}
			seenCast[rowID] = true
			if charName != "" && personName != "" {
				cast = append(cast, ShowPerson{
					ID:    rowID,
					Name:  charName,
					Image: normalizeTVDBArtworkURL(c.Image),
					VoiceActors: []ShowPerson{{
						ID:          personID,
						Name:        personName,
						Image:       normalizeTVDBArtworkURL(c.PersonImgURL),
						VoiceActors: []ShowPerson{},
					}},
				})
			} else {
				display := charName
				img := c.Image
				if display == "" {
					display = personName
					img = c.PersonImgURL
				}
				cast = append(cast, ShowPerson{
					ID:          rowID,
					Name:        display,
					Image:       normalizeTVDBArtworkURL(img),
					VoiceActors: []ShowPerson{},
				})
			}
			continue
		}
		if personName == "" || personID == "0" {
			continue
		}
		role := peopleType
		if charName != "" && !strings.EqualFold(charName, role) && !strings.EqualFold(charName, personName) {
			if role == "" {
				role = charName
			} else if strings.Contains(strings.ToLower(charName), strings.ToLower(role)) {
				role = charName
			} else {
				role = role + " · " + charName
			}
		}
		dedupeKey := personID + "::" + role
		if seenCrew[dedupeKey] {
			continue
		}
		seenCrew[dedupeKey] = true
		img := normalizeTVDBArtworkURL(c.PersonImgURL)
		if img == "" {
			img = normalizeTVDBArtworkURL(c.Image)
		}
		crew = append(crew, ShowPerson{
			ID:          personID,
			Name:        personName,
			Image:       img,
			Role:        role,
			VoiceActors: []ShowPerson{},
		})
	}
	return cast, crew
}

func (p *TVDB) loadShowDetailsAndPeopleWithGate(ctx context.Context, id string, credentials Credentials, gate *showRateGate) (ShowDetails, []ShowPerson, []ShowPerson, error) {
	if err := ctx.Err(); err != nil {
		return ShowDetails{}, nil, nil, err
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return ShowDetails{}, nil, nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("invalid TheTVDB series ID")}
	}
	canonicalID := strconv.Itoa(number)

	var raw tvdbExtendedSeriesPayload
	path := "/series/" + url.PathEscape(canonicalID) + "/extended?meta=translations"
	if err := p.authorizedShowGetWithGate(ctx, path, "show details", credentials, gate, &raw); err != nil {
		return ShowDetails{}, nil, nil, err
	}
	d := raw.Data
	if d.ID <= 0 {
		return ShowDetails{}, nil, nil, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}
	if d.ID != number {
		return ShowDetails{}, nil, nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("TheTVDB returned mismatched series ID %d instead of %d", d.ID, number)}
	}

	engTitle := ""
	synonyms := make([]string, 0)
	for _, tr := range d.Translations.NameTranslations {
		if !strings.EqualFold(strings.TrimSpace(tr.Language), "eng") {
			continue
		}
		clean := strings.TrimSpace(tr.Name)
		if clean == "" {
			continue
		}
		if !tr.IsAlias && engTitle == "" {
			engTitle = clean
		} else if tr.IsAlias {
			synonyms = append(synonyms, clean)
		}
	}
	for _, al := range d.Aliases {
		if strings.EqualFold(strings.TrimSpace(al.Language), "eng") {
			if clean := strings.TrimSpace(al.Name); clean != "" {
				synonyms = append(synonyms, clean)
			}
		}
	}
	origTitle := strings.TrimSpace(d.Name)
	displayTitle := engTitle
	if displayTitle == "" {
		displayTitle = origTitle
	}
	if displayTitle == "" {
		return ShowDetails{}, nil, nil, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}
	nativeTitle := origTitle
	if strings.EqualFold(nativeTitle, displayTitle) {
		nativeTitle = ""
	}
	dedupedSynonyms := make([]string, 0, len(synonyms))
	seenSyn := map[string]bool{strings.ToLower(displayTitle): true}
	for _, s := range synonyms {
		lower := strings.ToLower(s)
		if seenSyn[lower] {
			continue
		}
		seenSyn[lower] = true
		dedupedSynonyms = append(dedupedSynonyms, s)
	}

	overview := ""
	for _, ov := range d.Translations.OverviewTranslations {
		if strings.EqualFold(strings.TrimSpace(ov.Language), "eng") {
			if clean := strings.TrimSpace(ov.Overview); clean != "" {
				overview = clean
				break
			}
		}
	}
	if overview == "" {
		overview = strings.TrimSpace(d.Overview)
	}
	overview = multiNewlinePattern.ReplaceAllString(strings.ReplaceAll(overview, "\r\n", "\n"), "\n\n")

	genres := make([]string, 0, len(d.Genres))
	seenGenres := make(map[string]bool)
	for _, g := range d.Genres {
		name := strings.TrimSpace(g.Name)
		lower := strings.ToLower(name)
		if name == "" || seenGenres[lower] {
			continue
		}
		seenGenres[lower] = true
		genres = append(genres, name)
	}

	networks := make([]string, 0)
	studios := make([]string, 0)
	producers := make([]string, 0)
	seenNet := make(map[string]bool)
	seenStudio := make(map[string]bool)
	seenProd := make(map[string]bool)
	addUnique := func(dst *[]string, seen map[string]bool, val string) {
		clean := strings.TrimSpace(val)
		lower := strings.ToLower(clean)
		if clean == "" || seen[lower] {
			return
		}
		seen[lower] = true
		*dst = append(*dst, clean)
	}
	if d.OriginalNetwork != nil {
		addUnique(&networks, seenNet, d.OriginalNetwork.Name)
	}
	if d.LatestNetwork != nil {
		addUnique(&networks, seenNet, d.LatestNetwork.Name)
	}
	for _, c := range d.Companies {
		if strings.EqualFold(strings.TrimSpace(c.CompanyType.CompanyTypeName), "studio") {
			addUnique(&studios, seenStudio, c.Name)
		}
	}
	for _, c := range d.Companies {
		switch strings.ToLower(strings.TrimSpace(c.CompanyType.CompanyTypeName)) {
		case "network":
			addUnique(&networks, seenNet, c.Name)
		case "production company":
			if !seenStudio[strings.ToLower(strings.TrimSpace(c.Name))] {
				addUnique(&producers, seenProd, c.Name)
			}
		}
	}

	rating := ""
	for _, cr := range d.ContentRatings {
		if strings.EqualFold(strings.TrimSpace(cr.Country), "usa") && strings.TrimSpace(cr.Name) != "" {
			rating = strings.TrimSpace(cr.Name)
			break
		}
	}
	if rating == "" {
		for _, cr := range d.ContentRatings {
			if clean := strings.TrimSpace(cr.Name); clean != "" {
				rating = clean
				break
			}
		}
	}

	trailerURL := ""
	for _, tr := range d.Trailers {
		if strings.EqualFold(strings.TrimSpace(tr.Language), "eng") {
			if u := tvdbYouTubeTrailerURL(tr.URL); u != "" {
				trailerURL = u
				break
			}
		}
	}
	if trailerURL == "" {
		for _, tr := range d.Trailers {
			if u := tvdbYouTubeTrailerURL(tr.URL); u != "" {
				trailerURL = u
				break
			}
		}
	}

	externalIDs := make(map[string]string)
	links := make([]ShowExternalLink, 0)
	seenLinks := make(map[string]bool)
	addLink := func(site, linkType, rawURL string) {
		safe := safeShowExternalURL(rawURL)
		if safe == "" {
			return
		}
		key := strings.ToLower(site) + "|" + safe
		if seenLinks[key] {
			return
		}
		seenLinks[key] = true
		links = append(links, ShowExternalLink{Site: site, Type: linkType, URL: safe})
	}
	for _, rid := range d.RemoteIDs {
		val := strings.TrimSpace(rid.ID)
		if val == "" {
			continue
		}
		switch strings.ToLower(strings.TrimSpace(rid.SourceName)) {
		case "imdb":
			if tvdbIMDbPattern.MatchString(val) {
				externalIDs["imdb"] = val
				addLink("IMDb", "INFO", "https://www.imdb.com/title/"+val+"/")
			}
		case "wikidata":
			externalIDs["wikidata"] = val
		case "official website":
			addLink("Official Website", "INFO", val)
		case "wikipedia":
			if strings.HasPrefix(strings.ToLower(val), "https://") {
				addLink("Wikipedia", "INFO", val)
			} else if tvdbWikiPattern.MatchString(val) {
				addLink("Wikipedia", "INFO", "https://en.wikipedia.org/wiki/"+val)
			}
		case "x (twitter)", "twitter":
			handle := strings.TrimPrefix(val, "@")
			if strings.HasPrefix(strings.ToLower(val), "https://") {
				addLink("X", "OTHER", val)
			} else if tvdbHandlePattern.MatchString(handle) {
				addLink("X", "OTHER", "https://x.com/"+handle)
			}
		case "reddit":
			sub := strings.TrimPrefix(strings.TrimPrefix(val, "r/"), "/r/")
			if strings.HasPrefix(strings.ToLower(val), "https://") {
				addLink("Reddit", "OTHER", val)
			} else if tvdbSubredditPattern.MatchString(sub) {
				addLink("Reddit", "OTHER", "https://www.reddit.com/r/"+sub)
			}
		case "fan site":
			addLink("Fan Site", "OTHER", val)
		}
	}
	if len(externalIDs) == 0 {
		externalIDs = nil
	}

	seasonMap := make(map[int]ShowSeasonSummary)
	collectSeasons := func(matchFn func(id int, typ string) bool) {
		for _, s := range d.Seasons {
			if !matchFn(s.Type.ID, strings.ToLower(strings.TrimSpace(s.Type.Type))) || s.Number < 0 {
				continue
			}
			if _, exists := seasonMap[s.Number]; exists {
				continue
			}
			name := fmt.Sprintf("Season %d", s.Number)
			if s.Number == 0 {
				name = "Specials"
			}
			seasonMap[s.Number] = ShowSeasonSummary{
				ID:     strconv.Itoa(s.ID),
				Season: s.Number,
				Name:   name,
				Poster: normalizeTVDBArtworkURL(s.Image),
			}
		}
	}
	collectSeasons(func(_ int, typ string) bool { return typ == "official" })
	if len(seasonMap) == 0 && d.DefaultSeasonType > 0 {
		collectSeasons(func(id int, _ string) bool { return id == d.DefaultSeasonType })
	}
	regularNums := make([]int, 0, len(seasonMap))
	hasSpecials := false
	for num := range seasonMap {
		if num == 0 {
			hasSpecials = true
		} else {
			regularNums = append(regularNums, num)
		}
	}
	sort.Ints(regularNums)
	seasons := make([]ShowSeasonSummary, 0, len(seasonMap))
	for _, num := range regularNums {
		seasons = append(seasons, seasonMap[num])
	}
	if hasSpecials {
		seasons = append(seasons, seasonMap[0])
	}

	var seasonYear int
	if y, yErr := strconv.Atoi(strings.TrimSpace(d.Year)); yErr == nil && y > 0 {
		seasonYear = y
	} else if len(d.FirstAired) >= 4 {
		if y, yErr := strconv.Atoi(d.FirstAired[:4]); yErr == nil && y > 0 {
			seasonYear = y
		}
	}
	duration := d.AverageRuntime
	if duration < 0 {
		duration = 0
	}
	showURL := tvdbWebSeriesURL(d.Slug, canonicalID)
	cast, crew := splitTVDBPeople(d.Characters)

	details := ShowDetails{
		Provider:           p.Name(),
		ID:                 canonicalID,
		Title:              displayTitle,
		EnglishTitle:       engTitle,
		NativeTitle:        nativeTitle,
		Synonyms:           dedupedSynonyms,
		Description:        overview,
		Poster:             pickTVDBPoster(d.Image, d.Artworks),
		Banner:             pickTVDBBanner(d.Artworks),
		Format:             "TV",
		Status:             strings.TrimSpace(d.Status.Name),
		SeasonYear:         seasonYear,
		StartDate:          strings.TrimSpace(d.FirstAired),
		EndDate:            strings.TrimSpace(d.LastAired),
		Duration:           duration,
		CountryOfOrigin:    strings.ToUpper(strings.TrimSpace(d.OriginalCountry)),
		Rating:             rating,
		Genres:             genres,
		Studios:            studios,
		Producers:          producers,
		Networks:           networks,
		Schedule:           formatTVDBSchedule(d.AirsDays, d.AirsTime),
		ExternalIDs:        externalIDs,
		Seasons:            seasons,
		Tags:               []ShowTag{},
		Rankings:           []ShowRanking{},
		Links:              links,
		TrailerURL:         trailerURL,
		ScoreDistribution:  []ShowScoreBucket{},
		StatusDistribution: []ShowStatusBucket{},
		StreamingEpisodes:  []ShowStreamingEpisode{},
		AiringSchedule:     []ShowNextAiring{},
		FeaturedCharacters: []ShowPerson{},
		Related:            []ShowRelated{},
		Recommendations:    []ShowRecommendation{},
		URL:                showURL,
		Attribution: &ShowAttribution{
			PrimaryProvider: p.Name(),
			PrimaryID:       canonicalID,
			PrimaryURL:      showURL,
			SeriesModel:     "season",
			LicenseNote:     tvdbLicenseNote,
			Sections: map[string]ShowProviderSection{
				"overview":   {Supported: true, Provider: p.Name()},
				"episodes":   {Supported: true, Provider: p.Name()},
				"characters": {Supported: true, Provider: p.Name()},
				"staff":      {Supported: true, Provider: p.Name()},
				"related":    {Supported: false, Provider: p.Name()},
				"statistics": {Supported: false, Provider: p.Name()},
			},
		},
	}
	return details, cast, crew, nil
}

type tvdbShowOrderEpisodes struct {
	bySeason map[int][]ShowEpisode
}

func (p *TVDB) loadOfficialEpisodesOrderWithGate(ctx context.Context, id string, credentials Credentials, gate *showRateGate) (tvdbShowOrderEpisodes, error) {
	if err := ctx.Err(); err != nil {
		return tvdbShowOrderEpisodes{}, err
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return tvdbShowOrderEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show episodes", Err: fmt.Errorf("invalid TheTVDB series ID")}
	}
	canonicalID := strconv.Itoa(number)

	bySeason := make(map[int][]ShowEpisode)
	seen := make(map[string]bool)
	rawFetched := 0
	expectedTotal := 0

	for page := 0; page < tvdbMaxShowEpisodePages; page++ {
		path := fmt.Sprintf("/series/%s/episodes/official/eng?page=%d", url.PathEscape(canonicalID), page)
		var response struct {
			Data struct {
				ID       int `json:"id"`
				Episodes []struct {
					ID           int    `json:"id"`
					SeasonNumber int    `json:"seasonNumber"`
					Number       int    `json:"number"`
					Name         string `json:"name"`
					Overview     string `json:"overview"`
					Aired        string `json:"aired"`
					Runtime      int    `json:"runtime"`
					Image        string `json:"image"`
				} `json:"episodes"`
			} `json:"data"`
			Links struct {
				Next       string `json:"next"`
				TotalItems int    `json:"total_items"`
				PageSize   int    `json:"page_size"`
			} `json:"links"`
		}
		if err := p.authorizedShowGetWithGate(ctx, path, "show episodes", credentials, gate, &response); err != nil {
			return tvdbShowOrderEpisodes{}, err
		}
		if response.Data.ID > 0 && response.Data.ID != number {
			return tvdbShowOrderEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show episodes", Err: fmt.Errorf("TheTVDB returned mismatched series ID %d instead of %d", response.Data.ID, number)}
		}
		if response.Links.TotalItems > expectedTotal {
			expectedTotal = response.Links.TotalItems
		}
		returned := len(response.Data.Episodes)
		rawFetched += returned

		for _, ep := range response.Data.Episodes {
			if ep.SeasonNumber < 0 || ep.Number < 0 {
				continue
			}
			epID := ""
			if ep.ID > 0 {
				epID = strconv.Itoa(ep.ID)
			}
			title := strings.TrimSpace(ep.Name)
			if title == "" {
				if ep.SeasonNumber == 0 {
					title = fmt.Sprintf("Special %d", ep.Number)
				} else {
					title = fmt.Sprintf("Episode %d", ep.Number)
				}
			}
			dedupeKey := epID
			if dedupeKey == "" {
				dedupeKey = fmt.Sprintf("s%d:e%d:%s", ep.SeasonNumber, ep.Number, title)
			}
			if seen[dedupeKey] {
				continue
			}
			seen[dedupeKey] = true
			epType := "regular"
			if ep.SeasonNumber == 0 {
				epType = "special"
			}
			duration := ep.Runtime
			if duration < 0 {
				duration = 0
			}
			bySeason[ep.SeasonNumber] = append(bySeason[ep.SeasonNumber], ShowEpisode{
				ID:        epID,
				Season:    ep.SeasonNumber,
				Number:    ep.Number,
				Type:      epType,
				Title:     title,
				Summary:   multiNewlinePattern.ReplaceAllString(strings.ReplaceAll(strings.TrimSpace(ep.Overview), "\r\n", "\n"), "\n\n"),
				Thumbnail: normalizeTVDBArtworkURL(ep.Image),
				AirDate:   strings.TrimSpace(ep.Aired),
				Duration:  duration,
				Provider:  p.Name(),
			})
		}

		total := expectedTotal
		if response.Links.TotalItems > 0 {
			total = response.Links.TotalItems
		}
		pageSize := response.Links.PageSize
		if returned == 0 || (pageSize > 0 && returned < pageSize) {
			if total > 0 && rawFetched < total {
				return tvdbShowOrderEpisodes{}, &ProviderError{
					Code:      ErrorBadResponse,
					Provider:  p.Name(),
					Operation: "show episodes",
					Err:       fmt.Errorf("TheTVDB episode list is incomplete: received %d of %d episodes", rawFetched, total),
				}
			}
			break
		}
		hasMore := false
		if total > 0 {
			hasMore = rawFetched < total
		} else {
			hasMore = strings.TrimSpace(response.Links.Next) != ""
		}
		if !hasMore {
			break
		}
		if page+1 >= tvdbMaxShowEpisodePages {
			return tvdbShowOrderEpisodes{}, &ProviderError{
				Code:      ErrorBadResponse,
				Provider:  p.Name(),
				Operation: "show episodes",
				Err:       fmt.Errorf("TheTVDB episode list exceeds the %d-page limit", tvdbMaxShowEpisodePages),
			}
		}
	}

	for s := range bySeason {
		eps := bySeason[s]
		sort.SliceStable(eps, func(i, j int) bool {
			if eps[i].Number != eps[j].Number {
				return eps[i].Number < eps[j].Number
			}
			return eps[i].ID < eps[j].ID
		})
		bySeason[s] = eps
	}
	return tvdbShowOrderEpisodes{bySeason: bySeason}, nil
}

func sliceTVDBShowEpisodesPage(id string, season, page int, order tvdbShowOrderEpisodes) ShowEpisodes {
	all := order.bySeason[season]
	total := len(all)
	if page < 1 || total == 0 {
		return ShowEpisodes{Provider: "TheTVDB", ID: id, Season: season, Episodes: []ShowEpisode{}, Page: page, HasNextPage: false, Total: total}
	}
	start := (page - 1) * tvdbShowEpisodesPageSize
	if start >= total {
		return ShowEpisodes{Provider: "TheTVDB", ID: id, Season: season, Episodes: []ShowEpisode{}, Page: page, HasNextPage: false, Total: total}
	}
	end := start + tvdbShowEpisodesPageSize
	hasNext := end < total && page < 100
	if end > total {
		end = total
	}
	items := make([]ShowEpisode, end-start)
	copy(items, all[start:end])
	return ShowEpisodes{
		Provider:    "TheTVDB",
		ID:          id,
		Season:      season,
		Episodes:    items,
		Page:        page,
		HasNextPage: hasNext,
		Total:       total,
	}
}

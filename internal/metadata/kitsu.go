package metadata

import (
	"context"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
)

const kitsuAPIBaseURL = "https://kitsu.app/api/edge"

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
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, ShowPeople: true, ShowEpisodes: true}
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

func kitsuAllowsProvisionalMissingEpisodeCount(attributes kitsuAttributes) bool {
	return attributes.EpisodeCount <= 0 && strings.EqualFold(strings.TrimSpace(attributes.Status), "current")
}

func kitsuHasMoreEpisodePages(offset, returnedCount, totalCount int, nextLink string) bool {
	if returnedCount == 0 {
		return false
	}
	if totalCount > 0 {
		return offset+returnedCount < totalCount
	}
	return strings.TrimSpace(nextLink) != "" && returnedCount >= kitsuPageLimit
}

func (p *Kitsu) LoadSeasons(ctx context.Context, id string, _ Credentials) ([]int, error) {
	item, err := p.loadAnime(ctx, id, "load seasons")
	if err != nil {
		return nil, err
	}
	if item.Attributes.EpisodeCount <= 0 && !kitsuAllowsProvisionalMissingEpisodeCount(item.Attributes) {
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
	provisional := kitsuAllowsProvisionalMissingEpisodeCount(attributes)
	if attributes.EpisodeCount <= 0 && !provisional {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details", Err: fmt.Errorf("episode count is unavailable")}
	}
	episodes := attributes.EpisodeCount
	if provisional {
		episodes = 0
	}
	season := kitsuSeasonNumber(attributes)
	return []SeasonDetail{{
		Season:                  season,
		Name:                    fmt.Sprintf("Season %d", season),
		Episodes:                episodes,
		EpisodeCountProvisional: provisional,
		Year:                    kitsuYear(attributes.StartDate),
		Premiered:               strings.TrimSpace(attributes.StartDate),
		Ended:                   strings.TrimSpace(attributes.EndDate),
		Poster:                  attributes.PosterImage.best(),
		Summary:                 strings.TrimSpace(attributes.Synopsis),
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

	canonicalID := strings.TrimSpace(id)
	capacity := item.Attributes.EpisodeCount
	if capacity < 0 {
		capacity = 0
	}
	result := make([]EpisodeInfo, 0, capacity)
	seen := make(map[int]struct{})
	expectedTotal := 0

	for page := 1; ; page++ {
		offset := (page - 1) * kitsuPageLimit
		requestURL := fmt.Sprintf("%s/anime/%s/episodes?sort=number&page%%5Blimit%%5D=%d&page%%5Boffset%%5D=%d", p.baseURL, url.PathEscape(canonicalID), kitsuPageLimit, offset)
		var response kitsuEpisodeResponse
		if err := p.getAbsoluteJSON(ctx, requestURL, "load episodes", &response); err != nil {
			return nil, err
		}
		if response.Meta.Count > expectedTotal {
			expectedTotal = response.Meta.Count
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
		returned := len(response.Data)
		total := expectedTotal
		if response.Meta.Count > 0 {
			total = response.Meta.Count
		}
		if returned == 0 || returned < kitsuPageLimit {
			if total > 0 && offset+returned < total {
				return nil, &ProviderError{
					Code:      ErrorBadResponse,
					Provider:  p.Name(),
					Operation: "load episodes",
					Err:       fmt.Errorf("Kitsu episode list is incomplete: received %d of %d episodes", offset+returned, total),
				}
			}
			break
		}
		if !kitsuHasMoreEpisodePages(offset, returned, total, response.Links.Next) {
			break
		}
		if page >= kitsuMaxPage {
			return nil, &ProviderError{
				Code:      ErrorBadResponse,
				Provider:  p.Name(),
				Operation: "load episodes",
				Err:       fmt.Errorf("Kitsu episode list exceeds the %d-page limit", kitsuMaxPage),
			}
		}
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
	Meta  kitsuPageMeta          `json:"meta"`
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

const (
	kitsuPageLimit      = 20
	kitsuMaxPage        = 100
	kitsuETagMaxEntries = 64

	kitsuShowDetailsQuery = "include=categories,animeProductions.producer,mediaRelationships.destination,streamingLinks.streamer&fields%5Banime%5D=slug,canonicalTitle,titles,abbreviatedTitles,synopsis,startDate,endDate,status,subtype,episodeCount,episodeLength,ageRating,ageRatingGuide,nsfw,averageRating,ratingFrequencies,ratingRank,popularityRank,userCount,favoritesCount,posterImage,coverImage,youtubeVideoId,categories,animeProductions,mediaRelationships,streamingLinks&fields%5Bcategories%5D=title,slug,nsfw&fields%5BanimeProductions%5D=role,producer&fields%5Bproducers%5D=name&fields%5BmediaRelationships%5D=role,destination&fields%5Bmanga%5D=slug,canonicalTitle,titles,subtype,status,posterImage&fields%5BstreamingLinks%5D=url,subs,dubs,streamer&fields%5Bstreamers%5D=siteName"
	kitsuEpisodesFields   = "fields%5Bepisodes%5D=number,seasonNumber,relativeNumber,canonicalTitle,titles,synopsis,airdate,length,thumbnail"
	kitsuCharactersQuery  = "include=character,voices.person&sort=role&fields%5BmediaCharacters%5D=role,character,voices&fields%5Bcharacters%5D=canonicalName,names,image&fields%5BcharacterVoices%5D=locale,person&fields%5Bpeople%5D=name,image"
	kitsuStaffQuery       = "include=person&fields%5BmediaStaff%5D=role,person&fields%5Bpeople%5D=name,image"
)

var kitsuSlugPattern = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)

type kitsuETagEntry struct {
	etag  string
	value any
}

// kitsuConditionalCache is a bounded, memory-only ETag revalidation store for
// Kitsu responses (Cache-Control: private, max-age=0, must-revalidate).
// Entries are never served fresh without origin revalidation via If-None-Match.
type kitsuConditionalCache struct {
	mu          sync.Mutex
	maxEntries  int
	entries     map[string]kitsuETagEntry
	order       []string
	generations map[string]uint64
}

func newKitsuConditionalCache(maxEntries int) *kitsuConditionalCache {
	if maxEntries <= 0 {
		maxEntries = kitsuETagMaxEntries
	}
	return &kitsuConditionalCache{
		maxEntries:  maxEntries,
		entries:     make(map[string]kitsuETagEntry),
		generations: make(map[string]uint64),
	}
}

func (c *kitsuConditionalCache) Snapshot(key string) (string, any, bool, uint64) {
	if c == nil {
		return "", nil, false, 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	gen := c.generations[key]
	entry, ok := c.entries[key]
	if !ok || entry.etag == "" || entry.value == nil {
		return "", nil, false, gen
	}
	c.touchOrderLocked(key)
	return entry.etag, entry.value, true, gen
}

func (c *kitsuConditionalCache) InvalidateKey(key string) uint64 {
	if c == nil {
		return 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	next := c.generations[key] + 1
	c.generations[key] = next
	delete(c.entries, key)
	c.removeOrderLocked(key)
	return next
}

func (c *kitsuConditionalCache) InvalidateShow(canonicalID, detailsKey string) uint64 {
	if c == nil {
		return 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	showDetailsKey := "details:kitsu:" + canonicalID
	epPrefix := "episodes:kitsu:" + canonicalID + ":"
	peoplePrefix := "people:kitsu:" + canonicalID + ":"

	c.generations[showDetailsKey] = c.generations[showDetailsKey] + 1
	delete(c.entries, showDetailsKey)
	c.removeOrderLocked(showDetailsKey)

	seen := make(map[string]bool)
	for key := range c.entries {
		if strings.HasPrefix(key, epPrefix) || strings.HasPrefix(key, peoplePrefix) {
			seen[key] = true
			delete(c.entries, key)
			c.removeOrderLocked(key)
		}
	}
	for key := range c.generations {
		if strings.HasPrefix(key, epPrefix) || strings.HasPrefix(key, peoplePrefix) {
			seen[key] = true
		}
	}
	for key := range seen {
		c.generations[key] = c.generations[key] + 1
	}
	return c.generations[detailsKey]
}

func (c *kitsuConditionalCache) SetIfGen(key string, expectedGen uint64, etag string, value any) bool {
	if c == nil || strings.TrimSpace(etag) == "" || value == nil {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.generations[key] != expectedGen {
		return false
	}
	c.entries[key] = kitsuETagEntry{etag: strings.TrimSpace(etag), value: value}
	c.touchOrderLocked(key)
	for c.maxEntries > 0 && len(c.order) > c.maxEntries {
		oldest := c.order[0]
		c.order = c.order[1:]
		delete(c.entries, oldest)
	}
	return true
}

func (c *kitsuConditionalCache) touchOrderLocked(key string) {
	c.removeOrderLocked(key)
	c.order = append(c.order, key)
}

func (c *kitsuConditionalCache) removeOrderLocked(key string) {
	for i, existing := range c.order {
		if existing == key {
			c.order = append(c.order[:i], c.order[i+1:]...)
			return
		}
	}
}

func kitsuConditionalGet(
	ctx context.Context,
	client *Client,
	requestURL string,
	operation string,
	gate *showRateGate,
	ifNoneMatch string,
	target any,
) (bool, string, error) {
	if err := ctx.Err(); err != nil {
		return false, "", err
	}
	if err := gate.Check("Kitsu", operation); err != nil {
		return false, "", err
	}
	if client == nil {
		client = NewClient(nil)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, requestURL, nil)
	if err != nil {
		return false, "", fmt.Errorf("create %s request: %w", operation, sanitizeMetadataRequestError(err))
	}
	req.Header.Set("Accept", "application/vnd.api+json")
	req.Header.Set("Content-Type", "application/vnd.api+json")
	req.Header.Set("User-Agent", client.userAgent)
	if trimmed := strings.TrimSpace(ifNoneMatch); trimmed != "" {
		req.Header.Set("If-None-Match", trimmed)
	}

	resp, err := client.httpClient.Do(req)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return false, "", ctxErr
		}
		return false, "", &ProviderError{Code: ErrorUnavailable, Provider: "Kitsu", Operation: operation, Err: sanitizeMetadataRequestError(err)}
	}
	defer resp.Body.Close()

	retrySecs := gate.Observe(resp.Header, resp.StatusCode)
	etag := strings.TrimSpace(resp.Header.Get("ETag"))

	if resp.StatusCode == http.StatusNotModified {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return true, etag, nil
	}
	if resp.StatusCode == http.StatusTooManyRequests {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		if retrySecs > 0 {
			return false, "", &ProviderError{
				Code:      ErrorRateLimited,
				Provider:  "Kitsu",
				Operation: operation,
				Status:    resp.StatusCode,
				Err:       fmt.Errorf("rate limit active; retry in %d seconds", retrySecs),
			}
		}
		return false, "", &ProviderError{Code: ErrorRateLimited, Provider: "Kitsu", Operation: operation, Status: resp.StatusCode}
	}
	if resp.StatusCode == http.StatusNotFound {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return false, "", &ProviderError{
			Code:      ErrorNoResults,
			Provider:  "Kitsu",
			Operation: operation,
			Status:    resp.StatusCode,
			Err:       fmt.Errorf("entry not found on Kitsu"),
		}
	}
	if resp.StatusCode == http.StatusForbidden {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return false, "", &ProviderError{
			Code:      ErrorUnavailable,
			Provider:  "Kitsu",
			Operation: operation,
			Status:    resp.StatusCode,
			Err:       fmt.Errorf("Kitsu API temporarily unavailable or blocked"),
		}
	}
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		code := ErrorBadResponse
		if resp.StatusCode >= http.StatusInternalServerError {
			code = ErrorUnavailable
		}
		return false, "", &ProviderError{Code: code, Provider: "Kitsu", Operation: operation, Status: resp.StatusCode}
	}

	if err := decodeBoundedJSONResponse(ctx, resp.Body, client, "Kitsu", operation, target); err != nil {
		return false, "", err
	}
	return false, etag, nil
}

type kitsuRelRef struct {
	Type string `json:"type"`
	ID   string `json:"id"`
}

type kitsuToOneRel struct {
	Data *kitsuRelRef `json:"data"`
}

type kitsuToManyRel struct {
	Data []kitsuRelRef `json:"data"`
}

type kitsuTitlesMap struct {
	English         string `json:"en"`
	EnglishUS       string `json:"en_us"`
	EnglishJapanese string `json:"en_jp"`
	Japanese        string `json:"ja_jp"`
}

type kitsuRichAnimeAttrs struct {
	Slug              string            `json:"slug"`
	CanonicalTitle    string            `json:"canonicalTitle"`
	Titles            kitsuTitlesMap    `json:"titles"`
	AbbreviatedTitles []string          `json:"abbreviatedTitles"`
	Synopsis          string            `json:"synopsis"`
	StartDate         string            `json:"startDate"`
	EndDate           string            `json:"endDate"`
	Status            string            `json:"status"`
	Subtype           string            `json:"subtype"`
	EpisodeCount      int               `json:"episodeCount"`
	EpisodeLength     int               `json:"episodeLength"`
	AgeRating         string            `json:"ageRating"`
	AgeRatingGuide    string            `json:"ageRatingGuide"`
	NSFW              bool              `json:"nsfw"`
	AverageRating     string            `json:"averageRating"`
	RatingFrequencies map[string]string `json:"ratingFrequencies"`
	RatingRank        int               `json:"ratingRank"`
	PopularityRank    int               `json:"popularityRank"`
	UserCount         int               `json:"userCount"`
	FavoritesCount    int               `json:"favoritesCount"`
	PosterImage       kitsuPosterImage  `json:"posterImage"`
	CoverImage        kitsuPosterImage  `json:"coverImage"`
	YouTubeVideoID    string            `json:"youtubeVideoId"`
}

type kitsuIncludedResource struct {
	ID         string `json:"id"`
	Type       string `json:"type"`
	Attributes struct {
		Slug           string           `json:"slug"`
		Title          string           `json:"title"`
		Name           string           `json:"name"`
		SiteName       string           `json:"siteName"`
		Role           string           `json:"role"`
		URL            string           `json:"url"`
		Locale         string           `json:"locale"`
		NSFW           bool             `json:"nsfw"`
		CanonicalTitle string           `json:"canonicalTitle"`
		CanonicalName  string           `json:"canonicalName"`
		Titles         kitsuTitlesMap   `json:"titles"`
		Names          kitsuTitlesMap   `json:"names"`
		Subtype        string           `json:"subtype"`
		Status         string           `json:"status"`
		StartDate      string           `json:"startDate"`
		EpisodeCount   int              `json:"episodeCount"`
		PosterImage    kitsuPosterImage `json:"posterImage"`
		Image          kitsuPosterImage `json:"image"`
	} `json:"attributes"`
	Relationships struct {
		Producer    kitsuToOneRel  `json:"producer"`
		Destination kitsuToOneRel  `json:"destination"`
		Streamer    kitsuToOneRel  `json:"streamer"`
		Character   kitsuToOneRel  `json:"character"`
		Person      kitsuToOneRel  `json:"person"`
		Voices      kitsuToManyRel `json:"voices"`
	} `json:"relationships"`
}

type kitsuDetailsPayload struct {
	Data struct {
		ID            string              `json:"id"`
		Type          string              `json:"type"`
		Attributes    kitsuRichAnimeAttrs `json:"attributes"`
		Relationships struct {
			Categories         kitsuToManyRel `json:"categories"`
			AnimeProductions   kitsuToManyRel `json:"animeProductions"`
			MediaRelationships kitsuToManyRel `json:"mediaRelationships"`
			StreamingLinks     kitsuToManyRel `json:"streamingLinks"`
		} `json:"relationships"`
	} `json:"data"`
	Included []kitsuIncludedResource `json:"included"`
}

type kitsuPageMeta struct {
	Count int `json:"count"`
}

type kitsuShowEpisodeAttrs struct {
	Number         int              `json:"number"`
	SeasonNumber   int              `json:"seasonNumber"`
	RelativeNumber *int             `json:"relativeNumber"`
	CanonicalTitle string           `json:"canonicalTitle"`
	Titles         kitsuTitlesMap   `json:"titles"`
	Synopsis       string           `json:"synopsis"`
	Description    string           `json:"description"`
	AirDate        string           `json:"airdate"`
	Length         int              `json:"length"`
	Thumbnail      kitsuPosterImage `json:"thumbnail"`
}

type kitsuShowEpisodesPayload struct {
	Data []struct {
		ID         string                `json:"id"`
		Type       string                `json:"type"`
		Attributes kitsuShowEpisodeAttrs `json:"attributes"`
	} `json:"data"`
	Meta  kitsuPageMeta `json:"meta"`
	Links struct {
		Next string `json:"next"`
	} `json:"links"`
}

type kitsuShowPeoplePayload struct {
	Data     []kitsuIncludedResource `json:"data"`
	Included []kitsuIncludedResource `json:"included"`
	Meta     kitsuPageMeta           `json:"meta"`
	Links    struct {
		Next string `json:"next"`
	} `json:"links"`
}

func indexKitsuIncluded(items []kitsuIncludedResource) map[string]kitsuIncludedResource {
	index := make(map[string]kitsuIncludedResource, len(items))
	for _, item := range items {
		t := strings.ToLower(strings.TrimSpace(item.Type))
		id := strings.TrimSpace(item.ID)
		if t == "" || id == "" {
			continue
		}
		index[t+":"+id] = item
	}
	return index
}

func lookupKitsuIncluded(index map[string]kitsuIncludedResource, ref *kitsuRelRef) (kitsuIncludedResource, bool) {
	if ref == nil {
		return kitsuIncludedResource{}, false
	}
	t := strings.ToLower(strings.TrimSpace(ref.Type))
	id := strings.TrimSpace(ref.ID)
	if t == "" || id == "" {
		return kitsuIncludedResource{}, false
	}
	item, ok := index[t+":"+id]
	return item, ok
}

func kitsuWebURL(mediaPath, slug, fallbackID string) string {
	cleanSlug := strings.TrimSpace(slug)
	if cleanSlug != "" && kitsuSlugPattern.MatchString(cleanSlug) {
		return "https://kitsu.app/" + mediaPath + "/" + url.PathEscape(cleanSlug)
	}
	return "https://kitsu.app/" + mediaPath + "/" + url.PathEscape(strings.TrimSpace(fallbackID))
}

func formatKitsuRating(ageRating, guide string) string {
	rating := strings.TrimSpace(ageRating)
	cleanGuide := strings.TrimSpace(guide)
	switch {
	case rating != "" && cleanGuide != "":
		return fmt.Sprintf("%s — %s", rating, cleanGuide)
	case rating != "":
		return rating
	default:
		return cleanGuide
	}
}

func kitsuRatingFrequenciesToBuckets(freqs map[string]string) []ShowScoreBucket {
	if len(freqs) == 0 {
		return []ShowScoreBucket{}
	}
	totals := make(map[int]int, 10)
	grandTotal := 0
	for rawKey, rawVal := range freqs {
		k, err := strconv.Atoi(strings.TrimSpace(rawKey))
		if err != nil || k < 2 || k > 20 {
			continue
		}
		count, err := strconv.Atoi(strings.TrimSpace(rawVal))
		if err != nil || count < 0 {
			continue
		}
		bucket := ((k + 1) / 2) * 10
		totals[bucket] += count
		grandTotal += count
	}
	if grandTotal == 0 {
		return []ShowScoreBucket{}
	}
	out := make([]ShowScoreBucket, 0, 10)
	for score := 10; score <= 100; score += 10 {
		out = append(out, ShowScoreBucket{Score: score, Amount: totals[score]})
	}
	return out
}

func normalizeKitsuRelation(raw string) string {
	upper := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(raw), " ", "_"))
	switch upper {
	case "":
		return "OTHER"
	case "SPINOFF":
		return "SPIN_OFF"
	default:
		return upper
	}
}

func cleanKitsuPlainText(value string) string {
	trimmed := strings.TrimSpace(strings.ReplaceAll(value, "\r\n", "\n"))
	if trimmed == "" {
		return ""
	}
	return multiNewlinePattern.ReplaceAllString(trimmed, "\n\n")
}

func kitsuVoiceLocaleMeta(locale string) (int, string) {
	norm := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(locale), "-", "_"))
	switch norm {
	case "ja_jp", "ja":
		return 0, "Japanese VA"
	case "en", "en_us", "en_gb":
		return 1, "English VA"
	case "es", "es_es", "es_la":
		return 2, "Spanish VA"
	case "fr", "fr_fr":
		return 2, "French VA"
	case "de", "de_de":
		return 2, "German VA"
	case "pt", "pt_br", "pt_pt":
		return 2, "Portuguese VA"
	case "it", "it_it":
		return 2, "Italian VA"
	case "ko", "ko_kr":
		return 2, "Korean VA"
	case "zh", "zh_cn", "zh_tw":
		return 2, "Chinese VA"
	default:
		return 3, "Voice Cast"
	}
}

func kitsuHasNextPage(offset, returnedCount, totalCount, page int, nextLink string) bool {
	if page >= kitsuMaxPage || returnedCount == 0 {
		return false
	}
	if totalCount > 0 {
		return offset+returnedCount < totalCount
	}
	return strings.TrimSpace(nextLink) != "" && returnedCount >= kitsuPageLimit
}

func (p *Kitsu) loadShowDetailsWithGate(ctx context.Context, id string, gate *showRateGate, ifNoneMatch string) (ShowDetails, string, bool, error) {
	if err := ctx.Err(); err != nil {
		return ShowDetails{}, "", false, err
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return ShowDetails{}, "", false, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("invalid Kitsu ID")}
	}
	canonicalID := strconv.Itoa(number)
	requestURL := p.baseURL + "/anime/" + url.PathEscape(canonicalID) + "?" + kitsuShowDetailsQuery

	var raw kitsuDetailsPayload
	notModified, etag, err := kitsuConditionalGet(ctx, p.client, requestURL, "show details", gate, ifNoneMatch, &raw)
	if err != nil {
		return ShowDetails{}, "", false, err
	}
	if notModified {
		return ShowDetails{}, etag, true, nil
	}
	gotID := strings.TrimSpace(raw.Data.ID)
	if gotID == "" {
		return ShowDetails{}, "", false, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}
	if gotID != canonicalID {
		return ShowDetails{}, "", false, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("Kitsu returned mismatched anime ID %q instead of %q", gotID, canonicalID)}
	}
	if gotType := strings.TrimSpace(raw.Data.Type); gotType != "" && !strings.EqualFold(gotType, "anime") {
		return ShowDetails{}, "", false, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("Kitsu returned unexpected resource type %q", gotType)}
	}

	attrs := raw.Data.Attributes
	included := indexKitsuIncluded(raw.Included)

	enTitle := strings.TrimSpace(attrs.Titles.English)
	if enTitle == "" {
		enTitle = strings.TrimSpace(attrs.Titles.EnglishUS)
	}
	romajiTitle := strings.TrimSpace(attrs.Titles.EnglishJapanese)
	if romajiTitle == "" {
		romajiTitle = strings.TrimSpace(attrs.CanonicalTitle)
	}
	nativeTitle := strings.TrimSpace(attrs.Titles.Japanese)
	displayTitle := enTitle
	if displayTitle == "" {
		displayTitle = romajiTitle
	}
	if displayTitle == "" {
		displayTitle = nativeTitle
	}
	if displayTitle == "" {
		return ShowDetails{}, "", false, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}

	synonyms := make([]string, 0, len(attrs.AbbreviatedTitles))
	seenSyn := map[string]bool{strings.ToLower(displayTitle): true}
	for _, s := range attrs.AbbreviatedTitles {
		clean := strings.TrimSpace(s)
		lower := strings.ToLower(clean)
		if clean == "" || seenSyn[lower] {
			continue
		}
		seenSyn[lower] = true
		synonyms = append(synonyms, clean)
	}

	genres := []string{}
	seenGenres := make(map[string]bool)
	for i := range raw.Data.Relationships.Categories.Data {
		ref := &raw.Data.Relationships.Categories.Data[i]
		cat, ok := lookupKitsuIncluded(included, ref)
		if !ok || cat.Attributes.NSFW {
			continue
		}
		name := strings.TrimSpace(cat.Attributes.Title)
		lower := strings.ToLower(name)
		if name == "" || seenGenres[lower] {
			continue
		}
		seenGenres[lower] = true
		genres = append(genres, name)
	}

	studios := []string{}
	producers := []string{}
	seenStudios := make(map[string]bool)
	seenProducers := make(map[string]bool)
	for i := range raw.Data.Relationships.AnimeProductions.Data {
		ref := &raw.Data.Relationships.AnimeProductions.Data[i]
		prodRel, ok := lookupKitsuIncluded(included, ref)
		if !ok {
			continue
		}
		prodObj, ok := lookupKitsuIncluded(included, prodRel.Relationships.Producer.Data)
		if !ok {
			continue
		}
		name := strings.TrimSpace(prodObj.Attributes.Name)
		if name == "" {
			continue
		}
		lower := strings.ToLower(name)
		if strings.EqualFold(strings.TrimSpace(prodRel.Attributes.Role), "studio") {
			if !seenStudios[lower] {
				seenStudios[lower] = true
				studios = append(studios, name)
			}
		} else {
			if !seenProducers[lower] && !seenStudios[lower] {
				seenProducers[lower] = true
				producers = append(producers, name)
			}
		}
	}

	related := []ShowRelated{}
	seenRel := make(map[string]bool)
	for i := range raw.Data.Relationships.MediaRelationships.Data {
		ref := &raw.Data.Relationships.MediaRelationships.Data[i]
		mr, ok := lookupKitsuIncluded(included, ref)
		if !ok {
			continue
		}
		dest, ok := lookupKitsuIncluded(included, mr.Relationships.Destination.Data)
		if !ok {
			continue
		}
		destType := strings.ToLower(strings.TrimSpace(dest.Type))
		var mediaType, mediaPath string
		switch destType {
		case "anime":
			mediaType = "ANIME"
			mediaPath = "anime"
		case "manga":
			mediaType = "MANGA"
			mediaPath = "manga"
		default:
			continue
		}
		relTitle := strings.TrimSpace(dest.Attributes.Titles.English)
		if relTitle == "" {
			relTitle = strings.TrimSpace(dest.Attributes.Titles.EnglishUS)
		}
		if relTitle == "" {
			relTitle = strings.TrimSpace(dest.Attributes.CanonicalTitle)
		}
		if relTitle == "" {
			relTitle = strings.TrimSpace(dest.Attributes.Titles.EnglishJapanese)
		}
		if relTitle == "" {
			relTitle = strings.TrimSpace(dest.Attributes.Titles.Japanese)
		}
		if relTitle == "" {
			continue
		}
		relation := normalizeKitsuRelation(mr.Attributes.Role)
		dedupeKey := relation + "|" + mediaType + "|" + dest.ID
		if seenRel[dedupeKey] {
			continue
		}
		seenRel[dedupeKey] = true
		var year int
		if y, yErr := strconv.Atoi(kitsuYear(dest.Attributes.StartDate)); yErr == nil && y > 0 {
			year = y
		}
		related = append(related, ShowRelated{
			ID:         strings.TrimSpace(dest.ID),
			Title:      relTitle,
			Relation:   relation,
			MediaType:  mediaType,
			Poster:     safeShowImageURL(dest.Attributes.PosterImage.best()),
			Format:     formatKitsuLabel(dest.Attributes.Subtype),
			Status:     formatKitsuLabel(dest.Attributes.Status),
			Episodes:   dest.Attributes.EpisodeCount,
			SeasonYear: year,
			URL:        kitsuWebURL(mediaPath, dest.Attributes.Slug, dest.ID),
		})
	}

	links := []ShowExternalLink{}
	seenLinks := make(map[string]bool)
	for i := range raw.Data.Relationships.StreamingLinks.Data {
		ref := &raw.Data.Relationships.StreamingLinks.Data[i]
		sl, ok := lookupKitsuIncluded(included, ref)
		if !ok {
			continue
		}
		safe := safeShowExternalURL(sl.Attributes.URL)
		if safe == "" {
			continue
		}
		site := "Streaming Link"
		if st, ok := lookupKitsuIncluded(included, sl.Relationships.Streamer.Data); ok {
			if name := strings.TrimSpace(st.Attributes.SiteName); name != "" {
				site = name
			}
		}
		dedupeKey := strings.ToLower(site) + "|" + safe
		if seenLinks[dedupeKey] {
			continue
		}
		seenLinks[dedupeKey] = true
		links = append(links, ShowExternalLink{
			Site: site,
			Type: "STREAMING",
			URL:  safe,
		})
	}

	var score float64
	var scoreScale int
	if parsed, pErr := strconv.ParseFloat(strings.TrimSpace(attrs.AverageRating), 64); pErr == nil && parsed > 0 && parsed <= 100 {
		score = math.Round(parsed*100) / 100
		scoreScale = 100
	}

	rankings := []ShowRanking{}
	if attrs.RatingRank > 0 {
		rankings = append(rankings, ShowRanking{Rank: attrs.RatingRank, Type: "RATED", AllTime: true})
	}
	if attrs.PopularityRank > 0 {
		rankings = append(rankings, ShowRanking{Rank: attrs.PopularityRank, Type: "POPULAR", AllTime: true})
	}

	var seasonYear int
	if y, yErr := strconv.Atoi(kitsuYear(attrs.StartDate)); yErr == nil && y > 0 {
		seasonYear = y
	}
	episodes := attrs.EpisodeCount
	if episodes < 0 {
		episodes = 0
	}
	duration := attrs.EpisodeLength
	if duration < 0 {
		duration = 0
	}
	popularity := attrs.UserCount
	if popularity < 0 {
		popularity = 0
	}
	favourites := attrs.FavoritesCount
	if favourites < 0 {
		favourites = 0
	}
	isAdult := attrs.NSFW || strings.EqualFold(strings.TrimSpace(attrs.AgeRating), "R18")
	showURL := kitsuWebURL("anime", attrs.Slug, canonicalID)

	return ShowDetails{
		Provider:           p.Name(),
		ID:                 canonicalID,
		Title:              displayTitle,
		EnglishTitle:       enTitle,
		RomajiTitle:        romajiTitle,
		NativeTitle:        nativeTitle,
		Synonyms:           synonyms,
		Description:        cleanKitsuPlainText(attrs.Synopsis),
		Poster:             safeShowImageURL(attrs.PosterImage.best()),
		Banner:             safeShowImageURL(attrs.CoverImage.best()),
		Format:             formatKitsuLabel(attrs.Subtype),
		Status:             formatKitsuLabel(attrs.Status),
		SeasonYear:         seasonYear,
		StartDate:          strings.TrimSpace(attrs.StartDate),
		EndDate:            strings.TrimSpace(attrs.EndDate),
		Episodes:           episodes,
		Duration:           duration,
		IsAdult:            isAdult,
		Rating:             formatKitsuRating(attrs.AgeRating, attrs.AgeRatingGuide),
		Score:              score,
		ScoreScale:         scoreScale,
		Popularity:         popularity,
		Favourites:         favourites,
		Genres:             genres,
		Studios:            studios,
		Producers:          producers,
		Networks:           []string{},
		Seasons:            []ShowSeasonSummary{},
		Tags:               []ShowTag{},
		Rankings:           rankings,
		Links:              links,
		TrailerURL:         safeShowTrailerURL("youtube", attrs.YouTubeVideoID),
		ScoreDistribution:  kitsuRatingFrequenciesToBuckets(attrs.RatingFrequencies),
		StatusDistribution: []ShowStatusBucket{},
		StreamingEpisodes:  []ShowStreamingEpisode{},
		AiringSchedule:     []ShowNextAiring{},
		FeaturedCharacters: []ShowPerson{},
		Related:            related,
		Recommendations:    []ShowRecommendation{},
		URL:                showURL,
		Attribution: &ShowAttribution{
			PrimaryProvider: p.Name(),
			PrimaryID:       canonicalID,
			PrimaryURL:      showURL,
			SeriesModel:     "release",
			Sections: map[string]ShowProviderSection{
				"overview":   {Supported: true, Provider: p.Name()},
				"episodes":   {Supported: true, Provider: p.Name()},
				"characters": {Supported: true, Provider: p.Name()},
				"staff":      {Supported: true, Provider: p.Name()},
				"related":    {Supported: true, Provider: p.Name()},
				"statistics": {Supported: true, Provider: p.Name()},
			},
		},
	}, etag, false, nil
}

func (p *Kitsu) loadShowEpisodesPageWithGate(ctx context.Context, id string, page int, gate *showRateGate, ifNoneMatch string) (ShowEpisodes, string, bool, error) {
	if err := ctx.Err(); err != nil {
		return ShowEpisodes{}, "", false, err
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 || page < 1 || page > kitsuMaxPage {
		return ShowEpisodes{}, "", false, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show episodes", Err: fmt.Errorf("invalid Kitsu episodes request")}
	}
	canonicalID := strconv.Itoa(number)
	offset := (page - 1) * kitsuPageLimit
	requestURL := fmt.Sprintf("%s/anime/%s/episodes?sort=number&page%%5Blimit%%5D=%d&page%%5Boffset%%5D=%d&%s", p.baseURL, url.PathEscape(canonicalID), kitsuPageLimit, offset, kitsuEpisodesFields)

	var raw kitsuShowEpisodesPayload
	notModified, etag, err := kitsuConditionalGet(ctx, p.client, requestURL, "show episodes", gate, ifNoneMatch, &raw)
	if err != nil {
		return ShowEpisodes{}, "", false, err
	}
	if notModified {
		return ShowEpisodes{}, etag, true, nil
	}

	episodes := make([]ShowEpisode, 0, len(raw.Data))
	seen := make(map[string]bool)
	for _, entry := range raw.Data {
		epAttrs := entry.Attributes
		epID := strings.TrimSpace(entry.ID)
		epSeason := epAttrs.SeasonNumber
		if epSeason <= 0 {
			epSeason = 1
		}
		epNum := epAttrs.Number
		dedupeKey := epID
		if dedupeKey == "" {
			dedupeKey = fmt.Sprintf("s%d:e%d", epSeason, epNum)
		}
		if seen[dedupeKey] {
			continue
		}
		seen[dedupeKey] = true

		title := ""
		for _, cand := range []string{
			epAttrs.Titles.EnglishUS,
			epAttrs.Titles.English,
			epAttrs.CanonicalTitle,
			epAttrs.Titles.EnglishJapanese,
			epAttrs.Titles.Japanese,
		} {
			if clean := strings.TrimSpace(cand); clean != "" {
				title = clean
				break
			}
		}
		if title == "" {
			if epNum > 0 {
				title = fmt.Sprintf("Episode %d", epNum)
			} else {
				title = "Special"
			}
		}
		summary := cleanKitsuPlainText(epAttrs.Synopsis)
		if summary == "" {
			summary = cleanKitsuPlainText(epAttrs.Description)
		}
		duration := epAttrs.Length
		if duration < 0 {
			duration = 0
		}
		episodes = append(episodes, ShowEpisode{
			ID:        epID,
			Season:    epSeason,
			Number:    epNum,
			Title:     title,
			Summary:   summary,
			Thumbnail: safeShowImageURL(epAttrs.Thumbnail.best()),
			AirDate:   strings.TrimSpace(epAttrs.AirDate),
			Duration:  duration,
			Provider:  p.Name(),
		})
	}

	total := raw.Meta.Count
	if total < 0 {
		total = 0
	}
	return ShowEpisodes{
		Provider:    p.Name(),
		ID:          canonicalID,
		Season:      0,
		Episodes:    episodes,
		Page:        page,
		HasNextPage: kitsuHasNextPage(offset, len(raw.Data), total, page, raw.Links.Next),
		Total:       total,
	}, etag, false, nil
}

func (p *Kitsu) loadShowPeopleWithGate(ctx context.Context, id, kind string, page int, gate *showRateGate, ifNoneMatch string) (ShowPeople, string, bool, error) {
	if err := ctx.Err(); err != nil {
		return ShowPeople{}, "", false, err
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 || page < 1 || page > kitsuMaxPage || (kind != "characters" && kind != "staff") {
		return ShowPeople{}, "", false, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show people", Err: fmt.Errorf("invalid Show Details people request")}
	}
	canonicalID := strconv.Itoa(number)
	offset := (page - 1) * kitsuPageLimit
	var requestURL string
	if kind == "staff" {
		requestURL = fmt.Sprintf("%s/anime/%s/staff?%s&page%%5Blimit%%5D=%d&page%%5Boffset%%5D=%d", p.baseURL, url.PathEscape(canonicalID), kitsuStaffQuery, kitsuPageLimit, offset)
	} else {
		requestURL = fmt.Sprintf("%s/anime/%s/characters?%s&page%%5Blimit%%5D=%d&page%%5Boffset%%5D=%d", p.baseURL, url.PathEscape(canonicalID), kitsuCharactersQuery, kitsuPageLimit, offset)
	}

	var raw kitsuShowPeoplePayload
	notModified, etag, err := kitsuConditionalGet(ctx, p.client, requestURL, "show people", gate, ifNoneMatch, &raw)
	if err != nil {
		return ShowPeople{}, "", false, err
	}
	if notModified {
		return ShowPeople{}, etag, true, nil
	}

	included := indexKitsuIncluded(raw.Included)
	people := make([]ShowPerson, 0, len(raw.Data))

	if kind == "staff" {
		seenStaff := make(map[string]bool)
		for _, ms := range raw.Data {
			personObj, ok := lookupKitsuIncluded(included, ms.Relationships.Person.Data)
			if !ok {
				continue
			}
			personID := strings.TrimSpace(personObj.ID)
			name := strings.TrimSpace(personObj.Attributes.Name)
			if personID == "" || name == "" {
				continue
			}
			role := strings.TrimSpace(ms.Attributes.Role)
			dedupeKey := personID + "::" + role
			if seenStaff[dedupeKey] {
				continue
			}
			seenStaff[dedupeKey] = true
			people = append(people, ShowPerson{
				ID:          personID,
				Name:        name,
				Image:       safeShowImageURL(personObj.Attributes.Image.best()),
				Role:        role,
				VoiceActors: []ShowPerson{},
			})
		}
	} else {
		type voiceCandidate struct {
			priority int
			order    int
			person   ShowPerson
		}
		seenChar := make(map[string]bool)
		for _, mc := range raw.Data {
			charObj, ok := lookupKitsuIncluded(included, mc.Relationships.Character.Data)
			if !ok {
				continue
			}
			charID := strings.TrimSpace(charObj.ID)
			charName := ""
			for _, cand := range []string{
				charObj.Attributes.Names.English,
				charObj.Attributes.CanonicalName,
				charObj.Attributes.Names.EnglishJapanese,
				charObj.Attributes.Names.Japanese,
			} {
				if clean := strings.TrimSpace(cand); clean != "" {
					charName = clean
					break
				}
			}
			if charID == "" || charName == "" || seenChar[charID] {
				continue
			}
			seenChar[charID] = true
			nativeName := strings.TrimSpace(charObj.Attributes.Names.Japanese)
			if strings.EqualFold(nativeName, charName) {
				nativeName = ""
			}

			bestByPerson := make(map[string]voiceCandidate)
			for idx := range mc.Relationships.Voices.Data {
				voiceRef := &mc.Relationships.Voices.Data[idx]
				voiceObj, ok := lookupKitsuIncluded(included, voiceRef)
				if !ok {
					continue
				}
				actorObj, ok := lookupKitsuIncluded(included, voiceObj.Relationships.Person.Data)
				if !ok {
					continue
				}
				actorID := strings.TrimSpace(actorObj.ID)
				actorName := strings.TrimSpace(actorObj.Attributes.Name)
				if actorID == "" || actorName == "" {
					continue
				}
				prio, label := kitsuVoiceLocaleMeta(voiceObj.Attributes.Locale)
				cand := voiceCandidate{
					priority: prio,
					order:    idx,
					person: ShowPerson{
						ID:             actorID,
						Name:           actorName,
						Image:          safeShowImageURL(actorObj.Attributes.Image.best()),
						PerformerLabel: label,
						VoiceActors:    []ShowPerson{},
					},
				}
				if prev, exists := bestByPerson[actorID]; !exists || cand.priority < prev.priority {
					bestByPerson[actorID] = cand
				}
			}
			cands := make([]voiceCandidate, 0, len(bestByPerson))
			for _, vc := range bestByPerson {
				cands = append(cands, vc)
			}
			sort.SliceStable(cands, func(i, j int) bool {
				if cands[i].priority != cands[j].priority {
					return cands[i].priority < cands[j].priority
				}
				return cands[i].order < cands[j].order
			})
			voiceActors := make([]ShowPerson, 0, len(cands))
			for _, vc := range cands {
				voiceActors = append(voiceActors, vc.person)
			}
			people = append(people, ShowPerson{
				ID:          charID,
				Name:        charName,
				NativeName:  nativeName,
				Image:       safeShowImageURL(charObj.Attributes.Image.best()),
				Role:        strings.ToUpper(strings.TrimSpace(mc.Attributes.Role)),
				VoiceActors: voiceActors,
			})
		}
	}

	total := raw.Meta.Count
	if total < 0 {
		total = 0
	}
	return ShowPeople{
		Provider:    p.Name(),
		ID:          canonicalID,
		Kind:        kind,
		People:      people,
		HasNextPage: kitsuHasNextPage(offset, len(raw.Data), total, page, raw.Links.Next),
		Total:       total,
	}, etag, false, nil
}

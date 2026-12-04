package metadata

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	aniDBTitleDumpURL            = "https://anidb.net/api/anime-titles.xml.gz"
	aniDBHTTPAPIBaseURL          = "http://api.anidb.net:9001/httpapi"
	aniDBTitleCacheMaxAge        = 24 * time.Hour
	aniDBRequestInterval         = 2 * time.Second
	aniDBMaxTitleDumpBytes int64 = 64 << 20
	aniDBMaxXMLBytes       int64 = 8 << 20
	aniDBMaxPosterBytes    int64 = 4 << 20
)

var aniDBSharedThrottle = struct {
	sync.Mutex
	lastRequest time.Time
	blocked     bool
}{}

type AniDB struct {
	client         *Client
	titleURL       string
	apiURL         string
	pictureBaseURL string
	cacheDir       string
	now            func() time.Time
	sleep          func(context.Context, time.Duration) error
	throttleMu     *sync.Mutex
	lastRequest    *time.Time
}

func preferredAniDBCacheDir(cacheBase string) string {
	current := filepath.Join(cacheBase, "Rensaku", "anidb")
	if info, err := os.Stat(current); err == nil && info.IsDir() {
		return current
	}
	legacy := filepath.Join(cacheBase, "AniLoom", "anidb")
	if info, err := os.Stat(legacy); err == nil && info.IsDir() {
		return legacy
	}
	return current
}

func NewAniDB(client *Client) *AniDB {
	if client == nil {
		client = NewClient(nil)
	}
	cacheBase, err := os.UserCacheDir()
	if err != nil || strings.TrimSpace(cacheBase) == "" {
		cacheBase = os.TempDir()
	}
	return &AniDB{
		client:         client,
		titleURL:       aniDBTitleDumpURL,
		apiURL:         aniDBHTTPAPIBaseURL,
		pictureBaseURL: "https://cdn.anidb.net/images/main/",
		cacheDir:       preferredAniDBCacheDir(cacheBase),
		now:            time.Now,
		sleep:          waitAniDB,
		throttleMu:     &aniDBSharedThrottle.Mutex,
		lastRequest:    &aniDBSharedThrottle.lastRequest,
	}
}

func newAniDBForTest(client *Client, titleURL, apiURL, cacheDir string) *AniDB {
	p := NewAniDB(client)
	p.titleURL, p.apiURL, p.cacheDir = titleURL, apiURL, cacheDir
	p.sleep = func(context.Context, time.Duration) error { return nil }
	testMutex := &sync.Mutex{}
	testLastRequest := time.Time{}
	p.throttleMu = testMutex
	p.lastRequest = &testLastRequest
	return p
}

func (p *AniDB) Name() string { return "AniDB" }
func (p *AniDB) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, RequiresCredential: true}
}
func (p *AniDB) Validate(ctx context.Context, c Credentials) error {
	_, err := p.loadAnime(ctx, "1", c, "validate")
	return err
}

func (p *AniDB) Search(ctx context.Context, query string, c Credentials) ([]SearchHit, error) {
	if err := validateAniDBCredentials(p.Name(), "search", c); err != nil {
		return nil, err
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	titles, err := p.loadTitleIndex(ctx)
	if err != nil {
		return nil, err
	}
	normalizedQuery := normalizeAniDBTitle(query)
	type candidate struct {
		aid   int
		title string
		score int
	}
	byAID := map[int]candidate{}
	for _, anime := range titles.Anime {
		bestScore := -1
		for _, item := range anime.Titles {
			score := scoreAniDBTitle(
				normalizedQuery,
				normalizeAniDBTitle(item.Value),
			)
			if score > bestScore {
				bestScore = score
			}
		}

		displayTitle := preferredAniDBDisplayTitle(anime.Titles)
		if anime.AID > 0 && displayTitle != "" && bestScore >= 40 {
			byAID[anime.AID] = candidate{
				aid:   anime.AID,
				title: displayTitle,
				score: bestScore,
			}
		}
	}
	candidates := make([]candidate, 0, len(byAID))
	for _, item := range byAID {
		candidates = append(candidates, item)
	}
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].score != candidates[j].score {
			return candidates[i].score > candidates[j].score
		}
		return candidates[i].aid < candidates[j].aid
	})
	if len(candidates) > 20 {
		candidates = candidates[:20]
	}
	hits := make([]SearchHit, 0, len(candidates))
	for _, item := range candidates {
		hits = append(hits, SearchHit{
			ID:          strconv.Itoa(item.aid),
			Title:       item.title,
			Provider:    p.Name(),
			ContentType: "Anime",
			Summary:     "Select this result to load AniDB release details.",
		})
	}
	if len(hits) == 0 {
		return nil, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "search"}
	}
	return hits, nil
}

func (p *AniDB) LoadSeasons(ctx context.Context, id string, c Credentials) ([]int, error) {
	_, err := p.loadAnime(ctx, id, c, "load seasons")
	if err != nil {
		return nil, err
	}
	return []int{1}, nil
}
func (p *AniDB) LoadSeasonDetails(ctx context.Context, id string, c Credentials) ([]SeasonDetail, error) {
	item, err := p.loadAnime(ctx, id, c, "load season details")
	if err != nil {
		return nil, err
	}
	poster := aniDBPictureURL(item.Picture)
	if cachedPoster, posterErr := p.loadPosterDataURL(ctx, item.Picture); posterErr == nil {
		poster = cachedPoster
	}

	return []SeasonDetail{{
		Season:    1,
		Name:      "Season 1",
		Title:     preferredAniDBDisplayTitle(item.Titles),
		MediaType: strings.TrimSpace(item.Type),
		Episodes:  item.EpisodeCount,
		Year:      aniDBYear(item.StartDate),
		Premiered: item.StartDate,
		Ended:     item.EndDate,
		Poster:    poster,
		Summary:   normalizeAniDBDescription(item.Description),
	}}, nil
}
func (p *AniDB) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	if season != 1 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("selected AniDB entry represents one release")}
	}
	aid, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || aid <= 0 {
		return nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("invalid AniDB ID")}
	}
	item, err := p.loadAnime(ctx, id, credentials, "load episodes")
	if err != nil {
		return nil, err
	}
	client := newAniDBUDPClient()
	defer client.close()
	return client.loadEpisodes(ctx, aid, item.EpisodeCount, credentials, p.cacheDir)
}

func validateAniDBCredentials(provider, operation string, c Credentials) error {
	if strings.TrimSpace(c.ClientID) == "" {
		return &ProviderError{Code: ErrorMissingCredentials, Provider: provider, Operation: operation}
	}
	if c.ClientVer <= 0 {
		return &ProviderError{Code: ErrorInvalidCredentials, Provider: provider, Operation: operation, Err: fmt.Errorf("client version is invalid")}
	}
	return nil
}

func (p *AniDB) loadAnime(ctx context.Context, id string, c Credentials, operation string) (aniDBAnime, error) {
	if err := validateAniDBCredentials(p.Name(), operation, c); err != nil {
		return aniDBAnime{}, err
	}
	aid, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || aid <= 0 {
		return aniDBAnime{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: fmt.Errorf("invalid AniDB ID")}
	}
	if cached, ok := p.readCachedAnime(aid); ok {
		return cached, nil
	}
	if aniDBRequestsBlocked() {
		return aniDBAnime{}, aniDBBlockedError(p.Name(), operation)
	}
	if err := p.waitForRequest(ctx); err != nil {
		return aniDBAnime{}, &ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: operation, Err: err}
	}
	values := url.Values{}
	values.Set("request", "anime")
	values.Set("client", strings.ToLower(strings.TrimSpace(c.ClientID)))
	values.Set("clientver", strconv.Itoa(c.ClientVer))
	values.Set("protover", "1")
	values.Set("aid", strconv.Itoa(aid))
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, p.apiURL+"?"+values.Encode(), nil)
	if err != nil {
		return aniDBAnime{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: err}
	}
	request.Header.Set("User-Agent", p.client.userAgent)
	response, err := p.client.httpClient.Do(request)
	if err != nil {
		return aniDBAnime{}, &ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: operation, Err: err}
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return aniDBAnime{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Status: response.StatusCode}
	}
	body, err := readAniDBXMLResponse(response)
	if err != nil {
		return aniDBAnime{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: operation,
			Err:       err,
		}
	}
	var apiError aniDBAPIError
	if err := xml.Unmarshal(body, &apiError); err == nil && apiError.XMLName.Local == "error" {
		message := strings.TrimSpace(apiError.Message)
		if apiError.Code == 500 && strings.EqualFold(message, "banned") {
			blockAniDBRequests()
			return aniDBAnime{}, aniDBBlockedError(p.Name(), operation)
		}
		return aniDBAnime{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: operation,
			Err:       fmt.Errorf("AniDB API error %d: %s", apiError.Code, message),
		}
	}

	var item aniDBAnime
	if err := xml.Unmarshal(body, &item); err != nil {
		return aniDBAnime{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: fmt.Errorf("decode AniDB XML: %w", err)}
	}
	if item.ID <= 0 {
		return aniDBAnime{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: operation}
	}
	_ = p.writeCachedAnime(aid, body)
	return item, nil
}

func aniDBRequestsBlocked() bool {
	aniDBSharedThrottle.Lock()
	defer aniDBSharedThrottle.Unlock()
	return aniDBSharedThrottle.blocked
}

func blockAniDBRequests() {
	aniDBSharedThrottle.Lock()
	aniDBSharedThrottle.blocked = true
	aniDBSharedThrottle.Unlock()
}

func aniDBBlockedError(provider, operation string) error {
	return &ProviderError{
		Code:      ErrorRateLimited,
		Provider:  provider,
		Operation: operation,
		Err: fmt.Errorf(
			"AniDB temporarily blocked further requests; cached metadata remains available; try again later",
		),
	}
}

func readAniDBXMLResponse(response *http.Response) ([]byte, error) {
	compressed, err := io.ReadAll(io.LimitReader(response.Body, aniDBMaxXMLBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read AniDB response: %w", err)
	}
	if int64(len(compressed)) > aniDBMaxXMLBytes {
		return nil, fmt.Errorf("AniDB response exceeds the size limit")
	}

	isGzip := strings.Contains(
		strings.ToLower(response.Header.Get("Content-Encoding")),
		"gzip",
	) || (len(compressed) >= 2 && compressed[0] == 0x1f && compressed[1] == 0x8b)
	if !isGzip {
		return compressed, nil
	}

	reader, err := gzip.NewReader(bytes.NewReader(compressed))
	if err != nil {
		return nil, fmt.Errorf("open AniDB gzip response: %w", err)
	}
	defer reader.Close()

	decompressed, err := io.ReadAll(io.LimitReader(reader, aniDBMaxXMLBytes+1))
	if err != nil {
		return nil, fmt.Errorf("decompress AniDB XML response: %w", err)
	}
	if int64(len(decompressed)) > aniDBMaxXMLBytes {
		return nil, fmt.Errorf("decompressed AniDB XML exceeds the size limit")
	}
	return decompressed, nil
}

func (p *AniDB) loadTitleIndex(ctx context.Context) (aniDBTitleIndex, error) {
	cachePath := filepath.Join(p.cacheDir, "anime-titles.xml")
	if info, err := os.Stat(cachePath); err == nil && p.now().Sub(info.ModTime()) < aniDBTitleCacheMaxAge {
		return parseAniDBTitleFile(cachePath)
	}
	if err := os.MkdirAll(p.cacheDir, 0700); err != nil {
		return aniDBTitleIndex{}, &ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: "load title index", Err: err}
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, p.titleURL, nil)
	if err != nil {
		return aniDBTitleIndex{}, err
	}
	request.Header.Set("User-Agent", p.client.userAgent)
	response, err := p.client.httpClient.Do(request)
	if err != nil {
		if _, statErr := os.Stat(cachePath); statErr == nil {
			return parseAniDBTitleFile(cachePath)
		}
		return aniDBTitleIndex{}, &ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: "load title index", Err: err}
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		if _, statErr := os.Stat(cachePath); statErr == nil {
			return parseAniDBTitleFile(cachePath)
		}
		return aniDBTitleIndex{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load title index", Status: response.StatusCode}
	}
	gz, err := gzip.NewReader(io.LimitReader(response.Body, aniDBMaxTitleDumpBytes+1))
	if err != nil {
		return aniDBTitleIndex{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load title index", Err: err}
	}
	defer gz.Close()
	tempPath := cachePath + ".tmp"
	output, err := os.OpenFile(tempPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if err != nil {
		return aniDBTitleIndex{}, err
	}
	_, copyErr := io.Copy(output, io.LimitReader(gz, aniDBMaxTitleDumpBytes+1))
	closeErr := output.Close()
	if copyErr != nil || closeErr != nil {
		_ = os.Remove(tempPath)
		return aniDBTitleIndex{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "load title index", Err: fmt.Errorf("cache title index: %v %v", copyErr, closeErr)}
	}
	if err := os.Rename(tempPath, cachePath); err != nil {
		_ = os.Remove(tempPath)
		return aniDBTitleIndex{}, err
	}
	return parseAniDBTitleFile(cachePath)
}

func parseAniDBTitleFile(path string) (aniDBTitleIndex, error) {
	file, err := os.Open(path)
	if err != nil {
		return aniDBTitleIndex{}, err
	}
	defer file.Close()
	var index aniDBTitleIndex
	if err := xml.NewDecoder(file).Decode(&index); err != nil {
		return aniDBTitleIndex{}, &ProviderError{Code: ErrorBadResponse, Provider: "AniDB", Operation: "parse title index", Err: err}
	}
	return index, nil
}
func (p *AniDB) animeCachePath(aid int) string {
	return filepath.Join(p.cacheDir, "anime", strconv.Itoa(aid)+".xml")
}
func (p *AniDB) readCachedAnime(aid int) (aniDBAnime, bool) {
	path := p.animeCachePath(aid)
	info, err := os.Stat(path)
	if err != nil || p.now().Sub(info.ModTime()) >= aniDBTitleCacheMaxAge {
		return aniDBAnime{}, false
	}
	body, err := os.ReadFile(path)
	if err != nil {
		return aniDBAnime{}, false
	}
	var item aniDBAnime
	if xml.Unmarshal(body, &item) != nil || item.ID <= 0 {
		return aniDBAnime{}, false
	}
	return item, true
}
func (p *AniDB) writeCachedAnime(aid int, body []byte) error {
	path := p.animeCachePath(aid)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	temp := path + ".tmp"
	if err := os.WriteFile(temp, body, 0600); err != nil {
		return err
	}
	return os.Rename(temp, path)
}
func (p *AniDB) waitForRequest(ctx context.Context) error {
	p.throttleMu.Lock()
	defer p.throttleMu.Unlock()

	wait := aniDBRequestInterval - p.now().Sub(*p.lastRequest)
	if wait > 0 {
		if err := p.sleep(ctx, wait); err != nil {
			return err
		}
	}
	*p.lastRequest = p.now()
	return nil
}
func waitAniDB(ctx context.Context, delay time.Duration) error {
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func normalizeAniDBTitle(value string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + ('a' - 'A')
		}
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			return r
		}
		return ' '
	}, value)), " ")
}
func scoreAniDBTitle(query, title string) int {
	if query == "" || title == "" {
		return -1
	}
	if query == title {
		return 100
	}
	if strings.HasPrefix(title, query) {
		return 85
	}
	if strings.Contains(title, query) {
		return 70
	}
	words := strings.Fields(query)
	if len(words) == 0 {
		return -1
	}
	for _, word := range words {
		if !aniDBTitleContainsWord(title, word) {
			return -1
		}
	}
	return 60
}
func aniDBTitleContainsWord(title, word string) bool {
	for _, titleWord := range strings.Fields(title) {
		if titleWord == word {
			return true
		}
	}
	return false
}

func preferredAniDBDisplayTitle(titles []aniDBTitle) string {
	preferences := []struct {
		language string
		kind     string
	}{
		{language: "en", kind: "official"},
		{language: "x-jat", kind: "main"},
		{language: "en", kind: "syn"},
		{language: "ja", kind: "official"},
	}

	for _, preference := range preferences {
		for _, title := range titles {
			if strings.EqualFold(strings.TrimSpace(title.Language), preference.language) &&
				strings.EqualFold(strings.TrimSpace(title.Type), preference.kind) {
				if value := strings.TrimSpace(title.Value); value != "" {
					return value
				}
			}
		}
	}

	for _, title := range titles {
		if value := strings.TrimSpace(title.Value); value != "" {
			return value
		}
	}
	return ""
}
func normalizeAniDBDescription(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}

	for {
		open := strings.Index(value, "<a ")
		if open < 0 {
			break
		}
		close := strings.Index(value[open:], ">")
		if close < 0 {
			break
		}
		value = value[:open] + value[open+close+1:]
	}
	value = strings.ReplaceAll(value, "</a>", "")

	fields := strings.Fields(value)
	cleaned := make([]string, 0, len(fields))
	for _, field := range fields {
		if strings.HasPrefix(field, "http://anidb.net/") ||
			strings.HasPrefix(field, "https://anidb.net/") {
			continue
		}
		cleaned = append(cleaned, field)
	}
	value = strings.Join(cleaned, " ")
	value = strings.TrimPrefix(value, "* ")
	value = strings.ReplaceAll(value, "[", "")
	value = strings.ReplaceAll(value, "]", "")
	return strings.TrimSpace(value)
}

func aniDBYear(value string) string {
	value = strings.TrimSpace(value)
	if len(value) >= 4 {
		if _, err := strconv.Atoi(value[:4]); err == nil {
			return value[:4]
		}
	}
	return ""
}
func (p *AniDB) loadPosterDataURL(ctx context.Context, picture string) (string, error) {
	picture = filepath.Base(strings.TrimSpace(picture))
	if picture == "" || picture == "." {
		return "", fmt.Errorf("AniDB poster name is empty")
	}

	cachePath := filepath.Join(p.cacheDir, "posters", picture)
	if body, err := os.ReadFile(cachePath); err == nil {
		if mediaType := aniDBPosterMediaType(body); mediaType != "" {
			return aniDBPosterDataURL(mediaType, body), nil
		}
	}

	requestURL := strings.TrimRight(p.pictureBaseURL, "/") + "/" + url.PathEscape(picture)
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, requestURL, nil)
	if err != nil {
		return "", err
	}
	request.Header.Set("Accept", "image/jpeg,image/png,image/webp")
	request.Header.Set("User-Agent", p.client.userAgent)

	response, err := p.client.httpClient.Do(request)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()

	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		return "", fmt.Errorf("AniDB poster returned HTTP %d", response.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(response.Body, aniDBMaxPosterBytes+1))
	if err != nil {
		return "", err
	}
	if int64(len(body)) > aniDBMaxPosterBytes {
		return "", fmt.Errorf("AniDB poster exceeds the size limit")
	}

	mediaType := aniDBPosterMediaType(body)
	if mediaType == "" {
		return "", fmt.Errorf("AniDB poster is not a supported image")
	}

	if err := os.MkdirAll(filepath.Dir(cachePath), 0700); err == nil {
		temporary := cachePath + ".tmp"
		if writeErr := os.WriteFile(temporary, body, 0600); writeErr == nil {
			if renameErr := os.Rename(temporary, cachePath); renameErr != nil {
				_ = os.Remove(temporary)
			}
		}
	}

	return aniDBPosterDataURL(mediaType, body), nil
}

func aniDBPosterMediaType(body []byte) string {
	if len(body) < 12 {
		return ""
	}

	mediaType := http.DetectContentType(body)
	switch mediaType {
	case "image/jpeg", "image/png", "image/webp":
		return mediaType
	default:
		return ""
	}
}

func aniDBPosterDataURL(mediaType string, body []byte) string {
	return "data:" + mediaType + ";base64," + base64.StdEncoding.EncodeToString(body)
}

func aniDBPictureURL(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	return "https://cdn.anidb.net/images/main/" + url.PathEscape(value)
}

type aniDBTitleIndex struct {
	Anime []aniDBTitleAnime `xml:"anime"`
}
type aniDBTitleAnime struct {
	AID    int          `xml:"aid,attr"`
	Titles []aniDBTitle `xml:"title"`
}
type aniDBTitle struct {
	Language string `xml:"lang,attr"`
	Type     string `xml:"type,attr"`
	Value    string `xml:",chardata"`
}
type aniDBAPIError struct {
	XMLName xml.Name `xml:"error"`
	Code    int      `xml:"code,attr"`
	Message string   `xml:",chardata"`
}

type aniDBAnime struct {
	ID           int          `xml:"id,attr"`
	Type         string       `xml:"type"`
	EpisodeCount int          `xml:"episodecount"`
	StartDate    string       `xml:"startdate"`
	EndDate      string       `xml:"enddate"`
	Description  string       `xml:"description"`
	Picture      string       `xml:"picture"`
	Titles       []aniDBTitle `xml:"titles>title"`
}

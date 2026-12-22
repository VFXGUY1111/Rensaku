package metadata

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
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
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, ShowDetails: true, ShowPeople: true, ShowEpisodes: true, RequiresCredential: true}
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
	if err := ctx.Err(); err != nil {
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
		if ctxErr := ctx.Err(); ctxErr != nil {
			return aniDBAnime{}, ctxErr
		}
		return aniDBAnime{}, &ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: operation, Err: err}
	}
	if aniDBRequestsBlocked() {
		return aniDBAnime{}, aniDBBlockedError(p.Name(), operation)
	}
	values := url.Values{}
	values.Set("request", "anime")
	values.Set("client", strings.ToLower(strings.TrimSpace(c.ClientID)))
	values.Set("clientver", strconv.Itoa(c.ClientVer))
	values.Set("protover", "1")
	values.Set("aid", strconv.Itoa(aid))
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, p.apiURL+"?"+values.Encode(), nil)
	if err != nil {
		return aniDBAnime{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: sanitizeMetadataRequestError(err)}
	}
	request.Header.Set("User-Agent", p.client.userAgent)
	response, err := p.client.httpClient.Do(request)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return aniDBAnime{}, ctxErr
		}
		return aniDBAnime{}, &ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: operation, Err: sanitizeMetadataRequestError(err)}
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusTooManyRequests {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		return aniDBAnime{}, &ProviderError{Code: ErrorRateLimited, Provider: p.Name(), Operation: operation, Status: response.StatusCode}
	}
	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		return aniDBAnime{}, &ProviderError{Code: ErrorInvalidCredentials, Provider: p.Name(), Operation: operation, Status: response.StatusCode}
	}
	if response.StatusCode == http.StatusNotFound {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		return aniDBAnime{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: operation, Status: response.StatusCode}
	}
	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		code := ErrorBadResponse
		if response.StatusCode >= http.StatusInternalServerError {
			code = ErrorUnavailable
		}
		return aniDBAnime{}, &ProviderError{Code: code, Provider: p.Name(), Operation: operation, Status: response.StatusCode}
	}
	body, err := readAniDBXMLResponse(response)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return aniDBAnime{}, ctxErr
		}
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
		lower := strings.ToLower(message)
		if apiError.Code == 500 || apiError.Code == 555 || strings.Contains(lower, "banned") || strings.Contains(lower, "flood") {
			blockAniDBRequests()
			return aniDBAnime{}, aniDBBlockedError(p.Name(), operation)
		}
		if apiError.Code == 302 || apiError.Code == 503 || apiError.Code == 505 || strings.Contains(lower, "client") {
			return aniDBAnime{}, &ProviderError{
				Code:      ErrorInvalidCredentials,
				Provider:  p.Name(),
				Operation: operation,
				Err:       fmt.Errorf("AniDB API error %d: %s", apiError.Code, message),
			}
		}
		if apiError.Code == 320 || apiError.Code == 303 || apiError.Code == 304 || strings.Contains(lower, "not found") {
			return aniDBAnime{}, &ProviderError{
				Code:      ErrorNoResults,
				Provider:  p.Name(),
				Operation: operation,
				Err:       fmt.Errorf("AniDB API error %d: %s", apiError.Code, message),
			}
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
	if item.ID != aid {
		return aniDBAnime{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: operation,
			Err:       fmt.Errorf("AniDB returned mismatched anime ID %d instead of %d", item.ID, aid),
		}
	}
	if strings.TrimSpace(p.cacheDir) != "" {
		_ = p.writeCachedAnime(aid, body)
	}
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
	if strings.TrimSpace(p.cacheDir) == "" {
		return aniDBAnime{}, false
	}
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
	if xml.Unmarshal(body, &item) != nil || item.ID <= 0 || item.ID != aid {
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

const (
	aniDBPeoplePageSize   = 24
	aniDBEpisodesPageSize = 50
	aniDBLicenseNote      = "AniDB metadata is provided by AniDB (anidb.net) and licensed under CC BY-NC-SA 4.0."
	aniDBStaleCacheNote   = "Read-only fallback: loaded from stale local AniDB XML cache because AniDB live requests are currently unavailable or temporarily blocked."
)

var (
	aniDBSafeImageFilenamePattern = regexp.MustCompile(`^[A-Za-z0-9._-]+\.(?:jpg|jpeg|png|gif|webp)$`)
	aniDBSpecialNumPattern        = regexp.MustCompile(`^[Ss]0*(\d+)$`)
	aniDBBreakTagPattern          = regexp.MustCompile(`(?i)<br\s*/?>`)
	aniDBDateYMDPattern           = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	aniDBDateYMPattern            = regexp.MustCompile(`^\d{4}-\d{2}$`)
	aniDBDateYPattern             = regexp.MustCompile(`^\d{4}$`)
)

func aniDBCredentialBytes(credentials Credentials) []byte {
	id := strings.TrimSpace(credentials.ClientID)
	if id == "" {
		return nil
	}
	return []byte(id)
}

func validateAniDBShowID(id, operation string) (int, string, error) {
	aid, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || aid <= 0 {
		return 0, "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "AniDB",
			Operation: operation,
			Err:       fmt.Errorf("invalid AniDB ID"),
		}
	}
	return aid, strconv.Itoa(aid), nil
}

func unescapeAniDBShowText(value string) string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return ""
	}
	cleaned := html.UnescapeString(trimmed)
	cleaned = strings.ReplaceAll(cleaned, "`", "'")
	return strings.TrimSpace(cleaned)
}

func isExactAniDBDescriptionURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed == nil || parsed.User != nil {
		return false
	}
	if !strings.EqualFold(parsed.Scheme, "http") && !strings.EqualFold(parsed.Scheme, "https") {
		return false
	}
	host := strings.ToLower(strings.TrimSuffix(parsed.Hostname(), "."))
	return host == "anidb.net" || host == "www.anidb.net"
}

func isAniDBURLTokenBoundary(b byte) bool {
	switch b {
	case ' ', '\t', '(', '[', '{', '<', '"', '\'':
		return true
	default:
		return false
	}
}

func isAniDBTrailingURLPunctuation(b byte) bool {
	switch b {
	case '.', ',', ';', ':', '!', '?', ')', '"', '\'', '>', '}':
		return true
	default:
		return false
	}
}

func stripAniDBDescriptionLineURLs(line string) string {
	var out strings.Builder
	out.Grow(len(line))
	n := len(line)
	for i := 0; i < n; {
		atBoundary := i == 0 || isAniDBURLTokenBoundary(line[i-1])
		hasScheme := (n-i >= 7 && strings.EqualFold(line[i:i+7], "http://")) ||
			(n-i >= 8 && strings.EqualFold(line[i:i+8], "https://"))
		if !atBoundary || !hasScheme {
			out.WriteByte(line[i])
			i++
			continue
		}

		j := i
		for j < n && line[j] != ' ' && line[j] != '\t' {
			j++
		}

		// Handle unspaced inline links such as http://anidb.net/ch1[Label].
		if bracketRel := strings.IndexByte(line[i:j], '['); bracketRel > 0 {
			candNoBracket := line[i : i+bracketRel]
			if isExactAniDBDescriptionURL(candNoBracket) {
				restAfterOpen := line[i+bracketRel+1:]
				if closeRel := strings.IndexByte(restAfterOpen, ']'); closeRel >= 0 && !strings.ContainsRune(restAfterOpen[:closeRel], '[') {
					label := strings.TrimSpace(restAfterOpen[:closeRel])
					out.WriteString(label)
					i = i + bracketRel + 1 + closeRel + 1
					continue
				}
			}
		}

		tok := line[i:j]
		endIdx := len(tok)
		for endIdx > 0 && isAniDBTrailingURLPunctuation(tok[endIdx-1]) {
			endIdx--
		}
		candidate := tok[:endIdx]
		trailing := tok[endIdx:]

		if !isExactAniDBDescriptionURL(candidate) {
			out.WriteString(tok)
			i = j
			continue
		}

		if trailing == "" {
			k := j
			for k < n && (line[k] == ' ' || line[k] == '\t') {
				k++
			}
			if k < n && line[k] == '[' {
				restAfterOpen := line[k+1:]
				if closeRel := strings.IndexByte(restAfterOpen, ']'); closeRel >= 0 && !strings.ContainsRune(restAfterOpen[:closeRel], '[') {
					label := strings.TrimSpace(restAfterOpen[:closeRel])
					out.WriteString(label)
					i = k + 1 + closeRel + 1
					continue
				}
			}
		}

		if trailing != "" {
			cur := out.String()
			if strings.HasPrefix(trailing, ")") && strings.HasSuffix(cur, "(") {
				out.Reset()
				out.WriteString(cur[:len(cur)-1])
				trailing = trailing[1:]
			}
			if trailing != "" {
				cur = out.String()
				if strings.HasSuffix(cur, " ") && strings.ContainsRune(".,;:!?", rune(trailing[0])) {
					out.Reset()
					out.WriteString(strings.TrimRight(cur, " "))
				}
				out.WriteString(trailing)
			}
		}
		i = j
	}
	return out.String()
}

func cleanAniDBShowDescription(value string) string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return ""
	}
	text := strings.ReplaceAll(trimmed, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")
	text = html.UnescapeString(text)
	text = aniDBBreakTagPattern.ReplaceAllString(text, "\n")
	text = htmlTagPattern.ReplaceAllString(text, "")
	text = strings.ReplaceAll(text, "`", "'")

	lines := strings.Split(text, "\n")
	paragraphs := make([]string, 0, len(lines))
	for _, rawLine := range lines {
		line := strings.Join(strings.Fields(rawLine), " ")
		if line == "" {
			continue
		}
		line = strings.TrimPrefix(line, "* ")
		line = stripAniDBDescriptionLineURLs(line)
		line = strings.Join(strings.Fields(line), " ")
		if line != "" {
			paragraphs = append(paragraphs, line)
		}
	}
	joined := strings.Join(paragraphs, "\n\n")
	return multiNewlinePattern.ReplaceAllString(strings.TrimSpace(joined), "\n\n")
}

func validateAniDBImageFilename(raw string) string {
	cleaned := strings.TrimSpace(raw)
	if cleaned == "" || strings.ContainsAny(cleaned, `/\?#`) || strings.Contains(cleaned, "..") {
		return ""
	}
	if !aniDBSafeImageFilenamePattern.MatchString(cleaned) {
		return ""
	}
	return safeShowImageURL("https://cdn.anidb.net/images/main/" + url.PathEscape(cleaned))
}

func parseAniDBShowDate(raw string) string {
	cleaned := strings.TrimSpace(raw)
	if cleaned == "" || cleaned == "1970-01-01" {
		return ""
	}
	if aniDBDateYMDPattern.MatchString(cleaned) {
		if _, err := time.Parse("2006-01-02", cleaned); err == nil {
			return cleaned
		}
		return ""
	}
	if aniDBDateYMPattern.MatchString(cleaned) {
		if _, err := time.Parse("2006-01", cleaned); err == nil {
			return cleaned
		}
		return ""
	}
	if aniDBDateYPattern.MatchString(cleaned) {
		return cleaned
	}
	return ""
}

func mapAniDBShowFormat(rawType string) string {
	switch strings.ToLower(strings.TrimSpace(rawType)) {
	case "tv series":
		return "TV"
	case "movie":
		return "MOVIE"
	case "ova":
		return "OVA"
	case "web":
		return "ONA"
	case "tv special":
		return "SPECIAL"
	case "music video":
		return "MUSIC"
	case "":
		return ""
	default:
		return strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(rawType), " ", "_"))
	}
}

func mapAniDBRelationType(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "sequel":
		return "SEQUEL"
	case "prequel":
		return "PREQUEL"
	case "parent story":
		return "PARENT_STORY"
	case "side story":
		return "SIDE_STORY"
	case "summary":
		return "SUMMARY"
	case "full story":
		return "FULL_STORY"
	case "alternative setting":
		return "ALTERNATIVE_SETTING"
	case "alternative version":
		return "ALTERNATIVE_VERSION"
	case "character":
		return "CHARACTER"
	case "same setting":
		return "ALTERNATIVE"
	default:
		return "OTHER"
	}
}

func mapAniDBCharacterRole(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "main character in":
		return "MAIN"
	case "secondary cast in":
		return "SUPPORTING"
	case "appears in":
		return "BACKGROUND"
	default:
		return strings.ToUpper(strings.TrimSpace(raw))
	}
}

func aniDBNonNegInt(v int) int {
	if v < 0 {
		return 0
	}
	return v
}

func parseAniDBShowScore(raw string) float64 {
	cleaned := strings.TrimSpace(raw)
	if cleaned == "" {
		return 0
	}
	val, err := strconv.ParseFloat(cleaned, 64)
	if err != nil || val <= 0 || val > 10 {
		return 0
	}
	return val
}

func preferredAniDBLocaleTitles(titles []aniDBTitle) (english, romaji, native string, synonyms []string) {
	seenLower := make(map[string]bool)
	addUnique := func(val string) {
		clean := unescapeAniDBShowText(val)
		if clean == "" {
			return
		}
		lower := strings.ToLower(clean)
		if seenLower[lower] {
			return
		}
		seenLower[lower] = true
		synonyms = append(synonyms, clean)
	}

	for _, t := range titles {
		val := unescapeAniDBShowText(t.Value)
		if val == "" {
			continue
		}
		lang := strings.ToLower(strings.TrimSpace(t.Language))
		kind := strings.ToLower(strings.TrimSpace(t.Type))
		switch {
		case english == "" && lang == "en" && kind == "official":
			english = val
		case romaji == "" && lang == "x-jat" && kind == "main":
			romaji = val
		case native == "" && lang == "ja" && kind == "official":
			native = val
		}
	}
	if native == "" {
		for _, t := range titles {
			val := unescapeAniDBShowText(t.Value)
			if val == "" {
				continue
			}
			if strings.EqualFold(strings.TrimSpace(t.Language), "ja") &&
				(strings.EqualFold(strings.TrimSpace(t.Type), "main") || strings.EqualFold(strings.TrimSpace(t.Type), "syn")) {
				native = val
				break
			}
		}
	}
	for _, s := range []string{english, romaji, native} {
		if s != "" {
			seenLower[strings.ToLower(s)] = true
		}
	}
	for _, t := range titles {
		lang := strings.ToLower(strings.TrimSpace(t.Language))
		kind := strings.ToLower(strings.TrimSpace(t.Type))
		if kind == "kana" || kind == "kanareading" {
			continue
		}
		if lang == "en" || lang == "x-jat" || lang == "ja" {
			addUnique(t.Value)
			if len(synonyms) >= 12 {
				break
			}
		}
	}
	if synonyms == nil {
		synonyms = []string{}
	}
	return english, romaji, native, synonyms
}

type aniDBRatingValue struct {
	Count int    `xml:"count,attr"`
	Votes int    `xml:"votes,attr"`
	Value string `xml:",chardata"`
}

type aniDBShowCreator struct {
	ID   int    `xml:"id,attr"`
	Type string `xml:"type,attr"`
	Name string `xml:",chardata"`
}

type aniDBShowTag struct {
	ID            int    `xml:"id,attr"`
	ParentID      int    `xml:"parentid,attr"`
	Weight        int    `xml:"weight,attr"`
	Infobox       bool   `xml:"infobox,attr"`
	LocalSpoiler  bool   `xml:"localspoiler,attr"`
	GlobalSpoiler bool   `xml:"globalspoiler,attr"`
	Name          string `xml:"name"`
}

type aniDBShowSeiyuu struct {
	ID      int    `xml:"id,attr"`
	Picture string `xml:"picture,attr"`
	Name    string `xml:",chardata"`
}

type aniDBShowCharacter struct {
	ID            int    `xml:"id,attr"`
	Type          string `xml:"type,attr"`
	Name          string `xml:"name"`
	CharacterType struct {
		ID   int    `xml:"id,attr"`
		Name string `xml:",chardata"`
	} `xml:"charactertype"`
	Picture string            `xml:"picture"`
	Seiyuu  []aniDBShowSeiyuu `xml:"seiyuu"`
}

type aniDBShowRelatedAnime struct {
	ID    int    `xml:"id,attr"`
	Type  string `xml:"type,attr"`
	Title string `xml:",chardata"`
}

type aniDBShowSimilarAnime struct {
	ID       int    `xml:"id,attr"`
	Approval int    `xml:"approval,attr"`
	Total    int    `xml:"total,attr"`
	Title    string `xml:",chardata"`
}

type aniDBShowResourceEntity struct {
	Identifiers []string `xml:"identifier"`
	URLs        []string `xml:"url"`
}

type aniDBShowResource struct {
	Type     int                       `xml:"type,attr"`
	Entities []aniDBShowResourceEntity `xml:"externalentity"`
}

type aniDBShowEpisode struct {
	ID   int `xml:"id,attr"`
	EpNo struct {
		Type  int    `xml:"type,attr"`
		Value string `xml:",chardata"`
	} `xml:"epno"`
	Length  int              `xml:"length"`
	AirDate string           `xml:"airdate"`
	Rating  aniDBRatingValue `xml:"rating"`
	Titles  []aniDBTitle     `xml:"title"`
}

type aniDBShowAnimePayload struct {
	XMLName      xml.Name     `xml:"anime"`
	ID           int          `xml:"id,attr"`
	Restricted   bool         `xml:"restricted,attr"`
	Type         string       `xml:"type"`
	EpisodeCount int          `xml:"episodecount"`
	StartDate    string       `xml:"startdate"`
	EndDate      string       `xml:"enddate"`
	Description  string       `xml:"description"`
	Picture      string       `xml:"picture"`
	URL          string       `xml:"url"`
	Titles       []aniDBTitle `xml:"titles>title"`
	Ratings      struct {
		Permanent aniDBRatingValue `xml:"permanent"`
		Temporary aniDBRatingValue `xml:"temporary"`
	} `xml:"ratings"`
	Creators     []aniDBShowCreator      `xml:"creators>name"`
	Tags         []aniDBShowTag          `xml:"tags>tag"`
	Characters   []aniDBShowCharacter    `xml:"characters>character"`
	RelatedAnime []aniDBShowRelatedAnime `xml:"relatedanime>anime"`
	SimilarAnime []aniDBShowSimilarAnime `xml:"similaranime>anime"`
	Resources    []aniDBShowResource     `xml:"resources>resource"`
	Episodes     []aniDBShowEpisode      `xml:"episodes>episode"`
}

type aniDBShowEpisodesBundle struct {
	Regular  []ShowEpisode
	Specials []ShowEpisode
}

type aniDBShowBundle struct {
	Details  ShowDetails
	Cast     []ShowPerson
	Crew     []ShowPerson
	Episodes aniDBShowEpisodesBundle
	Stale    bool
}

func parseValidatedAniDBShowXML(body []byte, expectedAID int, operation string) (aniDBShowAnimePayload, error) {
	if int64(len(body)) > aniDBMaxXMLBytes {
		return aniDBShowAnimePayload{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "AniDB",
			Operation: operation,
			Err:       fmt.Errorf("AniDB XML exceeds size limit"),
		}
	}
	var apiError aniDBAPIError
	if err := xml.Unmarshal(body, &apiError); err == nil && apiError.XMLName.Local == "error" {
		message := strings.TrimSpace(apiError.Message)
		lower := strings.ToLower(message)
		if apiError.Code == 500 || apiError.Code == 555 || strings.Contains(lower, "banned") || strings.Contains(lower, "flood") {
			return aniDBShowAnimePayload{}, &ProviderError{
				Code:      ErrorRateLimited,
				Provider:  "AniDB",
				Operation: operation,
				Err:       fmt.Errorf("AniDB API error %d: %s", apiError.Code, message),
			}
		}
		if apiError.Code == 302 || apiError.Code == 503 || apiError.Code == 505 || strings.Contains(lower, "client") {
			return aniDBShowAnimePayload{}, &ProviderError{
				Code:      ErrorInvalidCredentials,
				Provider:  "AniDB",
				Operation: operation,
				Err:       fmt.Errorf("AniDB API error %d: %s", apiError.Code, message),
			}
		}
		if apiError.Code == 320 || apiError.Code == 303 || apiError.Code == 304 || strings.Contains(lower, "not found") {
			return aniDBShowAnimePayload{}, &ProviderError{
				Code:      ErrorNoResults,
				Provider:  "AniDB",
				Operation: operation,
				Err:       fmt.Errorf("AniDB API error %d: %s", apiError.Code, message),
			}
		}
		return aniDBShowAnimePayload{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "AniDB",
			Operation: operation,
			Err:       fmt.Errorf("AniDB API error %d: %s", apiError.Code, message),
		}
	}

	dec := xml.NewDecoder(bytes.NewReader(body))
	var item aniDBShowAnimePayload
	if err := dec.Decode(&item); err != nil {
		return aniDBShowAnimePayload{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "AniDB",
			Operation: operation,
			Err:       fmt.Errorf("decode AniDB XML: %w", err),
		}
	}
	for {
		tok, tokErr := dec.Token()
		if tokErr == io.EOF {
			break
		}
		if tokErr != nil {
			return aniDBShowAnimePayload{}, &ProviderError{
				Code:      ErrorBadResponse,
				Provider:  "AniDB",
				Operation: operation,
				Err:       fmt.Errorf("trailing AniDB XML error: %w", tokErr),
			}
		}
		if ch, ok := tok.(xml.CharData); ok && strings.TrimSpace(string(ch)) == "" {
			continue
		}
		if _, ok := tok.(xml.Comment); ok {
			continue
		}
		return aniDBShowAnimePayload{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "AniDB",
			Operation: operation,
			Err:       fmt.Errorf("unexpected trailing XML content"),
		}
	}
	if item.ID <= 0 {
		return aniDBShowAnimePayload{}, &ProviderError{Code: ErrorNoResults, Provider: "AniDB", Operation: operation}
	}
	if item.ID != expectedAID {
		return aniDBShowAnimePayload{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "AniDB",
			Operation: operation,
			Err:       fmt.Errorf("AniDB returned mismatched anime ID %d instead of %d", item.ID, expectedAID),
		}
	}
	return item, nil
}

func (p *AniDB) readShowCachedAnime(aid int, allowStale bool) (aniDBShowAnimePayload, bool, bool) {
	if strings.TrimSpace(p.cacheDir) == "" {
		return aniDBShowAnimePayload{}, false, false
	}
	path := p.animeCachePath(aid)
	info, err := os.Stat(path)
	if err != nil {
		return aniDBShowAnimePayload{}, false, false
	}
	isStale := p.now().Sub(info.ModTime()) >= aniDBTitleCacheMaxAge
	if isStale && !allowStale {
		return aniDBShowAnimePayload{}, false, false
	}
	body, err := os.ReadFile(path)
	if err != nil {
		return aniDBShowAnimePayload{}, false, false
	}
	item, err := parseValidatedAniDBShowXML(body, aid, "show details")
	if err != nil {
		return aniDBShowAnimePayload{}, false, false
	}
	return item, true, isStale
}

func isAniDBFallbackEligibleError(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	var pe *ProviderError
	if errors.As(err, &pe) && pe != nil {
		return pe.Code == ErrorUnavailable || pe.Code == ErrorRateLimited
	}
	return false
}

func (p *AniDB) loadShowAnimeWithGate(ctx context.Context, aid int, c Credentials, gate *showRateGate, operation string) (aniDBShowAnimePayload, bool, error) {
	if err := validateAniDBCredentials(p.Name(), operation, c); err != nil {
		return aniDBShowAnimePayload{}, false, err
	}
	if err := ctx.Err(); err != nil {
		return aniDBShowAnimePayload{}, false, err
	}
	// Always honor fresh (<24h) disk cache first, including on Force Refresh.
	if item, ok, _ := p.readShowCachedAnime(aid, false); ok {
		return item, false, nil
	}

	tryStaleFallback := func(origErr error) (aniDBShowAnimePayload, bool, error) {
		if isAniDBFallbackEligibleError(origErr) {
			if staleItem, ok, isStale := p.readShowCachedAnime(aid, true); ok && isStale {
				return staleItem, true, nil
			}
		}
		return aniDBShowAnimePayload{}, false, origErr
	}

	if aniDBRequestsBlocked() {
		return tryStaleFallback(aniDBBlockedError(p.Name(), operation))
	}
	if err := gate.Check(p.Name(), operation); err != nil {
		return tryStaleFallback(err)
	}
	if err := p.waitForRequest(ctx); err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return aniDBShowAnimePayload{}, false, ctxErr
		}
		return tryStaleFallback(&ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: operation, Err: err})
	}
	if aniDBRequestsBlocked() {
		return tryStaleFallback(aniDBBlockedError(p.Name(), operation))
	}

	values := url.Values{}
	values.Set("request", "anime")
	values.Set("client", strings.ToLower(strings.TrimSpace(c.ClientID)))
	values.Set("clientver", strconv.Itoa(c.ClientVer))
	values.Set("protover", "1")
	values.Set("aid", strconv.Itoa(aid))
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, p.apiURL+"?"+values.Encode(), nil)
	if err != nil {
		return aniDBShowAnimePayload{}, false, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: sanitizeMetadataRequestError(err)}
	}
	request.Header.Set("User-Agent", p.client.userAgent)
	response, err := p.client.httpClient.Do(request)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return aniDBShowAnimePayload{}, false, ctxErr
		}
		return tryStaleFallback(&ProviderError{Code: ErrorUnavailable, Provider: p.Name(), Operation: operation, Err: sanitizeMetadataRequestError(err)})
	}
	defer response.Body.Close()

	if gate != nil {
		gate.Observe(response.Header, response.StatusCode)
	}
	if response.StatusCode == http.StatusTooManyRequests {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		return tryStaleFallback(&ProviderError{Code: ErrorRateLimited, Provider: p.Name(), Operation: operation, Status: response.StatusCode})
	}
	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		return aniDBShowAnimePayload{}, false, &ProviderError{Code: ErrorInvalidCredentials, Provider: p.Name(), Operation: operation, Status: response.StatusCode}
	}
	if response.StatusCode == http.StatusNotFound {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		return aniDBShowAnimePayload{}, false, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: operation, Status: response.StatusCode}
	}
	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		code := ErrorBadResponse
		if response.StatusCode >= http.StatusInternalServerError {
			code = ErrorUnavailable
		}
		return tryStaleFallback(&ProviderError{Code: code, Provider: p.Name(), Operation: operation, Status: response.StatusCode})
	}

	body, err := readAniDBXMLResponse(response)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return aniDBShowAnimePayload{}, false, ctxErr
		}
		return aniDBShowAnimePayload{}, false, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: operation,
			Err:       err,
		}
	}

	item, parseErr := parseValidatedAniDBShowXML(body, aid, operation)
	if parseErr != nil {
		var pe *ProviderError
		if errors.As(parseErr, &pe) && pe.Code == ErrorRateLimited {
			blockAniDBRequests()
			if gate != nil {
				gate.Observe(nil, http.StatusTooManyRequests)
			}
			return tryStaleFallback(aniDBBlockedError(p.Name(), operation))
		}
		return aniDBShowAnimePayload{}, false, parseErr
	}

	if strings.TrimSpace(p.cacheDir) != "" {
		_ = p.writeCachedAnime(aid, body)
	}
	return item, false, nil
}

func buildAniDBCreators(creators []aniDBShowCreator) (studios, producers []string, staff []ShowPerson) {
	studios = []string{}
	producers = []string{}
	seenStudios := make(map[string]bool)
	seenProducers := make(map[string]bool)

	type staffEntry struct {
		id    string
		name  string
		roles []string
	}
	staffOrder := make([]string, 0)
	staffByKey := make(map[string]*staffEntry)

	for _, c := range creators {
		name := unescapeAniDBShowText(c.Name)
		role := unescapeAniDBShowText(c.Type)
		if name == "" {
			continue
		}
		roleLower := strings.ToLower(role)
		nameLower := strings.ToLower(name)
		if roleLower == "animation work" || roleLower == "work" {
			if !seenStudios[nameLower] {
				seenStudios[nameLower] = true
				studios = append(studios, name)
			}
			continue
		}
		if roleLower == "producer" || roleLower == "production" || roleLower == "production committee" {
			if !seenProducers[nameLower] && !seenStudios[nameLower] {
				seenProducers[nameLower] = true
				producers = append(producers, name)
			}
		}
		key := nameLower
		idStr := fmt.Sprintf("anidb:creator:%s", nameLower)
		if c.ID > 0 {
			key = "id:" + strconv.Itoa(c.ID)
			idStr = strconv.Itoa(c.ID)
		}
		if role == "" {
			role = "Staff"
		}
		entry, ok := staffByKey[key]
		if !ok {
			entry = &staffEntry{id: idStr, name: name, roles: []string{role}}
			staffByKey[key] = entry
			staffOrder = append(staffOrder, key)
			continue
		}
		dupRole := false
		for _, existing := range entry.roles {
			if strings.EqualFold(existing, role) {
				dupRole = true
				break
			}
		}
		if !dupRole {
			entry.roles = append(entry.roles, role)
		}
	}

	staff = make([]ShowPerson, 0, len(staffOrder))
	for _, key := range staffOrder {
		entry := staffByKey[key]
		staff = append(staff, ShowPerson{
			ID:          entry.id,
			Name:        entry.name,
			Role:        strings.Join(entry.roles, ", "),
			VoiceActors: []ShowPerson{},
		})
	}
	return studios, producers, staff
}

func aniDBCharacterRoleRank(role string) int {
	switch strings.ToUpper(strings.TrimSpace(role)) {
	case "MAIN":
		return 0
	case "SUPPORTING":
		return 1
	default:
		return 2
	}
}

func buildAniDBCharacters(rawChars []aniDBShowCharacter) []ShowPerson {
	type indexedChar struct {
		person ShowPerson
		rank   int
		idx    int
	}
	collected := make([]indexedChar, 0, len(rawChars))
	seenChar := make(map[int]bool)

	for i, ch := range rawChars {
		if ch.ID <= 0 || seenChar[ch.ID] {
			continue
		}
		ctName := strings.TrimSpace(ch.CharacterType.Name)
		if ctName != "" && !strings.EqualFold(ctName, "Character") {
			continue
		}
		name := unescapeAniDBShowText(ch.Name)
		if name == "" {
			continue
		}
		seenChar[ch.ID] = true
		role := mapAniDBCharacterRole(ch.Type)
		vas := make([]ShowPerson, 0, len(ch.Seiyuu))
		seenVA := make(map[string]bool)
		for _, s := range ch.Seiyuu {
			vaName := unescapeAniDBShowText(s.Name)
			if vaName == "" {
				continue
			}
			vaID := strings.ToLower(vaName)
			if s.ID > 0 {
				vaID = strconv.Itoa(s.ID)
			}
			if seenVA[vaID] {
				continue
			}
			seenVA[vaID] = true
			vas = append(vas, ShowPerson{
				ID:             vaID,
				Name:           vaName,
				Image:          validateAniDBImageFilename(s.Picture),
				PerformerLabel: "Japanese VA",
				VoiceActors:    []ShowPerson{},
			})
		}
		collected = append(collected, indexedChar{
			person: ShowPerson{
				ID:          strconv.Itoa(ch.ID),
				Name:        name,
				Image:       validateAniDBImageFilename(ch.Picture),
				Role:        role,
				VoiceActors: vas,
			},
			rank: aniDBCharacterRoleRank(role),
			idx:  i,
		})
	}

	sort.Slice(collected, func(i, j int) bool {
		if collected[i].rank != collected[j].rank {
			return collected[i].rank < collected[j].rank
		}
		return collected[i].idx < collected[j].idx
	})
	cast := make([]ShowPerson, len(collected))
	for i, item := range collected {
		cast[i] = item.person
	}
	return cast
}

func buildAniDBTags(rawTags []aniDBShowTag) []ShowTag {
	type indexedTag struct {
		tag     ShowTag
		weight  int
		infobox bool
		idx     int
	}
	seen := make(map[string]bool)
	items := make([]indexedTag, 0, len(rawTags))
	for i, t := range rawTags {
		if t.Weight <= 0 && !t.Infobox {
			continue
		}
		name := unescapeAniDBShowText(t.Name)
		if name == "" {
			continue
		}
		lower := strings.ToLower(name)
		if seen[lower] {
			continue
		}
		seen[lower] = true
		items = append(items, indexedTag{
			tag: ShowTag{
				Name:      name,
				Rank:      0,
				IsSpoiler: t.LocalSpoiler || t.GlobalSpoiler,
			},
			weight:  t.Weight,
			infobox: t.Infobox,
			idx:     i,
		})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].weight != items[j].weight {
			return items[i].weight > items[j].weight
		}
		if items[i].infobox != items[j].infobox {
			return items[i].infobox
		}
		return items[i].idx < items[j].idx
	})
	tags := make([]ShowTag, len(items))
	for i, item := range items {
		tags[i] = item.tag
	}
	return tags
}

func preferredAniDBEpisodeTitle(titles []aniDBTitle, fallback string) string {
	for _, pref := range []string{"en", "x-jat", "ja"} {
		for _, t := range titles {
			if strings.EqualFold(strings.TrimSpace(t.Language), pref) {
				if clean := unescapeAniDBShowText(t.Value); clean != "" {
					return clean
				}
			}
		}
	}
	for _, t := range titles {
		if clean := unescapeAniDBShowText(t.Value); clean != "" {
			return clean
		}
	}
	return fallback
}

func buildAniDBEpisodes(canonicalID string, rawEps []aniDBShowEpisode) (aniDBShowEpisodesBundle, int) {
	regular := make([]ShowEpisode, 0)
	specials := make([]ShowEpisode, 0)
	seenRegular := make(map[int]bool)
	seenSpecial := make(map[int]bool)
	lengthCounts := make(map[int]int)

	for _, ep := range rawEps {
		epType := ep.EpNo.Type
		rawNo := strings.TrimSpace(ep.EpNo.Value)
		if epType == 1 {
			num, err := strconv.Atoi(rawNo)
			if err != nil || num <= 0 || seenRegular[num] {
				continue
			}
			seenRegular[num] = true
			if ep.Length > 0 {
				lengthCounts[ep.Length]++
			}
			epURL := ""
			epID := fmt.Sprintf("%s:ep:%d", canonicalID, num)
			if ep.ID > 0 {
				epID = strconv.Itoa(ep.ID)
				epURL = fmt.Sprintf("https://anidb.net/episode/%d", ep.ID)
			}
			regular = append(regular, ShowEpisode{
				ID:       epID,
				Season:   1,
				Number:   num,
				Type:     "regular",
				Title:    preferredAniDBEpisodeTitle(ep.Titles, fmt.Sprintf("Episode %d", num)),
				AirDate:  parseAniDBShowDate(ep.AirDate),
				Duration: aniDBNonNegInt(ep.Length),
				Score:    parseAniDBShowScore(ep.Rating.Value),
				URL:      epURL,
				Provider: "AniDB",
			})
		} else if epType == 2 {
			m := aniDBSpecialNumPattern.FindStringSubmatch(rawNo)
			if len(m) != 2 {
				continue
			}
			num, err := strconv.Atoi(m[1])
			if err != nil || num <= 0 || seenSpecial[num] {
				continue
			}
			seenSpecial[num] = true
			epURL := ""
			epID := fmt.Sprintf("%s:sp:%d", canonicalID, num)
			if ep.ID > 0 {
				epID = strconv.Itoa(ep.ID)
				epURL = fmt.Sprintf("https://anidb.net/episode/%d", ep.ID)
			}
			specials = append(specials, ShowEpisode{
				ID:       epID,
				Season:   0,
				Number:   num,
				Type:     "special",
				Title:    preferredAniDBEpisodeTitle(ep.Titles, fmt.Sprintf("Special %d", num)),
				AirDate:  parseAniDBShowDate(ep.AirDate),
				Duration: aniDBNonNegInt(ep.Length),
				Score:    parseAniDBShowScore(ep.Rating.Value),
				URL:      epURL,
				Provider: "AniDB",
			})
		}
	}

	sort.Slice(regular, func(i, j int) bool { return regular[i].Number < regular[j].Number })
	sort.Slice(specials, func(i, j int) bool { return specials[i].Number < specials[j].Number })

	typicalDuration := 0
	bestFreq := 0
	for dur, freq := range lengthCounts {
		if freq > bestFreq || (freq == bestFreq && dur > typicalDuration) {
			bestFreq = freq
			typicalDuration = dur
		}
	}
	return aniDBShowEpisodesBundle{Regular: regular, Specials: specials}, typicalDuration
}

func sliceAniDBShowEpisodesPage(canonicalID string, season, page int, bundle aniDBShowEpisodesBundle) ShowEpisodes {
	if season != 0 && season != 1 {
		return ShowEpisodes{
			Provider: "AniDB",
			ID:       canonicalID,
			Season:   season,
			Episodes: []ShowEpisode{},
		}
	}
	target := bundle.Regular
	effectiveSeason := 1
	if season == 0 {
		target = bundle.Specials
		effectiveSeason = 0
	}
	total := len(target)
	if page < 1 {
		return ShowEpisodes{
			Provider: "AniDB",
			ID:       canonicalID,
			Season:   effectiveSeason,
			Episodes: []ShowEpisode{},
			Total:    total,
		}
	}
	start := (page - 1) * aniDBEpisodesPageSize
	if start >= total || total == 0 {
		return ShowEpisodes{
			Provider: "AniDB",
			ID:       canonicalID,
			Season:   effectiveSeason,
			Episodes: []ShowEpisode{},
			Page:     page,
			Total:    total,
		}
	}
	end := start + aniDBEpisodesPageSize
	hasNext := end < total && page < 100
	if end > total {
		end = total
	}
	items := make([]ShowEpisode, end-start)
	copy(items, target[start:end])
	return ShowEpisodes{
		Provider:    "AniDB",
		ID:          canonicalID,
		Season:      effectiveSeason,
		Episodes:    items,
		Page:        page,
		HasNextPage: hasNext,
		Total:       total,
	}
}

func extractAniDBLinksAndIDs(rawURL string, resources []aniDBShowResource) (idMal int, externalIDs map[string]string, links []ShowExternalLink) {
	externalIDs = make(map[string]string)
	links = make([]ShowExternalLink, 0)
	seenLinks := make(map[string]bool)
	addLink := func(site, linkType, raw string) {
		safe := safeShowExternalURL(raw)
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
	addLink("Official Website", "INFO", rawURL)
	for _, res := range resources {
		for _, ent := range res.Entities {
			for _, u := range ent.URLs {
				if res.Type == 4 || res.Type == 5 {
					addLink("Official Website", "INFO", u)
				}
			}
			for _, ident := range ent.Identifiers {
				cleanID := strings.TrimSpace(ident)
				if cleanID == "" {
					continue
				}
				switch res.Type {
				case 1:
					if n, err := strconv.Atoi(cleanID); err == nil && n > 0 {
						addLink("Anime News Network", "INFO", fmt.Sprintf("https://www.animenewsnetwork.com/encyclopedia/anime.php?id=%d", n))
					}
				case 2:
					if idMal <= 0 {
						if n, err := strconv.Atoi(cleanID); err == nil && n > 0 {
							idMal = n
						}
					}
				case 6:
					addLink("Wikipedia", "INFO", "https://en.wikipedia.org/wiki/"+url.PathEscape(cleanID))
				case 43:
					if _, exists := externalIDs["imdb"]; !exists && strings.HasPrefix(strings.ToLower(cleanID), "tt") {
						canonicalIMDb := strings.ToLower(cleanID)
						externalIDs["imdb"] = canonicalIMDb
						addLink("IMDb", "INFO", "https://www.imdb.com/title/"+canonicalIMDb+"/")
					}
				}
			}
		}
	}
	if len(externalIDs) == 0 {
		externalIDs = nil
	}
	return idMal, externalIDs, links
}

func (p *AniDB) loadShowBundleWithGate(ctx context.Context, id string, credentials Credentials, gate *showRateGate) (aniDBShowBundle, error) {
	aid, canonicalID, err := validateAniDBShowID(id, "show details")
	if err != nil {
		return aniDBShowBundle{}, err
	}
	raw, stale, err := p.loadShowAnimeWithGate(ctx, aid, credentials, gate, "show details")
	if err != nil {
		return aniDBShowBundle{}, err
	}

	title := unescapeAniDBShowText(preferredAniDBDisplayTitle(raw.Titles))
	if title == "" {
		title = fmt.Sprintf("Anime %d", aid)
	}
	english, romaji, native, synonyms := preferredAniDBLocaleTitles(raw.Titles)
	startDate := parseAniDBShowDate(raw.StartDate)
	endDate := parseAniDBShowDate(raw.EndDate)
	seasonYear := 0
	if y, yErr := strconv.Atoi(aniDBYear(startDate)); yErr == nil && y > 0 {
		seasonYear = y
	}

	score := parseAniDBShowScore(raw.Ratings.Permanent.Value)
	scoringUsers := raw.Ratings.Permanent.Count
	if score == 0 {
		score = parseAniDBShowScore(raw.Ratings.Temporary.Value)
		scoringUsers = raw.Ratings.Temporary.Count
	}
	scoreScale := 0
	if score > 0 {
		scoreScale = 10
	}

	studios, producers, crew := buildAniDBCreators(raw.Creators)
	cast := buildAniDBCharacters(raw.Characters)
	tags := buildAniDBTags(raw.Tags)
	episodesBundle, typicalDuration := buildAniDBEpisodes(canonicalID, raw.Episodes)
	idMal, externalIDs, links := extractAniDBLinksAndIDs(raw.URL, raw.Resources)

	related := make([]ShowRelated, 0, len(raw.RelatedAnime))
	seenRel := make(map[string]bool)
	for _, r := range raw.RelatedAnime {
		relTitle := unescapeAniDBShowText(r.Title)
		if r.ID <= 0 || relTitle == "" {
			continue
		}
		relID := strconv.Itoa(r.ID)
		relType := mapAniDBRelationType(r.Type)
		key := relType + ":" + relID
		if seenRel[key] {
			continue
		}
		seenRel[key] = true
		related = append(related, ShowRelated{
			ID:        relID,
			Title:     relTitle,
			Relation:  relType,
			MediaType: "ANIME",
			URL:       fmt.Sprintf("https://anidb.net/anime/%d", r.ID),
		})
	}

	recs := make([]ShowRecommendation, 0, len(raw.SimilarAnime))
	seenRec := make(map[int]bool)
	for _, s := range raw.SimilarAnime {
		recTitle := unescapeAniDBShowText(s.Title)
		if s.ID <= 0 || recTitle == "" || seenRec[s.ID] {
			continue
		}
		seenRec[s.ID] = true
		recs = append(recs, ShowRecommendation{
			ID:     strconv.Itoa(s.ID),
			Title:  recTitle,
			Rating: s.Approval,
		})
	}
	sort.SliceStable(recs, func(i, j int) bool { return recs[i].Rating > recs[j].Rating })

	featuredCount := len(cast)
	if featuredCount > 6 {
		featuredCount = 6
	}
	featured := make([]ShowPerson, featuredCount)
	copy(featured, cast[:featuredCount])

	showURL := "https://anidb.net/anime/" + canonicalID
	licenseNote := aniDBLicenseNote
	background := ""
	overviewNote := ""
	if stale {
		licenseNote = aniDBLicenseNote + " " + aniDBStaleCacheNote
		background = aniDBStaleCacheNote
		overviewNote = aniDBStaleCacheNote
	}

	hasEpisodes := len(episodesBundle.Regular) > 0 || len(episodesBundle.Specials) > 0
	episodesNote := ""
	if len(episodesBundle.Regular) == 0 && len(episodesBundle.Specials) > 0 {
		episodesNote = "specials-only"
	}
	hasRelated := len(related) > 0 || len(recs) > 0

	details := ShowDetails{
		Provider:           p.Name(),
		ID:                 canonicalID,
		IDMal:              idMal,
		Title:              title,
		EnglishTitle:       english,
		RomajiTitle:        romaji,
		NativeTitle:        native,
		Synonyms:           synonyms,
		Description:        cleanAniDBShowDescription(raw.Description),
		Background:         background,
		Poster:             validateAniDBImageFilename(raw.Picture),
		Format:             mapAniDBShowFormat(raw.Type),
		Status:             "",
		SeasonYear:         seasonYear,
		StartDate:          startDate,
		EndDate:            endDate,
		Episodes:           aniDBNonNegInt(raw.EpisodeCount),
		Duration:           typicalDuration,
		IsAdult:            raw.Restricted,
		Score:              score,
		ScoreScale:         scoreScale,
		ScoringUsers:       aniDBNonNegInt(scoringUsers),
		Genres:             []string{},
		Studios:            studios,
		Producers:          producers,
		Networks:           []string{},
		Seasons:            []ShowSeasonSummary{},
		SpecialsCount:      len(episodesBundle.Specials),
		Tags:               tags,
		Rankings:           []ShowRanking{},
		Links:              links,
		ExternalIDs:        externalIDs,
		ScoreDistribution:  []ShowScoreBucket{},
		StatusDistribution: []ShowStatusBucket{},
		StreamingEpisodes:  []ShowStreamingEpisode{},
		AiringSchedule:     []ShowNextAiring{},
		FeaturedCharacters: featured,
		Related:            related,
		Recommendations:    recs,
		URL:                showURL,
		Attribution: &ShowAttribution{
			PrimaryProvider: p.Name(),
			PrimaryID:       canonicalID,
			PrimaryURL:      showURL,
			SeriesModel:     "release",
			LicenseNote:     licenseNote,
			Sections: map[string]ShowProviderSection{
				"overview":   {Supported: true, Provider: p.Name(), Note: overviewNote},
				"episodes":   {Supported: hasEpisodes, Provider: p.Name(), Note: episodesNote},
				"characters": {Supported: len(cast) > 0, Provider: p.Name()},
				"staff":      {Supported: len(crew) > 0, Provider: p.Name()},
				"related":    {Supported: hasRelated, Provider: p.Name()},
				"statistics": {Supported: false, Provider: p.Name()},
			},
		},
	}

	return aniDBShowBundle{
		Details:  details,
		Cast:     cast,
		Crew:     crew,
		Episodes: episodesBundle,
		Stale:    stale,
	}, nil
}

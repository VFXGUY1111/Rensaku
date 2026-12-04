package metadata

import (
	"bytes"
	"compress/gzip"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestAniDBSearchCachesTitleIndex(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if r.URL.Path != "/titles" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/gzip")
		gz := gzip.NewWriter(w)
		_, _ = gz.Write([]byte(`<animetitles><anime aid="15275"><title xml:lang="x-jat" type="main">Jujutsu Kaisen</title><title xml:lang="en" type="official">Jujutsu Kaisen</title></anime><anime aid="18413"><title xml:lang="x-jat" type="main">Jujutsu Kaisen 2nd Season</title><title xml:lang="fr" type="official">Jujutsu Kaisen Saison 2</title><title xml:lang="en" type="official">Jujutsu Kaisen Season 2</title></anime></animetitles>`))
		_ = gz.Close()
	}))
	defer server.Close()
	provider := newAniDBForTest(NewClient(server.Client()), server.URL+"/titles", server.URL+"/api", t.TempDir())
	credentials := Credentials{ClientID: "aniloom", ClientVer: 1}
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", credentials)
	if err != nil || len(hits) != 2 || hits[0].ID != "15275" {
		t.Fatalf("Search() = %+v, %v", hits, err)
	}
	if hits[0].Language != "" ||
		hits[0].Summary != "Select this result to load AniDB release details." {
		t.Fatalf("lightweight hit = %+v", hits[0])
	}
	if hits[1].Title != "Jujutsu Kaisen Season 2" {
		t.Fatalf("preferred display title = %q", hits[1].Title)
	}
	_, err = provider.Search(context.Background(), "Jujutsu", credentials)
	if err != nil || requests != 1 {
		t.Fatalf("cached search error = %v; requests = %d", err, requests)
	}
}

func TestAniDBMetadataWorkflowAndCache(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if r.URL.Path == "/poster/252222.jpg" {
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write([]byte{0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x01, 0x02, 0x03, 0xff, 0xd9})
			return
		}
		if r.URL.Query().Get("client") != "aniloom" || r.URL.Query().Get("clientver") != "1" || r.URL.Query().Get("protover") != "1" || r.URL.Query().Get("aid") != "15275" {
			t.Fatalf("query = %s", r.URL.RawQuery)
		}
		w.Header().Set("Content-Type", "text/xml")
		w.Header().Set("Content-Encoding", "gzip")
		gz := gzip.NewWriter(w)
		_, _ = gz.Write([]byte(`<anime id="15275"><type>TV Series</type><episodecount>24</episodecount><startdate>2020-10-03</startdate><enddate>2021-03-27</enddate><description>* Based on a manga by &lt;a href="http://anidb.net/cr59303"&gt;http://anidb.net/cr59303&lt;/a&gt; [Akutami Gege].</description><picture>252222.jpg</picture><titles><title xml:lang="x-jat" type="main">Jujutsu Kaisen</title><title xml:lang="en" type="official">Jujutsu Kaisen</title></titles></anime>`))
		_ = gz.Close()
	}))
	defer server.Close()
	provider := newAniDBForTest(NewClient(server.Client()), server.URL+"/titles", server.URL, t.TempDir())
	provider.pictureBaseURL = server.URL + "/poster/"
	credentials := Credentials{ClientID: "aniloom", ClientVer: 1}
	seasons, err := provider.LoadSeasons(context.Background(), "15275", credentials)
	if err != nil || len(seasons) != 1 || seasons[0] != 1 {
		t.Fatalf("seasons = %v, %v", seasons, err)
	}
	details, err := provider.LoadSeasonDetails(context.Background(), "15275", credentials)
	if err != nil || len(details) != 1 || details[0].Episodes != 24 ||
		details[0].Year != "2020" || details[0].Title != "Jujutsu Kaisen" ||
		details[0].MediaType != "TV Series" ||
		!strings.HasPrefix(details[0].Poster, "data:image/jpeg;base64,") ||
		strings.Contains(details[0].Summary, "http://anidb.net/") ||
		!strings.Contains(details[0].Summary, "Akutami Gege") {
		t.Fatalf("details = %+v, %v", details, err)
	}
	if requests != 2 {
		t.Fatalf("metadata and poster requests = %d", requests)
	}
	details, err = provider.LoadSeasonDetails(context.Background(), "15275", credentials)
	if err != nil || !strings.HasPrefix(details[0].Poster, "data:image/jpeg;base64,") || requests != 2 {
		t.Fatalf("cached poster details = %+v, %v; requests = %d", details, err, requests)
	}
}

func TestAniDBCapabilitiesErrorsAndStaleFallback(t *testing.T) {
	provider := NewAniDB(NewClient(nil))
	capabilities := provider.Capabilities()
	if !capabilities.Search || !capabilities.Seasons || !capabilities.SeasonDetails || capabilities.EpisodeTitles || !capabilities.RequiresCredential {
		t.Fatalf("capabilities = %+v", capabilities)
	}
	if _, err := provider.Search(context.Background(), "Test", Credentials{}); err == nil {
		t.Fatal("expected missing credentials")
	}
	if _, err := provider.LoadEpisodes(context.Background(), "1", 1, Credentials{ClientID: "x", ClientVer: 1}); err == nil {
		t.Fatal("expected unavailable episode titles")
	}

	cacheDir := t.TempDir()
	cachePath := filepath.Join(cacheDir, "anime-titles.xml")
	if err := os.WriteFile(cachePath, []byte(`<animetitles><anime aid="1"><title xml:lang="en" type="official">Cached Anime</title></anime></animetitles>`), 0600); err != nil {
		t.Fatal(err)
	}
	old := provider.now().Add(-48 * time.Hour)
	if err := os.Chtimes(cachePath, old, old); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { http.Error(w, "offline", http.StatusServiceUnavailable) }))
	defer server.Close()
	provider = newAniDBForTest(NewClient(server.Client()), server.URL, server.URL, cacheDir)
	hits, err := provider.Search(context.Background(), "Cached Anime", Credentials{ClientID: "x", ClientVer: 1})
	if err != nil || len(hits) != 1 {
		t.Fatalf("stale fallback = %+v, %v", hits, err)
	}
}

func TestAniDBProviderInstancesShareThrottle(t *testing.T) {
	sharedMutex := &sync.Mutex{}
	sharedLastRequest := time.Time{}
	current := time.Unix(100, 0)
	var waits []time.Duration

	newProvider := func() *AniDB {
		provider := NewAniDB(NewClient(nil))
		provider.throttleMu = sharedMutex
		provider.lastRequest = &sharedLastRequest
		provider.now = func() time.Time { return current }
		provider.sleep = func(_ context.Context, delay time.Duration) error {
			waits = append(waits, delay)
			current = current.Add(delay)
			return nil
		}
		return provider
	}

	first := newProvider()
	second := newProvider()
	if err := first.waitForRequest(context.Background()); err != nil {
		t.Fatal(err)
	}
	current = current.Add(500 * time.Millisecond)
	if err := second.waitForRequest(context.Background()); err != nil {
		t.Fatal(err)
	}

	if len(waits) != 1 || waits[0] != 1500*time.Millisecond {
		t.Fatalf("shared waits = %v", waits)
	}
}

func TestReadAniDBXMLResponseSupportsPlainAndGzip(t *testing.T) {
	xmlBody := []byte(`<anime id="10401"><type>TV Series</type><episodecount>12</episodecount></anime>`)

	plain := &http.Response{
		Header: http.Header{"Content-Type": []string{"text/xml"}},
		Body:   io.NopCloser(bytes.NewReader(xmlBody)),
	}
	plainBody, err := readAniDBXMLResponse(plain)
	if err != nil || !bytes.Equal(plainBody, xmlBody) {
		t.Fatalf("plain response = %q, %v", plainBody, err)
	}

	var compressed bytes.Buffer
	writer := gzip.NewWriter(&compressed)
	if _, err := writer.Write(xmlBody); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	gzipByMagic := &http.Response{
		Header: http.Header{"Content-Type": []string{"text/xml"}},
		Body:   io.NopCloser(bytes.NewReader(compressed.Bytes())),
	}
	gzipBody, err := readAniDBXMLResponse(gzipByMagic)
	if err != nil || !bytes.Equal(gzipBody, xmlBody) {
		t.Fatalf("gzip magic response = %q, %v", gzipBody, err)
	}

	gzipByHeader := &http.Response{
		Header: http.Header{"Content-Encoding": []string{"gzip"}},
		Body:   io.NopCloser(bytes.NewReader(compressed.Bytes())),
	}
	gzipBody, err = readAniDBXMLResponse(gzipByHeader)
	if err != nil || !bytes.Equal(gzipBody, xmlBody) {
		t.Fatalf("gzip header response = %q, %v", gzipBody, err)
	}
}

func TestReadAniDBXMLResponseRejectsInvalidGzip(t *testing.T) {
	response := &http.Response{
		Header: http.Header{"Content-Encoding": []string{"gzip"}},
		Body:   io.NopCloser(bytes.NewReader([]byte("not gzip"))),
	}
	if _, err := readAniDBXMLResponse(response); err == nil {
		t.Fatal("expected invalid gzip error")
	}
}

func TestAniDBBanResponseBlocksFurtherLiveRequests(t *testing.T) {
	aniDBSharedThrottle.Lock()
	previousBlocked := aniDBSharedThrottle.blocked
	aniDBSharedThrottle.blocked = false
	aniDBSharedThrottle.Unlock()
	t.Cleanup(func() {
		aniDBSharedThrottle.Lock()
		aniDBSharedThrottle.blocked = previousBlocked
		aniDBSharedThrottle.Unlock()
	})

	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests++
		w.Header().Set("Content-Encoding", "gzip")
		gz := gzip.NewWriter(w)
		_, _ = gz.Write([]byte(`<error code="500">banned</error>`))
		_ = gz.Close()
	}))
	defer server.Close()

	provider := newAniDBForTest(NewClient(server.Client()), server.URL, server.URL, t.TempDir())
	credentials := Credentials{ClientID: "aniloom", ClientVer: 1}
	if _, err := provider.LoadSeasonDetails(context.Background(), "10401", credentials); err == nil ||
		!strings.Contains(strings.ToLower(err.Error()), "temporarily blocked") {
		t.Fatalf("ban error = %v", err)
	}
	if _, err := provider.LoadSeasonDetails(context.Background(), "10875", credentials); err == nil ||
		!strings.Contains(strings.ToLower(err.Error()), "temporarily blocked") {
		t.Fatalf("blocked follow-up error = %v", err)
	}
	if requests != 1 {
		t.Fatalf("live requests after ban = %d", requests)
	}
}

func TestScoreAniDBTitleRequiresEveryQueryWord(t *testing.T) {
	query := normalizeAniDBTitle("One Punch Man")
	cases := []struct {
		title string
		want  int
	}{
		{"One Punch Man", 100},
		{"One Punch Man 2027", 85},
		{"One Punch Man Road to Hero", 85},
		{"The One Punch Man Special", 70},
		{"Punch One Hero Man", 60},
		{"Macross Do You Remember Love", -1},
		{"One Piece", -1},
	}
	for _, tc := range cases {
		if got := scoreAniDBTitle(query, normalizeAniDBTitle(tc.title)); got != tc.want {
			t.Errorf("score %q = %d, want %d", tc.title, got, tc.want)
		}
	}
}

func TestAniDBFutureReleaseAllowsUnknownEpisodeCount(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/xml")
		w.Header().Set("Content-Encoding", "gzip")
		gz := gzip.NewWriter(w)
		_, _ = gz.Write([]byte(`<anime id="99999"><type>TV Series</type><episodecount>0</episodecount><startdate>2027</startdate><description>Upcoming release.</description><titles><title xml:lang="en" type="official">One Punch Man (2027)</title></titles></anime>`))
		_ = gz.Close()
	}))
	defer server.Close()

	provider := newAniDBForTest(NewClient(server.Client()), server.URL, server.URL, t.TempDir())
	credentials := Credentials{ClientID: "aniloom", ClientVer: 1}
	seasons, err := provider.LoadSeasons(context.Background(), "99999", credentials)
	if err != nil || len(seasons) != 1 || seasons[0] != 1 {
		t.Fatalf("future seasons = %v, %v", seasons, err)
	}
	details, err := provider.LoadSeasonDetails(context.Background(), "99999", credentials)
	if err != nil || len(details) != 1 || details[0].Episodes != 0 || details[0].Title != "One Punch Man (2027)" {
		t.Fatalf("future details = %+v, %v", details, err)
	}
}

func TestPreferredAniDBCacheDirUsesCurrentCacheFirst(t *testing.T) {
	root := t.TempDir()
	current := filepath.Join(root, "Rensaku", "anidb")
	legacy := filepath.Join(root, "AniLoom", "anidb")
	if err := os.MkdirAll(current, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(legacy, 0700); err != nil {
		t.Fatal(err)
	}
	if got := preferredAniDBCacheDir(root); got != current {
		t.Fatalf("cache dir = %q, want %q", got, current)
	}
}

func TestPreferredAniDBCacheDirFallsBackToLegacyCache(t *testing.T) {
	root := t.TempDir()
	legacy := filepath.Join(root, "AniLoom", "anidb")
	if err := os.MkdirAll(legacy, 0700); err != nil {
		t.Fatal(err)
	}
	if got := preferredAniDBCacheDir(root); got != legacy {
		t.Fatalf("cache dir = %q, want %q", got, legacy)
	}
}

func TestPreferredAniDBCacheDirDefaultsToCurrentCache(t *testing.T) {
	root := t.TempDir()
	current := filepath.Join(root, "Rensaku", "anidb")
	if got := preferredAniDBCacheDir(root); got != current {
		t.Fatalf("cache dir = %q, want %q", got, current)
	}
}

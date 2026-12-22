package metadata

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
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

func TestAniDBShowDetailsFullXMLMappingSpecialsPaginationAndSecurity(t *testing.T) {
	t.Run("Series full XML mapping, 24h cache, Force Refresh, characters, staff, tags, related, and 50-item pagination", func(t *testing.T) {
		var calls atomic.Int32
		cacheDir := t.TempDir()

		var epNodes strings.Builder
		for i := 1; i <= 55; i++ {
			air := "2020-10-03"
			if i == 1 {
				air = "2020-09-19"
			}
			fmt.Fprintf(&epNodes, `<episode id="%d"><epno type="1">%d</epno><length>25</length><airdate>%s</airdate><rating votes="10">7.50</rating><title xml:lang="en">Episode %d &amp; Test</title></episode>`, 1000+i, i, air, i)
		}
		epNodes.WriteString(`<episode id="2001"><epno type="2">S2</epno><length>1</length><airdate>2020-10-24</airdate><title xml:lang="en">Juju Stroll 2</title></episode>`)
		epNodes.WriteString(`<episode id="2000"><epno type="2">S1</epno><length>24</length><airdate>2021-01-09</airdate><rating votes="5">1.46</rating><title xml:lang="x-jat">New Year` + "`" + `s Special</title></episode>`)
		epNodes.WriteString(`<episode id="3000"><epno type="3">C1</epno><length>2</length><airdate>2020-09-19</airdate><title xml:lang="en">Opening 1a</title></episode>`)
		epNodes.WriteString(`<episode id="4000"><epno type="4">T1</epno><length>15</length><airdate>1970-01-01</airdate><title xml:lang="en">PV 1</title></episode>`)
		epNodes.WriteString(`<episode id="5000"><epno type="5">P1</epno><length>1</length><title xml:lang="en">Parody</title></episode>`)
		epNodes.WriteString(`<episode id="6000"><epno type="6">O1</epno><length>1</length><title xml:lang="en">Other</title></episode>`)

		xmlPayload := fmt.Sprintf(`<anime id="15275" restricted="false">
			<type>TV Series</type>
			<episodecount>55</episodecount>
			<startdate>2020-09-19</startdate>
			<enddate>2021-03-27</enddate>
			<description>* Based on a dark fantasy manga by http://anidb.net/cr59303 [Akutami Gege].
http://anidb.net/ch107128 [Itadori Yuuji]`+"`"+`s life &amp; friends.</description>
			<picture>252222.jpg</picture>
			<url>https://jujutsukaisen.jp/</url>
			<titles>
				<title xml:lang="x-jat" type="main">Jujutsu Kaisen</title>
				<title xml:lang="en" type="official">Jujutsu Kaisen</title>
				<title xml:lang="ja" type="official">呪術廻戦</title>
				<title xml:lang="en" type="syn">Sorcery Fight</title>
				<title xml:lang="x-jat" type="kana">jujutsu</title>
			</titles>
			<ratings>
				<permanent count="4126">7.81</permanent>
				<temporary count="4170">7.89</temporary>
			</ratings>
			<creators>
				<name id="31375" type="Work">MAPPA</name>
				<name id="999" type="Producer">TOHO</name>
				<name id="22703" type="Direction">Park Seong-Hu</name>
				<name id="22703" type="Series Composition">Park Seong-Hu</name>
				<name id="59303" type="Original Work">Akutami Gege</name>
			</creators>
			<tags>
				<tag id="1" weight="0" infobox="false" localspoiler="false" globalspoiler="false"><name>content indicators</name></tag>
				<tag id="2" weight="600" infobox="true" localspoiler="false" globalspoiler="false"><name>dark fantasy</name></tag>
				<tag id="3" weight="400" infobox="false" localspoiler="true" globalspoiler="false"><name>Shibuya Twist</name></tag>
				<tag id="4" weight="500" infobox="false" localspoiler="false" globalspoiler="true"><name>Cursed Finale</name></tag>
				<tag id="5" weight="0" infobox="true" localspoiler="false" globalspoiler="false"><name>shounen</name></tag>
			</tags>
			<characters>
				<character id="300" type="appears in"><name>Minor Char</name><charactertype id="1">Character</charactertype></character>
				<character id="107128" type="main character in">
					<name>Itadori Yuuji</name>
					<charactertype id="1">Character</charactertype>
					<picture>248858.jpg</picture>
					<seiyuu id="101" picture="263458.jpg">Enoki Jun`+"`"+`ya</seiyuu>
				</character>
				<character id="900" type="appears in"><name>Tokyo High</name><charactertype id="3">Organization</charactertype></character>
			</characters>
			<relatedanime>
				<anime id="18413" type="Sequel">Jujutsu Kaisen 2nd Season</anime>
				<anime id="16169" type="Prequel">Jujutsu Kaisen 0</anime>
			</relatedanime>
			<similaranime>
				<anime id="800" approval="45" total="50">Chainsaw Man</anime>
				<anime id="801" approval="90" total="100">Bleach</anime>
			</similaranime>
			<resources>
				<resource type="2"><externalentity><identifier>40748</identifier></externalentity></resource>
				<resource type="43"><externalentity><identifier>tt12343534</identifier></externalentity></resource>
				<resource type="4"><externalentity><url>http://insecure.example.com/</url></externalentity></resource>
			</resources>
			<episodes>%s</episodes>
		</anime>`, epNodes.String())

		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			if r.URL.Query().Get("user") != "" || r.URL.Query().Get("pass") != "" {
				t.Fatalf("HTTP Show Details must never send UDP user/pass: %s", r.URL.RawQuery)
			}
			w.Header().Set("Content-Type", "text/xml")
			w.Header().Set("Content-Encoding", "gzip")
			gz := gzip.NewWriter(w)
			_, _ = gz.Write([]byte(xmlPayload))
			_ = gz.Close()
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.anidbURL = server.URL
		svc.anidbCacheDir = cacheDir

		details, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "aniloom", false)
		if err != nil {
			t.Fatalf("LoadShowDetailsWithCredential() error = %v", err)
		}
		if calls.Load() != 1 {
			t.Fatalf("expected 1 HTTP call, got %d", calls.Load())
		}
		if details.ID != "15275" || details.IDMal != 40748 || details.Format != "TV" || details.Status != "" || len(details.Genres) != 0 || len(details.Seasons) != 0 || details.Episodes != 55 || details.SpecialsCount != 2 || details.Duration != 25 {
			t.Fatalf("unexpected overview details: %+v", details)
		}
		if details.Score != 7.81 || details.ScoreScale != 10 || details.ScoringUsers != 4126 || details.NativeTitle != "呪術廻戦" || details.RomajiTitle != "Jujutsu Kaisen" {
			t.Fatalf("unexpected ratings/titles: %+v", details)
		}
		if !strings.Contains(details.Description, "Akutami Gege.\n\nItadori Yuuji's life & friends.") || strings.Contains(details.Description, "http://anidb.net") {
			t.Fatalf("unexpected cleaned description: %q", details.Description)
		}
		if details.Poster != "https://cdn.anidb.net/images/main/252222.jpg" || details.URL != "https://anidb.net/anime/15275" {
			t.Fatalf("poster/url mismatch: poster=%q url=%q", details.Poster, details.URL)
		}
		if len(details.Studios) != 1 || details.Studios[0] != "MAPPA" || len(details.Producers) != 1 || details.Producers[0] != "TOHO" {
			t.Fatalf("studios=%v producers=%v", details.Studios, details.Producers)
		}
		// Tag validation: container skipped, sorted desc by weight, Rank == 0 (never 600%), spoilers preserved.
		if len(details.Tags) != 4 || details.Tags[0].Name != "dark fantasy" || details.Tags[0].Rank != 0 || details.Tags[0].IsSpoiler || !details.Tags[1].IsSpoiler || !details.Tags[2].IsSpoiler {
			t.Fatalf("tags mismatch: %+v", details.Tags)
		}
		// HTTPS links only (http:// resource excluded).
		if details.ExternalIDs["imdb"] != "tt12343534" || len(details.Links) != 2 {
			t.Fatalf("links/externalIDs mismatch: ext=%v links=%+v", details.ExternalIDs, details.Links)
		}
		// Related & Recommendations sorted without extra HTTP calls.
		if len(details.Related) != 2 || details.Related[0].ID != "18413" || len(details.Recommendations) != 2 || details.Recommendations[0].ID != "801" {
			t.Fatalf("related/recs mismatch: rel=%+v recs=%+v", details.Related, details.Recommendations)
		}
		if details.Attribution == nil || details.Attribution.SeriesModel != "release" || details.Attribution.Sections["statistics"].Supported || !details.Attribution.Sections["related"].Supported || !details.Attribution.Sections["episodes"].Supported {
			t.Fatalf("attribution mismatch: %+v", details.Attribution)
		}

		// Characters & Staff served from single XML backfill (0 extra HTTP calls); MAIN character sorted first, Organization filtered.
		cast, err := svc.LoadShowPeopleWithCredential(context.Background(), "AniDB", "15275", "characters", 1, "aniloom", false)
		if err != nil || len(cast.People) != 2 || cast.People[0].Name != "Itadori Yuuji" || cast.People[0].Role != "MAIN" || cast.People[0].VoiceActors[0].Name != "Enoki Jun'ya" || cast.People[0].VoiceActors[0].PerformerLabel != "Japanese VA" || calls.Load() != 1 {
			t.Fatalf("cast mismatch: %+v calls=%d err=%v", cast, calls.Load(), err)
		}
		crew, err := svc.LoadShowPeopleWithCredential(context.Background(), "AniDB", "15275", "staff", 1, "aniloom", false)
		if err != nil || len(crew.People) != 3 || crew.People[1].Role != "Direction, Series Composition" || calls.Load() != 1 {
			t.Fatalf("crew mismatch: %+v calls=%d err=%v", crew, calls.Load(), err)
		}

		// Regular episode 50-item pagination (pages 1 & 2) + Specials (season=0), all 0 extra HTTP calls; C/T/P/O excluded.
		epP1, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", 1, 1, "aniloom", false)
		if err != nil || len(epP1.Episodes) != 50 || !epP1.HasNextPage || epP1.Total != 55 || epP1.Episodes[0].Title != "Episode 1 & Test" || epP1.Episodes[0].URL != "https://anidb.net/episode/1001" || calls.Load() != 1 {
			t.Fatalf("episodes page 1 mismatch: %+v calls=%d err=%v", epP1, calls.Load(), err)
		}
		epP2, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", 1, 2, "aniloom", false)
		if err != nil || len(epP2.Episodes) != 5 || epP2.HasNextPage || epP2.Total != 55 || calls.Load() != 1 {
			t.Fatalf("episodes page 2 mismatch: %+v calls=%d err=%v", epP2, calls.Load(), err)
		}
		specials, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", 0, 1, "aniloom", false)
		if err != nil || len(specials.Episodes) != 2 || specials.Episodes[0].Number != 1 || specials.Episodes[0].Type != "special" || specials.Episodes[0].Title != "New Year's Special" || specials.Episodes[1].Number != 2 || calls.Load() != 1 {
			t.Fatalf("specials mismatch: %+v calls=%d err=%v", specials, calls.Load(), err)
		}

		// Force Refresh respects 24h disk cache (0 additional HTTP calls!).
		if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "aniloom", true); err != nil || calls.Load() != 1 {
			t.Fatalf("forceRefresh bypassed 24h disk cache! calls=%d err=%v", calls.Load(), err)
		}

		// New Service instance within 24h also reuses disk cache (0 HTTP calls).
		svc2 := NewService(server.Client())
		svc2.anidbURL = server.URL
		svc2.anidbCacheDir = cacheDir
		if d2, err := svc2.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "aniloom", false); err != nil || d2.Title != "Jujutsu Kaisen" || calls.Load() != 1 {
			t.Fatalf("24h disk cache reuse failed: calls=%d err=%v", calls.Load(), err)
		}

		// Reject invalid page 101 without HTTP call.
		var pe *ProviderError
		if _, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", 1, 101, "aniloom", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse || calls.Load() != 1 {
			t.Fatalf("expected page 101 ErrorBadResponse, got calls=%d err=%#v", calls.Load(), err)
		}
	})

	t.Run("Validation, picture security, XML ID mismatch, malformed, oversized, HTTP/XML errors, and cancellation", func(t *testing.T) {
		for _, tc := range []struct {
			raw  string
			want string
		}{
			{"252222.jpg", "https://cdn.anidb.net/images/main/252222.jpg"},
			{"sub/252222.jpg", ""},
			{"../secret.jpg", ""},
			{"252222.jpg?token=1", ""},
			{"https://evil.example/252222.jpg", ""},
			{"", ""},
		} {
			if got := validateAniDBImageFilename(tc.raw); got != tc.want {
				t.Errorf("validateAniDBImageFilename(%q) = %q, want %q", tc.raw, got, tc.want)
			}
		}

		svc := NewService(nil)
		var pe *ProviderError
		if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "", false); !errors.As(err, &pe) || pe.Code != ErrorMissingCredentials {
			t.Fatalf("expected ErrorMissingCredentials, got %#v", err)
		}
		for _, badID := range []string{"", "0", "-5", "abc", "tt12343534"} {
			pe = nil
			if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", badID, "aniloom", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
				t.Fatalf("badID %q expected ErrorBadResponse, got %#v", badID, err)
			}
		}

		mode := "mismatch"
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/xml")
			switch mode {
			case "mismatch":
				_, _ = w.Write([]byte(`<anime id="999"><type>TV Series</type></anime>`))
			case "malformed":
				_, _ = w.Write([]byte(`<anime id="15275"><type>Broken`))
			case "trailing":
				_, _ = w.Write([]byte(`<anime id="15275"><type>TV Series</type></anime><extra/>`))
			case "oversized":
				_, _ = w.Write([]byte(`<anime id="15275"><description>` + strings.Repeat("a", int(aniDBMaxXMLBytes)+64) + `</description></anime>`))
			case "xml302":
				_, _ = w.Write([]byte(`<error code="302">client invalid</error>`))
			case "xml320":
				_, _ = w.Write([]byte(`<error code="320">Anime not found</error>`))
			case "http429":
				http.Error(w, "slow down", http.StatusTooManyRequests)
			case "http503":
				http.Error(w, "down", http.StatusServiceUnavailable)
			}
		}))
		defer server.Close()

		for _, tc := range []struct {
			mode string
			want ErrorCode
		}{
			{"mismatch", ErrorBadResponse},
			{"malformed", ErrorBadResponse},
			{"trailing", ErrorBadResponse},
			{"oversized", ErrorBadResponse},
			{"xml302", ErrorInvalidCredentials},
			{"xml320", ErrorNoResults},
			{"http429", ErrorRateLimited},
			{"http503", ErrorUnavailable},
		} {
			mode = tc.mode
			s := NewService(server.Client())
			s.anidbURL = server.URL
			_, err := s.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "aniloom", true)
			var pErr *ProviderError
			if !errors.As(err, &pErr) || pErr.Code != tc.want {
				t.Fatalf("mode %s expected %s, got %#v", tc.mode, tc.want, err)
			}
		}

		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		sCancel := NewService(server.Client())
		sCancel.anidbURL = server.URL
		if _, err := sCancel.LoadShowDetailsWithCredential(ctx, "AniDB", "15275", "aniloom", false); !errors.Is(err, context.Canceled) {
			t.Fatalf("expected context.Canceled, got %v", err)
		}
	})

	t.Run("Stale cached XML fallback only on upstream block or unavailability, never on invalid client or mismatch", func(t *testing.T) {
		aniDBSharedThrottle.Lock()
		prevBlocked := aniDBSharedThrottle.blocked
		aniDBSharedThrottle.blocked = false
		aniDBSharedThrottle.Unlock()
		t.Cleanup(func() {
			aniDBSharedThrottle.Lock()
			aniDBSharedThrottle.blocked = prevBlocked
			aniDBSharedThrottle.Unlock()
		})

		cacheDir := t.TempDir()
		animePath := filepath.Join(cacheDir, "anime", "15275.xml")
		if err := os.MkdirAll(filepath.Dir(animePath), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(animePath, []byte(`<anime id="15275"><type>TV Series</type><episodecount>24</episodecount><titles><title xml:lang="en" type="official">Stale Cached JJK</title></titles></anime>`), 0600); err != nil {
			t.Fatal(err)
		}
		staleTime := time.Now().Add(-48 * time.Hour)
		if err := os.Chtimes(animePath, staleTime, staleTime); err != nil {
			t.Fatal(err)
		}

		mode := "http503"
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch mode {
			case "http503":
				http.Error(w, "unavailable", http.StatusServiceUnavailable)
			case "xml302":
				w.Header().Set("Content-Type", "text/xml")
				_, _ = w.Write([]byte(`<error code="302">client invalid</error>`))
			case "mismatch":
				w.Header().Set("Content-Type", "text/xml")
				_, _ = w.Write([]byte(`<anime id="999"><type>TV Series</type></anime>`))
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.anidbURL = server.URL
		svc.anidbCacheDir = cacheDir

		// Unavailable upstream -> serves clearly identifiable stale fallback.
		staleDet, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "aniloom", true)
		if err != nil || staleDet.Title != "Stale Cached JJK" || !strings.Contains(staleDet.Background, "stale local AniDB XML cache") || !strings.Contains(staleDet.Attribution.Sections["overview"].Note, "stale local AniDB XML cache") {
			t.Fatalf("expected identifiable stale fallback, got %+v err=%v", staleDet, err)
		}

		// Invalid credentials -> must NOT hide behind stale cache.
		mode = "xml302"
		var pe *ProviderError
		if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "bad-client", true); !errors.As(err, &pe) || pe.Code != ErrorInvalidCredentials {
			t.Fatalf("expected ErrorInvalidCredentials without stale fallback, got %#v", err)
		}

		// Mismatched ID from upstream -> must NOT fall back silently.
		mode = "mismatch"
		pe = nil
		if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "aniloom", true); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("expected ErrorBadResponse on mismatch without stale fallback, got %#v", err)
		}

		// Corrupted stale cache XML on disk with mismatched ID -> ignored cleanly.
		if err := os.WriteFile(animePath, []byte(`<anime id="999"><titles><title xml:lang="en" type="official">Wrong Cache</title></titles></anime>`), 0600); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(animePath, staleTime, staleTime)
		mode = "http503"
		pe = nil
		if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "aniloom", true); !errors.As(err, &pe) || pe.Code != ErrorUnavailable {
			t.Fatalf("corrupted mismatched disk cache must be rejected, got %#v", err)
		}
	})

	t.Run("Season 0 returns specials, season 1 returns regular, and invalid seasons return ErrorBadResponse with zero HTTP calls", func(t *testing.T) {
		var httpCalls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			httpCalls.Add(1)
			w.Header().Set("Content-Type", "text/xml")
			_, _ = w.Write([]byte(`<anime id="15275">
				<type>TV Series</type>
				<episodecount>1</episodecount>
				<titles><title xml:lang="en" type="official">Jujutsu Kaisen</title></titles>
				<episodes>
					<episode id="1001"><epno type="1">1</epno><length>25</length><airdate>2020-09-19</airdate><title xml:lang="en">Ryomen Sukuna</title></episode>
					<episode id="2001"><epno type="2">S1</epno><length>24</length><airdate>2021-01-09</airdate><title xml:lang="en">New Year Special</title></episode>
				</episodes>
			</anime>`))
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.anidbURL = server.URL
		svc.anidbCacheDir = t.TempDir()

		// Invalid seasons must fail closed before cache or HTTP access (0 HTTP calls).
		for _, badSeason := range []int{-1, 2, 3, 999} {
			var pe *ProviderError
			if _, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", badSeason, 1, "aniloom", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
				t.Fatalf("LoadShowEpisodesPageWithCredential(season=%d) expected ErrorBadResponse, got %#v", badSeason, err)
			}
			pe = nil
			if _, err := svc.LoadShowEpisodesWithCredential(context.Background(), "AniDB", "15275", "", badSeason, "aniloom", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
				t.Fatalf("LoadShowEpisodesWithCredential(season=%d) expected ErrorBadResponse, got %#v", badSeason, err)
			}
		}
		if httpCalls.Load() != 0 {
			t.Fatalf("expected 0 HTTP calls for invalid AniDB seasons, got %d", httpCalls.Load())
		}

		// Defense-in-depth: direct slicer never relabels invalid seasons as regular episodes.
		directBundle := aniDBShowEpisodesBundle{
			Regular:  []ShowEpisode{{ID: "1001", Season: 1, Number: 1, Type: "regular", Title: "Ep 1", Provider: "AniDB"}},
			Specials: []ShowEpisode{{ID: "2001", Season: 0, Number: 1, Type: "special", Title: "Sp 1", Provider: "AniDB"}},
		}
		for _, badSeason := range []int{-1, 2, 3, 999} {
			invalidSlice := sliceAniDBShowEpisodesPage("15275", badSeason, 1, directBundle)
			if len(invalidSlice.Episodes) != 0 || invalidSlice.Season != badSeason || invalidSlice.Total != 0 || invalidSlice.HasNextPage {
				t.Fatalf("sliceAniDBShowEpisodesPage(season=%d) = %+v, want empty season %d", badSeason, invalidSlice, badSeason)
			}
		}

		// Season 1 returns Regular episodes, Season 0 returns Specials (1 total HTTP call).
		reg, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", 1, 1, "aniloom", false)
		if err != nil || reg.Season != 1 || len(reg.Episodes) != 1 || reg.Episodes[0].Type != "regular" || reg.Episodes[0].Number != 1 {
			t.Fatalf("season 1 regular mismatch: %+v err=%v", reg, err)
		}
		sp, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", 0, 1, "aniloom", false)
		if err != nil || sp.Season != 0 || len(sp.Episodes) != 1 || sp.Episodes[0].Type != "special" || sp.Episodes[0].Number != 1 {
			t.Fatalf("season 0 specials mismatch: %+v err=%v", sp, err)
		}
		if httpCalls.Load() != 1 {
			t.Fatalf("expected 1 HTTP call across season 1 and season 0, got %d", httpCalls.Load())
		}

		// Invalid seasons remain rejected with 0 extra HTTP calls even after cache is populated.
		for _, badSeason := range []int{-1, 2, 3, 999} {
			var pe *ProviderError
			if _, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", badSeason, 1, "aniloom", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
				t.Fatalf("cached invalid season %d expected ErrorBadResponse, got %#v", badSeason, err)
			}
			pe = nil
			if _, err := svc.LoadShowEpisodesWithCredential(context.Background(), "AniDB", "15275", "", badSeason, "aniloom", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
				t.Fatalf("cached LoadShowEpisodesWithCredential(season=%d) expected ErrorBadResponse, got %#v", badSeason, err)
			}
		}
		if httpCalls.Load() != 1 {
			t.Fatalf("unexpected HTTP call after cached invalid seasons: %d", httpCalls.Load())
		}
	})
}

func TestCleanAniDBShowDescriptionHostnameAwareURLHandling(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{
			name: "valid inline AniDB entity link with possessive backtick",
			in:   "* Based on a novel by <a href=\"http://anidb.net/cr4495\">http://anidb.net/cr4495</a> [Morioka Hiroyuki].\nhttp://anidb.net/ch4081 [Linn Jinto]`s story &amp; quest.",
			want: "Based on a novel by Morioka Hiroyuki.\n\nLinn Jinto's story & quest.",
		},
		{
			name: "valid bare AniDB and www.anidb.net URLs removed cleanly in sentences and parentheses",
			in:   "Check https://www.anidb.net/anime/15275 and https://anidb.net/a15275 for more.\nWatch (https://anidb.net/anime/1) at https://anidb.net/a1.",
			want: "Check and for more.\n\nWatch at.",
		},
		{
			name: "unspaced inline [Label] syntax",
			in:   "Hero http://anidb.net/ch107128[Itadori Yuuji] returns.",
			want: "Hero Itadori Yuuji returns.",
		},
		{
			name: "misleading hostname prefixes and embedded URLs remain untouched",
			in:   "Compare https://notanidb.net/a1 and https://evil.com/http://anidb.net/ch1 [Spoof] and https://evil.com/?next=https://anidb.net/a1.",
			want: "Compare https://notanidb.net/a1 and https://evil.com/http://anidb.net/ch1 [Spoof] and https://evil.com/?next=https://anidb.net/a1.",
		},
		{
			name: "misleading hostname suffixes and userinfo spoofs remain untouched",
			in:   "Check https://anidb.net.evil.com/a1 and https://anidb.net@evil.com/a1 [Spoof].",
			want: "Check https://anidb.net.evil.com/a1 and https://anidb.net@evil.com/a1 [Spoof].",
		},
		{
			name: "subdomains and non-AniDB domains remain untouched",
			in:   "Docs on https://wiki.anidb.net/w/API and https://sub.anidb.net/a1 plus https://example.com/path [Note].",
			want: "Docs on https://wiki.anidb.net/w/API and https://sub.anidb.net/a1 plus https://example.com/path [Note].",
		},
		{
			name: "malformed URLs, concatenated schemes, and ordinary bracket text preserved",
			in:   "Malformed http://[::1/bad and evilhttp://anidb.net/a1 and ordinary [Director's Cut] notes.<br/>Second paragraph.",
			want: "Malformed http://[::1/bad and evilhttp://anidb.net/a1 and ordinary [Director's Cut] notes.\n\nSecond paragraph.",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := cleanAniDBShowDescription(tc.in); got != tc.want {
				t.Fatalf("cleanAniDBShowDescription() =\n%q\nwant:\n%q", got, tc.want)
			}
		})
	}
}

func TestAniDBValidateCacheThrottleBanAndErrors(t *testing.T) {
	resetBanState := func() {
		aniDBSharedThrottle.Lock()
		aniDBSharedThrottle.blocked = false
		aniDBSharedThrottle.Unlock()
	}
	aniDBSharedThrottle.Lock()
	prevBlocked := aniDBSharedThrottle.blocked
	prevLastReq := aniDBSharedThrottle.lastRequest
	aniDBSharedThrottle.blocked = false
	aniDBSharedThrottle.Unlock()
	t.Cleanup(func() {
		aniDBSharedThrottle.Lock()
		aniDBSharedThrottle.blocked = prevBlocked
		aniDBSharedThrottle.lastRequest = prevLastReq
		aniDBSharedThrottle.Unlock()
	})

	t.Run("validates gzipped XML, reuses 24h cache, and rejects mismatched cached or live anime ID", func(t *testing.T) {
		resetBanState()
		var calls atomic.Int32
		xmlBody := `<anime id="1"><type>TV Series</type><episodecount>13</episodecount><titles><title xml:lang="en" type="official">Crest of the Stars</title></titles></anime>`
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			if r.URL.Query().Get("aid") != "1" || r.URL.Query().Get("client") != "aniloom" {
				t.Errorf("unexpected AniDB validate query: %s", r.URL.RawQuery)
			}
			w.Header().Set("Content-Type", "text/xml")
			w.Header().Set("Content-Encoding", "gzip")
			gz := gzip.NewWriter(w)
			_, _ = gz.Write([]byte(xmlBody))
			_ = gz.Close()
		}))
		defer server.Close()

		cacheDir := t.TempDir()
		svc := NewService(server.Client())
		svc.anidbURL = server.URL
		svc.anidbCacheDir = cacheDir

		if err := svc.Validate(context.Background(), "AniDB", "aniloom"); err != nil {
			t.Fatalf("first Validate() error = %v", err)
		}
		if err := svc.Validate(context.Background(), "AniDB", "aniloom"); err != nil {
			t.Fatalf("cached Validate() error = %v", err)
		}
		if calls.Load() != 1 {
			t.Fatalf("expected 1 HTTP call with 24h cache reuse, got %d", calls.Load())
		}

		// Corrupted cached 1.xml with wrong anime ID must not satisfy validation.
		cacheFile := filepath.Join(cacheDir, "anime", "1.xml")
		if err := os.WriteFile(cacheFile, []byte(`<anime id="999"><type>TV Series</type></anime>`), 0600); err != nil {
			t.Fatal(err)
		}
		if err := svc.Validate(context.Background(), "AniDB", "aniloom"); err != nil || calls.Load() != 2 {
			t.Fatalf("expected corrupted cache refetch, calls=%d err=%v", calls.Load(), err)
		}

		// Live response with mismatched anime ID returns ErrorBadResponse without caching.
		xmlBody = `<anime id="999"><type>TV Series</type></anime>`
		_ = os.Remove(cacheFile)
		err := svc.Validate(context.Background(), "AniDB", "aniloom")
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("expected ErrorBadResponse on mismatched live ID, got %#v", err)
		}
		if _, statErr := os.Stat(cacheFile); !os.IsNotExist(statErr) {
			t.Fatalf("mismatched live XML should not be cached")
		}
	})

	t.Run("enforces shared throttle between live Validate calls", func(t *testing.T) {
		resetBanState()
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/xml")
			_, _ = w.Write([]byte(`<anime id="1"><type>TV Series</type></anime>`))
		}))
		defer server.Close()

		sharedMu := &sync.Mutex{}
		sharedLast := time.Time{}
		current := time.Unix(200, 0)
		var waits []time.Duration
		newThrottled := func() *AniDB {
			p := newAniDBForTest(NewClient(server.Client()), server.URL, server.URL, t.TempDir())
			p.throttleMu = sharedMu
			p.lastRequest = &sharedLast
			p.now = func() time.Time { return current }
			p.sleep = func(_ context.Context, delay time.Duration) error {
				waits = append(waits, delay)
				current = current.Add(delay)
				return nil
			}
			return p
		}

		creds := Credentials{ClientID: "aniloom", ClientVer: 1}
		if err := newThrottled().Validate(context.Background(), creds); err != nil {
			t.Fatalf("first Validate() error = %v", err)
		}
		current = current.Add(500 * time.Millisecond)
		if err := newThrottled().Validate(context.Background(), creds); err != nil {
			t.Fatalf("second Validate() error = %v", err)
		}
		if len(waits) != 1 || waits[0] != 1500*time.Millisecond {
			t.Fatalf("expected 1500ms shared throttle wait, got %v", waits)
		}
	})

	t.Run("classifies HTTP and XML errors and activates session ban on 500/555/flood", func(t *testing.T) {
		mode := "xml302"
		var calls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			calls.Add(1)
			w.Header().Set("Content-Type", "text/xml")
			switch mode {
			case "xml302":
				_, _ = w.Write([]byte(`<error code="302">client invalid</error>`))
			case "xml503":
				_, _ = w.Write([]byte(`<error code="503">client version outdated</error>`))
			case "http401":
				http.Error(w, "unauthorized", http.StatusUnauthorized)
			case "http429":
				http.Error(w, "rate limited", http.StatusTooManyRequests)
			case "http503":
				http.Error(w, "unavailable", http.StatusServiceUnavailable)
			case "xml500ban":
				w.Header().Set("Content-Encoding", "gzip")
				gz := gzip.NewWriter(w)
				_, _ = gz.Write([]byte(`<error code="500">banned</error>`))
				_ = gz.Close()
			case "xml555ban":
				_, _ = w.Write([]byte(`<error code="555">Banned</error>`))
			case "xmlFlood":
				_, _ = w.Write([]byte(`<error code="598">flood protection</error>`))
			}
		}))
		defer server.Close()

		for _, tc := range []struct {
			mode       string
			wantCode   ErrorCode
			wantStatus int
			triggers   bool
		}{
			{"xml302", ErrorInvalidCredentials, 0, false},
			{"xml503", ErrorInvalidCredentials, 0, false},
			{"http401", ErrorInvalidCredentials, http.StatusUnauthorized, false},
			{"http429", ErrorRateLimited, http.StatusTooManyRequests, false},
			{"http503", ErrorUnavailable, http.StatusServiceUnavailable, false},
			{"xml500ban", ErrorRateLimited, 0, true},
			{"xml555ban", ErrorRateLimited, 0, true},
			{"xmlFlood", ErrorRateLimited, 0, true},
		} {
			resetBanState()
			calls.Store(0)
			mode = tc.mode
			svc := NewService(server.Client())
			svc.anidbURL = server.URL
			svc.anidbCacheDir = t.TempDir()

			err := svc.Validate(context.Background(), "AniDB", "aniloom")
			var pe *ProviderError
			if !errors.As(err, &pe) || pe.Code != tc.wantCode || pe.Status != tc.wantStatus {
				t.Fatalf("mode %s: expected code=%s status=%d, got %#v", tc.mode, tc.wantCode, tc.wantStatus, err)
			}
			if tc.triggers {
				// Follow-up Validate must be blocked immediately with zero live HTTP calls.
				pe = nil
				err2 := svc.Validate(context.Background(), "AniDB", "aniloom")
				if !errors.As(err2, &pe) || pe.Code != ErrorRateLimited || calls.Load() != 1 {
					t.Fatalf("mode %s follow-up: expected blocked with 1 total call, got calls=%d err=%#v", tc.mode, calls.Load(), err2)
				}
			}
		}
	})
}

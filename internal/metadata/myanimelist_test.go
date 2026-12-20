package metadata

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestMyAnimeListWorkflow(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-MAL-CLIENT-ID") != "client-id" {
			t.Fatalf("client id header = %q", r.Header.Get("X-MAL-CLIENT-ID"))
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/anime":
			if r.URL.Query().Get("q") != "Jujutsu Kaisen" || r.URL.Query().Get("limit") != "20" || r.URL.Query().Get("fields") == "" {
				t.Fatalf("query = %s", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(`{"data":[{"node":{"id":40748,"title":"Jujutsu Kaisen","main_picture":{"large":"https://example.test/jjk.jpg"},"alternative_titles":{"en":"Jujutsu Kaisen","ja":"呪術廻戦"},"start_date":"2020-10-03","end_date":"2021-03-27","synopsis":"A story","media_type":"tv","status":"finished_airing","genres":[{"name":"Action"}],"num_episodes":24,"average_episode_duration":1380,"start_season":{"year":2020,"season":"fall"},"source":"manga"}}]}`))
		case "/anime/40748":
			if r.URL.Query().Get("fields") == "" {
				t.Fatal("missing detail fields")
			}
			_, _ = w.Write([]byte(`{"id":40748,"title":"Jujutsu Kaisen","main_picture":{"medium":"https://example.test/medium.jpg"},"alternative_titles":{"en":"Jujutsu Kaisen"},"start_date":"2020-10-03","end_date":"2021-03-27","synopsis":"A story","media_type":"tv","status":"finished_airing","num_episodes":24,"average_episode_duration":1380,"start_season":{"year":2020,"season":"fall"}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	provider := newMyAnimeListWithBaseURL(NewClient(server.Client()), server.URL)
	credentials := Credentials{ClientID: "client-id"}
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", credentials)
	if err != nil || len(hits) != 1 {
		t.Fatalf("Search() = %+v, %v", hits, err)
	}
	hit := hits[0]
	if hit.Provider != "MyAnimeList" || hit.ID != "40748" || hit.EpisodeCount != 24 || hit.Runtime != 23 || hit.Year != "2020" {
		t.Fatalf("hit = %+v", hit)
	}
	seasons, err := provider.LoadSeasons(context.Background(), "40748", credentials)
	if err != nil || len(seasons) != 1 || seasons[0] != 1 {
		t.Fatalf("seasons = %v, %v", seasons, err)
	}
	details, err := provider.LoadSeasonDetails(context.Background(), "40748", credentials)
	if err != nil || len(details) != 1 || details[0].Episodes != 24 {
		t.Fatalf("details = %+v, %v", details, err)
	}
}

func TestMyAnimeListCredentialsCapabilitiesAndErrors(t *testing.T) {
	provider := NewMyAnimeList(NewClient(nil))
	capabilities := provider.Capabilities()
	if !capabilities.Search || !capabilities.Seasons || !capabilities.SeasonDetails || !capabilities.EpisodeList || !capabilities.EpisodeTitles || !capabilities.RequiresCredential {
		t.Fatalf("capabilities = %+v", capabilities)
	}
	if _, err := provider.Search(context.Background(), "Test", Credentials{}); err == nil {
		t.Fatal("expected missing credential error")
	}
	_, err := provider.LoadEpisodes(context.Background(), "bad-id", 1, Credentials{ClientID: "x"})
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
		t.Fatalf("episode error = %#v", err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { http.Error(w, "forbidden", http.StatusForbidden) }))
	defer server.Close()
	provider = newMyAnimeListWithBaseURL(NewClient(server.Client()), server.URL)
	_, err = provider.Search(context.Background(), "Test", Credentials{ClientID: "bad"})
	if !errors.As(err, &pe) || pe.Code != ErrorInvalidCredentials {
		t.Fatalf("credential error = %#v", err)
	}
}

func TestMyAnimeListNoResultsAndSeasonParsing(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer server.Close()
	provider := newMyAnimeListWithBaseURL(NewClient(server.Client()), server.URL)
	_, err := provider.Search(context.Background(), "Missing", Credentials{ClientID: "x"})
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorNoResults {
		t.Fatalf("error = %#v", err)
	}
	item := malAnime{Title: "Example 2nd Season"}
	if malSeasonNumber(item) != 2 {
		t.Fatalf("season = %d", malSeasonNumber(item))
	}
	item.MediaType = "movie"
	item.ID = 1
	if hit, ok := malSearchHit(item); !ok || hit.MediaType != "Movie" {
		t.Fatalf("movie result should be retained: %+v, %v", hit, ok)
	}
	if !strings.Contains((&ProviderError{Code: ErrorTitlesUnavailable, Provider: "MyAnimeList", Operation: "load episodes"}).Error(), "MyAnimeList") {
		t.Fatal("provider error should identify MyAnimeList")
	}
}

func TestMyAnimeListUsesVerifiedTVmazeEpisodeFallback(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/anime/40748":
			if r.Header.Get("X-MAL-CLIENT-ID") != "client-id" {
				t.Fatalf("client id = %q", r.Header.Get("X-MAL-CLIENT-ID"))
			}
			_, _ = w.Write([]byte(`{"id":40748,"title":"Jujutsu Kaisen","alternative_titles":{"en":"Jujutsu Kaisen"},"start_date":"2020-10-03","media_type":"tv","num_episodes":2,"start_season":{"year":2020,"season":"fall"}}`))
		case "/search/shows":
			_, _ = w.Write([]byte(`[{"show":{"id":42,"name":"Jujutsu Kaisen","premiered":"2020-10-03","type":"Animation"}}]`))
		case "/shows/42/episodes":
			_, _ = w.Write([]byte(`[{"season":1,"number":1,"name":"Ryomen Sukuna","airdate":"2020-10-03"},{"season":1,"number":2,"name":"For Myself","airdate":"2020-10-10"}]`))
		case "/shows/42/seasons":
			_, _ = w.Write([]byte(`[{"number":1,"name":"Season 1","premiereDate":"2020-10-03"}]`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	client := NewClient(server.Client())
	provider := newMyAnimeListWithBaseURL(client, server.URL)
	provider.tvmaze = newTVmazeWithBaseURL(client, server.URL)

	episodes, err := provider.LoadEpisodes(context.Background(), "40748", 1, Credentials{ClientID: "client-id"})
	if err != nil {
		t.Fatalf("LoadEpisodes() error = %v", err)
	}
	if len(episodes) != 2 || episodes[0].Title != "Ryomen Sukuna" || episodes[1].Title != "For Myself" {
		t.Fatalf("episodes = %+v", episodes)
	}
}

func TestMyAnimeListFallbackRejectsWrongSelectedSeason(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":1,"title":"Example","start_date":"2020-01-01","media_type":"tv","num_episodes":12}`))
	}))
	defer server.Close()

	provider := newMyAnimeListWithBaseURL(NewClient(server.Client()), server.URL)
	_, err := provider.LoadEpisodes(context.Background(), "1", 2, Credentials{ClientID: "client-id"})
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorTitlesUnavailable {
		t.Fatalf("error = %#v", err)
	}
}

func TestMyAnimeListShowDetailsFullMappingAndSafeguards(t *testing.T) {
	var tvmazeCalls atomic.Int32
	var seenFields string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/search/shows") || strings.Contains(r.URL.Path, "/seasons") || strings.Contains(r.URL.Path, "/episodes") {
			tvmazeCalls.Add(1)
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("X-MAL-CLIENT-ID") != "mal-client-123" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store, no-cache, max-age=0")
		switch r.URL.Path {
		case "/anime/40748":
			seenFields = r.URL.Query().Get("fields")
			_, _ = w.Write([]byte(`{
				"id": 40748,
				"title": "Jujutsu Kaisen",
				"main_picture": {"medium": "https://cdn.myanimelist.net/images/anime/1171/109222.jpg", "large": "https://cdn.myanimelist.net/images/anime/1171/109222l.jpg"},
				"alternative_titles": {"synonyms": ["Sorcery Fight", "JJK", "jjk"], "en": "Jujutsu Kaisen", "ja": "呪術廻戦"},
				"start_date": "2020-10-03",
				"end_date": "2021-03-27",
				"synopsis": "High school student Yuji Itadori swallows a cursed finger.\r\n\r\n[Written by MAL Rewrite]",
				"background": "Won Anime of the Year.\r\n\r\nSecond paragraph.",
				"mean": 8.62,
				"rank": 85,
				"popularity": 12,
				"num_list_users": 2650000,
				"num_scoring_users": 1720000,
				"nsfw": "white",
				"media_type": "tv",
				"status": "finished_airing",
				"genres": [{"id": 1, "name": "Action"}, {"id": 37, "name": "Supernatural"}],
				"studios": [{"id": 569, "name": "MAPPA"}],
				"num_episodes": 24,
				"average_episode_duration": 1380,
				"start_season": {"year": 2020, "season": "fall"},
				"broadcast": {"day_of_the_week": "saturday", "start_time": "01:25"},
				"source": "manga",
				"rating": "r",
				"related_anime": [
					{"node": {"id": 51009, "title": "Jujutsu Kaisen 2nd Season", "main_picture": {"large": "https://cdn.myanimelist.net/s2.jpg"}}, "relation_type": "sequel", "relation_type_formatted": "Sequel"},
					{"node": {"id": 48561, "title": "Jujutsu Kaisen 0 Movie", "main_picture": {"large": "http://insecure.example/0.jpg"}}, "relation_type": "prequel", "relation_type_formatted": "Prequel"}
				],
				"recommendations": [
					{"node": {"id": 38000, "title": "Kimetsu no Yaiba", "main_picture": {"large": "https://cdn.myanimelist.net/kny.jpg"}}, "num_recommendations": 91},
					{"node": {"id": 16498, "title": "Shingeki no Kyojin", "main_picture": {"medium": "javascript:alert(1)"}}, "num_recommendations": 44}
				],
				"statistics": {
					"status": {"watching": "250000", "completed": "2100000", "on_hold": "65000", "dropped": "55000", "plan_to_watch": "180000"},
					"num_list_users": "2650000"
				}
			}`))
		case "/anime/5000":
			_, _ = w.Write([]byte(`{
				"id": 5000,
				"title": "Adult Short",
				"main_picture": {"medium": "http://insecure.example/bad.jpg"},
				"alternative_titles": {},
				"start_date": "2024",
				"media_type": "ova",
				"status": "not_yet_aired",
				"nsfw": "black",
				"rating": "rx",
				"broadcast": {"day_of_the_week": "other", "start_time": ""},
				"num_episodes": 0,
				"statistics": {
					"status": {"watching": 0, "completed": "", "on_hold": null, "dropped": 0, "plan_to_watch": 42},
					"num_list_users": 42
				}
			}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.malURL = server.URL
	svc.tvmazeURL = server.URL

	details, err := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "mal-client-123", false)
	if err != nil {
		t.Fatalf("LoadShowDetailsWithCredential() error = %v", err)
	}
	if tvmazeCalls.Load() != 0 {
		t.Fatalf("MAL ShowDetails must NEVER call TVmaze fallback, got %d calls", tvmazeCalls.Load())
	}
	for _, forbidden := range []string{"opening_themes", "ending_themes", "num_favorites", "related_manga", "external", "resources", "characters", "staff"} {
		if strings.Contains(seenFields, forbidden) {
			t.Fatalf("fields query requested undocumented/unsupported field %q: %s", forbidden, seenFields)
		}
	}

	if details.Provider != "MyAnimeList" || details.ID != "40748" || details.IDMal != 0 || details.Title != "Jujutsu Kaisen" || details.NativeTitle != "呪術廻戦" {
		t.Fatalf("identity/title mismatch: %+v", details)
	}
	if len(details.Synonyms) != 2 || details.Duration != 23 || details.Episodes != 24 || details.Season != "FALL" || details.SeasonYear != 2020 {
		t.Fatalf("release metadata mismatch: %+v", details)
	}
	if details.Schedule != "Saturdays at 01:25 (JST)" || details.Rating != "R - 17+" || !details.IsAdult == false || details.ScoringUsers != 1720000 || details.Popularity != 2650000 {
		t.Fatalf("schedule/rating/stats mismatch: %+v", details)
	}
	if details.Score != 8.62 || details.ScoreScale != 10 || len(details.Rankings) != 2 || details.Rankings[0].Rank != 85 || details.Rankings[1].Rank != 12 {
		t.Fatalf("score/rankings mismatch: %+v", details)
	}
	if !strings.Contains(details.Background, "Anime of the Year.\n\nSecond paragraph.") || !strings.Contains(details.Description, "cursed finger.\n\n[Written by MAL Rewrite]") {
		t.Fatalf("synopsis/background mismatch: desc=%q bg=%q", details.Description, details.Background)
	}
	if len(details.Genres) != 2 || len(details.Studios) != 1 || details.Studios[0] != "MAPPA" || len(details.Links) != 0 {
		t.Fatalf("genres/studios/links mismatch: genres=%v studios=%v links=%v", details.Genres, details.Studios, details.Links)
	}
	if len(details.StatusDistribution) != 5 || details.StatusDistribution[0].Status != "COMPLETED" || details.StatusDistribution[0].Amount != 2100000 || details.StatusDistribution[3].Status != "ON_HOLD" || details.StatusDistribution[3].Amount != 65000 {
		t.Fatalf("status distribution mismatch: %+v", details.StatusDistribution)
	}
	if len(details.Related) != 2 || details.Related[0].Relation != "SEQUEL" || details.Related[0].URL != "https://myanimelist.net/anime/51009" || details.Related[1].Poster != "" {
		t.Fatalf("related mismatch: %+v", details.Related)
	}
	if len(details.Recommendations) != 2 || details.Recommendations[0].Rating != 91 || details.Recommendations[1].Poster != "" {
		t.Fatalf("recommendations mismatch: %+v", details.Recommendations)
	}
	if details.URL != "https://myanimelist.net/anime/40748" || details.Attribution == nil ||
		!details.Attribution.Sections["overview"].Supported ||
		!details.Attribution.Sections["related"].Supported ||
		!details.Attribution.Sections["statistics"].Supported ||
		details.Attribution.Sections["episodes"].Supported ||
		details.Attribution.Sections["characters"].Supported ||
		details.Attribution.Sections["staff"].Supported {
		t.Fatalf("attribution mismatch: %+v", details.Attribution)
	}

	adult, err := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "5000", "mal-client-123", false)
	if err != nil {
		t.Fatalf("adult/minimal entry error = %v", err)
	}
	if !adult.IsAdult || adult.Rating != "Rx" || adult.Schedule != "" || adult.Poster != "" || adult.SeasonYear != 2024 || adult.Score != 0 || adult.ScoreScale != 0 || len(adult.StatusDistribution) != 1 || adult.StatusDistribution[0].Status != "PLAN_TO_WATCH" || adult.StatusDistribution[0].Amount != 42 {
		t.Fatalf("minimal/adult mismatch: %+v", adult)
	}
}

func TestMyAnimeListShowDetailsErrorsCancellationAndIdentity(t *testing.T) {
	var mode atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch mode.Load() {
		case 1:
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":99999,"title":"Wrong Show"}`))
		case 2:
			http.Error(w, "unauthorized", http.StatusUnauthorized)
		case 3:
			http.Error(w, "forbidden", http.StatusForbidden)
		case 4:
			w.Header().Set("Retry-After", "18")
			http.Error(w, "rate limited", http.StatusTooManyRequests)
		case 5:
			http.NotFound(w, r)
		case 6:
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":40748`))
		default:
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":40748,"title":"OK"}{"trailing":1}`))
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.malURL = server.URL
	secret := "super-secret-mal-client-id"

	for _, badID := range []string{"", "abc", "0", "-7"} {
		_, err := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", badID, secret, false)
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("badID %q expected ErrorBadResponse, got %#v", badID, err)
		}
	}

	_, missErr := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "   ", false)
	var pe *ProviderError
	if !errors.As(missErr, &pe) || pe.Code != ErrorMissingCredentials {
		t.Fatalf("expected ErrorMissingCredentials, got %#v", missErr)
	}

	for _, tc := range []struct {
		modeVal int32
		want    ErrorCode
	}{
		{1, ErrorBadResponse},
		{2, ErrorInvalidCredentials},
		{3, ErrorInvalidCredentials},
		{5, ErrorNoResults},
		{6, ErrorBadResponse},
		{7, ErrorBadResponse},
		{4, ErrorRateLimited},
	} {
		mode.Store(tc.modeVal)
		_, err := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", secret, true)
		if !errors.As(err, &pe) || pe.Code != tc.want {
			t.Fatalf("mode %d expected %q, got %#v", tc.modeVal, tc.want, err)
		}
		if strings.Contains(err.Error(), secret) {
			t.Fatalf("mode %d leaked secret Client ID in error: %s", tc.modeVal, err.Error())
		}
	}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := svc.LoadShowDetailsWithCredential(ctx, "MyAnimeList", "40748", secret, true); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestMyAnimeListShowDetailsStrictNoStoreAndCredentialEpochIsolation(t *testing.T) {
	t.Run("strict no-store executes sequential calls and coalesces only identical active-epoch calls", func(t *testing.T) {
		var malCalls atomic.Int32
		started := make(chan struct{}, 2)
		release := make(chan struct{})

		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			n := malCalls.Add(1)
			if r.URL.Path == "/anime/40748" {
				select {
				case started <- struct{}{}:
				default:
				}
				<-release
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = fmt.Fprintf(w, `{"id":40748,"title":"JJK v%d"}`, n)
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.malURL = server.URL
		_, _, flights := svc.ensureShowStateFor("myanimelist")
		joined := make(chan struct{}, 1)
		flights.onJoin = func(_ string, waiters int) {
			if waiters == 2 {
				joined <- struct{}{}
			}
		}
		defer func() { flights.onJoin = nil }()

		var wg sync.WaitGroup
		var r1, r2 ShowDetails
		var e1, e2 error
		wg.Add(2)
		go func() {
			defer wg.Done()
			r1, e1 = svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-a", false)
		}()
		select {
		case <-started:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for first MAL flight")
		}
		go func() {
			defer wg.Done()
			r2, e2 = svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-a", false)
		}()
		select {
		case <-joined:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for concurrent MAL singleflight join")
		}
		close(release)
		wg.Wait()

		if e1 != nil || e2 != nil || r1.Title != "JJK v1" || r2.Title != "JJK v1" || malCalls.Load() != 1 {
			t.Fatalf("concurrent calls expected 1 shared request: r1=%+v (%v) r2=%+v (%v) calls=%d", r1, e1, r2, e2, malCalls.Load())
		}

		// Subsequent sequential call MUST hit upstream again (strict no-store).
		r3, err := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-a", false)
		if err != nil || r3.Title != "JJK v2" || malCalls.Load() != 2 {
			t.Fatalf("strict no-store failed; expected 2nd HTTP call v2, got r3=%+v calls=%d err=%v", r3, malCalls.Load(), err)
		}

		if svc.showCache != nil {
			svc.showCache.mu.Lock()
			for k := range svc.showCache.entries {
				if strings.Contains(k, "myanimelist") {
					svc.showCache.mu.Unlock()
					t.Fatalf("unexpected myanimelist entry stored in showSessionCache: %q", k)
				}
			}
			svc.showCache.mu.Unlock()
		}
	})

	t.Run("credential rotation, clear, forceRefresh flight isolation, and provider rate-gate isolation", func(t *testing.T) {
		oldStarted := make(chan struct{}, 1)
		releaseOld := make(chan struct{})
		var malCalls atomic.Int32
		var mal429 atomic.Bool

		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/anime/40748":
				malCalls.Add(1)
				if mal429.Load() {
					http.Error(w, "too many", http.StatusTooManyRequests)
					return
				}
				key := r.Header.Get("X-MAL-CLIENT-ID")
				if key == "key-old" {
					select {
					case oldStarted <- struct{}{}:
					default:
					}
					<-releaseOld
					_, _ = w.Write([]byte(`{"id":40748,"title":"Stale Old Key"}`))
					return
				}
				_, _ = fmt.Fprintf(w, `{"id":40748,"title":"Fresh %s"}`, key)
			case "/shows/40748":
				_, _ = w.Write([]byte(`{"id":40748,"name":"TVmaze 40748","_embedded":{"seasons":[]}}`))
			default:
				_, _ = w.Write([]byte(`{"data":{"Media":{"id":40748,"title":{"english":"AniList 40748"}}}}`))
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.malURL = server.URL
		svc.tvmazeURL = server.URL
		svc.aniListURL = server.URL

		_, _, flights := svc.ensureShowStateFor("myanimelist")
		flights.onJoin = func(flightKey string, waiters int) {
			if waiters > 1 {
				t.Errorf("unexpected singleflight join across credential rotation / forceRefresh on %s", flightKey)
			}
		}
		defer func() { flights.onJoin = nil }()

		oldDone := make(chan ShowDetails, 1)
		go func() {
			res, err := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-old", false)
			if err != nil {
				t.Errorf("old flight failed: %v", err)
			}
			oldDone <- res
		}()
		select {
		case <-oldStarted:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for key-old MAL flight")
		}

		// Rotate credential while key-old is in flight -> separate flight!
		freshNew, err := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-new", false)
		if err != nil || freshNew.Title != "Fresh key-new" || malCalls.Load() != 2 {
			t.Fatalf("expected isolated fresh key-new call; got=%+v calls=%d err=%v", freshNew, malCalls.Load(), err)
		}
		close(releaseOld)
		<-oldDone

		// Clearing credential immediately blocks with ErrorMissingCredentials.
		_, clearErr := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "", false)
		var pe *ProviderError
		if !errors.As(clearErr, &pe) || pe.Code != ErrorMissingCredentials {
			t.Fatalf("expected ErrorMissingCredentials after clear, got %#v", clearErr)
		}

		// forceRefresh while older request is pending must NOT join stale flight.
		oldStarted2 := make(chan struct{}, 1)
		releaseOld2 := make(chan struct{})
		var s2Calls atomic.Int32
		svc2 := NewService(server.Client())
		s2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if s2Calls.Add(1) == 1 {
				oldStarted2 <- struct{}{}
				<-releaseOld2
				_, _ = w.Write([]byte(`{"id":40748,"title":"Slow Old Flight"}`))
				return
			}
			_, _ = w.Write([]byte(`{"id":40748,"title":"Forced Refresh Flight"}`))
		}))
		defer s2.Close()
		svc2.malURL = s2.URL
		_, _, f2 := svc2.ensureShowStateFor("myanimelist")
		f2.onJoin = func(flightKey string, waiters int) {
			if waiters > 1 {
				t.Errorf("forceRefresh joined stale pending flight: %s", flightKey)
			}
		}
		defer func() { f2.onJoin = nil }()

		slowDone := make(chan ShowDetails, 1)
		go func() {
			res, err := svc2.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-x", false)
			if err != nil {
				t.Errorf("slow call failed: %v", err)
			}
			slowDone <- res
		}()
		select {
		case <-oldStarted2:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for slow call")
		}
		forcedRes, err := svc2.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-x", true)
		if err != nil || forcedRes.Title != "Forced Refresh Flight" {
			t.Fatalf("forceRefresh failed: %+v (%v)", forcedRes, err)
		}
		close(releaseOld2)
		<-slowDone

		// MAL 429 activates MAL's 30s gate without affecting AniList or TVmaze.
		mal429.Store(true)
		_, err429 := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-new", true)
		if !errors.As(err429, &pe) || pe.Code != ErrorRateLimited {
			t.Fatalf("expected ErrorRateLimited, got %#v", err429)
		}
		callsAt429 := malCalls.Load()
		_, gateErr := svc.LoadShowDetailsWithCredential(context.Background(), "MyAnimeList", "40748", "key-new", false)
		if !errors.As(gateErr, &pe) || pe.Code != ErrorRateLimited || malCalls.Load() != callsAt429 {
			t.Fatalf("expected local MAL gate block; calls=%d/%d err=%#v", malCalls.Load(), callsAt429, gateErr)
		}
		if tv, err := svc.LoadShowDetails(context.Background(), "TVmaze", "40748", false); err != nil || tv.Title != "TVmaze 40748" {
			t.Fatalf("TVmaze impacted by MAL gate: %+v (%v)", tv, err)
		}
		if al, err := svc.LoadShowDetails(context.Background(), "AniList", "40748", false); err != nil || al.Title != "AniList 40748" {
			t.Fatalf("AniList impacted by MAL gate: %+v (%v)", al, err)
		}
	})

	foundMAL := false
	for _, desc := range Descriptors() {
		if desc.Name == "MyAnimeList" {
			foundMAL = true
			if !desc.Capabilities.ShowDetails || desc.Capabilities.ShowPeople || desc.Capabilities.ShowEpisodes {
				t.Fatalf("unexpected MyAnimeList descriptor capabilities: %+v", desc.Capabilities)
			}
		}
	}
	if !foundMAL {
		t.Fatal("MyAnimeList descriptor missing")
	}
}

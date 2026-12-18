package metadata

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

func TestTMDBCapabilitiesAndMissingCredential(t *testing.T) {
	provider := NewTMDB(nil)
	capabilities := provider.Capabilities()
	if !capabilities.Search || !capabilities.EpisodeTitles || !capabilities.RequiresCredential || !capabilities.ShowDetails || !capabilities.ShowPeople || !capabilities.ShowEpisodes {
		t.Fatalf("unexpected capabilities: %+v", capabilities)
	}
	_, err := provider.Search(context.Background(), "test", Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorMissingCredentials {
		t.Fatalf("unexpected error: %#v", err)
	}
}

func TestTMDBWorkflow(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer token" {
			t.Fatalf("missing bearer token")
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/search/multi":
			_, _ = w.Write([]byte(`{"results":[{"id":95479,"media_type":"tv","name":"Jujutsu Kaisen","original_language":"ja","overview":"Story","poster_path":"/poster.jpg","first_air_date":"2020-10-03"},{"id":810693,"media_type":"movie","title":"Jujutsu Kaisen 0","original_language":"ja","release_date":"2021-12-24"}]}`))
		case "/tv/95479":
			_, _ = w.Write([]byte(`{"seasons":[{"season_number":0,"episode_count":2,"name":"Specials"},{"season_number":1,"episode_count":24,"name":"Season 1","air_date":"2020-10-03","poster_path":"/s1.jpg"}]}`))
		case "/tv/95479/season/1":
			_, _ = w.Write([]byte(`{"episodes":[{"episode_number":2,"name":"For Myself"},{"episode_number":1,"name":"Ryomen Sukuna"}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	provider := newTMDBWithBaseURL(NewClient(server.Client()), server.URL)
	credentials := Credentials{AccessToken: "token"}
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", credentials)
	if err != nil || len(hits) != 2 || hits[1].MediaType != "Movie" || hits[0].ID != "95479" || hits[0].Year != "2020" {
		t.Fatalf("search = %+v, %v", hits, err)
	}
	details, err := provider.LoadSeasonDetails(context.Background(), "95479", credentials)
	if err != nil || len(details) != 1 || details[0].Season != 1 || details[0].Episodes != 24 {
		t.Fatalf("details = %+v, %v", details, err)
	}
	episodes, err := provider.LoadEpisodes(context.Background(), "95479", 1, credentials)
	if err != nil || len(episodes) != 2 || episodes[0].Number != 1 || episodes[1].Title != "For Myself" {
		t.Fatalf("episodes = %+v, %v", episodes, err)
	}
}

func TestTMDBInvalidCredentialAndRateLimit(t *testing.T) {
	for _, test := range []struct {
		status int
		code   ErrorCode
	}{{http.StatusUnauthorized, ErrorInvalidCredentials}, {http.StatusTooManyRequests, ErrorRateLimited}} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { http.Error(w, "error", test.status) }))
		provider := newTMDBWithBaseURL(NewClient(server.Client()), server.URL)
		err := provider.Validate(context.Background(), Credentials{APIKey: "bad"})
		server.Close()
		providerError, ok := err.(*ProviderError)
		if !ok || providerError.Code != test.code {
			t.Fatalf("status %d: %#v", test.status, err)
		}
	}
}
func TestTMDBNativeShowDetailsEpisodesAggregateCreditsAndSecrets(t *testing.T) {
	t.Run("v3 api_key transport error redacts secret across existing and ShowDetails paths", func(t *testing.T) {
		secretKey := "tmdb-super-secret-v3-key-999"
		closedServer := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
		closedURL := closedServer.URL
		closedServer.Close()

		provider := newTMDBWithBaseURL(NewClient(nil), closedURL)
		_, searchErr := provider.Search(context.Background(), "Breaking Bad", Credentials{APIKey: secretKey})
		if searchErr == nil || strings.Contains(searchErr.Error(), secretKey) || !strings.Contains(searchErr.Error(), "REDACTED") {
			t.Fatalf("expected sanitized Search error without secret key, got %v", searchErr)
		}

		svc := NewService(nil)
		svc.tmdbURL = closedURL
		_, detErr := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "1396", secretKey, false)
		if detErr == nil || strings.Contains(detErr.Error(), secretKey) || !strings.Contains(detErr.Error(), "REDACTED") {
			t.Fatalf("expected sanitized LoadShowDetails error without secret key, got %v", detErr)
		}
	})

	t.Run("401 and 403 map to ErrorInvalidCredentials on ShowDetails", func(t *testing.T) {
		for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden} {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				http.Error(w, "invalid api key", status)
			}))
			svc := NewService(server.Client())
			svc.tmdbURL = server.URL
			_, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "1396", "bad-key", false)
			server.Close()
			var pe *ProviderError
			if !errors.As(err, &pe) || pe.Code != ErrorInvalidCredentials {
				t.Fatalf("HTTP %d expected ErrorInvalidCredentials, got %#v", status, err)
			}
		}
	})

	t.Run("maps overview, append_to_response, HTTPS artwork sizes, runtime fallback, provisional counts, and lazy episodes", func(t *testing.T) {
		var detailsCalls, epCalls, creditsCalls int
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer eyJ.valid.token" {
				t.Fatalf("expected v4 Bearer token, got %q", r.Header.Get("Authorization"))
			}
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/tv/95479":
				detailsCalls++
				if r.URL.Query().Get("append_to_response") != "external_ids,videos" {
					t.Fatalf("unexpected append_to_response: %q", r.URL.RawQuery)
				}
				_, _ = w.Write([]byte(`{
					"id": 95479,
					"name": "Jujutsu Kaisen",
					"original_name": "呪術廻戦",
					"overview": "Curse energy action.",
					"type": "Scripted",
					"status": "Returning Series",
					"in_production": true,
					"first_air_date": "2020-10-03",
					"last_air_date": "2026-03-26",
					"episode_run_time": [],
					"last_episode_to_air": {"runtime": 24},
					"next_episode_to_air": {"season_number": 3},
					"origin_country": ["JP"],
					"vote_average": 8.567,
					"poster_path": "/poster.jpg",
					"backdrop_path": "/backdrop.jpg",
					"homepage": "http://insecure.example.com/jjk",
					"genres": [{"name": "Animation"}, {"name": "Action & Adventure"}],
					"networks": [{"name": "MBS"}, {"name": "TBS"}],
					"production_companies": [{"name": "MAPPA"}],
					"created_by": [{"name": "Sunghoo Park"}],
					"seasons": [
						{"id": 100, "season_number": 0, "name": "Specials", "episode_count": 4, "air_date": "2020-09-01"},
						{"id": 101, "season_number": 1, "name": "Season 1", "episode_count": 24, "air_date": "2020-10-03", "poster_path": "/s1.jpg", "overview": "First season"},
						{"id": 102, "season_number": 2, "name": "Season 2", "episode_count": 23, "air_date": "2023-07-06"},
						{"id": 103, "season_number": 3, "name": "Season 3", "episode_count": 12, "air_date": "2026-01-09"}
					],
					"external_ids": {
						"imdb_id": "tt12343534",
						"tvdb_id": 377543,
						"wikidata_id": "Q96656455",
						"twitter_id": "animejujutsu"
					},
					"videos": {
						"results": [
							{"site": "YouTube", "key": "pkKu9hLT-t8", "type": "Trailer", "official": true},
							{"site": "Vimeo", "key": "999999", "type": "Trailer", "official": true}
						]
					}
				}`))
			case "/tv/95479/season/2":
				epCalls++
				_, _ = w.Write([]byte(`{
					"episodes": [
						{"id": 5002, "season_number": 2, "episode_number": 2, "episode_type": "standard", "name": "Hidden Inventory, Part 2", "overview": "Part 2", "air_date": "2023-07-13", "runtime": 24, "still_path": "/ep2.jpg", "vote_average": 8.74},
						{"id": 5001, "season_number": 2, "episode_number": 1, "episode_type": "standard", "name": "Hidden Inventory", "overview": "Part 1", "air_date": "2023-07-06", "runtime": 24, "still_path": "http://insecure.example.com/ep1.jpg", "vote_average": 8.64}
					]
				}`))
			case "/tv/95479/aggregate_credits":
				creditsCalls++
				_, _ = w.Write([]byte(`{
					"cast": [
						{"id": 11, "name": "Yuichi Nakamura", "original_name": "中村悠一", "profile_path": "/nakamura.jpg", "order": 1, "total_episode_count": 35, "roles": [{"character": "Satoru Gojo", "episode_count": 35}]}
					],
					"crew": [
						{"id": 21, "name": "Gege Akutami", "department": "Writing", "jobs": [{"job": "Original Manga", "episode_count": 47}]}
					]
				}`))
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tmdbURL = server.URL
		tok := "eyJ.valid.token"

		det, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "95479", tok, false)
		if err != nil {
			t.Fatal(err)
		}
		if detailsCalls != 1 || epCalls != 0 || creditsCalls != 0 {
			t.Fatalf("expected 1 eager call only; calls=%d/%d/%d", detailsCalls, epCalls, creditsCalls)
		}
		if det.Title != "Jujutsu Kaisen" || det.NativeTitle != "呪術廻戦" || det.Score != 8.6 || det.ScoreScale != 10 || det.Duration != 24 || det.CountryOfOrigin != "JP" {
			t.Fatalf("unexpected details header/meta: %+v", det)
		}
		if det.Poster != "https://image.tmdb.org/t/p/w342/poster.jpg" || det.Banner != "https://image.tmdb.org/t/p/w1280/backdrop.jpg" {
			t.Fatalf("unexpected artwork sizes: poster=%q banner=%q", det.Poster, det.Banner)
		}
		if det.TrailerURL != "https://www.youtube.com/watch?v=pkKu9hLT-t8" || det.EndDate != "" || det.Episodes != 0 {
			t.Fatalf("unexpected trailer/endDate/episodes on ongoing series: %+v", det)
		}
		if len(det.Seasons) != 3 || det.Seasons[0].Season != 1 || det.Seasons[0].EpisodeCountProvisional || !det.Seasons[2].EpisodeCountProvisional {
			t.Fatalf("unexpected seasons/provisional flags: %+v", det.Seasons)
		}
		if det.ExternalIDs["imdb"] != "tt12343534" || det.ExternalIDs["thetvdb"] != "377543" || det.ExternalIDs["wikidata"] != "Q96656455" {
			t.Fatalf("unexpected externalIDs: %+v", det.ExternalIDs)
		}
		if det.Attribution == nil || det.Attribution.LicenseNote != "This product uses the TMDB API but is not endorsed or certified by TMDB." {
			t.Fatalf("missing required TMDB LicenseNote: %+v", det.Attribution)
		}
		for _, lk := range det.Links {
			if strings.HasPrefix(lk.URL, "http://") {
				t.Fatalf("insecure link leaked: %+v", lk)
			}
		}

		eps, err := svc.LoadShowEpisodesWithCredential(context.Background(), "TheMovieDB", "95479", "", 2, tok, false)
		if err != nil || len(eps.Episodes) != 2 || eps.Episodes[0].Number != 1 || eps.Episodes[0].Thumbnail != "" || eps.Episodes[1].Thumbnail != "https://image.tmdb.org/t/p/w300/ep2.jpg" || eps.Episodes[1].Score != 8.7 || eps.Episodes[0].AiringAt != 0 {
			t.Fatalf("unexpected lazy episodes: %+v (%v)", eps, err)
		}
		if eps.Episodes[0].URL != "https://www.themoviedb.org/tv/95479/season/2/episode/1" {
			t.Fatalf("unexpected canonical episode URL: %q", eps.Episodes[0].URL)
		}

		cast, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "95479", "characters", 1, tok, false)
		if err != nil || len(cast.People) != 1 || cast.People[0].Name != "Satoru Gojo" || cast.People[0].VoiceActors[0].PerformerLabel != "Voice Cast" || cast.People[0].VoiceActors[0].Image != "https://image.tmdb.org/t/p/w185/nakamura.jpg" {
			t.Fatalf("unexpected TMDB animation cast: %+v (%v)", cast, err)
		}
		crew, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "95479", "staff", 1, tok, false)
		if err != nil || len(crew.People) != 1 || crew.People[0].Role != "Original Manga" {
			t.Fatalf("unexpected TMDB crew: %+v (%v)", crew, err)
		}
	})
}

func TestTMDBAggregateCreditsOrderingAndTieStability(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path != "/tv/95479/aggregate_credits" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{
            "cast": [
                {"id": 101, "name": "Guest Alpha", "order": 0, "total_episode_count": 1, "roles": [{"character": "Student Council President"}]},
                {"id": 102, "name": "Undated Zero B", "order": 2, "total_episode_count": 0, "roles": [{"character": "Zero Role B"}]},
                {"id": 103, "name": "Co-Lead Megumi", "order": 1, "total_episode_count": 47, "roles": [{"character": "Megumi Fushiguro"}]},
                {"id": 104, "name": "Lead Yuji", "order": 2, "total_episode_count": 59, "roles": [{"character": "Yuji Itadori"}]},
                {"id": 105, "name": "Co-Lead Tie A", "order": 1, "total_episode_count": 47, "roles": [{"character": "Nobara Kugisaki"}]},
                {"id": 106, "name": "Undated Negative", "order": 1, "total_episode_count": -3, "roles": [{"character": "Negative Count"}]},
                {"id": 107, "name": "Lead Gojo", "order": 3, "total_episode_count": 47, "roles": [{"character": "Satoru Gojo"}]},
                {"id": 108, "name": "Guest Beta", "order": 0, "total_episode_count": 1, "roles": [{"character": "Nurse"}]}
            ],
            "crew": [
                {"id": 201, "name": "Prop Assistant", "department": "Art", "total_episode_count": 1, "jobs": [{"job": "Prop Designer"}]},
                {"id": 202, "name": "Equal Tie A", "department": "Sound", "total_episode_count": 12, "jobs": [{"job": "Sound Mixer"}]},
                {"id": 203, "name": "Zero Crew A", "department": "Art", "total_episode_count": 0, "jobs": [{"job": "Artist A"}]},
                {"id": 204, "name": "Series Director", "department": "Directing", "total_episode_count": 47, "jobs": [{"job": "Series Director"}]},
                {"id": 205, "name": "Equal Tie B", "department": "Sound", "total_episode_count": 12, "jobs": [{"job": "Music"}]},
                {"id": 206, "name": "Original Creator", "department": "Writing", "total_episode_count": 59, "jobs": [{"job": "Original Manga"}]},
                {"id": 207, "name": "Negative Crew", "department": "Art", "total_episode_count": -1, "jobs": [{"job": "Artist Neg"}]},
                {"id": 208, "name": "Equal Tie C", "department": "Sound", "total_episode_count": 12, "jobs": [{"job": "Sound Editor"}]}
            ]
        }`))
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tmdbURL = server.URL
	tok := "eyJ.valid.token"

	cast, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "95479", "characters", 1, tok, false)
	if err != nil {
		t.Fatal(err)
	}
	wantCast := []string{
		"Yuji Itadori",
		"Megumi Fushiguro",
		"Nobara Kugisaki",
		"Satoru Gojo",
		"Student Council President",
		"Nurse",
		"Negative Count",
		"Zero Role B",
	}
	if len(cast.People) != len(wantCast) {
		t.Fatalf("expected %d cast entries, got %d: %+v", len(wantCast), len(cast.People), cast.People)
	}
	for idx, want := range wantCast {
		if cast.People[idx].Name != want {
			t.Fatalf("cast[%d] = %q, want %q (full order: %+v)", idx, cast.People[idx].Name, want, cast.People)
		}
	}

	crew, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "95479", "staff", 1, tok, false)
	if err != nil {
		t.Fatal(err)
	}
	wantCrew := []string{
		"Original Creator",
		"Series Director",
		"Equal Tie A",
		"Equal Tie B",
		"Equal Tie C",
		"Prop Assistant",
		"Zero Crew A",
		"Negative Crew",
	}
	if len(crew.People) != len(wantCrew) {
		t.Fatalf("expected %d crew entries, got %d: %+v", len(wantCrew), len(crew.People), crew.People)
	}
	for idx, want := range wantCrew {
		if crew.People[idx].Name != want {
			t.Fatalf("crew[%d] = %q, want %q (full order: %+v)", idx, crew.People[idx].Name, want, crew.People)
		}
	}
}

type testOpaqueURLWrapper struct {
	msg   string
	inner error
}

func (e *testOpaqueURLWrapper) Error() string { return e.msg }
func (e *testOpaqueURLWrapper) Unwrap() error { return e.inner }

func TestSanitizeMetadataRequestErrorFullChainSafety(t *testing.T) {
	secret1 := "tmdb-secret-alpha-12345"
	secret2 := "tmdb-secret-beta-67890"
	bearerSecret := "eyJ.secret.jwt.token"

	rawURLErr1 := &url.Error{
		Op:  "Get",
		URL: "https://api.themoviedb.org/3/tv/95479?api_key=" + secret1 + "&language=en-US",
		Err: fmt.Errorf("read failed for %s: %w", "https://api.themoviedb.org/3/tv/95479?api_key="+secret1, context.DeadlineExceeded),
	}
	rawURLErr2 := &url.Error{
		Op:  "Get",
		URL: "https://api.themoviedb.org/3/tv/1396?token=" + secret2,
		Err: errors.New("Authorization: Bearer " + bearerSecret),
	}

	assertNoSecret := func(label string, err error) {
		t.Helper()
		if err == nil {
			t.Fatalf("%s: expected non-nil error", label)
		}
		for _, tok := range []string{secret1, secret2, bearerSecret} {
			if strings.Contains(err.Error(), tok) {
				t.Fatalf("%s: Error() leaked secret %q: %s", label, tok, err.Error())
			}
			if strings.Contains(fmt.Sprintf("%+v", err), tok) {
				t.Fatalf("%s: %%+v leaked secret %q", label, tok)
			}
			for cur := err; cur != nil; cur = errors.Unwrap(cur) {
				if strings.Contains(cur.Error(), tok) {
					t.Fatalf("%s: errors.Unwrap chain leaked secret %q: %s", label, tok, cur.Error())
				}
			}
			if multi, ok := err.(interface{ Unwrap() []error }); ok {
				for _, child := range multi.Unwrap() {
					if strings.Contains(child.Error(), tok) {
						t.Fatalf("%s: multi-unwrap child leaked secret %q: %s", label, tok, child.Error())
					}
				}
			}
		}
	}

	// 1. Wrapped fmt.Errorf chain preserves errors.As(*url.Error) and errors.Is(DeadlineExceeded) without leaking.
	wrapped := fmt.Errorf("outer failure on %s: %w", "https://api.themoviedb.org/3/tv/1?api_key="+secret1, rawURLErr1)
	sanWrapped := sanitizeMetadataRequestError(wrapped)
	assertNoSecret("wrapped fmt.Errorf", sanWrapped)
	if !errors.Is(sanWrapped, context.DeadlineExceeded) {
		t.Fatal("expected context.DeadlineExceeded preserved through sanitized chain")
	}
	var ue *url.Error
	if !errors.As(sanWrapped, &ue) || strings.Contains(ue.URL, secret1) || !strings.Contains(ue.URL, "REDACTED") {
		t.Fatalf("expected sanitized *url.Error via errors.As, got %#v", ue)
	}

	// 2. Opaque wrapper whose Error() hides secretInner must STILL redact secretInner on Unwrap/As.
	opaque := &testOpaqueURLWrapper{msg: "opaque transport failure", inner: rawURLErr1}
	sanOpaque := sanitizeMetadataRequestError(opaque)
	assertNoSecret("opaque wrapper", sanOpaque)
	if !errors.Is(sanOpaque, context.DeadlineExceeded) {
		t.Fatal("expected DeadlineExceeded preserved on opaque wrapper")
	}
	var ueOpaque *url.Error
	if !errors.As(sanOpaque, &ueOpaque) || strings.Contains(ueOpaque.URL, secret1) {
		t.Fatalf("expected sanitized *url.Error on opaque unwrap, got %#v", ueOpaque)
	}

	// 3. Multi-error (errors.Join) sanitizes every branch and preserves errors.Is.
	joined := errors.Join(rawURLErr1, rawURLErr2)
	sanJoined := sanitizeMetadataRequestError(joined)
	assertNoSecret("errors.Join", sanJoined)
	if !errors.Is(sanJoined, context.DeadlineExceeded) {
		t.Fatal("expected DeadlineExceeded preserved on multi-unwrap")
	}

	// 4. ProviderError preserves Code/Provider/Operation/Status while sanitizing Err.
	pe := &ProviderError{Code: ErrorUnavailable, Provider: "TheMovieDB", Operation: "show details", Status: 502, Err: wrapped}
	sanPE := sanitizeMetadataRequestError(pe)
	assertNoSecret("ProviderError", sanPE)
	var gotPE *ProviderError
	if !errors.As(sanPE, &gotPE) || gotPE.Code != ErrorUnavailable || gotPE.Status != 502 || !errors.Is(sanPE, context.DeadlineExceeded) {
		t.Fatalf("expected preserved ProviderError metadata and DeadlineExceeded, got %#v", gotPE)
	}
}

type testRoundTripFunc func(*http.Request) (*http.Response, error)

func (fn testRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return fn(r)
}

type testErrBody struct {
	data     []byte
	offset   int
	readErr  error
	closeCnt *atomic.Int32
}

func (b *testErrBody) Read(p []byte) (int, error) {
	if b.offset < len(b.data) {
		n := copy(p, b.data[b.offset:])
		b.offset += n
		return n, nil
	}
	if b.readErr != nil {
		return 0, b.readErr
	}
	return 0, io.EOF
}

func (b *testErrBody) Close() error {
	if b.closeCnt != nil {
		b.closeCnt.Add(1)
	}
	return nil
}

func TestTMDBBoundedTransientGETRetries(t *testing.T) {
	t.Run("recovers after two wsarecv drops with exact 250ms and 750ms backoff and fresh connections", func(t *testing.T) {
		var attempts atomic.Int32
		var closes []bool
		var recordedDelays []time.Duration

		client := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				n := attempts.Add(1)
				closes = append(closes, r.Close)
				if n <= 2 {
					return nil, &url.Error{
						Op:  "Get",
						URL: r.URL.String(),
						Err: fmt.Errorf("read tcp 127.0.0.1:50000->13.224.245.44:443: wsarecv: An existing connection was forcibly closed by the remote host"),
					}
				}
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"results":[{"id":95479,"media_type":"tv","name":"JUJUTSU KAISEN","first_air_date":"2020-10-03"}]}`)),
				}, nil
			}),
		})
		client.retryWait = func(_ context.Context, d time.Duration) error {
			recordedDelays = append(recordedDelays, d)
			return nil
		}

		p := NewTMDB(client)
		hits, err := p.Search(context.Background(), "Jujutsu Kaisen", Credentials{APIKey: "secret-v3"})
		if err != nil || len(hits) != 1 || hits[0].ID != "95479" {
			t.Fatalf("expected recovery after 2 drops, got hits=%+v err=%v", hits, err)
		}
		if attempts.Load() != 3 {
			t.Fatalf("expected 3 attempts, got %d", attempts.Load())
		}
		if len(closes) != 3 || closes[0] || !closes[1] || !closes[2] {
			t.Fatalf("expected request.Close=false on attempt 1 and true on retries, got %v", closes)
		}
		if len(recordedDelays) != 2 || recordedDelays[0] != 250*time.Millisecond || recordedDelays[1] != 750*time.Millisecond {
			t.Fatalf("expected exact [250ms, 750ms] backoff, got %v", recordedDelays)
		}
	})

	t.Run("retries mid-body socket reset and closes failed response bodies before next attempt", func(t *testing.T) {
		var attempts atomic.Int32
		var bodyCloses atomic.Int32

		client := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				n := attempts.Add(1)
				if n == 1 {
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body: &testErrBody{
							data:     []byte(`{"seasons":[`),
							readErr:  syscall.ECONNRESET,
							closeCnt: &bodyCloses,
						},
					}, nil
				}
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"seasons":[{"season_number":1,"episode_count":24,"name":"Season 1"}]}`)),
				}, nil
			}),
		})
		client.retryWait = func(context.Context, time.Duration) error { return nil }

		p := NewTMDB(client)
		seasons, err := p.LoadSeasonDetails(context.Background(), "95479", Credentials{AccessToken: "tok"})
		if err != nil || len(seasons) != 1 || seasons[0].Episodes != 24 {
			t.Fatalf("expected season details recovery, got seasons=%+v err=%v", seasons, err)
		}
		if attempts.Load() != 2 || bodyCloses.Load() != 1 {
			t.Fatalf("expected 2 attempts and failed body closed once; attempts=%d closes=%d", attempts.Load(), bodyCloses.Load())
		}
	})

	t.Run("fails after 3 attempts and redacts v3 api_key", func(t *testing.T) {
		secretKey := "tmdb-secret-v3-retry-fail"
		var attempts atomic.Int32

		client := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				attempts.Add(1)
				return nil, &url.Error{Op: "Get", URL: r.URL.String(), Err: io.EOF}
			}),
		})
		client.retryWait = func(context.Context, time.Duration) error { return nil }

		p := NewTMDB(client)
		err := p.Validate(context.Background(), Credentials{APIKey: secretKey})
		if err == nil || attempts.Load() != 3 {
			t.Fatalf("expected failure after 3 attempts, attempts=%d err=%v", attempts.Load(), err)
		}
		if strings.Contains(err.Error(), secretKey) || !strings.Contains(err.Error(), "REDACTED") {
			t.Fatalf("expected redacted v3 api_key in final retry error, got %v", err)
		}
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorUnavailable {
			t.Fatalf("expected ErrorUnavailable, got %#v", err)
		}
	})

	t.Run("never retries HTTP errors, malformed JSON, oversized body, or caller cancellation", func(t *testing.T) {
		for _, tc := range []struct {
			name   string
			status int
			body   string
			limit  int64
		}{
			{name: "401 unauthorized", status: http.StatusUnauthorized, body: `{"status_message":"invalid"}`},
			{name: "403 forbidden", status: http.StatusForbidden, body: `{"status_message":"forbidden"}`},
			{name: "404 not found", status: http.StatusNotFound, body: `{"status_message":"not found"}`},
			{name: "429 rate limited", status: http.StatusTooManyRequests, body: `{"status_message":"slow down"}`},
			{name: "502 bad gateway", status: http.StatusBadGateway, body: `bad gateway`},
			{name: "malformed JSON", status: http.StatusOK, body: `{"episodes":[`},
			{name: "oversized JSON", status: http.StatusOK, body: `{"episodes":"` + strings.Repeat("x", 64) + `"}`, limit: 16},
		} {
			var attempts atomic.Int32
			client := NewClient(&http.Client{
				Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
					attempts.Add(1)
					return &http.Response{
						StatusCode: tc.status,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body:       io.NopCloser(strings.NewReader(tc.body)),
					}, nil
				}),
			})
			if tc.limit > 0 {
				client.maxResponseBytes = tc.limit
			}
			client.retryWait = func(context.Context, time.Duration) error {
				t.Fatalf("%s unexpectedly entered backoff sleep", tc.name)
				return nil
			}
			p := NewTMDB(client)
			_, err := p.LoadEpisodes(context.Background(), "95479", 1, Credentials{AccessToken: "tok"})
			if err == nil || attempts.Load() != 1 {
				t.Fatalf("%s: expected 1 attempt failure, got attempts=%d err=%v", tc.name, attempts.Load(), err)
			}
		}

		// Caller cancellation aborts real backoff immediately without reaching attempt 2.
		ctx, cancel := context.WithCancel(context.Background())
		var cancelAttempts atomic.Int32
		client := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				cancelAttempts.Add(1)
				go func() {
					time.Sleep(15 * time.Millisecond)
					cancel()
				}()
				return nil, &url.Error{Op: "Get", URL: r.URL.String(), Err: syscall.ECONNRESET}
			}),
		})
		start := time.Now()
		_, err := NewTMDB(client).Search(ctx, "Test", Credentials{AccessToken: "tok"})
		elapsed := time.Since(start)
		if !errors.Is(err, context.Canceled) || cancelAttempts.Load() != 1 || elapsed >= 200*time.Millisecond {
			t.Fatalf("expected fast abort on cancel; attempts=%d elapsed=%v err=%v", cancelAttempts.Load(), elapsed, err)
		}
	})

	t.Run("non-TMDB providers using Client.DoJSONBody remain strictly single-attempt", func(t *testing.T) {
		var attempts atomic.Int32
		client := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				attempts.Add(1)
				return nil, &url.Error{Op: "Get", URL: r.URL.String(), Err: syscall.ECONNRESET}
			}),
		})
		var out map[string]any
		err := client.DoJSON(context.Background(), http.MethodGet, "https://api.tvmaze.com/shows/1", "TVmaze test", nil, &out)
		if err == nil || attempts.Load() != 1 {
			t.Fatalf("expected non-TMDB DoJSON to execute 1 attempt only; attempts=%d err=%v", attempts.Load(), err)
		}
	})
}

func TestTMDBClientTrailingJSONValidation(t *testing.T) {
	t.Run("accepts valid JSON with trailing whitespace", func(t *testing.T) {
		var attempts atomic.Int32
		client := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				attempts.Add(1)
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader("{\"results\":[{\"id\":95479,\"media_type\":\"tv\",\"name\":\"JUJUTSU KAISEN\",\"first_air_date\":\"2020-10-03\"}]}  \n\t  ")),
				}, nil
			}),
		})
		hits, err := NewTMDB(client).Search(context.Background(), "Jujutsu Kaisen", Credentials{AccessToken: "tok"})
		if err != nil || len(hits) != 1 || attempts.Load() != 1 {
			t.Fatalf("expected trailing whitespace accepted in 1 attempt; hits=%+v attempts=%d err=%v", hits, attempts.Load(), err)
		}
	})

	t.Run("rejects consecutive JSON values and malformed trailing content as ErrorBadResponse without retrying", func(t *testing.T) {
		for _, tc := range []struct {
			name string
			body string
		}{
			{name: "consecutive JSON objects", body: `{"results":[{"id":95479,"media_type":"tv","name":"JJK"}]}{"extra":true}`},
			{name: "consecutive primitive", body: `{"results":[{"id":95479,"media_type":"tv","name":"JJK"}]} 123`},
			{name: "malformed trailing garbage", body: `{"results":[{"id":95479,"media_type":"tv","name":"JJK"}]}garbage`},
		} {
			var tmdbAttempts atomic.Int32
			tmdbClient := NewClient(&http.Client{
				Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
					tmdbAttempts.Add(1)
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body:       io.NopCloser(strings.NewReader(tc.body)),
					}, nil
				}),
			})
			tmdbClient.retryWait = func(context.Context, time.Duration) error {
				t.Fatalf("%s: malformed trailing JSON must never enter backoff", tc.name)
				return nil
			}
			_, err := NewTMDB(tmdbClient).Search(context.Background(), "JJK", Credentials{APIKey: "secret-trailing-v3"})
			var pe *ProviderError
			if !errors.As(err, &pe) || pe.Code != ErrorBadResponse || tmdbAttempts.Load() != 1 {
				t.Fatalf("%s (TMDB): expected ErrorBadResponse in 1 attempt, got attempts=%d err=%#v", tc.name, tmdbAttempts.Load(), err)
			}
			if strings.Contains(err.Error(), "secret-trailing-v3") {
				t.Fatalf("%s: leaked v3 key in ErrorBadResponse: %v", tc.name, err)
			}

			// Non-TMDB DoJSONBody behavior also enforces clean single-value JSON decoding.
			var otherAttempts atomic.Int32
			otherClient := NewClient(&http.Client{
				Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
					otherAttempts.Add(1)
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body:       io.NopCloser(strings.NewReader(tc.body)),
					}, nil
				}),
			})
			var out map[string]any
			otherErr := otherClient.DoJSON(context.Background(), http.MethodGet, "https://api.tvmaze.com/shows/1", "TVmaze trailing test", nil, &out)
			if !errors.As(otherErr, &pe) || pe.Code != ErrorBadResponse || otherAttempts.Load() != 1 {
				t.Fatalf("%s (non-TMDB): expected ErrorBadResponse in 1 attempt, got attempts=%d err=%#v", tc.name, otherAttempts.Load(), otherErr)
			}
		}
	})

	t.Run("preserves 8 MiB response limit and existing non-TMDB single-object responses", func(t *testing.T) {
		c := NewClient(nil)
		if c.maxResponseBytes != 8<<20 {
			t.Fatalf("expected 8 MiB maxResponseBytes, got %d", c.maxResponseBytes)
		}
		var out map[string]any
		c.httpClient = &http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"ok":true}` + "\n")),
				}, nil
			}),
		}
		if err := c.DoJSON(context.Background(), http.MethodGet, "https://api.tvmaze.com/shows/1", "TVmaze ok", nil, &out); err != nil {
			t.Fatalf("expected valid non-TMDB response with trailing newline to pass, got %v", err)
		}
	})
}

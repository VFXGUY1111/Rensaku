package metadata

import (
	"context"
	"encoding/json"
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
				if r.URL.Query().Get("append_to_response") != "external_ids,videos,episode_groups" {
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

func TestTMDBEpisodeGroupsJJKAttackOnTitanBreakingBadAndSafeguards(t *testing.T) {
	t.Run("Jujutsu Kaisen 95479 keeps Original Seasons default, discovers both type=6 Seasons groups, maps canonical S01E25 to S02E01, and preserves canonical IDs/URLs", func(t *testing.T) {
		var groupFetchCalls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/tv/95479":
				_, _ = w.Write([]byte(`{
					"id": 95479,
					"name": "JUJUTSU KAISEN",
					"status": "Returning Series",
					"in_production": true,
					"poster_path": "/jjk.jpg",
					"seasons": [
						{"id": 175591, "season_number": 0, "name": "Specials", "episode_count": 10, "air_date": "2021-01-09"},
						{"id": 135856, "season_number": 1, "name": "Season 1", "episode_count": 59, "air_date": "2020-10-03"}
					],
					"episode_groups": {
						"results": [
							{"id": "69be1c7638042a2e610e2852", "name": "Italian Parts", "type": 4, "group_count": 3, "episode_count": 59},
							{"id": "64a3fc4fe9da6900ae2fa807", "name": "Seasons", "type": 6, "group_count": 4, "episode_count": 64},
							{"id": "6a6495cf8020f8fcaabac062", "name": "Seasons", "type": 6, "group_count": 4, "episode_count": 69},
							{"id": "000000000000000000000000", "name": "Empty Broken", "type": 6, "group_count": 0, "episode_count": 0}
						]
					}
				}`))
			case "/tv/95479/season/1":
				_, _ = w.Write([]byte(`{"episodes":[{"episode_number":1,"name":"Ryomen Sukuna"},{"episode_number":25,"name":"Hidden Inventory"}]}`))
			case "/tv/episode_group/6a6495cf8020f8fcaabac062":
				groupFetchCalls.Add(1)
				_, _ = w.Write([]byte(`{
					"id": "6a6495cf8020f8fcaabac062",
					"name": "Seasons",
					"type": 6,
					"group_count": 4,
					"episode_count": 69,
					"groups": [
						{"id": "p2", "name": "Season 2", "order": 2, "episodes": [
							{"id": 4562709, "show_id": 95479, "name": "Hidden Inventory 2", "season_number": 1, "episode_number": 26, "order": 1, "episode_type": "standard", "air_date": "2023-07-13", "runtime": 24, "still_path": "/e26.jpg", "vote_average": 7.9},
							{"id": 4562708, "show_id": 95479, "name": "Hidden Inventory", "season_number": 1, "episode_number": 25, "order": 0, "episode_type": "standard", "air_date": "2023-07-06", "runtime": 24, "still_path": "/e25.jpg", "vote_average": 8.3}
						]},
						{"id": "p1", "name": "Season 1", "order": 1, "episodes": [
							{"id": 1984409, "show_id": 95479, "name": "Ryomen Sukuna", "season_number": 1, "episode_number": 1, "order": 0, "episode_type": "standard", "air_date": "2020-10-03", "runtime": 24}
						]},
						{"id": "p0", "name": "Specials", "order": 0, "episodes": [
							{"id": 2623889, "show_id": 95479, "name": "New Year's Special", "season_number": 0, "episode_number": 1, "order": 0, "episode_type": "standard", "air_date": "2021-01-09"}
						]},
						{"id": "p3", "name": "Season 3: Part 1", "order": 3, "episodes": [
							{"id": 6663903, "show_id": 95479, "name": "Execution", "season_number": 1, "episode_number": 48, "order": 0, "episode_type": "standard", "air_date": "2026-01-09", "runtime": 24}
						]}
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

		// Original Seasons remains default and untouched.
		origSeasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", "", tok)
		if err != nil || len(origSeasons) != 1 || origSeasons[0].Season != 1 || origSeasons[0].Episodes != 59 {
			t.Fatalf("expected Original Seasons=1(59), got %+v (%v)", origSeasons, err)
		}

		// Discovery filters empty group and exposes both competing type=6 Seasons groups + Digital.
		groups, err := svc.LoadEpisodeGroups(context.Background(), "TheMovieDB", "95479", tok)
		if err != nil || len(groups) != 3 {
			t.Fatalf("expected 3 non-empty episode groups, got %+v (%v)", groups, err)
		}
		if groups[0].ID != "6a6495cf8020f8fcaabac062" || groups[1].ID != "64a3fc4fe9da6900ae2fa807" || groups[2].Type != 4 {
			t.Fatalf("unexpected deterministic group ranking: %+v", groups)
		}

		// Loading Seasons 1, 2, 3 via selected group fetches episode_group ONCE and maps canonical S01E25 -> group S02E01.
		grpSeasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", "6a6495cf8020f8fcaabac062", tok)
		if err != nil || len(grpSeasons) != 3 || grpSeasons[0].Season != 1 || grpSeasons[1].Season != 2 || grpSeasons[2].Season != 3 {
			t.Fatalf("expected 3 group seasons (1..3), got %+v (%v)", grpSeasons, err)
		}
		if grpSeasons[0].EpisodeCountProvisional || grpSeasons[1].EpisodeCountProvisional || !grpSeasons[2].EpisodeCountProvisional {
			t.Fatalf("expected S1/S2 verified and S3 provisional on Returning Series: %+v", grpSeasons)
		}
		// Fixture contains 4 sampled episodes out of canonical 59: group loads cleanly with AbsoluteVerified=false.
		if grpSeasons[1].AbsoluteVerified == nil || *grpSeasons[1].AbsoluteVerified {
			t.Fatalf("expected incomplete fixture AbsoluteVerified=false, got %+v", grpSeasons[1])
		}

		s2Eps, err := svc.LoadEpisodesWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", 2, "6a6495cf8020f8fcaabac062", tok)
		if err != nil || len(s2Eps) != 2 || groupFetchCalls.Load() != 1 {
			t.Fatalf("expected 2 cached group S2 eps with 1 HTTP call, got len=%d calls=%d err=%v", len(s2Eps), groupFetchCalls.Load(), err)
		}
		if s2Eps[0].ID != "4562708" || s2Eps[0].Number != 1 || s2Eps[0].OriginalSeason == nil || *s2Eps[0].OriginalSeason != 1 || s2Eps[0].OriginalEpisode == nil || *s2Eps[0].OriginalEpisode != 25 || s2Eps[0].AbsoluteEpisode != 0 || s2Eps[0].Title != "Hidden Inventory" {
			t.Fatalf("unexpected canonical/group mapping on JJK S02E01: %+v", s2Eps[0])
		}

		// ShowDetails includes EpisodeGroups and LoadShowEpisodeGroup preserves canonical episode URL (/season/1/episode/25).
		showGrp, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "95479", "6a6495cf8020f8fcaabac062", tok, false)
		if err != nil || len(showGrp.Seasons) != 3 || len(showGrp.Specials) != 1 {
			t.Fatalf("unexpected ShowEpisodeGroupDetails: seasons=%d specials=%d err=%v", len(showGrp.Seasons), len(showGrp.Specials), err)
		}
		ep0 := showGrp.Seasons[1].Episodes[0]
		if ep0.Season != 2 || ep0.Number != 1 || ep0.OriginalSeason == nil || *ep0.OriginalSeason != 1 || ep0.OriginalEpisode == nil || *ep0.OriginalEpisode != 25 || ep0.URL != "https://www.themoviedb.org/tv/95479/season/1/episode/25" {
			t.Fatalf("canonical URL/identity broken in ShowEpisodeGroup: %+v", ep0)
		}
	})

	t.Run("Attack on Titan 1429 preserves promoted Specials inside regular seasons and avoids false absolute numbering", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/tv/1429":
				_, _ = w.Write([]byte(`{
					"id": 1429,
					"name": "Attack on Titan",
					"status": "Ended",
					"in_production": false,
					"seasons": [
						{"season_number": 0, "episode_count": 37},
						{"season_number": 1, "episode_count": 25},
						{"season_number": 2, "episode_count": 12},
						{"season_number": 3, "episode_count": 22},
						{"season_number": 4, "episode_count": 28}
					],
					"episode_groups": {
						"results": [
							{"id": "61dc7c554da3d400192ee3ff", "name": "Original Production + OVAs", "type": 6, "group_count": 8, "episode_count": 136},
							{"id": "645589ac5b4fed0185ce7d2b", "name": "Original Production by Seasons", "type": 6, "group_count": 5, "episode_count": 124}
						]
					}
				}`))
			case "/tv/episode_group/61dc7c554da3d400192ee3ff":
				_, _ = w.Write([]byte(`{
					"id": "61dc7c554da3d400192ee3ff",
					"name": "Original Production + OVAs",
					"type": 6,
					"groups": [
						{"id": "aot1", "name": "Season 1", "order": 1, "episodes": [{"id": 65480, "show_id": 1429, "season_number": 1, "episode_number": 1, "order": 0, "name": "To You, in 2000 Years", "air_date": "2013-04-07"}]},
						{"id": "aot2", "name": "Season 2", "order": 2, "episodes": [{"id": 1265623, "show_id": 1429, "season_number": 2, "episode_number": 1, "order": 0, "name": "Beast Titan", "air_date": "2017-04-01"}]},
						{"id": "aot7", "name": "Final Season THE FINAL CHAPTERS", "order": 7, "episodes": [
							{"id": 4271770, "show_id": 1429, "season_number": 0, "episode_number": 36, "order": 0, "episode_type": "standard", "name": "The Final Chapters Special (1)", "air_date": "2023-03-04"},
							{"id": 4271771, "show_id": 1429, "season_number": 0, "episode_number": 37, "order": 1, "episode_type": "standard", "name": "The Final Chapters Special (2)", "air_date": "2023-11-05"}
						]},
						{"id": "aot0", "name": "Specials", "order": 0, "episodes": [{"id": 1029382, "show_id": 1429, "season_number": 0, "episode_number": 1, "order": 0, "name": "Since That Day", "air_date": "2013-07-07"}]}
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

		aotSeasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "1429", "61dc7c554da3d400192ee3ff", tok)
		if err != nil || len(aotSeasons) != 3 || aotSeasons[2].Season != 7 || aotSeasons[2].Episodes != 2 {
			t.Fatalf("expected sparse orders 1,2,7 preserved with Final Chapters=2 eps, got %+v (%v)", aotSeasons, err)
		}
		if aotSeasons[2].AbsoluteVerified == nil || *aotSeasons[2].AbsoluteVerified {
			t.Fatalf("Final Chapters with promoted Season 0 Specials and sparse order must have AbsoluteVerified=false, got %+v", aotSeasons[2])
		}

		// Canonical S2E1 must NOT get AbsoluteEpisode=1 on multi-season canonical AOT!
		s2, err := svc.LoadEpisodesWithEpisodeGroup(context.Background(), "TheMovieDB", "1429", 2, "61dc7c554da3d400192ee3ff", tok)
		if err != nil || len(s2) != 1 || s2[0].AbsoluteEpisode != 0 || s2[0].OriginalSeason == nil || *s2[0].OriginalSeason != 2 || s2[0].OriginalEpisode == nil || *s2[0].OriginalEpisode != 1 {
			t.Fatalf("AOT S2 must not emit wrong AbsoluteEpisode=1: %+v (%v)", s2, err)
		}

		// Promoted Season 0 Specials inside Part 7 stay preserved as group Number 1 & 2 with canonical URLs /season/0/episode/36..37.
		showGrp, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "1429", "61dc7c554da3d400192ee3ff", tok, false)
		if err != nil || len(showGrp.Seasons) != 3 || len(showGrp.Seasons[2].Episodes) != 2 {
			t.Fatalf("expected Part 7 promoted specials preserved, got %+v (%v)", showGrp, err)
		}
		fc1 := showGrp.Seasons[2].Episodes[0]
		if fc1.ID != "4271770" || fc1.Season != 7 || fc1.Number != 1 || fc1.OriginalSeason == nil || *fc1.OriginalSeason != 0 || fc1.OriginalEpisode == nil || *fc1.OriginalEpisode != 36 || fc1.URL != "https://www.themoviedb.org/tv/1429/season/0/episode/36" {
			t.Fatalf("promoted special canonical identity broken: %+v", fc1)
		}
	})

	t.Run("Breaking Bad 1396 keeps Original Seasons unchanged and never auto-selects DVD/PVOD", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/tv/1396":
				_, _ = w.Write([]byte(`{
					"id": 1396,
					"name": "Breaking Bad",
					"status": "Ended",
					"seasons": [
						{"season_number": 0, "episode_count": 9},
						{"season_number": 1, "episode_count": 7, "air_date": "2008-01-20"},
						{"season_number": 2, "episode_count": 13, "air_date": "2009-03-08"}
					],
					"episode_groups": {"results": [{"id": "69f50757054263b7bc87e32a", "name": "DVD / PVOD", "type": 3, "group_count": 6, "episode_count": 62}]}
				}`))
			case "/tv/episode_group/69f50757054263b7bc87e32a":
				t.Fatal("DVD/PVOD group must NEVER be fetched automatically when groupID is empty")
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tmdbURL = server.URL
		seasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "1396", "", "eyJ.valid.token")
		if err != nil || len(seasons) != 2 || seasons[0].Episodes != 7 || seasons[1].Episodes != 13 {
			t.Fatalf("expected Breaking Bad Original Seasons unchanged, got %+v (%v)", seasons, err)
		}
	})

	t.Run("zero-order regular parts, duplicate orders, cross-show IDs, empty groups, and cancellation", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/tv/500":
				_, _ = w.Write([]byte(`{
					"id": 500,
					"status": "Ended",
					"seasons": [{"season_number": 1}],
					"episode_groups": {"results": [
						{"id": "111111111111111111111111", "name": "ZeroAndDupOrders", "type": 6, "group_count": 3, "episode_count": 3},
						{"id": "222222222222222222222222", "name": "CrossShowAttack", "type": 6, "group_count": 1, "episode_count": 1},
						{"id": "333333333333333333333333", "name": "EmptyGroup", "type": 6, "group_count": 1, "episode_count": 1}
					]}
				}`))
			case "/tv/episode_group/111111111111111111111111":
				// Part order=0 with canonical season 1 episodes MUST NOT be misclassified as Specials!
				// Duplicate order=1 across Part B & Part C falls back safely to sequential 1, 2, 3.
				_, _ = w.Write([]byte(`{
					"id": "111111111111111111111111",
					"name": "ZeroAndDupOrders",
					"type": 6,
					"groups": [
						{"id": "p0", "name": "Opening Arc", "order": 0, "episodes": [{"id": 10, "show_id": 500, "season_number": 1, "episode_number": 1, "order": 0, "name": "Ep 1"}]},
						{"id": "p1a", "name": "Arc Two", "order": 1, "episodes": [{"id": 11, "show_id": 500, "season_number": 1, "episode_number": 2, "order": 0, "name": "Ep 2"}]},
						{"id": "p1b", "name": "Arc Three", "order": 1, "episodes": [{"id": 12, "show_id": 500, "season_number": 1, "episode_number": 3, "order": 0, "name": "Ep 3"}]}
					]
				}`))
			case "/tv/episode_group/222222222222222222222222":
				// Contains episodes from wrong show_id 999!
				_, _ = w.Write([]byte(`{
					"id": "222222222222222222222222",
					"name": "CrossShowAttack",
					"type": 6,
					"groups": [{"id": "px", "name": "Season 1", "order": 1, "episodes": [{"id": 77, "show_id": 999, "season_number": 1, "episode_number": 1, "name": "Wrong Show"}]}]
				}`))
			case "/tv/episode_group/333333333333333333333333":
				_, _ = w.Write([]byte(`{"id": "333333333333333333333333", "name": "EmptyGroup", "type": 6, "groups": [{"id": "pe", "name": "Empty", "order": 1, "episodes": []}]}`))
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tmdbURL = server.URL
		tok := "eyJ.valid.token"

		// Zero-order regular part becomes Season 1; duplicate orders re-index cleanly to 1, 2, 3!
		seasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "500", "111111111111111111111111", tok)
		if err != nil || len(seasons) != 3 || seasons[0].Season != 1 || seasons[0].Name != "Opening Arc" || seasons[1].Season != 2 || seasons[2].Season != 3 {
			t.Fatalf("expected zero-order & duplicate orders normalized cleanly to S1..S3, got %+v (%v)", seasons, err)
		}

		// Cross-show foreign group ID rejected (not in catalog).
		_, foreignErr := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "500", "64a3fc4fe9da6900ae2fa807", tok)
		var pe *ProviderError
		if !errors.As(foreignErr, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("expected foreign groupID rejected with ErrorBadResponse, got %#v", foreignErr)
		}

		// Group payload containing mismatched show_id rejected.
		_, mismatchShowErr := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "500", "222222222222222222222222", tok)
		if !errors.As(mismatchShowErr, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("expected show_id mismatch rejected with ErrorBadResponse, got %#v", mismatchShowErr)
		}

		// Malformed group ID rejected.
		_, badFmtErr := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "500", "../bad", tok)
		if !errors.As(badFmtErr, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("expected malformed groupID rejected, got %#v", badFmtErr)
		}

		// Empty group returns ErrorNoSeasons in Renamer and 0 seasons in Show Details.
		_, emptyRenamerErr := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "500", "333333333333333333333333", tok)
		if !errors.As(emptyRenamerErr, &pe) || pe.Code != ErrorNoSeasons {
			t.Fatalf("expected empty group ErrorNoSeasons, got %#v", emptyRenamerErr)
		}

		// Non-existent season in group returns ErrorNoEpisodes.
		_, noEpErr := svc.LoadEpisodesWithEpisodeGroup(context.Background(), "TheMovieDB", "500", 9, "111111111111111111111111", tok)
		if !errors.As(noEpErr, &pe) || pe.Code != ErrorNoEpisodes {
			t.Fatalf("expected missing season ErrorNoEpisodes, got %#v", noEpErr)
		}

		// Context cancellation aborts cleanly.
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, cErr := svc.LoadEpisodeGroups(ctx, "TheMovieDB", "500", tok); !errors.Is(cErr, context.Canceled) {
			t.Fatalf("expected context.Canceled, got %v", cErr)
		}
	})
}

func TestTMDBCanonicalSeason0JSONRoundTripAndDuplicateOrderSafeguards(t *testing.T) {
	s0, e36 := 0, 36
	rawInfo, err := json.Marshal(EpisodeInfo{ID: "4271770", Number: 1, OriginalSeason: &s0, OriginalEpisode: &e36, Title: "Final Special"})
	if err != nil || !strings.Contains(string(rawInfo), `"originalSeason":0`) {
		t.Fatalf("EpisodeInfo marshal dropped 0: %s (%v)", rawInfo, err)
	}
	var rInfo EpisodeInfo
	if err := json.Unmarshal(rawInfo, &rInfo); err != nil || rInfo.OriginalSeason == nil || *rInfo.OriginalSeason != 0 || rInfo.OriginalEpisode == nil || *rInfo.OriginalEpisode != 36 {
		t.Fatalf("EpisodeInfo round-trip failed: %+v", rInfo)
	}
	rawEp, err := json.Marshal(ShowEpisode{ID: "4271770", Season: 7, Number: 1, OriginalSeason: &s0, OriginalEpisode: &e36, Title: "Final Special", Provider: "TheMovieDB"})
	if err != nil || !strings.Contains(string(rawEp), `"originalSeason":0`) {
		t.Fatalf("ShowEpisode marshal dropped 0: %s (%v)", rawEp, err)
	}
	var rEp ShowEpisode
	if err := json.Unmarshal(rawEp, &rEp); err != nil || rEp.OriginalSeason == nil || *rEp.OriginalSeason != 0 || rEp.OriginalEpisode == nil || *rEp.OriginalEpisode != 36 {
		t.Fatalf("ShowEpisode round-trip failed: %+v", rEp)
	}
	rawPlain, _ := json.Marshal(EpisodeInfo{Number: 1, Title: "Plain"})
	if strings.Contains(string(rawPlain), "originalSeason") {
		t.Fatalf("nil OriginalSeason should stay omitted: %s", rawPlain)
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/tv/95479":
			_, _ = w.Write([]byte(`{"id":95479,"status":"Returning Series","in_production":true,"seasons":[{"season_number":0,"episode_count":10},{"season_number":1,"name":"Season 1","episode_count":59,"air_date":"2020-10-03"}],"episode_groups":{"results":[{"id":"444444444444444444444444","name":"DupParts","type":6,"group_count":2,"episode_count":2},{"id":"555555555555555555555555","name":"DupEps","type":6,"group_count":2,"episode_count":3}]}}`))
		case "/tv/episode_group/444444444444444444444444":
			_, _ = w.Write([]byte(`{"id":"444444444444444444444444","name":"DupParts","type":6,"groups":[{"id":"dp1","name":"Part A","order":1,"episodes":[{"id":1,"show_id":95479,"season_number":1,"episode_number":1,"order":0,"name":"E1"}]},{"id":"dp2","name":"Part B","order":1,"episodes":[{"id":2,"show_id":95479,"season_number":1,"episode_number":2,"order":0,"name":"E2"}]}]}`))
		case "/tv/episode_group/555555555555555555555555":
			_, _ = w.Write([]byte(`{"id":"555555555555555555555555","name":"DupEps","type":6,"groups":[{"id":"de1","name":"Part 1","order":1,"episodes":[{"id":1,"show_id":95479,"season_number":1,"episode_number":1,"order":0,"name":"E1"},{"id":2,"show_id":95479,"season_number":1,"episode_number":2,"order":0,"name":"E2"}]},{"id":"de2","name":"Part 2","order":2,"episodes":[{"id":3,"show_id":95479,"season_number":1,"episode_number":3,"order":0,"name":"E3"}]}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	svc := NewService(server.Client())
	svc.tmdbURL = server.URL
	tok := "eyJ.valid.token"
	cat, err := svc.LoadEpisodeGroupCatalog(context.Background(), "TheMovieDB", "95479", tok)
	if err != nil || len(cat.OriginalSeasons) != 1 || cat.OriginalSeasons[0].Episodes != 59 || cat.OriginalSpecialsCount != 10 {
		t.Fatalf("unexpected catalog: %+v (%v)", cat, err)
	}
	dupParts, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", "444444444444444444444444", tok)
	if err != nil || *dupParts[0].AbsoluteVerified || *dupParts[1].AbsoluteVerified {
		t.Fatalf("duplicate part orders must reject AbsoluteVerified: %+v (%v)", dupParts, err)
	}
	dupEps, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", "555555555555555555555555", tok)
	if err != nil || *dupEps[0].AbsoluteVerified || *dupEps[1].AbsoluteVerified {
		t.Fatalf("duplicate episode orders must reject AbsoluteVerified: %+v (%v)", dupEps, err)
	}
}

func TestTMDBLocalizedSpecialsAndIncompleteGroupSafety(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/tv/95479":
			_, _ = w.Write([]byte(`{
				"id": 95479, "status": "Returning Series", "in_production": true,
				"seasons": [{"season_number": 0, "episode_count": 2}, {"season_number": 1, "episode_count": 5, "air_date": "2020-10-03"}],
				"episode_groups": {"results": [
					{"id": "aaaaaaaaaaaaaaaaaaaaaaaa", "name": "Saga Española", "type": 5, "group_count": 4, "episode_count": 7},
					{"id": "bbbbbbbbbbbbbbbbbbbbbbbb", "name": "CompleteProduction", "type": 6, "group_count": 3, "episode_count": 5},
					{"id": "cccccccccccccccccccccccc", "name": "IncompleteProduction", "type": 6, "group_count": 2, "episode_count": 4},
					{"id": "dddddddddddddddddddddddd", "name": "MixedEspeciales", "type": 6, "group_count": 2, "episode_count": 3}
				]}
			}`))
		case "/tv/episode_group/aaaaaaaaaaaaaaaaaaaaaaaa":
			_, _ = w.Write([]byte(`{"id":"aaaaaaaaaaaaaaaaaaaaaaaa","name":"Saga Española","type":5,"groups":[
				{"id":"es0","name":"Especiales","order":0,"episodes":[{"id":90,"show_id":95479,"season_number":0,"episode_number":1,"order":0,"name":"Sp1"},{"id":91,"show_id":95479,"season_number":0,"episode_number":2,"order":1,"name":"Sp2"}]},
				{"id":"es1","name":"Temporada 1","order":1,"episodes":[{"id":1,"show_id":95479,"season_number":1,"episode_number":1,"order":0,"name":"E1"},{"id":2,"show_id":95479,"season_number":1,"episode_number":2,"order":1,"name":"E2"}]},
				{"id":"es2","name":"Temporada 2","order":2,"episodes":[{"id":3,"show_id":95479,"season_number":1,"episode_number":3,"order":0,"name":"E3"},{"id":4,"show_id":95479,"season_number":1,"episode_number":4,"order":1,"name":"E4"}]},
				{"id":"es3","name":"Temporada 3","order":3,"episodes":[{"id":5,"show_id":95479,"season_number":1,"episode_number":5,"order":0,"name":"E5"}]}
			]}`))
		case "/tv/episode_group/bbbbbbbbbbbbbbbbbbbbbbbb":
			_, _ = w.Write([]byte(`{"id":"bbbbbbbbbbbbbbbbbbbbbbbb","name":"CompleteProduction","type":6,"groups":[
				{"id":"c1","name":"Season 1","order":1,"episodes":[{"id":1,"show_id":95479,"season_number":1,"episode_number":1,"order":0,"name":"E1"},{"id":2,"show_id":95479,"season_number":1,"episode_number":2,"order":1,"name":"E2"}]},
				{"id":"c2","name":"Season 2","order":2,"episodes":[{"id":3,"show_id":95479,"season_number":1,"episode_number":3,"order":0,"name":"E3"},{"id":4,"show_id":95479,"season_number":1,"episode_number":4,"order":1,"name":"E4"}]},
				{"id":"c3","name":"Season 3","order":3,"episodes":[{"id":5,"show_id":95479,"season_number":1,"episode_number":5,"order":0,"name":"E5"}]}
			]}`))
		case "/tv/episode_group/cccccccccccccccccccccccc":
			_, _ = w.Write([]byte(`{"id":"cccccccccccccccccccccccc","name":"IncompleteProduction","type":6,"groups":[
				{"id":"i1","name":"Season 1","order":1,"episodes":[{"id":1,"show_id":95479,"season_number":1,"episode_number":1,"order":0,"name":"E1"},{"id":2,"show_id":95479,"season_number":1,"episode_number":2,"order":1,"name":"E2"}]},
				{"id":"i2","name":"Season 2","order":2,"episodes":[{"id":4,"show_id":95479,"season_number":1,"episode_number":4,"order":0,"name":"E4"},{"id":5,"show_id":95479,"season_number":1,"episode_number":5,"order":1,"name":"E5"}]}
			]}`))
		case "/tv/episode_group/dddddddddddddddddddddddd":
			_, _ = w.Write([]byte(`{"id":"dddddddddddddddddddddddd","name":"MixedEspeciales","type":6,"groups":[
				{"id":"m0","name":"Especiales","order":0,"episodes":[{"id":90,"show_id":95479,"season_number":0,"episode_number":1,"order":0,"name":"Sp1"},{"id":1,"show_id":95479,"season_number":1,"episode_number":1,"order":1,"name":"Reg1"}]},
				{"id":"m1","name":"Season 2","order":1,"episodes":[{"id":2,"show_id":95479,"season_number":1,"episode_number":2,"order":0,"name":"Reg2"}]}
			]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	svc := NewService(server.Client())
	svc.tmdbURL = server.URL
	tok := "eyJ.valid.token"

	// 1. Saga Española separates Especiales (all Season 0) into Specials; Temporada 1/2/3 become Seasons 1/2/3.
	saga, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "95479", "aaaaaaaaaaaaaaaaaaaaaaaa", tok, false)
	if err != nil || len(saga.Specials) != 2 || len(saga.Seasons) != 3 || saga.Seasons[0].Summary.Name != "Temporada 1" || saga.Seasons[0].Summary.Season != 1 || saga.Seasons[1].Summary.Season != 2 {
		t.Fatalf("Saga Española failed to separate Especiales: specials=%d seasons=%+v err=%v", len(saga.Specials), saga.Seasons, err)
	}
	if saga.Seasons[1].Episodes[0].OriginalEpisode == nil || *saga.Seasons[1].Episodes[0].OriginalEpisode != 3 {
		t.Fatalf("expected Temporada 2 E1 canonical=3: %+v", saga.Seasons[1].Episodes[0])
	}

	// 2. Complete contiguous Production group verifies absolute numbering (S02E01 -> abs 3).
	compSeasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", "bbbbbbbbbbbbbbbbbbbbbbbb", tok)
	if err != nil || !*compSeasons[0].AbsoluteVerified || !*compSeasons[1].AbsoluteVerified || !*compSeasons[2].AbsoluteVerified {
		t.Fatalf("expected complete Production group verified: %+v (%v)", compSeasons, err)
	}
	compS2, err := svc.LoadEpisodesWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", 2, "bbbbbbbbbbbbbbbbbbbbbbbb", tok)
	if err != nil || compS2[0].AbsoluteEpisode != 3 {
		t.Fatalf("expected complete S02E01 AbsoluteEpisode=3, got %+v (%v)", compS2, err)
	}

	// 3. Incomplete Production group (missing ep 3 of canonical 5) STILL LOADS cleanly with AbsoluteVerified=false & AbsoluteEpisode=0.
	incSeasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", "cccccccccccccccccccccccc", tok)
	if err != nil || len(incSeasons) != 2 || *incSeasons[0].AbsoluteVerified || *incSeasons[1].AbsoluteVerified {
		t.Fatalf("expected incomplete group loadable with AbsoluteVerified=false: %+v (%v)", incSeasons, err)
	}
	incS2, err := svc.LoadEpisodesWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", 2, "cccccccccccccccccccccccc", tok)
	if err != nil || incS2[0].AbsoluteEpisode != 0 || incS2[0].Title != "E4" {
		t.Fatalf("expected incomplete S02E01 loaded without fabricated absolute: %+v (%v)", incS2, err)
	}

	// 4. Part named "Especiales" containing a regular Season 1 episode is NOT dropped into Specials.
	mixed, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "95479", "dddddddddddddddddddddddd", tok, false)
	if err != nil || len(mixed.Specials) != 0 || len(mixed.Seasons) != 2 {
		t.Fatalf("mixed Especiales containing regular episode must not be hidden: %+v (%v)", mixed, err)
	}
}

func TestTMDBZeroOrderOADOVASpecialsClassification(t *testing.T) {
	makeEps := func(startID, seasonNum, startEp, count int) string {
		parts := make([]string, 0, count)
		for i := 0; i < count; i++ {
			epNum := startEp + i
			parts = append(parts, fmt.Sprintf(`{"id":%d,"show_id":1429,"season_number":%d,"episode_number":%d,"order":%d,"name":"S%02dE%02d"}`, startID+i, seasonNum, epNum, i, seasonNum, epNum))
		}
		return strings.Join(parts, ",")
	}
	s0_26 := makeEps(5000, 0, 2, 26)
	s1_25 := makeEps(1000, 1, 1, 25)
	s2_12 := makeEps(2000, 2, 1, 12)
	s3_22 := makeEps(3000, 3, 1, 22)
	s4_30 := makeEps(4000, 4, 1, 28) +
		`,{"id":4271770,"show_id":1429,"season_number":0,"episode_number":36,"order":28,"episode_type":"standard","name":"The Final Chapters Special (1)","air_date":"2023-03-04"}` +
		`,{"id":4271771,"show_id":1429,"season_number":0,"episode_number":37,"order":29,"episode_type":"standard","name":"The Final Chapters Special (2)","air_date":"2023-11-05"}`

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/tv/1429":
			_, _ = w.Write([]byte(`{
				"id": 1429,
				"name": "Attack on Titan",
				"status": "Ended",
				"in_production": false,
				"seasons": [
					{"season_number": 0, "episode_count": 37},
					{"season_number": 1, "episode_count": 25},
					{"season_number": 2, "episode_count": 12},
					{"season_number": 3, "episode_count": 22},
					{"season_number": 4, "episode_count": 28}
				],
				"episode_groups": {
					"results": [
						{"id": "66cd15ff5b846d32524101ec", "name": "Seasons+OAD+OVA+SP", "type": 6, "group_count": 5, "episode_count": 115},
						{"id": "111111111111111111111112", "name": "MixedOAD", "type": 6, "group_count": 2, "episode_count": 3},
						{"id": "222222222222222222222223", "name": "PositiveOrderOAD", "type": 2, "group_count": 2, "episode_count": 4},
						{"id": "333333333333333333333334", "name": "ZeroOrderOVAs", "type": 6, "group_count": 2, "episode_count": 3}
					]
				}
			}`))
		case "/tv/episode_group/66cd15ff5b846d32524101ec":
			_, _ = fmt.Fprintf(w, `{"id":"66cd15ff5b846d32524101ec","name":"Seasons+OAD+OVA+SP","type":6,"groups":[
				{"id":"oad0","name":"OAD","order":0,"episodes":[%s]},
				{"id":"s1","name":"S01","order":1,"episodes":[%s]},
				{"id":"s2","name":"S02","order":2,"episodes":[%s]},
				{"id":"s3","name":"S03","order":3,"episodes":[%s]},
				{"id":"s4","name":"S04","order":4,"episodes":[%s]}
			]}`, s0_26, s1_25, s2_12, s3_22, s4_30)
		case "/tv/episode_group/111111111111111111111112":
			_, _ = w.Write([]byte(`{"id":"111111111111111111111112","name":"MixedOAD","type":6,"groups":[
				{"id":"m0","name":"OAD","order":0,"episodes":[
					{"id":9001,"show_id":1429,"season_number":0,"episode_number":7,"order":0,"name":"Sp7"},
					{"id":9002,"show_id":1429,"season_number":1,"episode_number":1,"order":1,"name":"Reg1"}
				]},
				{"id":"m1","name":"S01","order":1,"episodes":[{"id":9003,"show_id":1429,"season_number":1,"episode_number":2,"order":0,"name":"Reg2"}]}
			]}`))
		case "/tv/episode_group/222222222222222222222223":
			_, _ = w.Write([]byte(`{"id":"222222222222222222222223","name":"PositiveOrderOAD","type":2,"groups":[
				{"id":"p1","name":"Season 1","order":1,"episodes":[{"id":9101,"show_id":1429,"season_number":1,"episode_number":1,"order":0,"name":"Reg1"}]},
				{"id":"p9","name":"OAD","order":9,"episodes":[
					{"id":9102,"show_id":1429,"season_number":0,"episode_number":7,"order":0,"name":"Oad1"},
					{"id":9103,"show_id":1429,"season_number":0,"episode_number":13,"order":1,"name":"Oad2"},
					{"id":9104,"show_id":1429,"season_number":0,"episode_number":14,"order":2,"name":"Oad3"}
				]}
			]}`))
		case "/tv/episode_group/333333333333333333333334":
			_, _ = w.Write([]byte(`{"id":"333333333333333333333334","name":"ZeroOrderOVAs","type":6,"groups":[
				{"id":"v0","name":"OVAs","order":0,"episodes":[
					{"id":9201,"show_id":1429,"season_number":0,"episode_number":15,"order":0,"name":"Ova1"},
					{"id":9202,"show_id":1429,"season_number":0,"episode_number":16,"order":1,"name":"Ova2"}
				]},
				{"id":"v1","name":"Season 1","order":1,"episodes":[{"id":9203,"show_id":1429,"season_number":1,"episode_number":1,"order":0,"name":"Reg1"}]}
			]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tmdbURL = server.URL
	tok := "eyJ.valid.token"

	// 1. Seasons+OAD+OVA+SP: 26-ep order=0 OAD (all Season 0) goes to Specials; regular seasons stay 1..4 (25/12/22/30).
	showGrp, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "1429", "66cd15ff5b846d32524101ec", tok, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(showGrp.Specials) != 26 || len(showGrp.Seasons) != 4 {
		t.Fatalf("expected 26 Specials and 4 regular seasons, got specials=%d seasons=%d", len(showGrp.Specials), len(showGrp.Seasons))
	}
	wantCounts := []int{25, 12, 22, 30}
	for i, want := range wantCounts {
		sum := showGrp.Seasons[i].Summary
		if sum.Season != i+1 || sum.EpisodeCount != want {
			t.Fatalf("season index %d: want S%d (%d eps), got S%d (%d eps, name=%q)", i, i+1, want, sum.Season, sum.EpisodeCount, sum.Name)
		}
	}
	s4Eps := showGrp.Seasons[3].Episodes
	if s4Eps[28].OriginalSeason == nil || *s4Eps[28].OriginalSeason != 0 || s4Eps[28].OriginalEpisode == nil || *s4Eps[28].OriginalEpisode != 36 {
		t.Fatalf("expected S04E29 to map to canonical S00E36, got %+v", s4Eps[28])
	}
	if s4Eps[29].OriginalSeason == nil || *s4Eps[29].OriginalSeason != 0 || s4Eps[29].OriginalEpisode == nil || *s4Eps[29].OriginalEpisode != 37 {
		t.Fatalf("expected S04E30 to map to canonical S00E37, got %+v", s4Eps[29])
	}
	renamerSeasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "1429", "66cd15ff5b846d32524101ec", tok)
	if err != nil || len(renamerSeasons) != 4 || renamerSeasons[0].Season != 1 || renamerSeasons[3].Season != 4 || renamerSeasons[3].Episodes != 30 {
		t.Fatalf("renamer seasons shifted unexpectedly: %+v (%v)", renamerSeasons, err)
	}

	// 2. Mixed order=0 OAD containing a regular Season 1 episode MUST remain a regular part.
	mixed, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "1429", "111111111111111111111112", tok, false)
	if err != nil || len(mixed.Specials) != 0 || len(mixed.Seasons) != 2 {
		t.Fatalf("mixed OAD must not be classified as Specials: specials=%d seasons=%d err=%v", len(mixed.Specials), len(mixed.Seasons), err)
	}

	// 3. Positive-order OAD (order=9) MUST remain a regular part even when all episodes are Season 0.
	pos, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "1429", "222222222222222222222223", tok, false)
	if err != nil || len(pos.Specials) != 0 || len(pos.Seasons) != 2 || pos.Seasons[1].Summary.Season != 9 || pos.Seasons[1].Summary.Name != "OAD" {
		t.Fatalf("positive-order OAD must remain regular part 9: specials=%d seasons=%+v err=%v", len(pos.Specials), pos.Seasons, err)
	}

	// 4. Zero-order OVAs (all Season 0) classifies cleanly into Specials, keeping Season 1 as Season 1.
	ovas, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "1429", "333333333333333333333334", tok, false)
	if err != nil || len(ovas.Specials) != 2 || len(ovas.Seasons) != 1 || ovas.Seasons[0].Summary.Season != 1 {
		t.Fatalf("zero-order OVAs should go to Specials: specials=%d seasons=%+v err=%v", len(ovas.Specials), ovas.Seasons, err)
	}

	// Direct unit matrix for label variants.
	for _, lbl := range []string{"OAD", "oads", "OVA", "OVAs"} {
		if !isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 0, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 0}}}) {
			t.Fatalf("expected order=0 all-S0 %q to be Specials", lbl)
		}
		if isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 1, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 0}}}) {
			t.Fatalf("expected order=1 %q to remain regular", lbl)
		}
	}
}

func TestTMDBEnglishAndLocalizedSpecialsMixedEpisodeSafeguard(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/tv/9001":
			_, _ = w.Write([]byte(`{
				"id": 9001,
				"name": "Specials Guard Test",
				"status": "Ended",
				"in_production": false,
				"seasons": [
					{"season_number": 0, "episode_count": 2},
					{"season_number": 1, "episode_count": 2}
				],
				"episode_groups": {
					"results": [
						{"id": "a00000000000000000000001", "name": "EnglishS0Specials", "type": 6, "group_count": 2, "episode_count": 3},
						{"id": "a00000000000000000000002", "name": "EnglishMixedSpecials", "type": 6, "group_count": 2, "episode_count": 3},
						{"id": "a00000000000000000000003", "name": "EnglishMixedSpecial", "type": 6, "group_count": 2, "episode_count": 3},
						{"id": "a00000000000000000000004", "name": "LocalizedMixedSpecials", "type": 6, "group_count": 2, "episode_count": 3},
						{"id": "a00000000000000000000005", "name": "PositiveOrderOADAndOVA", "type": 6, "group_count": 3, "episode_count": 3}
					]
				}
			}`))
		case "/tv/episode_group/a00000000000000000000001":
			_, _ = w.Write([]byte(`{"id":"a00000000000000000000001","name":"EnglishS0Specials","type":6,"groups":[
				{"id":"s0","name":"Specials","order":0,"episodes":[
					{"id":101,"show_id":9001,"season_number":0,"episode_number":1,"order":0,"name":"Sp1"},
					{"id":102,"show_id":9001,"season_number":0,"episode_number":2,"order":1,"name":"Sp2"}
				]},
				{"id":"s1","name":"Season 1","order":1,"episodes":[
					{"id":103,"show_id":9001,"season_number":1,"episode_number":1,"order":0,"name":"Reg1"}
				]}
			]}`))
		case "/tv/episode_group/a00000000000000000000002":
			_, _ = w.Write([]byte(`{"id":"a00000000000000000000002","name":"EnglishMixedSpecials","type":6,"groups":[
				{"id":"ms0","name":"Specials","order":0,"episodes":[
					{"id":201,"show_id":9001,"season_number":0,"episode_number":1,"order":0,"name":"Sp1"},
					{"id":202,"show_id":9001,"season_number":1,"episode_number":1,"order":1,"name":"Reg1"}
				]},
				{"id":"ms1","name":"Season 1","order":1,"episodes":[
					{"id":203,"show_id":9001,"season_number":1,"episode_number":2,"order":0,"name":"Reg2"}
				]}
			]}`))
		case "/tv/episode_group/a00000000000000000000003":
			_, _ = w.Write([]byte(`{"id":"a00000000000000000000003","name":"EnglishMixedSpecial","type":6,"groups":[
				{"id":"ms2","name":"Special","order":0,"episodes":[
					{"id":301,"show_id":9001,"season_number":0,"episode_number":1,"order":0,"name":"Sp1"},
					{"id":302,"show_id":9001,"season_number":1,"episode_number":1,"order":1,"name":"Reg1"}
				]},
				{"id":"ms3","name":"Season 1","order":1,"episodes":[
					{"id":303,"show_id":9001,"season_number":1,"episode_number":2,"order":0,"name":"Reg2"}
				]}
			]}`))
		case "/tv/episode_group/a00000000000000000000004":
			_, _ = w.Write([]byte(`{"id":"a00000000000000000000004","name":"LocalizedMixedSpecials","type":6,"groups":[
				{"id":"ls0","name":"Especiales","order":0,"episodes":[
					{"id":401,"show_id":9001,"season_number":0,"episode_number":1,"order":0,"name":"Sp1"},
					{"id":402,"show_id":9001,"season_number":1,"episode_number":1,"order":1,"name":"Reg1"}
				]},
				{"id":"ls1","name":"Temporada 1","order":1,"episodes":[
					{"id":403,"show_id":9001,"season_number":1,"episode_number":2,"order":0,"name":"Reg2"}
				]}
			]}`))
		case "/tv/episode_group/a00000000000000000000005":
			_, _ = w.Write([]byte(`{"id":"a00000000000000000000005","name":"PositiveOrderOADAndOVA","type":6,"groups":[
				{"id":"p1","name":"Season 1","order":1,"episodes":[
					{"id":501,"show_id":9001,"season_number":1,"episode_number":1,"order":0,"name":"Reg1"}
				]},
				{"id":"p2","name":"OAD","order":2,"episodes":[
					{"id":502,"show_id":9001,"season_number":0,"episode_number":1,"order":0,"name":"Oad1"}
				]},
				{"id":"p3","name":"OVA","order":3,"episodes":[
					{"id":503,"show_id":9001,"season_number":0,"episode_number":2,"order":0,"name":"Ova1"}
				]}
			]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tmdbURL = server.URL
	tok := "eyJ.valid.token"

	// 1. English Specials containing only Season 0 episodes stays classified as Specials.
	s0Only, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "9001", "a00000000000000000000001", tok, false)
	if err != nil || len(s0Only.Specials) != 2 || len(s0Only.Seasons) != 1 || s0Only.Seasons[0].Summary.Season != 1 {
		t.Fatalf("expected all-S0 English Specials separated cleanly: specials=%d seasons=%+v err=%v", len(s0Only.Specials), s0Only.Seasons, err)
	}

	// 2. English Specials / Special and localized Especiales with mixed Season 0 + regular episodes remain regular parts.
	for _, tc := range []struct {
		groupID  string
		wantName string
	}{
		{"a00000000000000000000002", "Specials"},
		{"a00000000000000000000003", "Special"},
		{"a00000000000000000000004", "Especiales"},
	} {
		mixed, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "9001", tc.groupID, tok, false)
		if err != nil || len(mixed.Specials) != 0 || len(mixed.Seasons) != 2 {
			t.Fatalf("%s mixed bucket must stay regular: specials=%d seasons=%+v err=%v", tc.wantName, len(mixed.Specials), mixed.Seasons, err)
		}
		if mixed.Seasons[0].Summary.Name != tc.wantName || mixed.Seasons[0].Summary.Season != 1 || mixed.Seasons[1].Summary.Season != 2 {
			t.Fatalf("%s mixed bucket ordering unexpected: %+v", tc.wantName, mixed.Seasons)
		}
		renamerSeasons, err := svc.LoadSeasonDetailsWithEpisodeGroup(context.Background(), "TheMovieDB", "9001", tc.groupID, tok)
		if err != nil || len(renamerSeasons) != 2 || renamerSeasons[0].Episodes != 2 {
			t.Fatalf("%s mixed bucket dropped regular episode from renamer seasons: %+v (%v)", tc.wantName, renamerSeasons, err)
		}
	}

	// 3. Positive-order OAD/OVA parts remain regular parts even when all episodes are Season 0.
	pos, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "9001", "a00000000000000000000005", tok, false)
	if err != nil || len(pos.Specials) != 0 || len(pos.Seasons) != 3 {
		t.Fatalf("positive-order OAD/OVA must remain regular parts: specials=%d seasons=%+v err=%v", len(pos.Specials), pos.Seasons, err)
	}
	if pos.Seasons[1].Summary.Season != 2 || pos.Seasons[1].Summary.Name != "OAD" || pos.Seasons[2].Summary.Season != 3 || pos.Seasons[2].Summary.Name != "OVA" {
		t.Fatalf("unexpected positive-order OAD/OVA seasons: %+v", pos.Seasons)
	}

	// Direct unit matrix for English/localized Specials labels and OAD/OVA labels.
	for _, lbl := range []string{"Specials", "Special", "Especiales", "Spéciaux", "特別編"} {
		if !isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 0, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 0}}}) {
			t.Fatalf("expected order=0 all-S0 %q to be Specials", lbl)
		}
		if !isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 1, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 0}}}) {
			t.Fatalf("expected order=1 all-S0 %q to be Specials", lbl)
		}
		if isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 0, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 0}, {SeasonNumber: 1}}}) {
			t.Fatalf("expected mixed %q to remain regular", lbl)
		}
		if isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 0, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 1}}}) {
			t.Fatalf("expected regular-only %q to remain regular", lbl)
		}
		if isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 0, Episodes: nil}) {
			t.Fatalf("expected empty %q not to classify as Specials", lbl)
		}
	}
	for _, lbl := range []string{"OAD", "oads", "OVA", "OVAs"} {
		if !isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 0, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 0}}}) {
			t.Fatalf("expected order=0 all-S0 %q to be Specials", lbl)
		}
		if isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 1, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 0}}}) {
			t.Fatalf("expected order=1 %q to remain regular", lbl)
		}
		if isTMDBSpecialsGroupPart(tmdbGroupPartRaw{Name: lbl, Order: 0, Episodes: []tmdbGroupEpisodeRaw{{SeasonNumber: 0}, {SeasonNumber: 1}}}) {
			t.Fatalf("expected mixed %q to remain regular", lbl)
		}
	}
}

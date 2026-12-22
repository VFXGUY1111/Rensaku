package metadata

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestOMDbCapabilitiesAndMissingCredential(t *testing.T) {
	provider := NewOMDb(nil)
	capabilities := provider.Capabilities()
	if !capabilities.Search || !capabilities.Seasons || !capabilities.EpisodeTitles || !capabilities.RequiresCredential {
		t.Fatalf("unexpected capabilities: %+v", capabilities)
	}
	_, err := provider.Search(context.Background(), "test", Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorMissingCredentials {
		t.Fatalf("unexpected error: %#v", err)
	}
}

func TestOMDbWorkflow(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("apikey") != "key" {
			t.Fatalf("missing API key")
		}
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.URL.Query().Get("s") != "":
			if r.URL.Query().Get("type") != "" {
				t.Fatalf("search type should be unrestricted")
			}
			_, _ = w.Write([]byte(`{"Search":[{"Title":"Jujutsu Kaisen","Year":"2020–","imdbID":"tt123","Type":"series","Poster":"N/A"}],"Response":"True"}`))
		case r.URL.Query().Get("Season") == "1":
			_, _ = w.Write([]byte(`{"Season":"1","Episodes":[{"Title":"For Myself","Released":"10 Oct 2020","Episode":"2"},{"Title":"Ryomen Sukuna","Released":"03 Oct 2020","Episode":"1"}],"Response":"True"}`))
		case r.URL.Query().Get("i") == "tt123":
			_, _ = w.Write([]byte(`{"Title":"Jujutsu Kaisen","Year":"2020–","Plot":"Story","Language":"Japanese","Genre":"Animation, Action","Runtime":"24 min","Poster":"https://example.test/poster.jpg","totalSeasons":"1","Response":"True"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	provider := newOMDbWithBaseURL(NewClient(server.Client()), server.URL)
	credentials := Credentials{APIKey: "key"}
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", credentials)
	if err != nil || len(hits) != 1 || hits[0].ID != "tt123" || hits[0].Year != "2020" || hits[0].Poster == "" || hits[0].SeasonCount != 1 {
		t.Fatalf("search = %+v, %v", hits, err)
	}
	details, err := provider.LoadSeasonDetails(context.Background(), "tt123", credentials)
	if err != nil || len(details) != 1 || details[0].Episodes != 2 || details[0].Year != "2020" {
		t.Fatalf("details = %+v, %v", details, err)
	}
	episodes, err := provider.LoadEpisodes(context.Background(), "tt123", 1, credentials)
	if err != nil || len(episodes) != 2 || episodes[0].Number != 1 || episodes[1].Title != "For Myself" {
		t.Fatalf("episodes = %+v, %v", episodes, err)
	}
}

func TestOMDbApplicationErrors(t *testing.T) {
	for _, test := range []struct {
		message string
		code    ErrorCode
	}{{"Invalid API key!", ErrorInvalidCredentials}, {"Request limit reached!", ErrorRateLimited}, {"Series not found!", ErrorNoResults}} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"Response":"False","Error":"` + test.message + `"}`))
		}))
		provider := newOMDbWithBaseURL(NewClient(server.Client()), server.URL)
		_, err := provider.Search(context.Background(), "test", Credentials{APIKey: "key"})
		server.Close()
		providerError, ok := err.(*ProviderError)
		if !ok || providerError.Code != test.code {
			t.Fatalf("message %q: %#v", test.message, err)
		}
	}
}

func TestOMDbShowDetailsMovieSeriesEpisodesAndSecurity(t *testing.T) {
	t.Run("Series details, HTML unescape, dual dates, cast, crew, and lazy season episodes", func(t *testing.T) {
		var calls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Query().Get("apikey") != "omdb-key-1" {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			calls.Add(1)
			w.Header().Set("Content-Type", "application/json")
			switch {
			case r.URL.Query().Get("Season") == "1":
				_, _ = w.Write([]byte(`{
					"Title": "Jujutsu Kaisen",
					"Season": "1",
					"totalSeasons": "3",
					"Episodes": [
						{"Title": "For Myself", "Released": "2020-10-10", "Episode": "2", "imdbRating": "N/A", "imdbID": "tt13220442"},
						{"Title": "Ryomen Sukuna &amp; Friends", "Released": "2020-10-02", "Episode": "1", "imdbRating": "8.1", "imdbID": "TT12967596"},
						{"Title": "Dup Ignored", "Released": "2020-10-02", "Episode": "1", "imdbRating": "1.0", "imdbID": "tt0000001"}
					],
					"Response": "True"
				}`))
			case r.URL.Query().Get("i") == "tt12343534":
				if r.URL.Query().Get("plot") != "full" {
					t.Errorf("expected plot=full, got %s", r.URL.RawQuery)
				}
				_, _ = w.Write([]byte(`{
					"Title": "Jujutsu Kaisen",
					"Year": "2020–",
					"Rated": "TV-MA",
					"Released": "02 Oct 2020",
					"Runtime": "24 min",
					"Genre": "Animation, Action, Adventure, action",
					"Director": "N/A",
					"Writer": "N/A",
					"Actors": "Jun&apos;ya Enoki, Adam McArthur, Yuma Uchida",
					"Plot": "Yuji eats a finger.\r\n\r\n\r\nFights curses.",
					"Language": "Japanese, English",
					"Country": "Japan, United States",
					"Awards": "33 wins",
					"Poster": "https://m.media-amazon.com/images/M/jjk.jpg",
					"Ratings": [{"Source": "Internet Movie Database", "Value": "8.5/10"}],
					"imdbRating": "8.5",
					"imdbVotes": "223,472",
					"imdbID": "TT12343534",
					"Type": "series",
					"totalSeasons": "3",
					"Website": "N/A",
					"Response": "True"
				}`))
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.omdbURL = server.URL

		details, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "TT12343534", "omdb-key-1", false)
		if err != nil {
			t.Fatalf("LoadShowDetailsWithCredential() error = %v", err)
		}
		if details.Provider != "OMDb" || details.ID != "tt12343534" || details.Format != "TV" || details.Status != "" {
			t.Fatalf("identity/format/status mismatch: %+v", details)
		}
		if details.Description != "Yuji eats a finger.\n\nFights curses." {
			t.Fatalf("plot mismatch: %q", details.Description)
		}
		if details.Score != 8.5 || details.ScoreScale != 10 || details.ScoringUsers != 223472 {
			t.Fatalf("score mismatch: score=%v scale=%d users=%d", details.Score, details.ScoreScale, details.ScoringUsers)
		}
		if details.CountryOfOrigin != "Japan, United States" || details.Rating != "TV-MA" || details.Duration != 24 || details.StartDate != "2020-10-02" || details.EndDate != "" || details.SeasonYear != 2020 {
			t.Fatalf("metadata mismatch: %+v", details)
		}
		if len(details.Genres) != 3 || details.URL != "" || len(details.ExternalIDs) != 0 || len(details.Links) != 1 || details.Links[0].URL != "https://www.imdb.com/title/tt12343534/" {
			t.Fatalf("genres/links mismatch: genres=%v url=%q ext=%v links=%+v", details.Genres, details.URL, details.ExternalIDs, details.Links)
		}
		if len(details.Seasons) != 3 || details.Seasons[0].Season != 1 || details.Seasons[2].Season != 3 {
			t.Fatalf("seasons mismatch: %+v", details.Seasons)
		}
		if details.Attribution == nil || details.Attribution.PrimaryURL != "https://www.omdbapi.com/" || !strings.Contains(details.Attribution.LicenseNote, "CC BY-NC 4.0") || !details.Attribution.Sections["episodes"].Supported || !details.Attribution.Sections["characters"].Supported || details.Attribution.Sections["staff"].Supported || details.Attribution.Sections["related"].Supported {
			t.Fatalf("attribution mismatch: %+v", details.Attribution)
		}

		// Cast backfilled during LoadShowDetails (zero extra HTTP call); HTML &apos; unescaped.
		cast, err := svc.LoadShowPeopleWithCredential(context.Background(), "OMDb", "tt12343534", "characters", 1, "omdb-key-1", false)
		if err != nil || len(cast.People) != 3 || cast.People[0].Name != "Jun'ya Enoki" || cast.People[0].Role != "Actor" || calls.Load() != 1 {
			t.Fatalf("cast mismatch: %+v calls=%d err=%v", cast, calls.Load(), err)
		}

		// Lazy season 1 episodes via LoadShowEpisodesPageWithCredential page 1.
		eps, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "OMDb", "tt12343534", "", 1, 1, "omdb-key-1", false)
		if err != nil || len(eps.Episodes) != 2 || eps.Total != 2 || eps.HasNextPage || calls.Load() != 2 {
			t.Fatalf("episodes mismatch: %+v calls=%d err=%v", eps, calls.Load(), err)
		}
		if eps.Episodes[0].Number != 1 || eps.Episodes[0].Title != "Ryomen Sukuna & Friends" || eps.Episodes[0].Score != 8.1 || eps.Episodes[0].URL != "https://www.imdb.com/title/tt12967596/" || eps.Episodes[1].Score != 0 {
			t.Fatalf("episode items mismatch: %+v", eps.Episodes)
		}

		// Season <= 0 and page > 1 rejected without HTTP call.
		var pe *ProviderError
		if _, err := svc.LoadShowEpisodesWithCredential(context.Background(), "OMDb", "tt12343534", "", 0, "omdb-key-1", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse || calls.Load() != 2 {
			t.Fatalf("expected season 0 ErrorBadResponse without HTTP, got calls=%d err=%#v", calls.Load(), err)
		}
		pe = nil
		if _, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "OMDb", "tt12343534", "", 1, 2, "omdb-key-1", false); !errors.As(err, &pe) || pe.Code != ErrorUnsupported || calls.Load() != 2 {
			t.Fatalf("expected page 2 ErrorUnsupported without HTTP, got calls=%d err=%#v", calls.Load(), err)
		}
	})

	t.Run("Movie details merge Director+Writer, hide episodes, and omit fake episode count", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{
				"Title": "Inception",
				"Year": "2010",
				"Rated": "PG-13",
				"Released": "16 Jul 2010",
				"Runtime": "148 min",
				"Genre": "Adventure, Sci-Fi, Thriller",
				"Director": "Christopher Nolan",
				"Writer": "Christopher Nolan, Jonathan Nolan",
				"Actors": "Leonardo DiCaprio, Joseph Gordon-Levitt, Elliot Page",
				"Plot": "Dream heist.",
				"Country": "United Kingdom, United States",
				"Poster": "https://m.media-amazon.com/images/M/inception.jpg",
				"imdbRating": "8.8",
				"imdbVotes": "2,877,173",
				"imdbID": "tt1375666",
				"Type": "movie",
				"Website": "https://inception.example.com",
				"Response": "True"
			}`))
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.omdbURL = server.URL
		det, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt1375666", "omdb-key", false)
		if err != nil {
			t.Fatalf("movie LoadShowDetails error = %v", err)
		}
		if det.Format != "MOVIE" || det.Episodes != 0 || det.Duration != 148 || len(det.Seasons) != 0 || det.Attribution.Sections["episodes"].Supported || !det.Attribution.Sections["staff"].Supported {
			t.Fatalf("movie details mismatch: %+v", det)
		}
		if len(det.Links) != 2 || det.Links[1].Site != "Official Website" {
			t.Fatalf("movie links mismatch: %+v", det.Links)
		}
		crew, err := svc.LoadShowPeopleWithCredential(context.Background(), "OMDb", "tt1375666", "staff", 1, "omdb-key", false)
		if err != nil || len(crew.People) != 2 || crew.People[0].Name != "Christopher Nolan" || crew.People[0].Role != "Director, Writer" || crew.People[1].Role != "Writer" {
			t.Fatalf("crew merge mismatch: %+v err=%v", crew, err)
		}
	})

	t.Run("ID validation, poster security, HTTP errors, Response=False, malformed, and secret redaction", func(t *testing.T) {
		svc := NewService(nil)
		var pe *ProviderError
		if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", "", false); !errors.As(err, &pe) || pe.Code != ErrorMissingCredentials {
			t.Fatalf("expected ErrorMissingCredentials, got %#v", err)
		}
		for _, badID := range []string{"", "123", "tt123", "ttabc", "tt12345678901", "../tt12343534"} {
			pe = nil
			if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", badID, "omdb-key", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
				t.Fatalf("badID %q expected ErrorBadResponse, got %#v", badID, err)
			}
		}

		for _, tc := range []struct {
			raw  string
			want string
		}{
			{"https://m.media-amazon.com/images/M/p.jpg", "https://m.media-amazon.com/images/M/p.jpg"},
			{"http://m.media-amazon.com/images/M/p.jpg", ""},
			{"https://img.omdbapi.com/?apikey=secret&i=tt1375666", ""},
			{"https://example.com/p.jpg?apikey=secret", ""},
			{"https://user:pass@m.media-amazon.com/p.jpg", ""},
			{"N/A", ""},
		} {
			if got := validateOMDbPosterURL(tc.raw); got != tc.want {
				t.Errorf("validateOMDbPosterURL(%q) = %q, want %q", tc.raw, got, tc.want)
			}
		}

		mode := "http401"
		secret := "super-secret-omdb-key"
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch mode {
			case "http401":
				http.Error(w, "unauthorized", http.StatusUnauthorized)
			case "http429":
				w.Header().Set("Retry-After", "5")
				http.Error(w, "too many", http.StatusTooManyRequests)
			case "http500":
				http.Error(w, "oops", http.StatusInternalServerError)
			case "appInvalid":
				_, _ = w.Write([]byte(`{"Response":"False","Error":"Invalid API key!"}`))
			case "appEchoKey":
				_, _ = fmt.Fprintf(w, `{"Response":"False","Error":"Invalid API key: %s"}`, secret)
			case "appLimit":
				_, _ = w.Write([]byte(`{"Response":"False","Error":"Request limit reached!"}`))
			case "appNotFound":
				_, _ = w.Write([]byte(`{"Response":"False","Error":"Incorrect IMDb ID."}`))
			case "episodeType":
				_, _ = w.Write([]byte(`{"Title":"Ep","imdbID":"tt12343534","Type":"episode","Response":"True"}`))
			case "mismatch":
				_, _ = w.Write([]byte(`{"Title":"Wrong","imdbID":"tt99999999","Type":"movie","Response":"True"}`))
			case "malformed":
				_, _ = w.Write([]byte(`{bad-json`))
			case "trailing":
				_, _ = w.Write([]byte(`{"Title":"OK","imdbID":"tt12343534","Type":"movie","Response":"True"} {}`))
			case "oversized":
				_, _ = w.Write([]byte(`{"Title":"` + strings.Repeat("x", 2048) + `","imdbID":"tt12343534","Type":"movie","Response":"True"}`))
			}
		}))
		defer server.Close()

		for _, tc := range []struct {
			mode     string
			wantCode ErrorCode
			maxBytes int64
		}{
			{"http401", ErrorInvalidCredentials, 0},
			{"http429", ErrorRateLimited, 0},
			{"http500", ErrorUnavailable, 0},
			{"appInvalid", ErrorInvalidCredentials, 0},
			{"appEchoKey", ErrorInvalidCredentials, 0},
			{"appLimit", ErrorRateLimited, 0},
			{"appNotFound", ErrorNoResults, 0},
			{"episodeType", ErrorBadResponse, 0},
			{"mismatch", ErrorBadResponse, 0},
			{"malformed", ErrorBadResponse, 0},
			{"trailing", ErrorBadResponse, 0},
			{"oversized", ErrorBadResponse, 256},
		} {
			mode = tc.mode
			client := NewClient(server.Client())
			if tc.maxBytes > 0 {
				client.maxResponseBytes = tc.maxBytes
			}
			s := NewService(server.Client())
			s.client = client
			s.omdbURL = server.URL
			_, err := s.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", secret, true)
			var pErr *ProviderError
			if !errors.As(err, &pErr) || pErr.Code != tc.wantCode {
				t.Fatalf("mode %s expected %s, got %#v", tc.mode, tc.wantCode, err)
			}
			if strings.Contains(err.Error(), secret) {
				t.Fatalf("mode %s leaked API key in error: %v", tc.mode, err)
			}
		}

		badSvc := NewService(&http.Client{Timeout: time.Second})
		badSvc.omdbURL = "http://127.0.0.1:1/"
		_, tErr := badSvc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", secret, false)
		if tErr == nil || strings.Contains(tErr.Error(), secret) {
			t.Fatalf("transport error leaked secret: %v", tErr)
		}

		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		sCancel := NewService(server.Client())
		sCancel.omdbURL = server.URL
		if _, err := sCancel.LoadShowDetailsWithCredential(ctx, "OMDb", "tt12343534", secret, false); !errors.Is(err, context.Canceled) {
			t.Fatalf("expected context.Canceled, got %v", err)
		}
	})
}

type omdbRoundTripFunc func(*http.Request) (*http.Response, error)

func (fn omdbRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return fn(r)
}

func TestOMDbValidateAndSecretRedaction(t *testing.T) {
	secret := "omdb-validate-secret-key-901"

	t.Run("missing credential returns ErrorMissingCredentials", func(t *testing.T) {
		svc := NewService(nil)
		err := svc.Validate(context.Background(), "OMDb", "   ")
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorMissingCredentials || pe.Provider != "OMDb" {
			t.Fatalf("expected ErrorMissingCredentials, got %#v", err)
		}
	})

	t.Run("valid, HTTP 401/403, and application errors preserve typed ProviderError and scrub secret", func(t *testing.T) {
		mode := "ok"
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Query().Get("i") != "tt0111161" || r.URL.Query().Get("apikey") != secret {
				t.Errorf("unexpected validation query: %s", r.URL.RawQuery)
			}
			w.Header().Set("Content-Type", "application/json")
			switch mode {
			case "ok":
				_, _ = w.Write([]byte(`{"Title":"The Shawshank Redemption","Response":"True"}`))
			case "http401":
				http.Error(w, "unauthorized", http.StatusUnauthorized)
			case "http403":
				http.Error(w, "forbidden", http.StatusForbidden)
			case "echoInvalid":
				_, _ = fmt.Fprintf(w, `{"Response":"False","Error":"Invalid API key: %s"}`, secret)
			case "echoRateLimit":
				_, _ = fmt.Fprintf(w, `{"Response":"False","Error":"Request limit reached for %s"}`, secret)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.omdbURL = server.URL
		if err := svc.Validate(context.Background(), "OMDb", secret); err != nil {
			t.Fatalf("valid Validate() error = %v", err)
		}

		for _, tc := range []struct {
			mode       string
			wantCode   ErrorCode
			wantStatus int
		}{
			{"http401", ErrorInvalidCredentials, http.StatusUnauthorized},
			{"http403", ErrorInvalidCredentials, http.StatusForbidden},
			{"echoInvalid", ErrorInvalidCredentials, 0},
			{"echoRateLimit", ErrorRateLimited, 0},
		} {
			mode = tc.mode
			err := svc.Validate(context.Background(), "OMDb", secret)
			var pe *ProviderError
			if !errors.As(err, &pe) || pe.Code != tc.wantCode || pe.Status != tc.wantStatus || pe.Provider != "OMDb" {
				t.Fatalf("mode %s: expected code=%s status=%d, got %#v", tc.mode, tc.wantCode, tc.wantStatus, err)
			}
			if strings.Contains(err.Error(), secret) {
				t.Fatalf("mode %s leaked secret in error: %v", tc.mode, err)
			}
		}
	})

	t.Run("transport error redacts query apikey and raw secret while preserving ProviderError", func(t *testing.T) {
		httpClient := &http.Client{
			Transport: omdbRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				return nil, &url.Error{
					Op:  "Get",
					URL: r.URL.String(),
					Err: fmt.Errorf("dial failed for raw token %s", secret),
				}
			}),
		}
		svc := NewService(httpClient)
		err := svc.Validate(context.Background(), "OMDb", secret)
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorUnavailable || pe.Provider != "OMDb" {
			t.Fatalf("expected ErrorUnavailable ProviderError, got %#v", err)
		}
		if strings.Contains(err.Error(), secret) || !strings.Contains(err.Error(), "REDACTED") {
			t.Fatalf("expected redacted transport error, got %q", err.Error())
		}
	})
}

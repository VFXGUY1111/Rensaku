package metadata

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestTVmazeCapabilities(t *testing.T) {
	capabilities := NewTVmaze(nil).Capabilities()
	if !capabilities.Search || !capabilities.Seasons || !capabilities.SeasonDetails || !capabilities.EpisodeTitles || !capabilities.ShowDetails || !capabilities.ShowPeople || !capabilities.ShowEpisodes {
		t.Fatalf("unexpected capabilities: %+v", capabilities)
	}
	if capabilities.RequiresCredential {
		t.Fatal("TVmaze must not require credentials")
	}
}

func TestTVmazeSearchNormalizesResult(t *testing.T) {
	server := tvmazeTestServer(t)
	defer server.Close()

	provider := newTVmazeWithBaseURL(NewClient(server.Client()), server.URL)
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", Credentials{})
	if err != nil {
		t.Fatalf("Search() error = %v", err)
	}
	if len(hits) != 1 {
		t.Fatalf("Search() returned %d hits, want 1", len(hits))
	}
	hit := hits[0]
	if hit.ID != "42" || hit.Title != "Jujutsu Kaisen" || hit.Year != "2020" {
		t.Fatalf("unexpected hit: %+v", hit)
	}
	if hit.Summary != "A sorcerer story." || hit.SeasonCount != 2 || hit.EpisodeCount != 3 {
		t.Fatalf("unexpected normalized metadata: %+v", hit)
	}
}

func TestTVmazeEmptySearch(t *testing.T) {
	_, err := NewTVmaze(nil).Search(context.Background(), "   ", Credentials{})
	if err == nil || !strings.Contains(err.Error(), "enter a title") {
		t.Fatalf("Search() error = %v, want enter-title error", err)
	}
}

func TestTVmazeLoadsSeasonsDetailsAndEpisodes(t *testing.T) {
	server := tvmazeTestServer(t)
	defer server.Close()
	provider := newTVmazeWithBaseURL(NewClient(server.Client()), server.URL)

	seasons, err := provider.LoadSeasons(context.Background(), "42", Credentials{})
	if err != nil || len(seasons) != 2 || seasons[0] != 1 || seasons[1] != 2 {
		t.Fatalf("LoadSeasons() = %v, %v", seasons, err)
	}

	details, err := provider.LoadSeasonDetails(context.Background(), "42", Credentials{})
	if err != nil || len(details) != 2 {
		t.Fatalf("LoadSeasonDetails() = %+v, %v", details, err)
	}
	if details[0].Season != 1 || details[0].Episodes != 2 || details[0].Year != "2020" || details[0].Summary != "First season" {
		t.Fatalf("unexpected season detail: %+v", details[0])
	}

	episodes, err := provider.LoadEpisodes(context.Background(), "42", 1, Credentials{})
	if err != nil || len(episodes) != 2 || episodes[1].Number != 2 || episodes[1].Title != "For Myself" {
		t.Fatalf("LoadEpisodes() = %+v, %v", episodes, err)
	}
}

func TestTVmazeHTTPFailureIsNormalized(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "unavailable", http.StatusServiceUnavailable)
	}))
	defer server.Close()

	provider := newTVmazeWithBaseURL(NewClient(server.Client()), server.URL)
	_, err := provider.Search(context.Background(), "test", Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorBadResponse || providerError.Status != http.StatusServiceUnavailable {
		t.Fatalf("Search() error = %#v", err)
	}
}

func tvmazeTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/search/shows":
			_, _ = w.Write([]byte(`[{
				"show": {
					"id": 42,
					"name": "Jujutsu Kaisen",
					"premiered": "2020-10-03",
					"ended": "2021-03-27",
					"status": "Ended",
					"summary": "<p>A sorcerer story.</p>",
					"type": "Animation",
					"language": "Japanese",
					"genres": ["Anime"],
					"averageRuntime": 24,
					"image": {"medium": "https://example.test/poster.jpg"}
				}
			}]`))
		case "/shows/42/episodes":
			_, _ = w.Write([]byte(`[
				{"season":1,"number":1,"name":"Ryomen Sukuna","airdate":"2020-10-03"},
				{"season":1,"number":2,"name":"For Myself","airdate":"2020-10-10"},
				{"season":2,"number":1,"name":"Hidden Inventory","airdate":"2023-07-06"}
			]`))
		case "/shows/42/seasons":
			_, _ = w.Write([]byte(`[
				{"number":1,"name":"Season 1","premiereDate":"2020-10-03","endDate":"2021-03-27","summary":"<p>First season</p>","image":{"medium":"https://example.test/s1.jpg"}},
				{"number":2,"name":"Season 2","premiereDate":"2023-07-06","endDate":"2023-12-28","summary":"Second season","image":{}}
			]`))
		default:
			http.NotFound(w, r)
		}
	}))
}

func TestTVmazeLoadShowDetailsRejectsMismatchedID(t *testing.T) {
	var epCalls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/shows/42":
			// Ended show with a season missing episodeOrder: backfill would fire without the ID guard.
			_, _ = w.Write([]byte(`{"id":999,"name":"Wrong Show","type":"Animation","status":"Ended","_embedded":{"seasons":[{"id":10,"number":1,"name":"Season 1"}]}}`))
		default:
			epCalls.Add(1)
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	provider := newTVmazeWithBaseURL(NewClient(server.Client()), server.URL)
	_, snap, backfilled, err := provider.loadShowDetailsWithCounts(context.Background(), "42", nil, nil)
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorBadResponse || pe.Provider != "TVmaze" || pe.Operation != "show details" {
		t.Fatalf("expected TVmaze show details ErrorBadResponse, got %#v", err)
	}
	if pe.Err == nil || !strings.Contains(pe.Err.Error(), "requested 42, got 999") {
		t.Fatalf("expected mismatch diagnostic, got %#v", pe)
	}
	if snap != nil {
		t.Fatalf("expected nil snapshot on ID mismatch, got %+v", snap)
	}
	if len(backfilled) != 0 {
		t.Fatalf("expected no backfilled episodes on ID mismatch, got %+v", backfilled)
	}
	if got := epCalls.Load(); got != 0 {
		t.Fatalf("expected zero follow-up episode requests, got %d", got)
	}
}

func TestTVmazeLoadShowDetailsValidAndCanonicalIDs(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path != "/shows/42" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{"id":42,"name":"Jujutsu Kaisen","url":"https://www.tvmaze.com/shows/42","_embedded":{"seasons":[]}}`))
	}))
	defer server.Close()

	provider := newTVmazeWithBaseURL(NewClient(server.Client()), server.URL)
	for _, tc := range []struct {
		name string
		id   string
	}{
		{name: "exact id 42", id: "42"},
		{name: "padded leading-zero id", id: " 042 "},
	} {
		t.Run(tc.name, func(t *testing.T) {
			details, _, _, err := provider.loadShowDetailsWithCounts(context.Background(), tc.id, nil, nil)
			if err != nil {
				t.Fatalf("loadShowDetailsWithCounts(%q) error = %v", tc.id, err)
			}
			if details.ID != "42" || details.Title != "Jujutsu Kaisen" || details.Provider != "TVmaze" {
				t.Fatalf("unexpected details: %+v", details)
			}
			if details.Attribution == nil || details.Attribution.PrimaryID != "42" {
				t.Fatalf("unexpected attribution: %+v", details.Attribution)
			}
		})
	}
}

func TestTVmazeLoadShowDetailsPreservesMissingIDError(t *testing.T) {
	for _, tc := range []struct {
		name string
		body string
	}{
		{name: "zero id", body: `{"id":0,"name":"Zero Show","_embedded":{"seasons":[]}}`},
		{name: "negative id", body: `{"id":-1,"name":"Negative Show","_embedded":{"seasons":[]}}`},
		{name: "omitted id", body: `{"name":"Missing ID Show","_embedded":{"seasons":[]}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				if r.URL.Path != "/shows/42" {
					http.NotFound(w, r)
					return
				}
				_, _ = w.Write([]byte(tc.body))
			}))
			defer server.Close()

			provider := newTVmazeWithBaseURL(NewClient(server.Client()), server.URL)
			_, snap, backfilled, err := provider.loadShowDetailsWithCounts(context.Background(), "42", nil, nil)
			var pe *ProviderError
			if !errors.As(err, &pe) || pe.Code != ErrorNoResults || pe.Provider != "TVmaze" || pe.Operation != "show details" {
				t.Fatalf("expected ErrorNoResults, got %#v", err)
			}
			if snap != nil || len(backfilled) != 0 {
				t.Fatalf("expected nil snapshot and empty backfill, got snap=%+v backfilled=%+v", snap, backfilled)
			}
		})
	}
}

func TestTVmazeServiceDoesNotCacheMismatchedShowDetails(t *testing.T) {
	var returnMismatch atomic.Bool
	var showCalls, epCalls atomic.Int32
	returnMismatch.Store(true)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/shows/42":
			showCalls.Add(1)
			if returnMismatch.Load() {
				_, _ = w.Write([]byte(`{"id":999,"name":"Wrong Show","status":"Ended","_embedded":{"seasons":[{"id":10,"number":1,"name":"Season 1"}]}}`))
				return
			}
			_, _ = w.Write([]byte(`{"id":42,"name":"Valid Show 42","status":"Ended","url":"https://www.tvmaze.com/shows/42","_embedded":{"seasons":[{"id":10,"number":1,"name":"Season 1"}]}}`))
		case "/shows/42/episodes":
			epCalls.Add(1)
			_, _ = w.Write([]byte(`[{"id":100,"season":1,"number":1,"type":"regular","airdate":"2020-10-03"}]`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tvmazeURL = server.URL
	cache, _, _ := svc.ensureShowStateFor("tvmaze")

	_, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false)
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
		t.Fatalf("expected ErrorBadResponse on mismatched response, got %#v", err)
	}
	if got := epCalls.Load(); got != 0 {
		t.Fatalf("expected zero episode backfill calls on mismatch, got %d", got)
	}
	if _, ok := cache.Get("seasoncounts:tvmaze:42"); ok {
		t.Fatal("expected seasoncounts:tvmaze:42 to remain empty after mismatch")
	}

	returnMismatch.Store(false)
	details, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false)
	if err != nil {
		t.Fatalf("expected valid retry to succeed, got %v", err)
	}
	if showCalls.Load() != 2 {
		t.Fatalf("expected mismatch not to be cached (showCalls=%d, want 2)", showCalls.Load())
	}
	if details.ID != "42" || details.Title != "Valid Show 42" || details.Attribution == nil || details.Attribution.PrimaryID != "42" {
		t.Fatalf("unexpected valid details: %+v", details)
	}
	rawSnap, ok := cache.Get("seasoncounts:tvmaze:42")
	if !ok {
		t.Fatal("expected seasoncounts:tvmaze:42 to be cached after valid response")
	}
	if snap, castOK := rawSnap.(tvmazeSeasonCountSnapshot); !castOK || snap.ShowID != "42" {
		t.Fatalf("unexpected cached season-count snapshot: %#v", rawSnap)
	}
	if epCalls.Load() != 1 {
		t.Fatalf("expected exactly 1 ended-show backfill call after valid response, got %d", epCalls.Load())
	}

	cachedDetails, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false)
	if err != nil || cachedDetails.Title != "Valid Show 42" || showCalls.Load() != 2 {
		t.Fatalf("expected valid result to be cached (calls=%d, err=%v, details=%+v)", showCalls.Load(), err, cachedDetails)
	}
}

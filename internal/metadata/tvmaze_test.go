package metadata

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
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

package metadata

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestKitsuSearchAndSeasonDetails(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Accept"); got != "application/vnd.api+json" {
			t.Fatalf("Accept = %q", got)
		}
		w.Header().Set("Content-Type", "application/vnd.api+json")
		switch r.URL.Path {
		case "/anime":
			if r.URL.Query().Get("filter[text]") != "Jujutsu Kaisen" || r.URL.Query().Get("page[limit]") != "20" {
				t.Fatalf("query = %s", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(`{"data":[{"id":"1","type":"anime","attributes":{"canonicalTitle":"Jujutsu Kaisen 2nd Season","titles":{"en":"Jujutsu Kaisen Season 2","en_jp":"Jujutsu Kaisen 2nd Season"},"synopsis":"A story","startDate":"2023-07-06","endDate":"2023-12-28","status":"finished","subtype":"TV","episodeCount":23,"episodeLength":24,"posterImage":{"large":"https://example.test/s2.jpg"}}},{"id":"2","type":"anime","attributes":{"canonicalTitle":"Movie","subtype":"movie","episodeCount":1}}]}`))
		case "/anime/1":
			_, _ = w.Write([]byte(`{"data":{"id":"1","type":"anime","attributes":{"canonicalTitle":"Jujutsu Kaisen 2nd Season","titles":{"en":"Jujutsu Kaisen Season 2"},"synopsis":"A story","startDate":"2023-07-06","endDate":"2023-12-28","status":"finished","subtype":"TV","episodeCount":3,"episodeLength":24,"posterImage":{"original":"https://example.test/original.jpg"}}}}`))
		case "/anime/1/episodes":
			if r.URL.Query().Get("page[limit]") != "20" {
				t.Fatalf("episode query = %s", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(`{"data":[{"id":"e2","attributes":{"number":2,"canonicalTitle":"Hidden Inventory, Part 2"}},{"id":"e1","attributes":{"number":1,"canonicalTitle":"Hidden Inventory"}},{"id":"e3","attributes":{"number":3,"titles":{"en":"Hidden Inventory, Part 3"}}}],"links":{"next":null}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", Credentials{})
	if err != nil || len(hits) != 2 {
		t.Fatalf("Search() = %+v, %v", hits, err)
	}
	if hits[1].MediaType != "Movie" {
		t.Fatalf("movie hit was not retained: %+v", hits[1])
	}
	if hits[0].Title != "Jujutsu Kaisen Season 2" || hits[0].Year != "2023" || hits[0].Poster != "https://example.test/s2.jpg" || hits[0].EpisodeCount != 23 || hits[0].Runtime != 24 {
		t.Fatalf("unexpected hit: %+v", hits[0])
	}
	seasons, err := provider.LoadSeasons(context.Background(), "1", Credentials{})
	if err != nil || len(seasons) != 1 || seasons[0] != 2 {
		t.Fatalf("LoadSeasons() = %v, %v", seasons, err)
	}
	details, err := provider.LoadSeasonDetails(context.Background(), "1", Credentials{})
	if err != nil || len(details) != 1 || details[0].Season != 2 || details[0].Episodes != 3 || details[0].Poster != "https://example.test/original.jpg" {
		t.Fatalf("LoadSeasonDetails() = %+v, %v", details, err)
	}
	episodes, err := provider.LoadEpisodes(context.Background(), "1", 2, Credentials{})
	if err != nil || len(episodes) != 3 || episodes[0].Title != "Hidden Inventory" || episodes[2].Title != "Hidden Inventory, Part 3" {
		t.Fatalf("LoadEpisodes() = %+v, %v", episodes, err)
	}
}

func TestKitsuTitleFallbackSeasonParsingAndPosterFallback(t *testing.T) {
	var attributes kitsuAttributes
	attributes.CanonicalTitle = "Canonical"
	attributes.Titles.EnglishJapanese = "Anime Part 2"
	attributes.PosterImage.Medium = "https://example.test/medium.jpg"
	if got := preferredKitsuTitle(attributes); got != "Anime Part 2" {
		t.Fatalf("title = %q", got)
	}
	if got := kitsuSeasonNumber(attributes); got != 2 {
		t.Fatalf("season = %d", got)
	}
	if got := attributes.PosterImage.best(); got != "https://example.test/medium.jpg" {
		t.Fatalf("poster = %q", got)
	}
	attributes.Titles.EnglishJapanese = "Anime Cour 3"
	if got := kitsuSeasonNumber(attributes); got != 3 {
		t.Fatalf("cour = %d", got)
	}
}

func TestKitsuValidationAndSeasonMismatch(t *testing.T) {
	provider := NewKitsu(NewClient(nil))
	if _, err := provider.Search(context.Background(), " ", Credentials{}); err == nil {
		t.Fatal("expected empty-query error")
	}
	if _, err := provider.LoadSeasons(context.Background(), "bad", Credentials{}); err == nil {
		t.Fatal("expected invalid-ID error")
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/vnd.api+json")
		if r.URL.Path != "/anime/1" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{"data":{"id":"1","type":"anime","attributes":{"canonicalTitle":"Test Season 2","titles":{"en":"Test Season 2"},"episodeCount":3}}}`))
	}))
	defer server.Close()

	provider = newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
	_, err := provider.LoadEpisodes(context.Background(), "1", 1, Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorNoEpisodes || !strings.Contains(providerError.Error(), "represents season 2") {
		t.Fatalf("LoadEpisodes() error = %#v", err)
	}
}

func TestKitsuNoResultsAndHTTPFailure(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.RawQuery, url.QueryEscape("failure")) {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/vnd.api+json")
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer server.Close()
	provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
	if _, err := provider.Search(context.Background(), "empty", Credentials{}); err == nil {
		t.Fatal("expected no-results error")
	}
	_, err := provider.Search(context.Background(), "failure", Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorBadResponse || providerError.Status != http.StatusServiceUnavailable || providerError.Provider != "Kitsu" {
		t.Fatalf("HTTP error = %#v", err)
	}
}

func TestKitsuMissingEpisodeCount(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/vnd.api+json")
		_, _ = w.Write([]byte(`{"data":{"id":"1","type":"anime","attributes":{"canonicalTitle":"Test","episodeCount":0}}}`))
	}))
	defer server.Close()
	provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
	_, err := provider.LoadSeasonDetails(context.Background(), "1", Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorNoSeasons {
		t.Fatalf("missing count error = %#v", err)
	}
}

package metadata

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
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

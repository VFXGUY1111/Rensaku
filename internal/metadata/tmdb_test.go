package metadata

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestTMDBCapabilitiesAndMissingCredential(t *testing.T) {
	provider := NewTMDB(nil)
	capabilities := provider.Capabilities()
	if !capabilities.Search || !capabilities.EpisodeTitles || !capabilities.RequiresCredential {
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

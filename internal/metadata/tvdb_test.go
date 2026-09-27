package metadata

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestTVDBCapabilitiesAndMissingCredential(t *testing.T) {
	provider := NewTVDB(nil)
	capabilities := provider.Capabilities()
	if !capabilities.Search || !capabilities.SeasonDetails || !capabilities.EpisodeTitles || !capabilities.RequiresCredential {
		t.Fatalf("unexpected capabilities: %+v", capabilities)
	}
	_, err := provider.Search(context.Background(), "test", Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorMissingCredentials {
		t.Fatalf("unexpected error: %#v", err)
	}
}

func TestTVDBWorkflowAndTokenReuse(t *testing.T) {
	var logins atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/login" {
			logins.Add(1)
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["apikey"] != "key" {
				t.Fatalf("invalid login body: %v, %#v", err, body)
			}
			_, _ = w.Write([]byte(`{"data":{"token":"token"}}`))
			return
		}
		if r.Header.Get("Authorization") != "Bearer token" {
			t.Fatalf("missing bearer token")
		}
		switch r.URL.Path {
		case "/search":
			if r.URL.Query().Get("type") != "" {
				t.Fatalf("search should not force series type")
			}
			_, _ = w.Write([]byte(`{"data":[{"tvdb_id":"123","name":"Jujutsu Kaisen","year":"2020","image_url":"https://example.test/poster.jpg","overview":"Story","primary_language":"jpn","type":"series","status":"Continuing"}]}`))
		case "/series/123/translations/eng":
			_, _ = w.Write([]byte(`{"data":{"name":"Jujutsu Kaisen","overview":"English story"}}`))
		case "/series/123/episodes/default/eng":
			_, _ = w.Write([]byte(`{"data":{"episodes":[{"seasonNumber":0,"number":1,"name":"Special"},{"id":102,"seasonNumber":1,"number":2,"name":"For Myself","aired":"2020-10-10"},{"id":101,"seasonNumber":1,"number":1,"name":"Ryomen Sukuna","aired":"2020-10-03"}]},"links":{"next":null}}`))
		case "/series/123/episodes/absolute":
			_, _ = w.Write([]byte(`{"data":{"episodes":[{"id":101,"number":25},{"id":102,"number":26}]},"links":{"next":null}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	provider := newTVDBWithBaseURL(NewClient(server.Client()), server.URL)
	credentials := Credentials{APIKey: "key"}
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", credentials)
	if err != nil || len(hits) != 1 || hits[0].ID != "123" || hits[0].Year != "2020" {
		t.Fatalf("search = %+v, %v", hits, err)
	}
	if hits[0].Title != "Jujutsu Kaisen" || hits[0].Summary != "English story" || hits[0].Language != "eng" {
		t.Fatalf("English translation was not applied: %+v", hits[0])
	}
	details, err := provider.LoadSeasonDetails(context.Background(), "123", credentials)
	if err != nil || len(details) != 1 || details[0].Season != 1 || details[0].Episodes != 2 {
		t.Fatalf("details = %+v, %v", details, err)
	}
	episodes, err := provider.LoadEpisodes(context.Background(), "123", 1, credentials)
	if err != nil || len(episodes) != 2 || episodes[0].Number != 1 || episodes[0].AbsoluteEpisode != 25 || episodes[1].AbsoluteEpisode != 26 || episodes[1].Title != "For Myself" {
		t.Fatalf("episodes = %+v, %v", episodes, err)
	}
	if logins.Load() != 1 {
		t.Fatalf("login count = %d, want 1", logins.Load())
	}
}

func TestTVDBInvalidCredential(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { http.Error(w, "invalid", http.StatusUnauthorized) }))
	defer server.Close()
	provider := newTVDBWithBaseURL(NewClient(server.Client()), server.URL)
	err := provider.Validate(context.Background(), Credentials{APIKey: "bad"})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorInvalidCredentials {
		t.Fatalf("unexpected error: %#v", err)
	}
}

func TestTVDBSearchFallsBackWhenEnglishTranslationFails(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/login":
			_, _ = w.Write([]byte(`{"data":{"token":"token"}}`))
		case "/search":
			if r.URL.Query().Get("type") != "" {
				t.Fatalf("search should not force series type")
			}
			_, _ = w.Write([]byte(`{"data":[{"tvdb_id":"123","name":"呪術廻戦","year":"2020","overview":"日本語","primary_language":"jpn"}]}`))
		case "/series/123/translations/eng":
			http.Error(w, "missing", http.StatusNotFound)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	provider := newTVDBWithBaseURL(NewClient(server.Client()), server.URL)
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", Credentials{APIKey: "key"})
	if err != nil || len(hits) != 1 {
		t.Fatalf("search = %+v, %v", hits, err)
	}
	if hits[0].Title != "呪術廻戦" || hits[0].Summary != "日本語" || hits[0].Language != "jpn" {
		t.Fatalf("original metadata fallback was not preserved: %+v", hits[0])
	}
}

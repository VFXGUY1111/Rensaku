package metadata

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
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
			if r.URL.Query().Get("type") != "series" {
				t.Fatalf("search type = %q", r.URL.Query().Get("type"))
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

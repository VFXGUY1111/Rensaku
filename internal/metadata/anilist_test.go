package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAniListSearchAndSeasonDetails(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Fatalf("method = %s", r.Method)
		}
		var request struct {
			Query     string         `json:"query"`
			Variables map[string]any `json:"variables"`
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatal(err)
		}
		w.Header().Set("Content-Type", "application/json")
		if _, ok := request.Variables["search"]; ok {
			if !strings.Contains(request.Query, "type: ANIME") {
				t.Fatal("search is not restricted to anime")
			}
			_, _ = w.Write([]byte(`{"data":{"Page":{"media":[{"id":113415,"title":{"romaji":"Jujutsu Kaisen","english":"Jujutsu Kaisen","native":"呪術廻戦"},"format":"TV","status":"FINISHED","genres":["Action","Supernatural"],"countryOfOrigin":"JP","description":"<b>Story</b><br>More","seasonYear":2020,"episodes":24,"duration":24,"startDate":{"year":2020,"month":10,"day":3},"endDate":{"year":2021,"month":3,"day":27},"coverImage":{"large":"https://example.test/poster.jpg"}},{"id":1,"title":{"english":"Anime Movie"},"format":"MOVIE","episodes":1}]}}}`))
			return
		}
		_, _ = w.Write([]byte(`{"data":{"Media":{"id":113415,"title":{"english":"Jujutsu Kaisen Season 2","romaji":"Jujutsu Kaisen 2nd Season"},"format":"TV","seasonYear":2023,"episodes":2,"description":"Story","startDate":{"year":2020,"month":10,"day":3},"endDate":{"year":2021,"month":3,"day":27},"coverImage":{"large":"https://example.test/poster.jpg"},"streamingEpisodes":[{"title":"Episode 2 - For Myself","site":"Crunchyroll"},{"title":"Episode 1 - Ryomen Sukuna","site":"Crunchyroll"}]}}}`))
	}))
	defer server.Close()
	provider := newAniListWithURL(NewClient(server.Client()), server.URL)
	hits, err := provider.Search(context.Background(), "Jujutsu Kaisen", Credentials{})
	if err != nil || len(hits) != 2 {
		t.Fatalf("search = %+v, %v", hits, err)
	}
	if hits[1].MediaType != "Movie" {
		t.Fatalf("movie hit was not retained: %+v", hits[1])
	}
	if hits[0].Title != "Jujutsu Kaisen" || hits[0].Summary != "Story More" || hits[0].EpisodeCount != 24 || hits[0].MediaType != "TV" {
		t.Fatalf("unexpected hit: %+v", hits[0])
	}
	details, err := provider.LoadSeasonDetails(context.Background(), "113415", Credentials{})
	if err != nil || len(details) != 1 || details[0].Season != 2 || details[0].Episodes != 2 || details[0].Year != "2023" {
		t.Fatalf("details = %+v, %v", details, err)
	}
	episodes, err := provider.LoadEpisodes(context.Background(), "113415", 2, Credentials{})
	if err != nil || len(episodes) != 2 || episodes[0].Number != 1 || episodes[0].Title != "Ryomen Sukuna" || episodes[1].Number != 2 || episodes[1].Title != "For Myself" {
		t.Fatalf("episodes = %+v, %v", episodes, err)
	}
}

func TestAniListTitleFallbackAndUnavailableEpisodes(t *testing.T) {
	var title struct {
		Romaji  string `json:"romaji"`
		English string `json:"english"`
		Native  string `json:"native"`
	}
	title.English = "JUJUTSU KAISEN"
	title.Romaji = "Jujutsu Kaisen"
	title.Native = "呪術廻戦"
	if got := preferredAniListTitle(title); got != "Jujutsu Kaisen" {
		t.Fatalf("uppercase English title fallback = %q", got)
	}

	title.English = "Jujutsu Kaisen Season 3: The Culling Game Part 1"
	title.Romaji = "Jujutsu Kaisen 3rd Season"
	if got := aniListSeasonNumber(title); got != 3 {
		t.Fatalf("season number = %d, want 3", got)
	}
	if got := preferredAniListTitle(title); got != "Jujutsu Kaisen Season 3: The Culling Game Part 1" {
		t.Fatalf("normally cased English title = %q", got)
	}

	title.English = "JUJUTSU KAISEN Season 2"
	title.Romaji = "Jujutsu Kaisen 2nd Season"
	if got := preferredAniListTitle(title); got != "Jujutsu Kaisen Season 2" {
		t.Fatalf("uppercase Season 2 title fallback = %q", got)
	}
	if !isUppercaseAniListBaseTitle("JUJUTSU KAISEN Season 3: The Culling Game Part 1") {
		t.Fatal("uppercase base title detection failed")
	}
	title.English = "JUJUTSU KAISEN Season 3: The Culling Game Part 1"
	title.Romaji = "Jujutsu Kaisen: Shimetsu Kaiyuu - Zenpen"
	if got := preferredAniListTitle(title); got != "Jujutsu Kaisen Season 3: The Culling Game Part 1" {
		t.Fatalf("Season 3 English wording merge = %q", got)
	}
	if isUppercaseAniListBaseTitle("Jujutsu Kaisen Season 2") {
		t.Fatal("normally cased base title was treated as uppercase")
	}

	title.English = ""
	title.Romaji = "Jujutsu Kaisen 2nd Season"
	if got := aniListSeasonNumber(title); got != 2 {
		t.Fatalf("ordinal season number = %d, want 2", got)
	}
	if number, episodeTitle, ok := parseAniListEpisodeTitle("Episode 2 - For Myself"); !ok || number != 2 || episodeTitle != "For Myself" {
		t.Fatalf("parsed episode = %d, %q, %v", number, episodeTitle, ok)
	}
}

func TestAniListGraphQLError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"errors":[{"message":"rate limited"}]}`))
	}))
	defer server.Close()
	provider := newAniListWithURL(NewClient(server.Client()), server.URL)
	_, err := provider.Search(context.Background(), "test", Credentials{})
	if err == nil {
		t.Fatal("expected GraphQL error")
	}
}

func TestAniListRejectsMismatchedStreamingEpisodeCount(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		episodes := make([]map[string]string, 24)
		for index := range episodes {
			episodes[index] = map[string]string{"title": fmt.Sprintf("Episode %d - Title %d", index+1, index+1)}
		}
		response := map[string]any{"data": map[string]any{"Media": map[string]any{
			"id":     145064,
			"title":  map[string]string{"english": "JUJUTSU KAISEN Season 2", "romaji": "Jujutsu Kaisen 2nd Season"},
			"format": "TV", "episodes": 23, "streamingEpisodes": episodes,
		}}}
		if err := json.NewEncoder(w).Encode(response); err != nil {
			t.Fatal(err)
		}
	}))
	defer server.Close()

	provider := newAniListWithURL(NewClient(server.Client()), server.URL)
	_, err := provider.LoadEpisodes(context.Background(), "145064", 2, Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorBadResponse || !strings.Contains(providerError.Error(), "returned 24 streaming episode titles, but this entry contains 23 episodes") {
		t.Fatalf("unexpected error: %#v", err)
	}
}

func TestAniListRejectsIncompleteEpisodeNumbering(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"Media":{"id":1,"title":{"english":"Test Season 2"},"episodes":2,"streamingEpisodes":[{"title":"Episode 1 - One"},{"title":"Episode 3 - Three"}]}}}`))
	}))
	defer server.Close()

	provider := newAniListWithURL(NewClient(server.Client()), server.URL)
	_, err := provider.LoadEpisodes(context.Background(), "1", 2, Credentials{})
	providerError, ok := err.(*ProviderError)
	if !ok || providerError.Code != ErrorBadResponse || !strings.Contains(providerError.Error(), "expected episode 2, received episode 3") {
		t.Fatalf("unexpected error: %#v", err)
	}
}

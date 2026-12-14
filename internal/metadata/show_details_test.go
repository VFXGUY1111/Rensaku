package metadata

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestShowDetailsUnifiedQueryMappingAndSanitization(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("method = %s", r.Method)
		}
		var req struct {
			Query     string `json:"query"`
			Variables struct {
				ID int `json:"id"`
			} `json:"variables"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
		}
		if req.Variables.ID != 42 {
			t.Errorf("id = %d", req.Variables.ID)
		}
		if strings.Contains(req.Query, "siteUrl") {
			t.Errorf("query should not request unused siteUrl")
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
		  "data": {
		    "Media": {
		      "id": 42,
		      "idMal": 900,
		      "title": {"romaji": "Example", "english": "Example", "native": "例"},
		      "synonyms": ["Ex", "  "],
		      "season": "FALL",
		      "seasonYear": 2023,
		      "source": "MANGA",
		      "countryOfOrigin": "JP",
		      "isAdult": false,
		      "averageScore": 87,
		      "meanScore": 86,
		      "popularity": 250000,
		      "favourites": 12000,
		      "startDate": {"year": 2023, "month": 10, "day": 1},
		      "endDate": {"year": 2023, "month": 12, "day": 24},
		      "nextAiringEpisode": {"episode": 13, "airingAt": 1766000000},
		      "description": "First<br><br><br></p><p>Second</p><p>Third",
		      "coverImage": {"extraLarge": "https://s4.anilist.co/cover.jpg"},
		      "bannerImage": "https://s4.anilist.co/banner.jpg",
		      "genres": null,
		      "studios": {
		        "edges": [
		          {"isMain": true, "node": {"name": "MAPPA", "isAnimationStudio": true}},
		          {"isMain": false, "node": {"name": "TOHO animation", "isAnimationStudio": false}},
		          {"isMain": false, "node": {"name": "MAPPA", "isAnimationStudio": true}}
		        ]
		      },
		      "tags": [
		        {"name": "Urban Fantasy", "rank": 92, "category": "Setting", "isMediaSpoiler": false},
		        {"name": "Major Twist", "rank": 74, "category": "Plot", "isMediaSpoiler": true}
		      ],
		      "rankings": [
		        {"rank": 2, "type": "RATED", "format": "TV", "year": 2023, "season": "FALL", "allTime": false, "context": "highest rated in fall 2023"}
		      ],
		      "externalLinks": [
		        {"site": "Bad", "type": "INFO", "url": "javascript:alert(1)"},
		        {"site": "PlainHTTP", "type": "INFO", "url": "http://example.org"},
		        {"site": "Official Site", "type": "INFO", "language": "Japanese", "url": "https://example.org/anime"},
		        {"site": "Official Site", "type": "INFO", "language": "Japanese", "url": "https://example.org/anime"}
		      ],
		      "trailer": {"id": "O6qVieflwqs", "site": "youtube", "thumbnail": "https://i.ytimg.com/vi/O6qVieflwqs/hqdefault.jpg"},
		      "stats": {
		        "scoreDistribution": [{"score": 90, "amount": 5000}, {"score": 70, "amount": 1200}],
		        "statusDistribution": [{"status": "COMPLETED", "amount": 90000}, {"status": "CURRENT", "amount": 15000}]
		      },
		      "airingSchedule": {"nodes": [{"episode": 2, "airingAt": 1696723200}, {"episode": 1, "airingAt": 1696118400}]},
		      "streamingEpisodes": [
		        {"title": "Episode 1 - Awakening", "thumbnail": "https://img.example.org/ep1.jpg", "url": "https://crunchyroll.example.org/ep1", "site": "Crunchyroll"},
		        {"title": "Episode 2 - Untrusted URLs", "thumbnail": "http://insecure.example.org/ep2.jpg", "url": "javascript:alert(1)", "site": "Crunchyroll"}
		      ],
		      "characters": {
		        "pageInfo": {"total": 44},
		        "edges": [
		          {
		            "role": "MAIN",
		            "node": {"id": 7, "name": {"full": "Hero Name", "native": "主人公"}, "image": {"large": "https://s4.anilist.co/char7.jpg"}},
		            "voiceActors": [{"id": 77, "name": {"full": "JP VA", "native": "声優"}, "image": {"large": "https://s4.anilist.co/va77.jpg"}}]
		          }
		        ]
		      },
		      "relations": {
		        "edges": [
		          {"relationType": "SEQUEL", "node": {"id": 43, "type": "ANIME", "format": "TV", "seasonYear": 2024, "episodes": 12, "title": {"english": "Example 2"}}},
		          {"relationType": "SOURCE", "node": {"id": 901, "type": "MANGA", "format": "MANGA", "title": {"english": "Example Manga"}}}
		        ]
		      },
		      "recommendations": {
		        "nodes": [
		          {"rating": 140, "mediaRecommendation": {"id": 88, "type": "ANIME", "format": "TV", "seasonYear": 2022, "averageScore": 85, "title": {"english": "Similar Anime"}, "coverImage": {"large": "https://s4.anilist.co/rec88.jpg"}}},
		          {"rating": 20, "mediaRecommendation": {"id": 89, "type": "MANGA", "title": {"english": "Ignored Manga Rec"}}}
		        ]
		      }
		    }
		  }
		}`))
	}))
	defer server.Close()

	p := newAniListWithURL(NewClient(server.Client()), server.URL)
	result, err := p.LoadShowDetails(context.Background(), "42")
	if err != nil {
		t.Fatal(err)
	}
	if result.ID != "42" || result.IDMal != 900 || result.CountryOfOrigin != "JP" || result.SeasonYear != 2023 || result.StartDate != "2023-10-01" {
		t.Fatalf("wrong identity/fields: %+v", result)
	}
	if result.Genres == nil || len(result.Synonyms) != 1 {
		t.Fatalf("unexpected genres/synonyms: %+v", result)
	}
	if len(result.Studios) != 1 || result.Studios[0] != "MAPPA" || len(result.Producers) != 1 || result.Producers[0] != "TOHO animation" {
		t.Fatalf("studios=%v producers=%v", result.Studios, result.Producers)
	}
	if len(result.Tags) != 2 || result.Tags[0].IsSpoiler || !result.Tags[1].IsSpoiler {
		t.Fatalf("tags=%+v", result.Tags)
	}
	if len(result.Rankings) != 1 || result.Rankings[0].Season != "FALL" {
		t.Fatalf("rankings=%+v", result.Rankings)
	}
	if len(result.Links) != 1 || result.Links[0].Site != "Official Site" || result.Links[0].Language != "Japanese" {
		t.Fatalf("links=%+v", result.Links)
	}
	if result.TrailerURL != "https://www.youtube.com/watch?v=O6qVieflwqs" || result.TrailerThumbnail == "" {
		t.Fatalf("trailer url=%q thumb=%q", result.TrailerURL, result.TrailerThumbnail)
	}
	if len(result.ScoreDistribution) != 2 || result.ScoreDistribution[0].Score != 70 || len(result.StatusDistribution) != 2 {
		t.Fatalf("stats scores=%+v status=%+v", result.ScoreDistribution, result.StatusDistribution)
	}
	if result.NextAiring == nil || result.NextAiring.Episode != 13 || result.NextAiring.AiringAt != 1766000000 {
		t.Fatalf("nextAiring=%+v", result.NextAiring)
	}
	if len(result.StreamingEpisodes) != 2 || result.StreamingEpisodes[0].URL != "https://crunchyroll.example.org/ep1" || result.StreamingEpisodes[1].URL != "" || result.StreamingEpisodes[1].Thumbnail != "" {
		t.Fatalf("streamingEpisodes=%+v", result.StreamingEpisodes)
	}
	if len(result.FeaturedCharacters) != 1 || len(result.FeaturedCharacters[0].VoiceActors) != 1 {
		t.Fatalf("featuredCharacters=%+v", result.FeaturedCharacters)
	}
	if len(result.AiringSchedule) != 2 || result.AiringSchedule[0].Episode != 1 || result.AiringSchedule[1].Episode != 2 {
		t.Fatalf("airingSchedule=%+v", result.AiringSchedule)
	}
	if len(result.Related) != 2 || result.Related[0].MediaType != "ANIME" || result.Related[1].MediaType != "MANGA" || result.Related[1].URL != "https://anilist.co/manga/901" {
		t.Fatalf("related=%+v", result.Related)
	}
	if len(result.Recommendations) != 1 || result.Recommendations[0].ID != "88" {
		t.Fatalf("recommendations=%+v", result.Recommendations)
	}
	if strings.Contains(result.Description, "\n\n\n") || !strings.Contains(result.Description, "First\n\nSecond") {
		t.Errorf("unexpected description spacing: %q", result.Description)
	}
	if result.URL != "https://anilist.co/anime/42" {
		t.Errorf("unexpected URL %q", result.URL)
	}
}

func TestShowDetailsRejectsInvalidMismatchedAndUnsupportedProviders(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"Media":{"id":99,"title":{"romaji":"Wrong"}}}}`))
	}))
	defer server.Close()
	p := newAniListWithURL(NewClient(server.Client()), server.URL)
	for _, id := range []string{"", "abc", "-1", "0"} {
		if _, err := p.LoadShowDetails(context.Background(), id); err == nil {
			t.Errorf("accepted invalid ID %q", id)
		}
	}
	if _, err := p.LoadShowDetails(context.Background(), "42"); err == nil {
		t.Fatal("accepted mismatched media ID")
	}

	svc := NewService(server.Client())
	svc.aniListURL = server.URL
	for _, provider := range []string{"MyAnimeList", "TVmaze", "Kitsu", ""} {
		_, err := svc.LoadShowDetails(context.Background(), provider, "42", false)
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorUnsupported {
			t.Fatalf("provider %q expected ErrorUnsupported, got %#v", provider, err)
		}
	}
}

func TestShowDetailsGraphQLErrorsAndCancellation(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"errors":[{"message":"Not available"}]}`))
	}))
	defer server.Close()
	p := newAniListWithURL(NewClient(server.Client()), server.URL)
	if _, err := p.LoadShowDetails(context.Background(), "42"); err == nil {
		t.Fatal("accepted GraphQL error")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := p.LoadShowDetails(ctx, "42"); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestShowDetailsTrailerAndURLValidation(t *testing.T) {
	if got := safeShowTrailerURL("youtube", "O6qVieflwqs"); got != "https://www.youtube.com/watch?v=O6qVieflwqs" {
		t.Fatalf("youtube trailer = %q", got)
	}
	if got := safeShowTrailerURL("dailymotion", "x8abc12"); got != "https://www.dailymotion.com/video/x8abc12" {
		t.Fatalf("dailymotion trailer = %q", got)
	}
	for _, bad := range [][2]string{{"youtube", "../bad"}, {"youtube", "x"}, {"vimeo", "123456"}, {"", "O6qVieflwqs"}} {
		if got := safeShowTrailerURL(bad[0], bad[1]); got != "" {
			t.Fatalf("accepted unsafe trailer %v -> %q", bad, got)
		}
	}
	for _, badURL := range []string{"http://example.com/a.jpg", "javascript:alert(1)", "https://user:pass@example.com/a.jpg", ""} {
		if got := safeShowImageURL(badURL); got != "" {
			t.Fatalf("accepted unsafe image URL %q -> %q", badURL, got)
		}
	}
}

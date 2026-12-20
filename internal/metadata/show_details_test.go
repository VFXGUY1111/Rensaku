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
	for _, provider := range []string{"TheTVDB", "Kitsu", "OMDb", "AniDB", ""} {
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
func TestTVmazeNativeShowDetailsEpisodesAndCastCrew(t *testing.T) {
	var showCalls, epCalls, castCalls, crewCalls int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/shows/48450":
			showCalls++
			if !strings.Contains(r.URL.RawQuery, "embed[]=seasons") || strings.Contains(r.URL.RawQuery, "embed[]=episodes") {
				t.Fatalf("expected lightweight season-only embed, got %s", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(`{
				"id": 48450,
				"url": "http://www.tvmaze.com/shows/48450/jujutsu-kaisen",
				"name": "Jujutsu Kaisen",
				"type": "Animation",
				"language": "Japanese",
				"genres": ["Action", "Anime"],
				"status": "Running",
				"averageRuntime": 24,
				"premiered": "2020-10-03",
				"officialSite": "http://insecure-official.example.com",
				"schedule": {"time": "01:25", "days": ["Friday"]},
				"rating": {"average": 8.6},
				"network": {"name": "MBS", "country": {"name": "Japan", "code": "JP"}},
				"externals": {"thetvdb": 377543, "imdb": "tt12343534"},
				"image": {"medium": "http://static.tvmaze.com/m.jpg", "original": "http://static.tvmaze.com/o.jpg"},
				"summary": "<p>First paragraph.</p><p>Second paragraph.</p>",
				"_embedded": {
					"seasons": [
						{"id": 101, "number": 1, "name": "Season 1", "episodeOrder": 24, "premiereDate": "2020-10-03", "endDate": "2021-03-27", "image": {"original": "http://static.tvmaze.com/s1.jpg"}, "summary": "<p>S1</p>"},
						{"id": 102, "number": 2, "name": "Season 2", "episodeOrder": 23, "premiereDate": "2023-07-06", "endDate": "2023-12-28"}
					],
					"nextepisode": {"season": 3, "number": 1, "airstamp": "2026-01-09T15:26:00+00:00"}
				}
			}`))
		case "/seasons/102/episodes":
			epCalls++
			_, _ = w.Write([]byte(`[
				{"id": 2001, "url": "http://www.tvmaze.com/episodes/2001", "name": "Hidden Inventory", "season": 2, "number": 1, "type": "regular", "airdate": "2023-07-06", "airstamp": "2023-07-06T14:56:00+00:00", "runtime": 24, "rating": {"average": 8.8}, "image": {"medium": "http://static.tvmaze.com/ep1.jpg"}, "summary": "<p>Gojo's past.</p>"}
			]`))
		case "/shows/48450/cast":
			castCalls++
			_, _ = w.Write([]byte(`[
				{"person": {"id": 9, "name": "Yuichi Nakamura", "image": {"medium": "http://static.tvmaze.com/actor.jpg"}}, "character": {"id": 99, "name": "Satoru Gojo", "image": {"medium": "http://static.tvmaze.com/gojo.jpg"}}, "voice": true, "self": false}
			]`))
		case "/shows/48450/crew":
			crewCalls++
			_, _ = w.Write([]byte(`[
				{"type": "Creator", "person": {"id": 88, "name": "Gege Akutami", "image": {"medium": "http://static.tvmaze.com/gege.jpg"}}}
			]`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tvmazeURL = server.URL

	details, err := svc.LoadShowDetails(context.Background(), "TVmaze", "48450", false)
	if err != nil {
		t.Fatal(err)
	}
	if details.Provider != "TVmaze" || details.Score != 8.6 || details.ScoreScale != 10 || len(details.Seasons) != 2 || details.Episodes != 47 {
		t.Fatalf("unexpected details: %+v", details)
	}
	if details.Poster != "https://static.tvmaze.com/m.jpg" {
		t.Fatalf("expected TVmaze HTTPS medium poster first, got %q", details.Poster)
	}
	if details.Seasons[0].Poster != "https://static.tvmaze.com/s1.jpg" {
		t.Fatalf("expected season fallback to original HTTPS poster, got %q", details.Seasons[0].Poster)
	}
	// Arbitrary http officialSite must NOT be blindly upgraded to https; IMDb should remain safe https.
	if len(details.Links) != 1 || details.Links[0].Site != "IMDb" {
		t.Fatalf("expected only safe IMDb link (http officialSite omitted), got %+v", details.Links)
	}
	if details.Attribution == nil || !details.Attribution.Sections["episodes"].Supported || details.Attribution.Sections["related"].Supported {
		t.Fatalf("unexpected attribution: %+v", details.Attribution)
	}

	// Lazy episode load only fetches focused Season 2; repeated call hits cache.
	eps, err := svc.LoadShowEpisodes(context.Background(), "TVmaze", "48450", "102", 2, false)
	if err != nil || len(eps.Episodes) != 1 || eps.Episodes[0].Title != "Hidden Inventory" || eps.Episodes[0].Thumbnail != "https://static.tvmaze.com/ep1.jpg" {
		t.Fatalf("unexpected season episodes: %+v, %v", eps, err)
	}
	if _, err := svc.LoadShowEpisodes(context.Background(), "TVmaze", "48450", "102", 2, false); err != nil || epCalls != 1 {
		t.Fatalf("expected cached episodes with 1 HTTP call, got %d (%v)", epCalls, err)
	}

	// Lazy cast & crew with accurate performer semantics (Voice Cast, NOT Japanese VA).
	cast, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "characters", 1, false)
	if err != nil || len(cast.People) != 1 || cast.People[0].Name != "Satoru Gojo" || cast.People[0].Role != "Voice" || cast.People[0].VoiceActors[0].PerformerLabel != "Voice Cast" {
		t.Fatalf("unexpected cast: %+v, %v", cast, err)
	}
	crew, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "staff", 1, false)
	if err != nil || len(crew.People) != 1 || crew.People[0].Role != "Creator" {
		t.Fatalf("unexpected crew: %+v, %v", crew, err)
	}
	if showCalls != 1 || castCalls != 1 || crewCalls != 1 {
		t.Fatalf("call counts show=%d cast=%d crew=%d", showCalls, castCalls, crewCalls)
	}

	// Force refresh invalidates TVmaze show cache + season episode cache.
	if _, err := svc.LoadShowDetails(context.Background(), "TVmaze", "48450", true); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.LoadShowEpisodes(context.Background(), "TVmaze", "48450", "102", 2, false); err != nil || epCalls != 2 {
		t.Fatalf("expected episodes cache eviction after show refresh; epCalls=%d err=%v", epCalls, err)
	}
}

func TestCleanShowDetailsDescriptionUnescapesHTMLEntities(t *testing.T) {
	raw := "<p>Maki awakens her true potential &amp; slaughters the clan.</p><p>Quote: &quot;Test&quot; &amp; &#39;ok&#39;.</p>"
	got := cleanShowDetailsDescription(raw)
	want := "Maki awakens her true potential & slaughters the clan.\n\nQuote: \"Test\" & 'ok'."
	if got != want {
		t.Fatalf("cleanShowDetailsDescription() = %q, want %q", got, want)
	}
}

func TestTVmazeSearchAndSeasonDetailsNormalizeArtworkToHTTPS(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/search/shows":
			_, _ = w.Write([]byte(`[{"show":{"id":7,"name":"Show","type":"Animation","image":{"medium":"http://static.tvmaze.com/search-m.jpg","original":"http://static.tvmaze.com/search-o.jpg"}}}]`))
		case "/shows/7/episodes":
			_, _ = w.Write([]byte(`[{"season":1,"number":1,"name":"Ep 1","airdate":"2020-01-01"}]`))
		case "/shows/7/seasons":
			_, _ = w.Write([]byte(`[{"number":1,"name":"Season 1","image":{"medium":"http://static.tvmaze.com/season-m.jpg","original":"http://static.tvmaze.com/season-o.jpg"}}]`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	tv := newTVmazeWithBaseURL(NewClient(server.Client()), server.URL)
	hits, err := tv.Search(context.Background(), "Show", Credentials{})
	if err != nil || len(hits) != 1 || hits[0].Poster != "https://static.tvmaze.com/search-m.jpg" {
		t.Fatalf("Search() = %+v, %v", hits, err)
	}
	seasons, err := tv.LoadSeasonDetails(context.Background(), "7", Credentials{})
	if err != nil || len(seasons) != 1 || seasons[0].Poster != "https://static.tvmaze.com/season-m.jpg" {
		t.Fatalf("LoadSeasonDetails() = %+v, %v", seasons, err)
	}
}

func TestTVmazeEndedShowBackfillsAndBestEffortSkipsRunningShows(t *testing.T) {
	t.Run("ended show backfills missing season counts excluding specials", func(t *testing.T) {
		var epCalls int
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/shows/13615":
				_, _ = w.Write([]byte(`{
                    "id": 13615,
                    "name": "Ended Series",
                    "type": "Animation",
                    "status": "Ended",
                    "_embedded": {
                        "seasons": [
                            {"id": 1, "number": 1, "name": "Season 1", "episodeOrder": 2},
                            {"id": 2, "number": 2, "name": "Season 2"},
                            {"id": 3, "number": 3, "name": "Season 3"}
                        ]
                    }
                }`))
			case "/shows/13615/episodes":
				epCalls++
				_, _ = w.Write([]byte(`[
                    {"id": 1, "season": 1, "number": 1, "type": "regular"},
                    {"id": 2, "season": 1, "number": 2, "type": "regular"},
                    {"id": 3, "season": 2, "number": 1, "type": "regular"},
                    {"id": 4, "season": 2, "number": 2, "type": "regular"},
                    {"id": 5, "season": 2, "number": 3, "type": "regular"},
                    {"id": 6, "season": 2, "number": 0, "type": "significant_special"},
                    {"id": 7, "season": 3, "number": 1, "type": "regular"}
                ]`))
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tvmazeURL = server.URL

		details, err := svc.LoadShowDetails(context.Background(), "TVmaze", "13615", false)
		if err != nil {
			t.Fatal(err)
		}
		if epCalls != 1 {
			t.Fatalf("expected 1 episode-count backfill call, got %d", epCalls)
		}
		if details.Episodes != 6 {
			t.Fatalf("expected total 6 regular episodes, got %d", details.Episodes)
		}
		if details.Seasons[0].EpisodeCount != 2 || details.Seasons[1].EpisodeCount != 3 || details.Seasons[2].EpisodeCount != 1 {
			t.Fatalf("unexpected backfilled seasons: %+v", details.Seasons)
		}
	})

	t.Run("ended show stays resilient on backfill error or incomplete data", func(t *testing.T) {
		for _, mode := range []string{"error", "incomplete"} {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				switch r.URL.Path {
				case "/shows/500":
					_, _ = w.Write([]byte(`{
                        "id": 500,
                        "name": "Partial Ended",
                        "type": "Animation",
                        "status": "Ended",
                        "_embedded": {
                            "seasons": [
                                {"id": 11, "number": 1, "episodeOrder": 2},
                                {"id": 12, "number": 2},
                                {"id": 13, "number": 3}
                            ]
                        }
                    }`))
				case "/shows/500/episodes":
					if mode == "error" {
						w.WriteHeader(http.StatusInternalServerError)
						return
					}
					_, _ = w.Write([]byte(`[
                        {"id": 1, "season": 2, "number": 1, "type": "regular"},
                        {"id": 2, "season": 2, "number": 2, "type": "regular"}
                    ]`))
				default:
					http.NotFound(w, r)
				}
			}))

			svc := NewService(server.Client())
			svc.tvmazeURL = server.URL
			details, err := svc.LoadShowDetails(context.Background(), "TVmaze", "500", false)
			server.Close()
			if err != nil {
				t.Fatalf("mode %s should not fail Show Details: %v", mode, err)
			}
			if details.Episodes != 0 {
				t.Fatalf("mode %s must not claim incomplete total as complete: got %d", mode, details.Episodes)
			}
			if mode == "incomplete" && details.Seasons[1].EpisodeCount != 2 {
				t.Fatalf("expected partial season 2 backfill=2, got %d", details.Seasons[1].EpisodeCount)
			}
		}
	})

	t.Run("running show preserves lazy loading without eager /episodes backfill", func(t *testing.T) {
		var epCalls int
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/shows/1505":
				_, _ = w.Write([]byte(`{
                    "id": 1505,
                    "name": "Running Series",
                    "type": "Animation",
                    "status": "Running",
                    "_embedded": {
                        "seasons": [
                            {"id": 21, "number": 1, "episodeOrder": 50},
                            {"id": 22, "number": 2}
                        ]
                    }
                }`))
			case "/shows/1505/episodes":
				epCalls++
				_, _ = w.Write([]byte("[]"))
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tvmazeURL = server.URL
		details, err := svc.LoadShowDetails(context.Background(), "TVmaze", "1505", false)
		if err != nil {
			t.Fatal(err)
		}
		if epCalls != 0 {
			t.Fatalf("running show must not eagerly fetch /episodes, got %d", epCalls)
		}
		if details.Episodes != 0 || details.Seasons[1].EpisodeCount != 0 {
			t.Fatalf("unexpected running show counts: %+v", details)
		}
	})
}
func TestTVmazeOption2TargetedBackfillSidebarReuseAndProvisionalCounts(t *testing.T) {
	t.Run("Jujutsu Kaisen S3 ended season backfills targeted 12 regular episodes without claiming final series total", func(t *testing.T) {
		var s3EpCalls, allEpCalls int
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/shows/48450":
				_, _ = w.Write([]byte(`{
					"id": 48450,
					"name": "Jujutsu Kaisen",
					"type": "Animation",
					"status": "To Be Determined",
					"_embedded": {
						"seasons": [
							{"id": 110494, "number": 1, "episodeOrder": 24, "endDate": "2021-03-26"},
							{"id": 150918, "number": 2, "episodeOrder": 23, "endDate": "2023-12-28"},
							{"id": 178526, "number": 3, "endDate": "2026-03-26"}
						]
					}
				}`))
			case "/seasons/178526/episodes":
				s3EpCalls++
				_, _ = w.Write([]byte(`[
					{"id": 1, "season": 3, "number": 1, "type": "regular", "airdate": "2026-01-08"},
					{"id": 2, "season": 3, "number": 2, "type": "regular", "airdate": "2026-01-15"},
					{"id": 3, "season": 3, "number": 3, "type": "regular", "airdate": "2026-01-22"},
					{"id": 4, "season": 3, "number": 4, "type": "regular", "airdate": "2026-01-29"},
					{"id": 5, "season": 3, "number": 5, "type": "regular", "airdate": "2026-02-05"},
					{"id": 6, "season": 3, "number": 6, "type": "regular", "airdate": "2026-02-12"},
					{"id": 7, "season": 3, "number": 7, "type": "regular", "airdate": "2026-02-19"},
					{"id": 8, "season": 3, "number": 8, "type": "regular", "airdate": "2026-02-26"},
					{"id": 9, "season": 3, "number": 9, "type": "regular", "airdate": "2026-03-05"},
					{"id": 10, "season": 3, "number": 10, "type": "regular", "airdate": "2026-03-12"},
					{"id": 11, "season": 3, "number": 11, "type": "regular", "airdate": "2026-03-19"},
					{"id": 12, "season": 3, "number": 12, "type": "regular", "airdate": "2026-03-26"},
					{"id": 99, "season": 3, "number": 0, "type": "significant_special", "airdate": "2026-02-01"}
				]`))
			case "/shows/48450/episodes":
				allEpCalls++
				_, _ = w.Write([]byte("[]"))
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tvmazeURL = server.URL
		details, err := svc.LoadShowDetails(context.Background(), "TVmaze", "48450", false)
		if err != nil {
			t.Fatal(err)
		}
		if s3EpCalls != 1 || allEpCalls != 0 {
			t.Fatalf("expected 1 S3 call and 0 full calls, got s3=%d all=%d", s3EpCalls, allEpCalls)
		}
		if details.Episodes != 0 {
			t.Fatalf("ongoing To Be Determined show must not emit final series total, got %d", details.Episodes)
		}
		if details.Seasons[2].EpisodeCount != 12 || details.Seasons[2].EpisodeCountProvisional {
			t.Fatalf("expected S3=12 final, got %+v", details.Seasons[2])
		}
		eps, err := svc.LoadShowEpisodes(context.Background(), "TVmaze", "48450", "178526", 3, false)
		if err != nil || len(eps.Episodes) != 13 || s3EpCalls != 1 {
			t.Fatalf("expected cached S3 episodes with 1 HTTP call total, got len=%d calls=%d err=%v", len(eps.Episodes), s3EpCalls, err)
		}
	})

	t.Run("One Piece >2 eligible seasons skips backfill without sidebar cache, and reuses sidebar cache with ongoing final season provisional", func(t *testing.T) {
		var fullEpCalls, seasonEpCalls int
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/shows/1505":
				_, _ = w.Write([]byte(`{
					"id": 1505,
					"name": "One Piece",
					"type": "Animation",
					"status": "Running",
					"_embedded": {
						"seasons": [
							{"id": 1001, "number": 2022, "endDate": "2022-12-18"},
							{"id": 1002, "number": 2023, "endDate": "2023-12-17"},
							{"id": 1003, "number": 2024, "endDate": "2024-10-13"},
							{"id": 1004, "number": 2025, "episodeOrder": 33, "endDate": "2025-12-28"},
							{"id": 1005, "number": 2026, "endDate": "2026-09-27"}
						]
					}
				}`))
			case "/shows/1505/episodes":
				fullEpCalls++
				_, _ = w.Write([]byte(`[
					{"season": 2022, "number": 1, "type": "regular", "airdate": "2022-01-09"},
					{"season": 2022, "number": 2, "type": "regular", "airdate": "2022-01-16"},
					{"season": 2023, "number": 1, "type": "regular", "airdate": "2023-01-08"},
					{"season": 2024, "number": 1, "type": "regular", "airdate": "2024-01-07"},
					{"season": 2025, "number": 1, "type": "regular", "airdate": "2025-04-05"},
					{"season": 2026, "number": 1, "type": "regular", "airdate": "2026-04-05"},
					{"season": 2026, "number": 2, "type": "regular", "airdate": "2026-04-12"}
				]`))
			case "/shows/1505/seasons":
				_, _ = w.Write([]byte(`[
					{"number": 2022, "endDate": "2022-12-18"},
					{"number": 2023, "endDate": "2023-12-17"},
					{"number": 2024, "endDate": "2024-10-13"},
					{"number": 2025, "endDate": "2025-12-28"},
					{"number": 2026, "endDate": "2026-09-27"}
				]`))
			default:
				seasonEpCalls++
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tvmazeURL = server.URL
		lazyDetails, err := svc.LoadShowDetails(context.Background(), "TVmaze", "1505", false)
		if err != nil {
			t.Fatal(err)
		}
		if fullEpCalls != 0 || seasonEpCalls != 0 {
			t.Fatalf("expected 0 backfill calls for >2 missing seasons, got full=%d season=%d", fullEpCalls, seasonEpCalls)
		}
		if lazyDetails.Seasons[0].EpisodeCount != 0 || lazyDetails.Seasons[3].EpisodeCount != 33 {
			t.Fatalf("unexpected lazy One Piece counts: %+v", lazyDetails.Seasons)
		}

		svc2 := NewService(server.Client())
		svc2.tvmazeURL = server.URL
		if _, err := svc2.LoadSeasonDetails(context.Background(), "TVmaze", "1505", ""); err != nil {
			t.Fatal(err)
		}
		callsBeforeShowDetails := fullEpCalls
		withSidebarCache, err := svc2.LoadShowDetails(context.Background(), "TVmaze", "1505", false)
		if err != nil {
			t.Fatal(err)
		}
		if fullEpCalls != callsBeforeShowDetails || seasonEpCalls != 0 {
			t.Fatalf("expected ShowDetails to reuse sidebar seasoncounts with 0 extra HTTP calls; before=%d after=%d season=%d", callsBeforeShowDetails, fullEpCalls, seasonEpCalls)
		}
		if withSidebarCache.Episodes != 0 {
			t.Fatalf("Running show must not claim final series total, got %d", withSidebarCache.Episodes)
		}
		if withSidebarCache.Seasons[0].EpisodeCount != 2 || withSidebarCache.Seasons[0].EpisodeCountProvisional {
			t.Fatalf("expected past S2022=2 final, got %+v", withSidebarCache.Seasons[0])
		}
		if withSidebarCache.Seasons[3].EpisodeCount != 33 || withSidebarCache.Seasons[3].EpisodeCountProvisional {
			t.Fatalf("expected S2025=33 final, got %+v", withSidebarCache.Seasons[3])
		}
		if withSidebarCache.Seasons[4].EpisodeCount != 2 || !withSidebarCache.Seasons[4].EpisodeCountProvisional {
			t.Fatalf("expected latest Running S2026=2 provisional (2+), got %+v", withSidebarCache.Seasons[4])
		}
	})

	t.Run("failed targeted backfill does not block ShowDetails and undated episodes mark count provisional", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/shows/700":
				_, _ = w.Write([]byte(`{
					"id": 700,
					"name": "Mixed Missing",
					"type": "Animation",
					"status": "To Be Determined",
					"_embedded": {
						"seasons": [
							{"id": 701, "number": 1, "endDate": "2024-01-01"},
							{"id": 702, "number": 2, "endDate": "2025-01-01"}
						]
					}
				}`))
			case "/seasons/701/episodes":
				w.WriteHeader(http.StatusServiceUnavailable)
			case "/seasons/702/episodes":
				_, _ = w.Write([]byte(`[
					{"id": 10, "season": 2, "number": 1, "type": "regular", "airdate": "2025-01-01"},
					{"id": 11, "season": 2, "number": 2, "type": "regular", "airdate": ""}
				]`))
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tvmazeURL = server.URL
		details, err := svc.LoadShowDetails(context.Background(), "TVmaze", "700", false)
		if err != nil {
			t.Fatalf("failed targeted season backfill must not fail ShowDetails: %v", err)
		}
		if details.Seasons[0].EpisodeCount != 0 {
			t.Fatalf("failed S1 backfill should remain 0, got %+v", details.Seasons[0])
		}
		if details.Seasons[1].EpisodeCount != 2 || !details.Seasons[1].EpisodeCountProvisional {
			t.Fatalf("S2 with undated episode should be provisional=true, got %+v", details.Seasons[1])
		}
	})
}
func TestTVmazeMissingSeasonIDUsesShowEpisodesFallback(t *testing.T) {
	var hitPaths []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hitPaths = append(hitPaths, r.URL.RequestURI())
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/shows/900":
			_, _ = w.Write([]byte(`{
				"id": 900,
				"name": "Missing Season ID Show",
				"type": "Animation",
				"status": "Ended",
				"_embedded": {
					"seasons": [
						{"number": 1, "name": "Season 1", "episodeOrder": 2},
						{"id": 202, "number": 2, "name": "Season 2", "episodeOrder": 1}
					]
				}
			}`))
		case "/shows/900/episodes":
			_, _ = w.Write([]byte(`[
				{"id": 1, "season": 1, "number": 1, "type": "regular", "name": "S1E1"},
				{"id": 2, "season": 1, "number": 2, "type": "regular", "name": "S1E2"},
				{"id": 3, "season": 2, "number": 1, "type": "regular", "name": "S2E1"}
			]`))
		case "/seasons/202/episodes":
			_, _ = w.Write([]byte(`[
				{"id": 3, "season": 2, "number": 1, "type": "regular", "name": "S2E1"}
			]`))
		case "/seasons/0/episodes":
			t.Fatalf("unexpected request to /seasons/0/episodes when season ID was missing")
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tvmazeURL = server.URL

	details, err := svc.LoadShowDetails(context.Background(), "TVmaze", "900", false)
	if err != nil {
		t.Fatal(err)
	}
	if len(details.Seasons) != 2 || details.Seasons[0].ID != "" || details.Seasons[1].ID != "202" {
		t.Fatalf("expected empty ID for missing season 1 and '202' for season 2, got %+v", details.Seasons)
	}

	s1Eps, err := svc.LoadShowEpisodes(context.Background(), "TVmaze", "900", details.Seasons[0].ID, 1, false)
	if err != nil {
		t.Fatalf("fallback LoadShowEpisodes for empty season ID failed: %v", err)
	}
	if len(s1Eps.Episodes) != 2 || s1Eps.Episodes[0].Title != "S1E1" || s1Eps.Episodes[1].Title != "S1E2" {
		t.Fatalf("expected only season 1 episodes from ?specials=1 fallback, got %+v", s1Eps.Episodes)
	}

	s2Eps, err := svc.LoadShowEpisodes(context.Background(), "TVmaze", "900", details.Seasons[1].ID, 2, false)
	if err != nil || len(s2Eps.Episodes) != 1 || s2Eps.Episodes[0].Title != "S2E1" {
		t.Fatalf("expected valid season 2 ID load to continue working, got %+v (%v)", s2Eps, err)
	}

	sawFallback := false
	sawDirectS2 := false
	for _, p := range hitPaths {
		if p == "/shows/900/episodes?specials=1" {
			sawFallback = true
		}
		if p == "/seasons/202/episodes" {
			sawDirectS2 = true
		}
	}
	if !sawFallback || !sawDirectS2 {
		t.Fatalf("expected both /shows/900/episodes?specials=1 and /seasons/202/episodes, got %v", hitPaths)
	}
}
func TestTMDBCanceledSeasonlessSpecialsAndInvalidSeasonID(t *testing.T) {
	var hitSeason0 bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/tv/700":
			// Finalized Canceled show with 1 regular season (10 eps) and Season 0 Specials (excluded).
			_, _ = w.Write([]byte(`{
				"id": 700,
				"name": "Canceled Show",
				"status": "Canceled",
				"in_production": false,
				"first_air_date": "2022-01-10",
				"last_air_date": "2022-03-14",
				"seasons": [
					{"id": 70, "season_number": 0, "name": "Specials", "episode_count": 2, "air_date": "2022-04-01"},
					{"id": 71, "season_number": 1, "name": "Season 1", "episode_count": 10, "air_date": "2022-01-10"}
				]
			}`))
		case "/tv/701":
			// Planned / Specials-only show with zero regular seasons.
			_, _ = w.Write([]byte(`{
				"id": 701,
				"name": "Planned Specials Show",
				"status": "Planned",
				"in_production": true,
				"seasons": [
					{"id": 72, "season_number": 0, "name": "Specials", "episode_count": 1}
				]
			}`))
		case "/tv/701/season/0":
			hitSeason0 = true
			http.NotFound(w, r)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tmdbURL = server.URL
	tok := "eyJ.valid.token"

	canceled, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "700", tok, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(canceled.Seasons) != 1 || canceled.Seasons[0].Season != 1 || canceled.Seasons[0].EpisodeCountProvisional || canceled.Episodes != 10 {
		t.Fatalf("expected finalized canceled total=10 excluding Season 0, got episodes=%d seasons=%+v", canceled.Episodes, canceled.Seasons)
	}

	planned, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "701", tok, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(planned.Seasons) != 0 || planned.Episodes != 0 {
		t.Fatalf("expected 0 regular seasons on specials-only planned show, got %+v", planned.Seasons)
	}

	eps0, err := svc.LoadShowEpisodesWithCredential(context.Background(), "TheMovieDB", "701", "", 0, tok, false)
	if err != nil || len(eps0.Episodes) != 0 || hitSeason0 {
		t.Fatalf("expected season==0 to return empty without /season/0 request; err=%v eps=%+v hitSeason0=%t", err, eps0, hitSeason0)
	}

	for _, badID := range []string{"", "movie:700", "abc", "0", "-1"} {
		_, badErr := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", badID, tok, false)
		var pe *ProviderError
		if !errors.As(badErr, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("ID %q expected ErrorBadResponse, got %#v", badID, badErr)
		}
	}
	_, negSeasonErr := svc.LoadShowEpisodesWithCredential(context.Background(), "TheMovieDB", "700", "", -1, tok, false)
	var pe *ProviderError
	if !errors.As(negSeasonErr, &pe) || pe.Code != ErrorBadResponse {
		t.Fatalf("expected negative season ErrorBadResponse, got %#v", negSeasonErr)
	}
}

func TestTMDBShowDetailsIncludesEpisodeGroupsInSingleCall(t *testing.T) {
	var tvCalls int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/tv/95479" {
			tvCalls++
			if r.URL.Query().Get("append_to_response") != "external_ids,videos,episode_groups" {
				t.Fatalf("expected external_ids,videos,episode_groups in append_to_response, got %q", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(`{
				"id": 95479,
				"name": "JUJUTSU KAISEN",
				"status": "Returning Series",
				"in_production": true,
				"seasons": [{"id": 175591, "season_number": 0, "name": "Specials", "episode_count": 10}, {"id": 135856, "season_number": 1, "name": "Season 1", "episode_count": 59, "air_date": "2020-10-03"}],
				"episode_groups": {"results": [{"id": "6a6495cf8020f8fcaabac062", "name": "Seasons", "type": 6, "group_count": 4, "episode_count": 69}]}
			}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tmdbURL = server.URL
	det, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "95479", "eyJ.valid.token", false)
	if err != nil {
		t.Fatal(err)
	}
	if tvCalls != 1 || det.SpecialsCount != 10 || len(det.EpisodeGroups) != 1 || det.EpisodeGroups[0].ID != "6a6495cf8020f8fcaabac062" || det.EpisodeGroups[0].TypeLabel != "Production" {
		t.Fatalf("expected single-call episodeGroups on ShowDetails, calls=%d groups=%+v", tvCalls, det.EpisodeGroups)
	}
}

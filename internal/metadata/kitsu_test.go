package metadata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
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

func TestKitsuShowDetailsEpisodesAndPeople(t *testing.T) {
	var seenDetailsQuery string
	var seenCharsQuery string
	var seenStaffQuery string
	var seenEpQuery string

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Accept"); got != "application/vnd.api+json" {
			t.Errorf("Accept = %q", got)
		}
		w.Header().Set("Content-Type", "application/vnd.api+json")
		w.Header().Set("Cache-Control", "must-revalidate, max-age=0, private")
		switch r.URL.Path {
		case "/anime/1":
			seenDetailsQuery = r.URL.RawQuery
			w.Header().Set("ETag", `W/"cb-1"`)
			_, _ = w.Write([]byte(`{
				"data": {
					"id": "1",
					"type": "anime",
					"attributes": {
						"slug": "cowboy-bebop",
						"canonicalTitle": "Cowboy Bebop",
						"titles": {"en": "Cowboy Bebop", "en_jp": "Cowboy Bebop", "ja_jp": "カウボーイビバップ"},
						"abbreviatedTitles": ["COWBOY BEBOP", "Bebop", "bebop"],
						"synopsis": "In 2071, bounty hunters travel the solar system.\r\n\r\n\r\nSpace Western.",
						"startDate": "1998-04-03",
						"endDate": "1999-04-24",
						"status": "finished",
						"subtype": "TV",
						"episodeCount": 26,
						"episodeLength": 25,
						"ageRating": "R",
						"ageRatingGuide": "17+ (violence & profanity)",
						"nsfw": false,
						"averageRating": "82.28",
						"ratingFrequencies": {"2":"10","3":"2","4":"3","5":"1","6":"4","7":"0","8":"5","9":"1","10":"6","11":"2","12":"8","13":"3","14":"12","15":"4","16":"20","17":"5","18":"30","19":"6","20":"40","bad":"99","1":"50","21":"50"},
						"ratingRank": 208,
						"popularityRank": 44,
						"userCount": 162691,
						"favoritesCount": 5173,
						"posterImage": {"large": "https://media.kitsu.app/poster.jpg"},
						"coverImage": {"large": "https://media.kitsu.app/banner.jpg"},
						"youtubeVideoId": "hc7IxJ93jtM"
					},
					"relationships": {
						"categories": {"data": [{"type":"categories","id":"155"},{"type":"categories","id":"999"}]},
						"animeProductions": {"data": [{"type":"animeProductions","id":"p1"},{"type":"animeProductions","id":"p2"}]},
						"mediaRelationships": {"data": [{"type":"mediaRelationships","id":"mr1"},{"type":"mediaRelationships","id":"mr2"},{"type":"mediaRelationships","id":"mr3"},{"type":"mediaRelationships","id":"mr_missing"}]},
						"streamingLinks": {"data": [{"type":"streamingLinks","id":"sl1"},{"type":"streamingLinks","id":"sl2"}]}
					}
				},
				"included": [
					{"id":"155","type":"categories","attributes":{"title":"Science Fiction","nsfw":false}},
					{"id":"999","type":"categories","attributes":{"title":"Adult Tag","nsfw":true}},
					{"id":"p1","type":"animeProductions","attributes":{"role":"studio"},"relationships":{"producer":{"data":{"type":"producers","id":"pr1"}}}},
					{"id":"p2","type":"animeProductions","attributes":{"role":"producer"},"relationships":{"producer":{"data":{"type":"producers","id":"pr2"}}}},
					{"id":"pr1","type":"producers","attributes":{"name":"Sunrise"}},
					{"id":"pr2","type":"producers","attributes":{"name":"Bandai Visual"}},
					{"id":"mr1","type":"mediaRelationships","attributes":{"role":"spinoff"},"relationships":{"destination":{"data":{"type":"anime","id":"2"}}}},
					{"id":"mr2","type":"mediaRelationships","attributes":{"role":"adaptation"},"relationships":{"destination":{"data":{"type":"manga","id":"414"}}}},
					{"id":"mr3","type":"mediaRelationships","attributes":{"role":"other"},"relationships":{"destination":{"data":{"type":"drama","id":"7"}}}},
					{"id":"2","type":"anime","attributes":{"slug":"cb-movie","canonicalTitle":"Cowboy Bebop Movie","titles":{"en":"Cowboy Bebop: The Movie"},"subtype":"movie","status":"finished","startDate":"2001-09-01","episodeCount":1,"posterImage":{"large":"https://media.kitsu.app/movie.jpg"}}},
					{"id":"414","type":"manga","attributes":{"slug":"cowboy-bebop","canonicalTitle":"Cowboy Bebop","subtype":"manga","status":"finished","posterImage":{"large":"http://insecure.example/manga.jpg"}}},
					{"id":"sl1","type":"streamingLinks","attributes":{"url":"https://www.amazon.com/gp/video/detail/B06VW8K7ZJ/"},"relationships":{"streamer":{"data":{"type":"streamers","id":"9"}}}},
					{"id":"sl2","type":"streamingLinks","attributes":{"url":"http://www.crunchyroll.com/cowboy-bebop"},"relationships":{"streamer":{"data":{"type":"streamers","id":"3"}}}},
					{"id":"9","type":"streamers","attributes":{"siteName":"Amazon"}},
					{"id":"3","type":"streamers","attributes":{"siteName":"Crunchyroll"}}
				]
			}`))
		case "/anime/1/episodes":
			seenEpQuery = r.URL.RawQuery
			offset := r.URL.Query().Get("page[offset]")
			if offset == "20" {
				_, _ = w.Write([]byte(`{
					"data": [
						{"id":"e2","type":"episodes","attributes":{"number":2,"seasonNumber":1,"canonicalTitle":"Nora Inu no Strut","titles":{"en_us":"Stray Dog Strut","en_jp":"Nora Inu no Strut"},"synopsis":"Data dog case.","airdate":"1998-10-30","length":22,"thumbnail":{"original":"http://insecure.example/t2.jpg"}}}
					],
					"meta": {"count": 21},
					"links": {"next": "https://evil.example/ssrf"}
				}`))
				return
			}
			_, _ = w.Write([]byte(`{
				"data": [
					{"id":"e1","type":"episodes","attributes":{"number":1,"seasonNumber":1,"canonicalTitle":"Asteroid Blues","titles":{"en_us":"Asteroid Blues","ja_jp":"アステロイド・ブルース"},"synopsis":"Tijuana bounty.","airdate":"1998-10-23","length":25,"thumbnail":{"original":"https://media.kitsu.app/e1.jpg"}}},
					{"id":"e1","type":"episodes","attributes":{"number":1,"seasonNumber":1,"canonicalTitle":"Duplicate Ignored"}}
				],
				"meta": {"count": 21},
				"links": {"next": "https://evil.example/ssrf"}
			}`))
		case "/anime/1/characters":
			seenCharsQuery = r.URL.RawQuery
			_, _ = w.Write([]byte(`{
				"data": [
					{"id":"mc1","type":"mediaCharacters","attributes":{"role":"main"},"relationships":{"character":{"data":{"type":"characters","id":"4"}},"voices":{"data":[{"type":"characterVoices","id":"v_en"},{"type":"characterVoices","id":"v_ja"}]}}},
					{"id":"mc2","type":"mediaCharacters","attributes":{"role":"supporting"},"relationships":{"character":{"data":{"type":"characters","id":"5"}},"voices":{"data":[{"type":"characterVoices","id":"v_en2"}]}}}
				],
				"included": [
					{"id":"4","type":"characters","attributes":{"canonicalName":"Edward","names":{"en":"Edward","ja_jp":"エドワード"},"image":{"large":"https://media.kitsu.app/ed.jpg"}}},
					{"id":"5","type":"characters","attributes":{"canonicalName":"Faye","names":{"en":"Faye"},"image":{"large":"https://media.kitsu.app/faye.jpg"}}},
					{"id":"v_en","type":"characterVoices","attributes":{"locale":"en"},"relationships":{"person":{"data":{"type":"people","id":"62"}}}},
					{"id":"v_ja","type":"characterVoices","attributes":{"locale":"ja_jp"},"relationships":{"person":{"data":{"type":"people","id":"63"}}}},
					{"id":"v_en2","type":"characterVoices","attributes":{"locale":"en_us"},"relationships":{"person":{"data":{"type":"people","id":"64"}}}},
					{"id":"62","type":"people","attributes":{"name":"Melissa Fahn","image":{"large":"https://media.kitsu.app/melissa.jpg"}}},
					{"id":"63","type":"people","attributes":{"name":"Aoi Tada","image":{"large":"https://media.kitsu.app/aoi.jpg"}}},
					{"id":"64","type":"people","attributes":{"name":"Wendee Lee","image":{"large":"https://media.kitsu.app/wendee.jpg"}}}
				],
				"meta": {"count": 125}
			}`))
		case "/anime/1/staff":
			seenStaffQuery = r.URL.RawQuery
			_, _ = w.Write([]byte(`{
				"data": [
					{"id":"ms1","type":"mediaStaff","attributes":{"role":"Director, Script"},"relationships":{"person":{"data":{"type":"people","id":"2"}}}}
				],
				"included": [
					{"id":"2","type":"people","attributes":{"name":"Shinichiro Watanabe","malId":"Moved to mappings relationship.","image":{"original":"https://media.kitsu.app/watanabe.jpg"}}}
				],
				"meta": {"count": 62}
			}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.kitsuURL = server.URL

	// 1. Details mapping, sparse fields, included resolution, rating frequencies sum, HTTPS filtering.
	details, err := svc.LoadShowDetails(context.Background(), "Kitsu", "1", false)
	if err != nil {
		t.Fatalf("LoadShowDetails() error = %v", err)
	}
	if !strings.Contains(seenDetailsQuery, "fields%5Banime%5D=") || strings.Contains(seenDetailsQuery, "mappings") || strings.Contains(seenDetailsQuery, "nextRelease") {
		t.Fatalf("unexpected details query: %s", seenDetailsQuery)
	}
	if details.Provider != "Kitsu" || details.ID != "1" || details.URL != "https://kitsu.app/anime/cowboy-bebop" || details.Score != 82.28 || details.ScoreScale != 100 {
		t.Fatalf("core identity/score mismatch: %+v", details)
	}
	if details.Banner != "https://media.kitsu.app/banner.jpg" || details.TrailerURL != "https://www.youtube.com/watch?v=hc7IxJ93jtM" || details.Rating != "R — 17+ (violence & profanity)" || len(details.Seasons) != 0 {
		t.Fatalf("media/rating/seasons mismatch: %+v", details)
	}
	if len(details.Synonyms) != 1 || details.Synonyms[0] != "Bebop" {
		t.Fatalf("synonyms dedupe mismatch: %v", details.Synonyms)
	}
	if len(details.Genres) != 1 || details.Genres[0] != "Science Fiction" || len(details.Studios) != 1 || details.Studios[0] != "Sunrise" || len(details.Producers) != 1 || details.Producers[0] != "Bandai Visual" {
		t.Fatalf("categories/productions mismatch: genres=%v studios=%v producers=%v", details.Genres, details.Studios, details.Producers)
	}
	if len(details.Related) != 2 || details.Related[0].Relation != "SPIN_OFF" || details.Related[0].MediaType != "ANIME" || details.Related[1].MediaType != "MANGA" || details.Related[1].Poster != "" || details.Related[1].URL != "https://kitsu.app/manga/cowboy-bebop" {
		t.Fatalf("related mismatch: %+v", details.Related)
	}
	if len(details.Links) != 1 || details.Links[0].Site != "Amazon" {
		t.Fatalf("streaming links HTTPS filtering mismatch: %+v", details.Links)
	}
	wantBuckets := []int{10, 5, 5, 5, 7, 10, 15, 24, 35, 46}
	if len(details.ScoreDistribution) != 10 {
		t.Fatalf("expected 10 score buckets, got %d", len(details.ScoreDistribution))
	}
	sumVotes := 0
	for i, want := range wantBuckets {
		got := details.ScoreDistribution[i]
		if got.Score != (i+1)*10 || got.Amount != want {
			t.Fatalf("bucket[%d] got=%+v want score=%d amount=%d", i, got, (i+1)*10, want)
		}
		sumVotes += got.Amount
	}
	if sumVotes != 162 {
		t.Fatalf("bucket sum = %d, want 162", sumVotes)
	}

	// 2. Episodes incremental pagination (deterministic offset, en_us priority, dedupe, end-of-list).
	ep1, err := svc.LoadShowEpisodesPage(context.Background(), "Kitsu", "1", "", 0, 1, false)
	if err != nil {
		t.Fatalf("LoadShowEpisodesPage p1 error = %v", err)
	}
	if !strings.Contains(seenEpQuery, "fields%5Bepisodes%5D=") || len(ep1.Episodes) != 1 || ep1.Episodes[0].Title != "Asteroid Blues" || !ep1.HasNextPage || ep1.Total != 21 || ep1.Page != 1 {
		t.Fatalf("episodes p1 mismatch: %+v query=%s", ep1, seenEpQuery)
	}
	ep2, err := svc.LoadShowEpisodesPage(context.Background(), "Kitsu", "1", "", 0, 2, false)
	if err != nil {
		t.Fatalf("LoadShowEpisodesPage p2 error = %v", err)
	}
	if len(ep2.Episodes) != 1 || ep2.Episodes[0].Title != "Stray Dog Strut" || ep2.Episodes[0].Thumbnail != "" || ep2.HasNextPage || ep2.Page != 2 {
		t.Fatalf("episodes p2 mismatch: %+v", ep2)
	}

	// 3. Characters (ja_jp sorted ahead of en, English VA accurately labeled) & Staff (string malId ignored).
	chars, err := svc.LoadShowPeople(context.Background(), "Kitsu", "1", "characters", 1, false)
	if err != nil {
		t.Fatalf("LoadShowPeople characters error = %v", err)
	}
	if !strings.Contains(seenCharsQuery, "sort=role") || !chars.HasNextPage || chars.Total != 125 || len(chars.People) != 2 {
		t.Fatalf("characters mismatch: %+v query=%s", chars, seenCharsQuery)
	}
	if chars.People[0].VoiceActors[0].Name != "Aoi Tada" || chars.People[0].VoiceActors[0].PerformerLabel != "Japanese VA" || chars.People[0].VoiceActors[1].Name != "Melissa Fahn" || chars.People[0].VoiceActors[1].PerformerLabel != "English VA" {
		t.Fatalf("voice locale priority mismatch: %+v", chars.People[0].VoiceActors)
	}
	if chars.People[1].VoiceActors[0].PerformerLabel != "English VA" {
		t.Fatalf("English-only VA mislabeled: %+v", chars.People[1].VoiceActors[0])
	}

	staff, err := svc.LoadShowPeople(context.Background(), "Kitsu", "1", "staff", 1, false)
	if err != nil {
		t.Fatalf("LoadShowPeople staff error = %v", err)
	}
	if !strings.Contains(seenStaffQuery, "fields%5BmediaStaff%5D=") || !staff.HasNextPage || staff.Total != 62 || len(staff.People) != 1 || staff.People[0].Name != "Shinichiro Watanabe" {
		t.Fatalf("staff mismatch: %+v query=%s", staff, seenStaffQuery)
	}

	// 4. Empty ratingFrequencies -> empty slice.
	if got := kitsuRatingFrequenciesToBuckets(map[string]string{"2": "0", "bad": "abc"}); len(got) != 0 {
		t.Fatalf("expected empty buckets, got %+v", got)
	}
	// 5. Page bounds & mismatched ID/type & cancellation.
	var pe *ProviderError
	for _, badPage := range []int{0, 101} {
		if _, err := svc.LoadShowEpisodesPage(context.Background(), "Kitsu", "1", "", 0, badPage, false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("badPage %d expected ErrorBadResponse, got %#v", badPage, err)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := svc.LoadShowDetails(ctx, "Kitsu", "1", false); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
	if kitsuHasNextPage(1980, 20, 2500, 100, "https://kitsu.app/next") {
		t.Fatal("page 100 must stop pagination cleanly")
	}
	if kitsuHasNextPage(0, 0, 25, 1, "https://kitsu.app/next") {
		t.Fatal("empty data page must stop pagination")
	}
	// Registry descriptor check.
	found := false
	for _, d := range Descriptors() {
		if d.Name == "Kitsu" {
			found = true
			if !d.Capabilities.ShowDetails || !d.Capabilities.ShowPeople || !d.Capabilities.ShowEpisodes || d.Capabilities.RequiresCredential {
				t.Fatalf("unexpected Kitsu descriptor capabilities: %+v", d.Capabilities)
			}
		}
	}
	if !found {
		t.Fatal("Kitsu descriptor missing")
	}
}

func TestKitsuRejectsMismatchedIDAndWrongResourceType(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/vnd.api+json")
		switch r.URL.Path {
		case "/anime/1":
			_, _ = w.Write([]byte(`{"data":{"id":"999","type":"anime","attributes":{"canonicalTitle":"Wrong"}}}`))
		case "/anime/2":
			_, _ = w.Write([]byte(`{"data":{"id":"2","type":"manga","attributes":{"canonicalTitle":"Manga"}}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	svc := NewService(server.Client())
	svc.kitsuURL = server.URL

	var pe *ProviderError
	for _, id := range []string{"1", "2"} {
		if _, err := svc.LoadShowDetails(context.Background(), "Kitsu", id, false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("id %s expected ErrorBadResponse, got %#v", id, err)
		}
	}
}

func TestKitsuConditionalCacheBoundsAndGenerations(t *testing.T) {
	cache := newKitsuConditionalCache(2)
	if !cache.SetIfGen("k1", 0, `W/"1"`, "v1") {
		t.Fatal("expected initial store")
	}
	if !cache.SetIfGen("k2", 0, `W/"2"`, "v2") {
		t.Fatal("expected second store")
	}
	if !cache.SetIfGen("k3", 0, `W/"3"`, "v3") {
		t.Fatal("expected third store")
	}
	if _, _, ok, _ := cache.Snapshot("k1"); ok {
		t.Fatal("expected LRU eviction of k1")
	}
	gen := cache.InvalidateKey("k2")
	if cache.SetIfGen("k2", gen-1, `W/"stale"`, "old") {
		t.Fatal("stale generation write must be rejected")
	}
	if !cache.SetIfGen("k2", gen, `W/"fresh"`, "new") {
		t.Fatal("current generation write must succeed")
	}
	if got := cache.InvalidateShow("42", "details:kitsu:42"); got != 1 {
		t.Fatalf("expected details gen 1, got %d", got)
	}
}

func TestKitsuSidebarTitlePreferenceUnchangedAndShowDetailsUsesEnglishUS(t *testing.T) {
	const epJSON = `{"number":2,"canonicalTitle":"Stray Dog Strut","titles":{"en_us":"Stray Dog Strut","en":"","en_jp":"Nora Inu no Strut","ja_jp":"ノラ犬のストラット"}}`
	var epAttrs kitsuEpisodeAttributes
	if err := json.Unmarshal([]byte(epJSON), &epAttrs); err != nil {
		t.Fatalf("unmarshal episode attrs: %v", err)
	}
	if got := preferredKitsuEpisodeTitle(epAttrs); got != "Nora Inu no Strut" {
		t.Fatalf("preferredKitsuEpisodeTitle() = %q, want %q", got, "Nora Inu no Strut")
	}
	epAttrs.Titles.English = "English Title"
	if got := preferredKitsuEpisodeTitle(epAttrs); got != "English Title" {
		t.Fatalf("preferredKitsuEpisodeTitle(en) = %q, want %q", got, "English Title")
	}

	const animeJSON = `{"canonicalTitle":"Cowboy Bebop","titles":{"en_us":"US Title","en":"","en_jp":"Romaji Title","ja_jp":"カウボーイビバップ"}}`
	var animeAttrs kitsuAttributes
	if err := json.Unmarshal([]byte(animeJSON), &animeAttrs); err != nil {
		t.Fatalf("unmarshal anime attrs: %v", err)
	}
	if got := preferredKitsuTitle(animeAttrs); got != "Romaji Title" {
		t.Fatalf("preferredKitsuTitle() = %q, want %q", got, "Romaji Title")
	}
	animeAttrs.Titles.English = "English Anime"
	if got := preferredKitsuTitle(animeAttrs); got != "English Anime" {
		t.Fatalf("preferredKitsuTitle(en) = %q, want %q", got, "English Anime")
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/vnd.api+json")
		_, _ = w.Write([]byte(`{"data":[{"id":"e2","type":"episodes","attributes":` + epJSON + `}],"meta":{"count":2}}`))
	}))
	defer server.Close()
	svc := NewService(server.Client())
	svc.kitsuURL = server.URL

	page, err := svc.LoadShowEpisodesPage(context.Background(), "Kitsu", "1", "", 0, 1, false)
	if err != nil {
		t.Fatalf("LoadShowEpisodesPage() error = %v", err)
	}
	if len(page.Episodes) != 1 || page.Episodes[0].Title != "Stray Dog Strut" {
		t.Fatalf("expected Show Details en_us title 'Stray Dog Strut', got %+v", page.Episodes)
	}
}

func TestKitsuProvisionalMissingEpisodeCountStatusRules(t *testing.T) {
	cases := []struct {
		name            string
		body            string
		wantErr         bool
		wantSeason      int
		wantEpisodes    int
		wantProvisional bool
	}{
		{
			name:            "current airing with null episodeCount allowed provisionally",
			body:            `{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"One Piece","status":"current","episodeCount":null,"startDate":"1999-10-20"}}}`,
			wantSeason:      1,
			wantEpisodes:    0,
			wantProvisional: true,
		},
		{
			name:            "CURRENT sequel with zero episodeCount preserves season number",
			body:            `{"data":{"id":"22","type":"anime","attributes":{"canonicalTitle":"Show Season 2","titles":{"en":"Show Season 2"},"status":" CURRENT ","episodeCount":0}}}`,
			wantSeason:      2,
			wantEpisodes:    0,
			wantProvisional: true,
		},
		{
			name:            "current airing with negative episodeCount clamps to zero provisional",
			body:            `{"data":{"id":"23","type":"anime","attributes":{"canonicalTitle":"Negative Count","status":"current","episodeCount":-5}}}`,
			wantSeason:      1,
			wantEpisodes:    0,
			wantProvisional: true,
		},
		{
			name:            "current airing with positive episodeCount stays confirmed",
			body:            `{"data":{"id":"24","type":"anime","attributes":{"canonicalTitle":"Confirmed Airing","status":"current","episodeCount":12}}}`,
			wantSeason:      1,
			wantEpisodes:    12,
			wantProvisional: false,
		},
		{
			name:    "upcoming with null episodeCount rejected",
			body:    `{"data":{"id":"30","type":"anime","attributes":{"canonicalTitle":"Future Show","status":"upcoming","episodeCount":null}}}`,
			wantErr: true,
		},
		{
			name:    "tba with zero episodeCount rejected",
			body:    `{"data":{"id":"31","type":"anime","attributes":{"canonicalTitle":"TBA Show","status":"tba","episodeCount":0}}}`,
			wantErr: true,
		},
		{
			name:    "unreleased with zero episodeCount rejected",
			body:    `{"data":{"id":"32","type":"anime","attributes":{"canonicalTitle":"Unreleased Show","status":"unreleased","episodeCount":0}}}`,
			wantErr: true,
		},
		{
			name:    "finished with zero episodeCount rejected",
			body:    `{"data":{"id":"33","type":"anime","attributes":{"canonicalTitle":"Finished Missing","status":"finished","episodeCount":0}}}`,
			wantErr: true,
		},
		{
			name:    "missing status with zero episodeCount rejected",
			body:    `{"data":{"id":"34","type":"anime","attributes":{"canonicalTitle":"Unknown Status","episodeCount":0}}}`,
			wantErr: true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/vnd.api+json")
				_, _ = w.Write([]byte(tc.body))
			}))
			defer server.Close()

			provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
			seasons, seasonsErr := provider.LoadSeasons(context.Background(), "12", Credentials{})
			details, detailsErr := provider.LoadSeasonDetails(context.Background(), "12", Credentials{})

			if tc.wantErr {
				var pe *ProviderError
				if !errors.As(seasonsErr, &pe) || pe.Code != ErrorNoSeasons {
					t.Fatalf("LoadSeasons() error = %#v, want ErrorNoSeasons", seasonsErr)
				}
				pe = nil
				if !errors.As(detailsErr, &pe) || pe.Code != ErrorNoSeasons {
					t.Fatalf("LoadSeasonDetails() error = %#v, want ErrorNoSeasons", detailsErr)
				}
				return
			}
			if seasonsErr != nil || len(seasons) != 1 || seasons[0] != tc.wantSeason {
				t.Fatalf("LoadSeasons() = %v, %v; want [%d]", seasons, seasonsErr, tc.wantSeason)
			}
			if detailsErr != nil || len(details) != 1 {
				t.Fatalf("LoadSeasonDetails() = %+v, %v", details, detailsErr)
			}
			got := details[0]
			if got.Season != tc.wantSeason || got.Episodes != tc.wantEpisodes || got.EpisodeCountProvisional != tc.wantProvisional {
				t.Fatalf("LoadSeasonDetails()[0] = %+v, want season=%d episodes=%d provisional=%v", got, tc.wantSeason, tc.wantEpisodes, tc.wantProvisional)
			}
		})
	}
}

func writeKitsuEpisodeRange(w http.ResponseWriter, start, count, total int, nextLink string) {
	var b strings.Builder
	b.WriteString(`{"data":[`)
	for i := 0; i < count; i++ {
		if i > 0 {
			b.WriteByte(',')
		}
		num := start + i
		_, _ = fmt.Fprintf(&b, `{"id":"e%d","attributes":{"number":%d,"canonicalTitle":"Ep %d"}}`, num, num, num)
	}
	b.WriteString(`]`)
	if total > 0 {
		_, _ = fmt.Fprintf(&b, `,"meta":{"count":%d}`, total)
	}
	if nextLink != "" {
		_, _ = fmt.Fprintf(&b, `,"links":{"next":%q}`, nextLink)
	} else {
		b.WriteString(`,"links":{"next":null}`)
	}
	b.WriteByte('}')
	_, _ = w.Write([]byte(b.String()))
}

func TestKitsuLoadEpisodesProvisionalHardeningAndValidation(t *testing.T) {
	t.Run("ignores malicious links.next and uses deterministic offsets", func(t *testing.T) {
		var seenOffsets []string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"Ongoing","status":"current","episodeCount":null}}}`))
				return
			}
			if r.URL.Query().Get("sort") != "number" || r.URL.Query().Get("page[limit]") != "20" {
				t.Errorf("unexpected query: %s", r.URL.RawQuery)
			}
			off := r.URL.Query().Get("page[offset]")
			seenOffsets = append(seenOffsets, off)
			switch off {
			case "0":
				writeKitsuEpisodeRange(w, 1, 20, 21, "https://evil.example/ssrf")
			case "20":
				writeKitsuEpisodeRange(w, 21, 1, 21, "https://evil.example/ssrf")
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		eps, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		if err != nil {
			t.Fatalf("LoadEpisodes() error = %v", err)
		}
		if len(eps) != 21 || eps[0].Number != 1 || eps[20].Number != 21 {
			t.Fatalf("LoadEpisodes() len=%d first=%+v last=%+v", len(eps), eps[0], eps[len(eps)-1])
		}
		if strings.Join(seenOffsets, ",") != "0,20" {
			t.Fatalf("offsets = %v, want [0 20]", seenOffsets)
		}
	})

	t.Run("short page stops without following malicious links.next", func(t *testing.T) {
		epCalls := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"Short Ongoing","status":"current","episodeCount":0}}}`))
				return
			}
			epCalls++
			writeKitsuEpisodeRange(w, 1, 3, 0, "https://evil.example/ssrf")
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		eps, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		if err != nil || len(eps) != 3 || epCalls != 1 {
			t.Fatalf("LoadEpisodes() len=%d epCalls=%d err=%v", len(eps), epCalls, err)
		}
	})

	t.Run("missing titles returns ErrorTitlesUnavailable", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"Untitled","status":"current","episodeCount":0}}}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":[{"id":"e1","attributes":{"number":1,"canonicalTitle":""}}],"meta":{"count":1},"links":{"next":null}}`))
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		_, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorTitlesUnavailable {
			t.Fatalf("expected ErrorTitlesUnavailable, got %#v", err)
		}
	})

	t.Run("numbering gap returns ErrorBadResponse", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"Gap","status":"current","episodeCount":0}}}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":[{"id":"e1","attributes":{"number":1,"canonicalTitle":"One"}},{"id":"e3","attributes":{"number":3,"canonicalTitle":"Three"}}],"meta":{"count":2},"links":{"next":null}}`))
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		_, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse || !strings.Contains(pe.Error(), "incomplete") {
			t.Fatalf("expected incomplete ErrorBadResponse, got %#v", err)
		}
	})

	t.Run("duplicate episode returns ErrorBadResponse", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"Dup","status":"current","episodeCount":0}}}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":[{"id":"e1","attributes":{"number":1,"canonicalTitle":"One"}},{"id":"e1b","attributes":{"number":1,"canonicalTitle":"One Again"}}],"meta":{"count":2},"links":{"next":null}}`))
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		_, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse || !strings.Contains(pe.Error(), "duplicate") {
			t.Fatalf("expected duplicate ErrorBadResponse, got %#v", err)
		}
	})

	t.Run("exact 100 pages (2000 episodes) succeeds", func(t *testing.T) {
		epCalls := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"Exact2000","status":"current","episodeCount":0}}}`))
				return
			}
			epCalls++
			off, _ := strconv.Atoi(r.URL.Query().Get("page[offset]"))
			writeKitsuEpisodeRange(w, off+1, 20, 2000, "")
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		eps, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		if err != nil || len(eps) != 2000 || epCalls != 100 {
			t.Fatalf("LoadEpisodes() len=%d epCalls=%d err=%v", len(eps), epCalls, err)
		}
	})

	t.Run("exceeding 100 pages via meta.count returns explicit error", func(t *testing.T) {
		epCalls := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"TooLong","status":"current","episodeCount":0}}}`))
				return
			}
			epCalls++
			off, _ := strconv.Atoi(r.URL.Query().Get("page[offset]"))
			writeKitsuEpisodeRange(w, off+1, 20, 2001, "")
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		_, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse || !strings.Contains(pe.Error(), "100-page limit") || epCalls != 100 {
			t.Fatalf("expected 100-page limit ErrorBadResponse after 100 calls, got epCalls=%d err=%#v", epCalls, err)
		}
	})

	t.Run("exceeding 100 pages via links.next returns explicit error without following link", func(t *testing.T) {
		epCalls := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"TooLongLink","status":"current","episodeCount":0}}}`))
				return
			}
			epCalls++
			off, _ := strconv.Atoi(r.URL.Query().Get("page[offset]"))
			writeKitsuEpisodeRange(w, off+1, 20, 0, "https://evil.example/more")
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		_, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse || !strings.Contains(pe.Error(), "100-page limit") || epCalls != 100 {
			t.Fatalf("expected 100-page limit ErrorBadResponse after 100 calls, got epCalls=%d err=%#v", epCalls, err)
		}
	})

	t.Run("short page below meta.count returns incomplete ErrorBadResponse", func(t *testing.T) {
		epCalls := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"ShortMeta","status":"current","episodeCount":0}}}`))
				return
			}
			epCalls++
			writeKitsuEpisodeRange(w, 1, 3, 21, "")
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		_, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse || !strings.Contains(pe.Error(), "incomplete") || !strings.Contains(pe.Error(), "3 of 21") || epCalls != 1 {
			t.Fatalf("expected incomplete 3 of 21 ErrorBadResponse after 1 call, got epCalls=%d err=%#v", epCalls, err)
		}
	})

	t.Run("empty page below meta.count returns incomplete ErrorBadResponse", func(t *testing.T) {
		epCalls := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/vnd.api+json")
			if r.URL.Path == "/anime/12" {
				_, _ = w.Write([]byte(`{"data":{"id":"12","type":"anime","attributes":{"canonicalTitle":"EmptyTail","status":"current","episodeCount":0}}}`))
				return
			}
			epCalls++
			if r.URL.Query().Get("page[offset]") == "0" {
				writeKitsuEpisodeRange(w, 1, 20, 21, "")
				return
			}
			writeKitsuEpisodeRange(w, 21, 0, 21, "")
		}))
		defer server.Close()

		provider := newKitsuWithBaseURL(NewClient(server.Client()), server.URL)
		_, err := provider.LoadEpisodes(context.Background(), "12", 1, Credentials{})
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse || !strings.Contains(pe.Error(), "incomplete") || !strings.Contains(pe.Error(), "20 of 21") || epCalls != 2 {
			t.Fatalf("expected incomplete 20 of 21 ErrorBadResponse after 2 calls, got epCalls=%d err=%#v", epCalls, err)
		}
	})
}

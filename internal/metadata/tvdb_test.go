package metadata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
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

func writeTVDBEpisodeBatch(w http.ResponseWriter, seriesID, season, startNum, count, totalItems, pageSize int, nextLink, imgPrefix string) {
	var b strings.Builder
	_, _ = fmt.Fprintf(&b, `{"data":{"id":%d,"episodes":[`, seriesID)
	for i := 0; i < count; i++ {
		if i > 0 {
			b.WriteByte(',')
		}
		num := startNum + i
		epID := season*10000 + num
		_, _ = fmt.Fprintf(
			&b,
			`{"id":%d,"seasonNumber":%d,"number":%d,"name":"Ep %d","overview":"Summary %d","aired":"2020-10-03","runtime":24,"image":"%s/ep%d.jpg"}`,
			epID, season, num, num, num, imgPrefix, num,
		)
	}
	_, _ = fmt.Fprintf(&b, `]},"links":{"total_items":%d,"page_size":%d`, totalItems, pageSize)
	if nextLink != "" {
		_, _ = fmt.Fprintf(&b, `,"next":%q`, nextLink)
	} else {
		b.WriteString(`,"next":null`)
	}
	b.WriteString(`}}`)
	_, _ = w.Write([]byte(b.String()))
}

func TestTVDBShowDetailsEpisodesAndPeople(t *testing.T) {
	var logins atomic.Int32
	var seenPages []string

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/login" {
			logins.Add(1)
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["apikey"] != "tvdb-key-1" {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			_, _ = w.Write([]byte(`{"data":{"token":"jwt-test-1"}}`))
			return
		}
		if r.Header.Get("Authorization") != "Bearer jwt-test-1" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/series/377543/extended":
			if r.URL.Query().Get("meta") != "translations" {
				t.Errorf("expected meta=translations, got %s", r.URL.RawQuery)
			}
			_, _ = w.Write([]byte(`{
				"data": {
					"id": 377543,
					"name": "呪術廻戦",
					"slug": "jujutsu-kaisen",
					"image": "https://artworks.thetvdb.com/banners/v4/series/377543/posters/poster.jpg",
					"overview": "日本語の概要",
					"firstAired": "2020-10-03",
					"lastAired": "2026-03-27",
					"year": "2020",
					"score": 1725029,
					"averageRuntime": 24,
					"originalCountry": "jpn",
					"originalLanguage": "jpn",
					"defaultSeasonType": 1,
					"airsDays": {"friday": true},
					"airsTime": "00:30",
					"status": {"name": "Continuing"},
					"aliases": [{"language": "eng", "name": "JJK"}],
					"genres": [{"name": "Action"}, {"name": "Anime"}, {"name": "action"}],
					"originalNetwork": {"name": "MBS"},
					"latestNetwork": {"name": "MBS"},
					"companies": [
						{"name": "MBS", "companyType": {"companyTypeName": "Network"}},
						{"name": "MAPPA", "companyType": {"companyTypeName": "Production Company"}},
						{"name": "MAPPA", "companyType": {"companyTypeName": "Studio"}},
						{"name": "TOHO animation STUDIO", "companyType": {"companyTypeName": "Production Company"}}
					],
					"contentRatings": [
						{"name": "16", "country": "bra"},
						{"name": "TV-14", "country": "usa"}
					],
					"trailers": [
						{"url": "https://www.youtube.com/watch?v=RIyb52EMx8c", "language": "jpn"},
						{"url": "https://www.youtube.com/watch?v=pkKu9hLT-t8", "language": "eng"}
					],
					"remoteIds": [
						{"id": "tt12343534", "sourceName": "IMDB"},
						{"id": "Q98836216", "sourceName": "Wikidata"},
						{"id": "https://jujutsukaisen.jp", "sourceName": "Official Website"},
						{"id": "http://insecure.example/bad", "sourceName": "Official Website"},
						{"id": "Jujutsu_Kaisen_(TV_series)", "sourceName": "Wikipedia"},
						{"id": "animejujutsu", "sourceName": "X (Twitter)"},
						{"id": "JuJutsuKaisen", "sourceName": "Reddit"},
						{"id": "https://jujutsu-kaisen.fandom.com", "sourceName": "Fan Site"},
						{"id": "95479", "sourceName": "TheMovieDB.com"}
					],
					"artworks": [
						{"image": "https://artworks.thetvdb.com/banners/text-bg.jpg", "type": 3, "score": 999999, "includesText": true},
						{"image": "https://artworks.thetvdb.com/banners/clean-bg.jpg", "type": 3, "score": 100009, "includesText": false}
					],
					"seasons": [
						{"id": 100, "number": 0, "image": "https://artworks.thetvdb.com/banners/s0.jpg", "type": {"id": 1, "type": "official", "name": "Aired Order"}},
						{"id": 102, "number": 2, "image": "https://artworks.thetvdb.com/banners/s2.jpg", "type": {"id": 1, "type": "official", "name": "Aired Order"}},
						{"id": 101, "number": 1, "image": "https://artworks.thetvdb.com/banners/s1.jpg", "type": {"id": 1, "type": "official", "name": "Aired Order"}},
						{"id": 999, "number": 1, "image": "", "type": {"id": 2, "type": "dvd", "name": "DVD Order"}}
					],
					"lists": [
						{"id": 6887, "name": "Anime Fall 2020 Season"}
					],
					"characters": [
						{"id": 2, "name": "Ryomen Sukuna", "peopleId": 309354, "image": "https://artworks.thetvdb.com/banners/sukuna.jpg", "personImgURL": "https://artworks.thetvdb.com/banners/suwabe.jpg", "sort": 2, "peopleType": "Actor", "personName": "Junichi Suwabe"},
						{"id": 1, "name": "Yuji Itadori", "peopleId": 7866750, "image": "https://artworks.thetvdb.com/banners/yuji.jpg", "personImgURL": "https://artworks.thetvdb.com/banners/enoki.jpg", "sort": 1, "peopleType": "Actor", "personName": "Junya Enoki"},
						{"id": 3, "name": "", "peopleId": 8291119, "sort": 49, "peopleType": "Director", "personName": "Sunghoo Park"},
						{"id": 4, "name": "Director of season 2", "peopleId": 9107291, "sort": 50, "peopleType": "Director", "personName": "Shouta Goshozono"}
					],
					"translations": {
						"nameTranslations": [
							{"name": "Sorcery Fight", "language": "eng", "isAlias": true},
							{"name": "JUJUTSU KAISEN", "language": "eng", "isAlias": false},
							{"name": "呪術廻戦", "language": "jpn", "isAlias": false}
						],
						"overviewTranslations": [
							{"overview": "With his days numbered.\r\n\r\n\r\nYuji fights curses.", "language": "eng"}
						]
					}
				}
			}`))
		case "/series/377543/episodes/official/eng":
			pg := r.URL.Query().Get("page")
			seenPages = append(seenPages, pg)
			switch pg {
			case "0":
				var b strings.Builder
				b.WriteString(`{"data":{"id":377543,"episodes":[`)
				b.WriteString(`{"id":9001,"seasonNumber":0,"number":1,"name":"New Year Special","aired":"2021-01-09","runtime":24,"image":"/banners/series/377543/episodes/sp1.jpg"},`)
				b.WriteString(`{"id":9002,"seasonNumber":0,"number":2,"name":"","aired":"2021-12-24","runtime":105,"image":"https://evil.example/drop.jpg"}`)
				for i := 1; i <= 498; i++ {
					_, _ = fmt.Fprintf(&b, `,{"id":%d,"seasonNumber":1,"number":%d,"name":"S1 Ep %d","aired":"2020-10-03","runtime":24,"image":"/banners/ep%d.jpg"}`, 1000+i, i, i, i)
				}
				b.WriteString(`]},"links":{"total_items":503,"page_size":500,"next":"https://evil.example/ssrf"}}`)
				_, _ = w.Write([]byte(b.String()))
			case "1":
				var b strings.Builder
				b.WriteString(`{"data":{"id":377543,"episodes":[`)
				for i := 0; i < 3; i++ {
					if i > 0 {
						b.WriteByte(',')
					}
					num := 499 + i
					_, _ = fmt.Fprintf(&b, `{"id":%d,"seasonNumber":1,"number":%d,"name":"S1 Ep %d","aired":"2020-10-03","runtime":24,"image":"/banners/ep%d.jpg"}`, 1000+num, num, num, num)
				}
				b.WriteString(`]},"links":{"total_items":503,"page_size":500,"next":null}}`)
				_, _ = w.Write([]byte(b.String()))
			default:
				http.NotFound(w, r)
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tvdbURL = server.URL

	details, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "377543", "tvdb-key-1", false)
	if err != nil {
		t.Fatalf("LoadShowDetailsWithCredential() error = %v", err)
	}
	if details.Provider != "TheTVDB" || details.ID != "377543" || details.Title != "JUJUTSU KAISEN" || details.EnglishTitle != "JUJUTSU KAISEN" || details.NativeTitle != "呪術廻戦" {
		t.Fatalf("identity/title mismatch: %+v", details)
	}
	if details.Description != "With his days numbered.\n\nYuji fights curses." {
		t.Fatalf("overview mismatch: %q", details.Description)
	}
	if details.Banner != "https://artworks.thetvdb.com/banners/clean-bg.jpg" {
		t.Fatalf("expected text-free type=3 banner, got %q", details.Banner)
	}
	if details.Score != 0 || details.ScoreScale != 0 || len(details.Related) != 0 || len(details.FeaturedCharacters) != 0 {
		t.Fatalf("unsupported fields must stay empty/zero: score=%v scale=%d related=%d featured=%d", details.Score, details.ScoreScale, len(details.Related), len(details.FeaturedCharacters))
	}
	if details.CountryOfOrigin != "JPN" || details.Rating != "TV-14" || details.Schedule != "Fridays at 00:30" || details.TrailerURL != "https://www.youtube.com/watch?v=pkKu9hLT-t8" {
		t.Fatalf("metadata mismatch: country=%q rating=%q sched=%q trailer=%q", details.CountryOfOrigin, details.Rating, details.Schedule, details.TrailerURL)
	}
	if strings.Join(details.Studios, ",") != "MAPPA" || strings.Join(details.Producers, ",") != "TOHO animation STUDIO" || strings.Join(details.Networks, ",") != "MBS" {
		t.Fatalf("company dedupe mismatch: studios=%v producers=%v networks=%v", details.Studios, details.Producers, details.Networks)
	}
	if len(details.Genres) != 2 {
		t.Fatalf("expected 2 deduped genres, got %v", details.Genres)
	}
	if details.ExternalIDs["imdb"] != "tt12343534" || details.ExternalIDs["wikidata"] != "Q98836216" || details.URL != "https://thetvdb.com/series/jujutsu-kaisen" {
		t.Fatalf("external IDs/URL mismatch: ids=%v url=%q", details.ExternalIDs, details.URL)
	}
	if len(details.Links) != 6 {
		t.Fatalf("expected 6 HTTPS links (insecure & cross-provider omitted), got %+v", details.Links)
	}
	if details.Attribution == nil || !strings.Contains(details.Attribution.LicenseNote, "TheTVDB") || details.Attribution.Sections["related"].Supported || details.Attribution.Sections["statistics"].Supported {
		t.Fatalf("attribution mismatch: %+v", details.Attribution)
	}
	if len(details.Seasons) != 3 || details.Seasons[0].Season != 1 || details.Seasons[1].Season != 2 || details.Seasons[2].Season != 0 || details.Seasons[2].Name != "Specials" {
		t.Fatalf("seasons order mismatch: %+v", details.Seasons)
	}
	if len(details.Synonyms) != 2 {
		t.Fatalf("expected 2 eng synonyms (Sorcery Fight, JJK), got %v", details.Synonyms)
	}

	chars, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheTVDB", "377543", "characters", 1, "tvdb-key-1", false)
	if err != nil || len(chars.People) != 2 || chars.People[0].Name != "Yuji Itadori" || chars.People[0].VoiceActors[0].Name != "Junya Enoki" {
		t.Fatalf("cast mismatch: %+v err=%v", chars, err)
	}
	staff, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheTVDB", "377543", "staff", 1, "tvdb-key-1", false)
	if err != nil || len(staff.People) != 2 || staff.People[0].Role != "Director" || staff.People[1].Role != "Director of season 2" {
		t.Fatalf("crew mismatch: %+v err=%v", staff, err)
	}

	ep1, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "TheTVDB", "377543", "", 1, 1, "tvdb-key-1", false)
	if err != nil || len(ep1.Episodes) != 50 || !ep1.HasNextPage || ep1.Total != 501 || ep1.Episodes[0].Thumbnail != "https://artworks.thetvdb.com/banners/ep1.jpg" {
		t.Fatalf("episodes p1 mismatch: len=%d next=%v total=%d err=%v", len(ep1.Episodes), ep1.HasNextPage, ep1.Total, err)
	}
	ep11, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "TheTVDB", "377543", "", 1, 11, "tvdb-key-1", false)
	if err != nil || len(ep11.Episodes) != 1 || ep11.HasNextPage || ep11.Episodes[0].Number != 501 {
		t.Fatalf("episodes p11 mismatch: len=%d next=%v err=%v", len(ep11.Episodes), ep11.HasNextPage, err)
	}
	sp, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "TheTVDB", "377543", "", 0, 1, "tvdb-key-1", false)
	if err != nil || len(sp.Episodes) != 2 || sp.Episodes[0].Type != "special" || sp.Episodes[0].Thumbnail != "https://artworks.thetvdb.com/banners/series/377543/episodes/sp1.jpg" || sp.Episodes[1].Title != "Special 2" || sp.Episodes[1].Thumbnail != "" {
		t.Fatalf("specials mismatch: %+v err=%v", sp, err)
	}
	if strings.Join(seenPages, ",") != "0,1" {
		t.Fatalf("expected deterministic upstream pages [0 1], got %v", seenPages)
	}
	if logins.Load() != 1 {
		t.Fatalf("expected single login reused across overview/people/episodes, got %d", logins.Load())
	}
	var pe *ProviderError
	if _, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "TheTVDB", "377543", "", 1, 101, "tvdb-key-1", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
		t.Fatalf("expected page 101 ErrorBadResponse, got %#v", err)
	}
}

func TestTVDBArtworkNormalizationAndSecurity(t *testing.T) {
	cases := []struct {
		raw  string
		want string
	}{
		{"/banners/series/1/episodes/a.jpg", "https://artworks.thetvdb.com/banners/series/1/episodes/a.jpg"},
		{"https://artworks.thetvdb.com/banners/v4/series/1/posters/p.jpg", "https://artworks.thetvdb.com/banners/v4/series/1/posters/p.jpg"},
		{"/banners/../secret.jpg", ""},
		{"/banners/%2e%2e/secret.jpg", ""},
		{"/banners/a\\b.jpg", ""},
		{"//evil.example/banners/a.jpg", ""},
		{"http://artworks.thetvdb.com/banners/a.jpg", ""},
		{"https://evil.example/banners/a.jpg", ""},
		{"https://user:pass@artworks.thetvdb.com/banners/a.jpg", ""},
		{"https://artworks.thetvdb.com:8443/banners/a.jpg", ""},
		{"javascript:alert(1)", ""},
	}
	for _, tc := range cases {
		if got := normalizeTVDBArtworkURL(tc.raw); got != tc.want {
			t.Errorf("normalizeTVDBArtworkURL(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}
}

func TestTVDBShowDetailsAuthErrorsAndValidation(t *testing.T) {
	t.Run("missing key and invalid IDs rejected", func(t *testing.T) {
		svc := NewService(nil)
		var pe *ProviderError
		if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "123", "", false); !errors.As(err, &pe) || pe.Code != ErrorMissingCredentials {
			t.Fatalf("expected ErrorMissingCredentials, got %#v", err)
		}
		for _, badID := range []string{"", "bad", "0", "-1"} {
			pe = nil
			if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", badID, "tvdb-key", false); !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
				t.Fatalf("badID %q expected ErrorBadResponse, got %#v", badID, err)
			}
		}
	})

	t.Run("expired JWT retries login once then succeeds", func(t *testing.T) {
		var logins atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if r.URL.Path == "/login" {
				n := logins.Add(1)
				_, _ = fmt.Fprintf(w, `{"data":{"token":"tok-%d"}}`, n)
				return
			}
			if r.Header.Get("Authorization") != "Bearer tok-2" {
				http.Error(w, "expired", http.StatusUnauthorized)
				return
			}
			_, _ = w.Write([]byte(`{"data":{"id":7,"name":"Recovered","slug":"recovered"}}`))
		}))
		defer server.Close()
		svc := NewService(server.Client())
		svc.tvdbURL = server.URL
		det, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "7", "tvdb-key", false)
		if err != nil || det.Title != "Recovered" || logins.Load() != 2 {
			t.Fatalf("expected single re-login recovery, got det=%+v logins=%d err=%v", det, logins.Load(), err)
		}
	})

	t.Run("persistent 401/403 returns ErrorInvalidCredentials without leaking secrets", func(t *testing.T) {
		for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden} {
			var logins atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/login" {
					n := logins.Add(1)
					_, _ = fmt.Fprintf(w, `{"data":{"token":"secret-jwt-%d"}}`, n)
					return
				}
				http.Error(w, "denied", status)
			}))
			svc := NewService(server.Client())
			svc.tvdbURL = server.URL
			_, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "7", "secret-key-xyz", false)
			server.Close()
			var pe *ProviderError
			if !errors.As(err, &pe) || pe.Code != ErrorInvalidCredentials || logins.Load() != 2 {
				t.Fatalf("status %d expected ErrorInvalidCredentials after 2 logins, got logins=%d err=%#v", status, logins.Load(), err)
			}
			if strings.Contains(err.Error(), "secret-key-xyz") || strings.Contains(err.Error(), "secret-jwt") {
				t.Fatalf("credential leaked in error: %v", err)
			}
		}
	})

	t.Run("404, 429, 500, malformed, trailing, oversized, mismatch, cancellation", func(t *testing.T) {
		mode := "404"
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if r.URL.Path == "/login" {
				_, _ = w.Write([]byte(`{"data":{"token":"tok-ok"}}`))
				return
			}
			switch mode {
			case "404":
				http.NotFound(w, r)
			case "429":
				w.Header().Set("Retry-After", "12")
				http.Error(w, "slow down", http.StatusTooManyRequests)
			case "500":
				http.Error(w, "boom", http.StatusInternalServerError)
			case "malformed":
				_, _ = w.Write([]byte(`{not-json`))
			case "trailing":
				_, _ = w.Write([]byte(`{"data":{"id":7,"name":"OK"}} {}`))
			case "oversized":
				_, _ = w.Write([]byte(`{"data":{"id":7,"name":"` + strings.Repeat("a", 2048) + `"}}`))
			case "mismatch":
				_, _ = w.Write([]byte(`{"data":{"id":999,"name":"Wrong"}}`))
			}
		}))
		defer server.Close()

		for _, tc := range []struct {
			mode     string
			wantCode ErrorCode
			maxBytes int64
		}{
			{"404", ErrorNoResults, 0},
			{"429", ErrorRateLimited, 0},
			{"500", ErrorUnavailable, 0},
			{"malformed", ErrorBadResponse, 0},
			{"trailing", ErrorBadResponse, 0},
			{"oversized", ErrorBadResponse, 256},
			{"mismatch", ErrorBadResponse, 0},
		} {
			mode = tc.mode
			client := NewClient(server.Client())
			if tc.maxBytes > 0 {
				client.maxResponseBytes = tc.maxBytes
			}
			svc := NewService(server.Client())
			svc.client = client
			svc.tvdbURL = server.URL
			_, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "7", "tvdb-key", false)
			var pe *ProviderError
			if !errors.As(err, &pe) || pe.Code != tc.wantCode {
				t.Fatalf("mode %s expected %s, got %#v", tc.mode, tc.wantCode, err)
			}
		}

		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		svc := NewService(server.Client())
		svc.tvdbURL = server.URL
		if _, err := svc.LoadShowDetailsWithCredential(ctx, "TheTVDB", "7", "tvdb-key", false); !errors.Is(err, context.Canceled) {
			t.Fatalf("expected context.Canceled, got %v", err)
		}
	})

	t.Run("incomplete short episode page, mismatched episode ID, and 20-page limit", func(t *testing.T) {
		mode := "short"
		epCalls := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if r.URL.Path == "/login" {
				_, _ = w.Write([]byte(`{"data":{"token":"tok-ok"}}`))
				return
			}
			epCalls++
			switch mode {
			case "short":
				writeTVDBEpisodeBatch(w, 7, 1, 1, 3, 21, 500, "", "/banners")
			case "mismatch":
				writeTVDBEpisodeBatch(w, 999, 1, 1, 1, 1, 500, "", "/banners")
			case "limit":
				writeTVDBEpisodeBatch(w, 7, 1, epCalls, 1, 10001, 1, "https://evil.example/next", "/banners")
			}
		}))
		defer server.Close()
		svc := NewService(server.Client())
		svc.tvdbURL = server.URL

		for _, m := range []string{"short", "mismatch", "limit"} {
			mode = m
			epCalls = 0
			_, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "TheTVDB", "7", "", 1, 1, "tvdb-key", true)
			var pe *ProviderError
			if !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
				t.Fatalf("mode %s expected ErrorBadResponse, got %#v", m, err)
			}
			if m == "limit" && epCalls != tvdbMaxShowEpisodePages {
				t.Fatalf("expected exactly %d calls at limit, got %d", tvdbMaxShowEpisodePages, epCalls)
			}
		}
	})
}

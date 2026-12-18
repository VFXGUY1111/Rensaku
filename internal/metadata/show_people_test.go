package metadata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestShowPeopleLazyQueryIdentityAndMultipleVoiceActors(t *testing.T) {
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != "POST" {
			t.Errorf("method %s", r.Method)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprint(w, `{"data":{"Media":{"id":42,"characters":{"pageInfo":{"total":10,"hasNextPage":true},"edges":[{"role":"MAIN","node":{"id":7,"name":{"full":"Example","native":"例"}},"voiceActors":[{"id":101,"name":{"full":"Actor One","native":"声優一"}},{"id":102,"name":{"full":"Actor Two","native":"声優二"}}]}]}}}}`)
	}))
	defer server.Close()
	p := newAniListWithURL(NewClient(server.Client()), server.URL)
	result, err := p.LoadShowPeople(context.Background(), "42", "characters", 1)
	if err != nil {
		t.Fatal(err)
	}
	if calls != 1 || len(result.People) != 1 || result.People[0].ID != "7" || result.People[0].NativeName != "例" || result.Total != 10 || !result.HasNextPage || len(result.People[0].VoiceActors) != 2 {
		t.Fatalf("unexpected result: %+v, calls=%d", result, calls)
	}
	for _, kind := range []string{"", "other"} {
		if _, err := p.LoadShowPeople(context.Background(), "42", kind, 1); err == nil {
			t.Fatal("accepted invalid kind")
		}
	}
	if calls != 1 {
		t.Fatal("invalid inputs triggered network calls")
	}
}

func TestShowPeopleServiceCachingIsolationAndForceRefresh(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		var req struct {
			Query     string         `json:"query"`
			Variables map[string]any `json:"variables"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		page := int(req.Variables["page"].(float64))
		w.Header().Set("Content-Type", "application/json")
		if strings.Contains(req.Query, "staff(") {
			_, _ = fmt.Fprintf(w, `{"data":{"Media":{"id":42,"staff":{"pageInfo":{"total":2,"hasNextPage":false},"edges":[{"role":"Director","node":{"id":%d,"name":{"full":"Staff P%d Call%d"}}}]}}}}`, 500+n, page, n)
			return
		}
		_, _ = fmt.Fprintf(w, `{"data":{"Media":{"id":42,"characters":{"pageInfo":{"total":30,"hasNextPage":true},"edges":[{"role":"MAIN","node":{"id":%d,"name":{"full":"Char P%d Call%d"}},"voiceActors":[]}]}}}}`, 100+n, page, n)
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.aniListURL = server.URL

	c1, err := svc.LoadShowPeople(context.Background(), "AniList", "042", "characters", 1, false)
	if err != nil || len(c1.People) != 1 {
		t.Fatalf("c1=%+v err=%v", c1, err)
	}
	// Canonical ID ("42" == "042") hits cache.
	c1Cached, err := svc.LoadShowPeople(context.Background(), "AniList", "42", "characters", 1, false)
	if err != nil || c1Cached.People[0].Name != c1.People[0].Name || calls.Load() != 1 {
		t.Fatalf("expected cache hit; calls=%d c1=%+v cached=%+v", calls.Load(), c1, c1Cached)
	}
	// Different page and different kind are isolated.
	if _, err := svc.LoadShowPeople(context.Background(), "AniList", "42", "characters", 2, false); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.LoadShowPeople(context.Background(), "AniList", "42", "staff", 1, false); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 3 {
		t.Fatalf("expected 3 calls across p1/p2/staff, got %d", calls.Load())
	}
	// Force refresh refreshes only characters page 1.
	c1Fresh, err := svc.LoadShowPeople(context.Background(), "AniList", "42", "characters", 1, true)
	if err != nil || c1Fresh.People[0].Name == c1.People[0].Name || calls.Load() != 4 {
		t.Fatalf("expected fresh page 1; calls=%d fresh=%+v", calls.Load(), c1Fresh)
	}
	// Staff page 1 remains cached.
	if _, err := svc.LoadShowPeople(context.Background(), "AniList", "42", "staff", 1, false); err != nil || calls.Load() != 4 {
		t.Fatalf("expected staff cache untouched; calls=%d err=%v", calls.Load(), err)
	}
	// Unsupported provider rejected without network call.
	_, err = svc.LoadShowPeople(context.Background(), "TheTVDB", "42", "characters", 1, false)
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorUnsupported || calls.Load() != 4 {
		t.Fatalf("expected ErrorUnsupported without HTTP call; calls=%d err=%#v", calls.Load(), err)
	}
}

func TestShowPeopleRejectsWrongMedia(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprint(w, `{"data":{"Media":{"id":99}}}`)
	}))
	defer server.Close()
	p := newAniListWithURL(NewClient(server.Client()), server.URL)
	if _, err := p.LoadShowPeople(context.Background(), "42", "staff", 1); err == nil || !strings.Contains(err.Error(), "matching") {
		t.Fatalf("expected identity error: %v", err)
	}
}
func TestShowPeoplePaginationBoundaryPage100And101(t *testing.T) {
	t.Run("AniList caps HasNextPage at page 100 and rejects page 101", func(t *testing.T) {
		var calls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			var req struct {
				Variables map[string]any `json:"variables"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			page := int(req.Variables["page"].(float64))
			w.Header().Set("Content-Type", "application/json")
			hasNext := true
			if page == 100 && r.Header.Get("X-End") == "1" {
				hasNext = false
			}
			_, _ = fmt.Fprintf(w, `{"data":{"Media":{"id":42,"characters":{"pageInfo":{"total":3000,"hasNextPage":%t},"edges":[{"role":"MAIN","node":{"id":%d,"name":{"full":"Char P%d"}}}]}}}}`, hasNext, page, page)
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.aniListURL = server.URL

		p99, err := svc.LoadShowPeople(context.Background(), "AniList", "42", "characters", 99, false)
		if err != nil || !p99.HasNextPage {
			t.Fatalf("expected page 99 HasNextPage=true, got %+v (%v)", p99, err)
		}
		p100, err := svc.LoadShowPeople(context.Background(), "AniList", "42", "characters", 100, false)
		if err != nil || p100.HasNextPage {
			t.Fatalf("expected page 100 with more results to clamp HasNextPage=false, got %+v (%v)", p100, err)
		}
		p100End, err := svc.LoadShowPeople(context.Background(), "AniList", "42", "staff", 100, false)
		if err != nil || p100End.HasNextPage {
			t.Fatalf("expected page 100 at end HasNextPage=false, got %+v (%v)", p100End, err)
		}
		callsBefore101 := calls.Load()
		_, err101 := svc.LoadShowPeople(context.Background(), "AniList", "42", "characters", 101, false)
		var pe *ProviderError
		if !errors.As(err101, &pe) || pe.Code != ErrorBadResponse || calls.Load() != callsBefore101 {
			t.Fatalf("expected page 101 ErrorBadResponse without HTTP call; calls=%d/%d err=%#v", calls.Load(), callsBefore101, err101)
		}
	})

	t.Run("TVmaze caps HasNextPage at page 100 for >2400 and exact 2400 entries and rejects 101", func(t *testing.T) {
		var moreThan2400 []ShowPerson
		for i := 1; i <= 2405; i++ {
			moreThan2400 = append(moreThan2400, ShowPerson{ID: fmt.Sprintf("%d", i), Name: fmt.Sprintf("Actor %d", i)})
		}
		exact2400 := moreThan2400[:2400]

		p99 := sliceShowPeoplePage("TVmaze", "42", "characters", 99, 24, moreThan2400)
		if !p99.HasNextPage || len(p99.People) != 24 {
			t.Fatalf("expected TVmaze page 99 HasNextPage=true len=24, got hasNext=%t len=%d", p99.HasNextPage, len(p99.People))
		}
		p100More := sliceShowPeoplePage("TVmaze", "42", "characters", 100, 24, moreThan2400)
		if p100More.HasNextPage || len(p100More.People) != 24 {
			t.Fatalf("expected TVmaze page 100 (>2400) HasNextPage=false len=24, got hasNext=%t len=%d", p100More.HasNextPage, len(p100More.People))
		}
		p100Exact := sliceShowPeoplePage("TVmaze", "42", "characters", 100, 24, exact2400)
		if p100Exact.HasNextPage || len(p100Exact.People) != 24 {
			t.Fatalf("expected TVmaze page 100 (exact 2400) HasNextPage=false len=24, got hasNext=%t len=%d", p100Exact.HasNextPage, len(p100Exact.People))
		}

		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			t.Fatalf("unexpected HTTP call for page 101: %s", r.URL.Path)
		}))
		defer server.Close()
		svc := NewService(server.Client())
		svc.tvmazeURL = server.URL
		_, err101 := svc.LoadShowPeople(context.Background(), "TVmaze", "42", "characters", 101, false)
		var pe *ProviderError
		if !errors.As(err101, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("expected TVmaze page 101 ErrorBadResponse, got %#v", err101)
		}
	})
}

func TestTVmazePeopleCachingInvalidationEmptyAndConcurrentSingleflight(t *testing.T) {
	var castCalls, crewCalls atomic.Int32
	var emptyMode atomic.Bool
	var slowCast atomic.Bool
	castEntered := make(chan struct{}, 2)
	castRelease := make(chan struct{})

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/shows/48450/cast":
			n := castCalls.Add(1)
			if slowCast.Load() {
				castEntered <- struct{}{}
				<-castRelease
			}
			if emptyMode.Load() {
				_, _ = w.Write([]byte("[]"))
				return
			}
			var parts []string
			for i := 1; i <= 30; i++ {
				parts = append(parts, fmt.Sprintf(`{"person":{"id":%d,"name":"Actor %d v%d"},"character":{"id":%d,"name":"Char %d v%d"},"voice":true}`, i, i, n, 1000+i, i, n))
			}
			_, _ = w.Write([]byte("[" + strings.Join(parts, ",") + "]"))
		case "/shows/48450/crew":
			n := crewCalls.Add(1)
			if emptyMode.Load() {
				_, _ = w.Write([]byte("[]"))
				return
			}
			_, _ = fmt.Fprintf(w, `[{"type":"Director","person":{"id":9,"name":"Director v%d"}}]`, n)
		case "/shows/48450":
			_, _ = w.Write([]byte(`{"id":48450,"name":"Jujutsu Kaisen","status":"Running","_embedded":{"seasons":[]}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tvmazeURL = server.URL

	// 1. Page 1 and Page 2 reuse cached full people list (1 HTTP call total).
	p1, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "characters", 1, false)
	if err != nil || len(p1.People) != 24 || !p1.HasNextPage || p1.Total != 30 {
		t.Fatalf("unexpected TVmaze cast page 1: %+v (%v)", p1, err)
	}
	p2, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "characters", 2, false)
	if err != nil || len(p2.People) != 6 || p2.HasNextPage || castCalls.Load() != 1 {
		t.Fatalf("expected TVmaze cast page 2 cache hit; len=%d hasNext=%t calls=%d err=%v", len(p2.People), p2.HasNextPage, castCalls.Load(), err)
	}

	// Crew is isolated from cast.
	crew1, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "staff", 1, false)
	if err != nil || len(crew1.People) != 1 || crewCalls.Load() != 1 {
		t.Fatalf("unexpected crew1: %+v (%v)", crew1, err)
	}

	// 2. Force Refresh invalidates only target kind (characters) while leaving crew cached.
	p1Refreshed, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "characters", 1, true)
	if err != nil || castCalls.Load() != 2 || !strings.Contains(p1Refreshed.People[0].Name, "v2") {
		t.Fatalf("expected cast refresh v2; calls=%d first=%+v err=%v", castCalls.Load(), p1Refreshed.People[0], err)
	}
	crewAfterCastRefresh, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "staff", 1, false)
	if err != nil || crewCalls.Load() != 1 || crewAfterCastRefresh.People[0].Name != "Director v1" {
		t.Fatalf("expected crew cache untouched after cast refresh; calls=%d crew=%+v", crewCalls.Load(), crewAfterCastRefresh)
	}

	// 3. Show-level invalidation (LoadShowDetails(..., true)) invalidates both people caches.
	if _, err := svc.LoadShowDetails(context.Background(), "TVmaze", "48450", true); err != nil {
		t.Fatal(err)
	}
	p1AfterShowRefresh, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "characters", 1, false)
	if err != nil || castCalls.Load() != 3 || !strings.Contains(p1AfterShowRefresh.People[0].Name, "v3") {
		t.Fatalf("expected show refresh to invalidate TVmaze cast; calls=%d first=%+v err=%v", castCalls.Load(), p1AfterShowRefresh.People, err)
	}
	crewAfterShowRefresh, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "staff", 1, false)
	if err != nil || crewCalls.Load() != 2 || crewAfterShowRefresh.People[0].Name != "Director v2" {
		t.Fatalf("expected show refresh to invalidate TVmaze crew; calls=%d crew=%+v err=%v", crewCalls.Load(), crewAfterShowRefresh, err)
	}

	// 4. Empty cast/crew results work cleanly.
	emptyMode.Store(true)
	emptyCast, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "characters", 1, true)
	if err != nil || len(emptyCast.People) != 0 || emptyCast.HasNextPage || emptyCast.Total != 0 {
		t.Fatalf("expected clean empty cast, got %+v (%v)", emptyCast, err)
	}
	emptyCrew, err := svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "staff", 1, true)
	if err != nil || len(emptyCrew.People) != 0 || emptyCrew.HasNextPage || emptyCrew.Total != 0 {
		t.Fatalf("expected clean empty crew, got %+v (%v)", emptyCrew, err)
	}

	// 5. Concurrent requests share singleflight HTTP call.
	emptyMode.Store(false)
	if _, err := svc.LoadShowDetails(context.Background(), "TVmaze", "48450", true); err != nil {
		t.Fatal(err)
	}
	_, _, flights := svc.ensureShowStateFor("tvmaze")
	joined := make(chan struct{}, 1)
	flights.onJoin = func(_ string, waiters int) {
		if waiters == 2 {
			joined <- struct{}{}
		}
	}
	defer func() { flights.onJoin = nil }()

	callsBeforeSF := castCalls.Load()
	slowCast.Store(true)
	var wg sync.WaitGroup
	var r1, r2 ShowPeople
	var e1, e2 error
	wg.Add(2)
	go func() {
		defer wg.Done()
		r1, e1 = svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "characters", 1, false)
	}()
	select {
	case <-castEntered:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for singleflight cast request")
	}
	go func() {
		defer wg.Done()
		r2, e2 = svc.LoadShowPeople(context.Background(), "TVmaze", "48450", "characters", 1, false)
	}()
	select {
	case <-joined:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for second singleflight waiter")
	}
	close(castRelease)
	wg.Wait()

	if e1 != nil || e2 != nil || castCalls.Load() != callsBeforeSF+1 || len(r1.People) != 24 || len(r2.People) != 24 {
		t.Fatalf("singleflight failed: e1=%v e2=%v calls=%d/%d len1=%d len2=%d", e1, e2, castCalls.Load(), callsBeforeSF+1, len(r1.People), len(r2.People))
	}
}
func TestTMDBPeopleCachingPaginationInvalidationEmptyAndSingleflight(t *testing.T) {
	var creditsCalls atomic.Int32
	var emptyMode atomic.Bool
	var slowCredits atomic.Bool
	entered := make(chan struct{}, 2)
	release := make(chan struct{})

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/tv/1396":
			_, _ = w.Write([]byte(`{"id":1396,"name":"Breaking Bad","type":"Scripted","status":"Ended","genres":[{"name":"Drama"}],"seasons":[]}`))
		case "/tv/1396/aggregate_credits":
			n := creditsCalls.Add(1)
			if slowCredits.Load() {
				entered <- struct{}{}
				<-release
			}
			if emptyMode.Load() {
				_, _ = w.Write([]byte(`{"cast":[],"crew":[]}`))
				return
			}
			var castParts []string
			for i := 1; i <= 30; i++ {
				castParts = append(castParts, fmt.Sprintf(`{"id":%d,"name":"Actor %d v%d","order":%d,"total_episode_count":62,"roles":[{"character":"Role %d"}]}`, i, i, n, i, i))
			}
			_, _ = fmt.Fprintf(w, `{"cast":[%s],"crew":[{"id":900,"name":"Vince Gilligan v%d","department":"Production","jobs":[{"job":"Executive Producer"},{"job":"Creator"}]}]}`, strings.Join(castParts, ","), n)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tmdbURL = server.URL
	tok := "eyJ.valid.token"

	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "1396", tok, false); err != nil {
		t.Fatal(err)
	}

	p1, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "characters", 1, tok, false)
	if err != nil || len(p1.People) != 24 || !p1.HasNextPage || p1.Total != 30 {
		t.Fatalf("unexpected TMDB cast page 1: %+v (%v)", p1, err)
	}
	if p1.People[0].VoiceActors[0].PerformerLabel != "Performer" {
		t.Fatalf("live-action TMDB show must use Performer label, got %q", p1.People[0].VoiceActors[0].PerformerLabel)
	}
	p2, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "characters", 2, tok, false)
	if err != nil || len(p2.People) != 6 || p2.HasNextPage || creditsCalls.Load() != 1 {
		t.Fatalf("expected TMDB cast page 2 cache hit; len=%d hasNext=%t calls=%d err=%v", len(p2.People), p2.HasNextPage, creditsCalls.Load(), err)
	}

	// Crew stays independent from cast.
	crew1, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "staff", 1, tok, false)
	if err != nil || len(crew1.People) != 2 || creditsCalls.Load() != 2 {
		t.Fatalf("unexpected TMDB crew: %+v calls=%d (%v)", crew1, creditsCalls.Load(), err)
	}

	// Page 101 rejected without HTTP call.
	_, err101 := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "characters", 101, tok, false)
	var pe *ProviderError
	if !errors.As(err101, &pe) || pe.Code != ErrorBadResponse || creditsCalls.Load() != 2 {
		t.Fatalf("expected page 101 ErrorBadResponse without HTTP; calls=%d err=%#v", creditsCalls.Load(), err101)
	}

	// Force Refresh refreshes cast only; crew stays cached.
	p1Fresh, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "characters", 1, tok, true)
	if err != nil || creditsCalls.Load() != 3 || !strings.Contains(p1Fresh.People[0].VoiceActors[0].Name, "v3") {
		t.Fatalf("expected cast refresh v3; calls=%d first=%+v err=%v", creditsCalls.Load(), p1Fresh.People[0], err)
	}
	crewCached, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "staff", 1, tok, false)
	if err != nil || creditsCalls.Load() != 3 || !strings.Contains(crewCached.People[0].Name, "v2") {
		t.Fatalf("expected crew untouched after cast refresh; calls=%d crew=%+v err=%v", creditsCalls.Load(), crewCached.People, err)
	}

	// Empty cast/crew & show-level invalidation.
	emptyMode.Store(true)
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "1396", tok, true); err != nil {
		t.Fatal(err)
	}
	emptyCast, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "characters", 1, tok, false)
	if err != nil || len(emptyCast.People) != 0 || emptyCast.HasNextPage || emptyCast.Total != 0 {
		t.Fatalf("expected empty cast after show refresh, got %+v (%v)", emptyCast, err)
	}

	// Concurrent singleflight deduplication.
	emptyMode.Store(false)
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "1396", tok, true); err != nil {
		t.Fatal(err)
	}
	_, _, flights := svc.ensureShowStateFor("themoviedb")
	joined := make(chan struct{}, 1)
	flights.onJoin = func(_ string, waiters int) {
		if waiters == 2 {
			joined <- struct{}{}
		}
	}
	defer func() { flights.onJoin = nil }()

	beforeSF := creditsCalls.Load()
	slowCredits.Store(true)
	var wg sync.WaitGroup
	var r1, r2 ShowPeople
	var e1, e2 error
	wg.Add(2)
	go func() {
		defer wg.Done()
		r1, e1 = svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "characters", 1, tok, false)
	}()
	select {
	case <-entered:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for TMDB singleflight cast request")
	}
	go func() {
		defer wg.Done()
		r2, e2 = svc.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "1396", "characters", 1, tok, false)
	}()
	select {
	case <-joined:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for second TMDB singleflight waiter")
	}
	close(release)
	wg.Wait()

	if e1 != nil || e2 != nil || creditsCalls.Load() != beforeSF+1 || len(r1.People) != 24 || len(r2.People) != 24 {
		t.Fatalf("TMDB singleflight failed: e1=%v e2=%v calls=%d/%d len1=%d len2=%d", e1, e2, creditsCalls.Load(), beforeSF+1, len(r1.People), len(r2.People))
	}
}

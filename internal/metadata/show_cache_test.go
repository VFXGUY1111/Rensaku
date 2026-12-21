package metadata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

func TestServiceCachesShowDetailsAndRespectsRateLimitHeaders(t *testing.T) {
	var requests atomic.Int32
	var rateLimitMode atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		if rateLimitMode.Load() {
			w.Header().Set("Retry-After", "42")
			http.Error(w, "too many requests", http.StatusTooManyRequests)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"Media":{"id":40748,"title":{"english":"Jujutsu Kaisen"},"genres":["Action"],"studios":{"edges":[{"isMain":true,"node":{"name":"MAPPA","isAnimationStudio":true}}]},"relations":{"edges":[]}}}}`))
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.aniListURL = server.URL

	first, err := svc.LoadShowDetails(context.Background(), "AniList", "40748", false)
	if err != nil || first.Title != "Jujutsu Kaisen" {
		t.Fatalf("first load = %+v, %v", first, err)
	}
	second, err := svc.LoadShowDetails(context.Background(), "AniList", "40748", false)
	if err != nil || second.Title != "Jujutsu Kaisen" || requests.Load() != 1 {
		t.Fatalf("expected cached hit with 1 request, got requests=%d err=%v", requests.Load(), err)
	}

	rateLimitMode.Store(true)
	_, err = svc.LoadShowDetails(context.Background(), "AniList", "113415", false)
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorRateLimited || !strings.Contains(pe.Error(), "42 seconds") {
		t.Fatalf("expected rate-limited error with Retry-After, got %#v", err)
	}
	beforeCount := requests.Load()
	_, err = svc.LoadShowDetails(context.Background(), "AniList", "154587", false)
	if !errors.As(err, &pe) || pe.Code != ErrorRateLimited || requests.Load() != beforeCount {
		t.Fatalf("expected local gate block without new HTTP call, got requests=%d err=%#v", requests.Load(), err)
	}
}

func TestShowDetailsForceRefreshInvalidatesOnlyTargetAnime(t *testing.T) {
	var seq atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := seq.Add(1)
		var req struct {
			Query     string         `json:"query"`
			Variables map[string]any `json:"variables"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		id := int(req.Variables["id"].(float64))
		w.Header().Set("Content-Type", "application/json")
		if strings.Contains(req.Query, "characters(") && strings.Contains(req.Query, "$page") {
			_, _ = fmt.Fprintf(w, `{"data":{"Media":{"id":%d,"characters":{"pageInfo":{"total":1,"hasNextPage":false},"edges":[{"role":"MAIN","node":{"id":1,"name":{"full":"Char v%d"}},"voiceActors":[]}]}}}}`, id, n)
			return
		}
		_, _ = fmt.Fprintf(w, `{"data":{"Media":{"id":%d,"title":{"english":"Show %d v%d"}}}}`, id, id, n)
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.aniListURL = server.URL

	s1, err := svc.LoadShowDetails(context.Background(), "AniList", "100", false)
	if err != nil {
		t.Fatal(err)
	}
	s2, err := svc.LoadShowDetails(context.Background(), "AniList", "200", false)
	if err != nil {
		t.Fatal(err)
	}
	c1, err := svc.LoadShowPeople(context.Background(), "AniList", "100", "characters", 1, false)
	if err != nil {
		t.Fatal(err)
	}
	if seq.Load() != 3 {
		t.Fatalf("expected 3 initial calls, got %d", seq.Load())
	}

	s1Fresh, err := svc.LoadShowDetails(context.Background(), "AniList", "100", true)
	if err != nil || s1Fresh.Title == s1.Title {
		t.Fatalf("expected refreshed title for 100; old=%q fresh=%q err=%v", s1.Title, s1Fresh.Title, err)
	}
	s2Cached, err := svc.LoadShowDetails(context.Background(), "AniList", "200", false)
	if err != nil || s2Cached.Title != s2.Title {
		t.Fatalf("expected anime 200 to stay cached; old=%q got=%q err=%v", s2.Title, s2Cached.Title, err)
	}
	c1AfterRefresh, err := svc.LoadShowPeople(context.Background(), "AniList", "100", "characters", 1, false)
	if err != nil || c1AfterRefresh.People[0].Name == c1.People[0].Name {
		t.Fatalf("expected anime 100 characters cache to be evicted by refresh; old=%q got=%q err=%v", c1.People[0].Name, c1AfterRefresh.People[0].Name, err)
	}
}

func TestShowInFlightDeduplicationAndDeterministicCallerCancellation(t *testing.T) {
	started := make(chan struct{}, 2)
	release := make(chan struct{})
	reqCanceled := make(chan struct{}, 1)
	var hits atomic.Int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		_, _ = io.Copy(io.Discard, r.Body)
		started <- struct{}{}
		select {
		case <-release:
		case <-r.Context().Done():
			reqCanceled <- struct{}{}
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"Deduped Show"}}}}`))
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.aniListURL = server.URL
	_, _, flights := svc.ensureShowDetailsState()

	joinedSecond := make(chan struct{}, 2)
	flights.onJoin = func(_ string, waiters int) {
		if waiters == 2 {
			joinedSecond <- struct{}{}
		}
	}

	ctxA, cancelA := context.WithCancel(context.Background())
	errACh := make(chan error, 1)
	resBCh := make(chan struct {
		res ShowDetails
		err error
	}, 1)

	go func() {
		_, err := svc.LoadShowDetails(ctxA, "AniList", "42", false)
		errACh <- err
	}()
	<-started

	go func() {
		res, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false)
		resBCh <- struct {
			res ShowDetails
			err error
		}{res: res, err: err}
	}()
	<-joinedSecond

	cancelA()
	if errA := <-errACh; !errors.Is(errA, context.Canceled) {
		t.Fatalf("expected caller A canceled, got %v", errA)
	}
	select {
	case <-reqCanceled:
		t.Fatal("underlying HTTP request canceled while caller B was still waiting")
	default:
	}

	close(release)
	gotB := <-resBCh
	if gotB.err != nil || gotB.res.Title != "Deduped Show" {
		t.Fatalf("caller B should succeed despite caller A canceling: %+v", gotB)
	}
	if hits.Load() != 1 {
		t.Fatalf("expected 1 deduplicated HTTP call, got %d", hits.Load())
	}

	started2 := make(chan struct{}, 1)
	reqCanceled2 := make(chan struct{}, 1)
	server2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		started2 <- struct{}{}
		<-r.Context().Done()
		reqCanceled2 <- struct{}{}
	}))
	defer server2.Close()

	svc2 := NewService(server2.Client())
	svc2.aniListURL = server2.URL
	_, _, flights2 := svc2.ensureShowDetailsState()
	joinedTwo := make(chan struct{}, 1)
	flights2.onJoin = func(_ string, waiters int) {
		if waiters == 2 {
			joinedTwo <- struct{}{}
		}
	}

	ctx1, cancel1 := context.WithCancel(context.Background())
	ctx2, cancel2 := context.WithCancel(context.Background())
	done1 := make(chan error, 1)
	done2 := make(chan error, 1)

	go func() {
		_, err := svc2.LoadShowDetails(ctx1, "AniList", "77", false)
		done1 <- err
	}()
	<-started2
	go func() {
		_, err := svc2.LoadShowDetails(ctx2, "AniList", "77", false)
		done2 <- err
	}()
	<-joinedTwo

	cancel1()
	if err := <-done1; !errors.Is(err, context.Canceled) {
		t.Fatalf("caller 1 err = %v", err)
	}
	select {
	case <-reqCanceled2:
		t.Fatal("HTTP request canceled before final waiter left")
	default:
	}

	cancel2()
	if err := <-done2; !errors.Is(err, context.Canceled) {
		t.Fatalf("caller 2 err = %v", err)
	}
	select {
	case <-reqCanceled2:
	case <-time.After(2 * time.Second):
		t.Fatal("underlying HTTP request was not canceled when final waiter left")
	}
}

func TestShowInvalidationRacePreventsStaleWriteback(t *testing.T) {
	firstStarted := make(chan struct{}, 1)
	releaseFirst := make(chan struct{})
	var callNum atomic.Int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		n := callNum.Add(1)
		w.Header().Set("Content-Type", "application/json")
		if n == 1 {
			firstStarted <- struct{}{}
			<-releaseFirst
			_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"Stale Response"}}}}`))
			return
		}
		_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"Fresh Refreshed Response"}}}}`))
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.aniListURL = server.URL

	firstDone := make(chan ShowDetails, 1)
	go func() {
		res, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false)
		if err != nil {
			t.Errorf("first load failed: %v", err)
		}
		firstDone <- res
	}()

	<-firstStarted
	fresh, err := svc.LoadShowDetails(context.Background(), "AniList", "42", true)
	if err != nil || fresh.Title != "Fresh Refreshed Response" {
		t.Fatalf("refresh = %+v, %v", fresh, err)
	}

	close(releaseFirst)
	<-firstDone

	cached, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false)
	if err != nil || cached.Title != "Fresh Refreshed Response" || callNum.Load() != 2 {
		t.Fatalf("cache was overwritten by stale in-flight response: got=%q calls=%d err=%v", cached.Title, callNum.Load(), err)
	}
}

func TestShowNonRefreshCallerJoinsActiveForceRefreshFlight(t *testing.T) {
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	var hits atomic.Int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		_, _ = io.Copy(io.Discard, r.Body)
		started <- struct{}{}
		<-release
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"Shared Refresh"}}}}`))
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.aniListURL = server.URL
	_, _, flights := svc.ensureShowDetailsState()

	joined := make(chan struct{}, 1)
	flights.onJoin = func(_ string, waiters int) {
		if waiters == 2 {
			joined <- struct{}{}
		}
	}

	var wg sync.WaitGroup
	var r1, r2 ShowDetails
	var e1, e2 error
	wg.Add(2)

	go func() {
		defer wg.Done()
		r1, e1 = svc.LoadShowDetails(context.Background(), "AniList", "42", true)
	}()
	<-started
	go func() {
		defer wg.Done()
		r2, e2 = svc.LoadShowDetails(context.Background(), "AniList", "42", false)
	}()
	<-joined
	close(release)
	wg.Wait()

	if e1 != nil || e2 != nil || r1.Title != "Shared Refresh" || r2.Title != "Shared Refresh" || hits.Load() != 1 {
		t.Fatalf("unexpected refresh join: e1=%v e2=%v r1=%q r2=%q hits=%d", e1, e2, r1.Title, r2.Title, hits.Load())
	}
}

func TestShowFlightPanicRecoveryFailsEveryWaiterExplicitly(t *testing.T) {
	fg := newShowFlightGroup()
	entered := make(chan struct{}, 1)
	joined := make(chan struct{}, 1)
	triggerPanic := make(chan struct{})

	fg.onJoin = func(_ string, waiters int) {
		if waiters == 2 {
			joined <- struct{}{}
		}
	}

	err1Ch := make(chan error, 1)
	err2Ch := make(chan error, 1)
	val1Ch := make(chan any, 1)
	val2Ch := make(chan any, 1)

	go func() {
		val, err := fg.Do(context.Background(), "k:panic", func(context.Context) (any, error) {
			entered <- struct{}{}
			<-triggerPanic
			panic("boom inside provider flight")
		})
		val1Ch <- val
		err1Ch <- err
	}()
	<-entered
	go func() {
		val, err := fg.Do(context.Background(), "k:panic", func(context.Context) (any, error) {
			return "should-not-run", nil
		})
		val2Ch <- val
		err2Ch <- err
	}()
	<-joined
	close(triggerPanic)

	e1, e2 := <-err1Ch, <-err2Ch
	v1, v2 := <-val1Ch, <-val2Ch
	if e1 == nil || e2 == nil || v1 != nil || v2 != nil {
		t.Fatalf("panic must return explicit errors to all waiters; v1=%v e1=%v v2=%v e2=%v", v1, e1, v2, e2)
	}

	okVal, okErr := fg.Do(context.Background(), "k:panic", func(context.Context) (any, error) {
		return "recovered", nil
	})
	if okErr != nil || okVal != "recovered" {
		t.Fatalf("expected clean recovery after panic; val=%v err=%v", okVal, okErr)
	}
}

func TestShowRateGateResetAndHTTPStatusMapping(t *testing.T) {
	var mode atomic.Int32
	futureReset := time.Now().Add(45 * time.Second).Unix()
	var hits atomic.Int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		switch mode.Load() {
		case 1:
			w.Header().Set("X-RateLimit-Remaining", "0")
			w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(futureReset, 10))
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":{"Media":{"id":10,"title":{"english":"Last Allowed"}}}}`))
		case 2:
			http.Error(w, "blocked", http.StatusForbidden)
		case 3:
			http.Error(w, "not found", http.StatusNotFound)
		default:
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
		}
	}))
	defer server.Close()

	svc1 := NewService(server.Client())
	svc1.aniListURL = server.URL
	mode.Store(1)
	if _, err := svc1.LoadShowDetails(context.Background(), "AniList", "10", false); err != nil {
		t.Fatalf("first call failed: %v", err)
	}
	before := hits.Load()
	_, err := svc1.LoadShowDetails(context.Background(), "AniList", "11", false)
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorRateLimited || hits.Load() != before {
		t.Fatalf("expected rate-limit block from X-RateLimit-Reset; hits=%d/%d err=%#v", hits.Load(), before, err)
	}

	for _, tc := range []struct {
		modeVal int32
		want    ErrorCode
	}{
		{2, ErrorUnavailable},
		{3, ErrorNoResults},
		{4, ErrorUnavailable},
	} {
		svc := NewService(server.Client())
		svc.aniListURL = server.URL
		mode.Store(tc.modeVal)
		_, err := svc.LoadShowDetails(context.Background(), "AniList", "55", false)
		if !errors.As(err, &pe) || pe.Code != tc.want {
			t.Fatalf("mode %d expected %q, got %#v", tc.modeVal, tc.want, err)
		}
	}
}

func TestShowSessionCacheEvictionExpiryAndAtomicSnapshots(t *testing.T) {
	cache := newShowSessionCache()
	cache.maxEntries = 2
	now := time.Unix(1_700_000_000, 0)
	cache.now = func() time.Time { return now }

	cache.Set("a", 1)
	cache.Set("b", 2)
	cache.Set("c", 3)
	if _, ok := cache.Get("a"); ok {
		t.Fatal("expected oldest entry a to be evicted")
	}
	now = now.Add(20 * time.Minute)
	if _, ok := cache.Get("c"); ok {
		t.Fatal("expected entry c to expire after TTL")
	}

	scopeKey := "anilist:42"
	peopleKey := "people:anilist:42:characters:1"
	sGen, kGen := cache.InvalidateKeyAndSnapshot(scopeKey, peopleKey)
	if sGen != 0 || kGen != 1 {
		t.Fatalf("unexpected gens before show invalidation: sGen=%d kGen=%d", sGen, kGen)
	}
	sAfterShow, _ := cache.InvalidateShow("anilist", "42")
	if sAfterShow != 1 {
		t.Fatalf("expected scopeGen=1, got %d", sAfterShow)
	}
	if wrote := cache.SetIfGenerations(scopeKey, sGen, peopleKey, kGen, "stale"); wrote {
		t.Fatal("stale people writeback succeeded despite InvalidateShow advancing scopeGen")
	}
}
func TestServiceIsolatesCachesAndRateLimitsAcrossAniListAndTVmazeWithCollidingIDs(t *testing.T) {
	var tvmaze429 atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/shows/42" {
			if tvmaze429.Load() {
				w.Header().Set("Retry-After", "12")
				http.Error(w, "rate limit", http.StatusTooManyRequests)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":42,"name":"TVmaze Show 42","url":"https://www.tvmaze.com/shows/42","_embedded":{"seasons":[]}}`))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"AniList Show 42"}}}}`))
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.aniListURL = server.URL
	svc.tvmazeURL = server.URL

	al, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false)
	if err != nil || al.Title != "AniList Show 42" {
		t.Fatalf("AniList 42 = %+v, %v", al, err)
	}
	tv, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false)
	if err != nil || tv.Title != "TVmaze Show 42" {
		t.Fatalf("TVmaze 42 = %+v, %v", tv, err)
	}

	// Refreshing TVmaze 42 must NOT evict AniList 42, and TVmaze 429 must NOT block AniList.
	tvmaze429.Store(true)
	_, err = svc.LoadShowDetails(context.Background(), "TVmaze", "42", true)
	var pe *ProviderError
	if !errors.As(err, &pe) || pe.Code != ErrorRateLimited {
		t.Fatalf("expected TVmaze 429 error, got %#v", err)
	}
	alAfter, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false)
	if err != nil || alAfter.Title != "AniList Show 42" {
		t.Fatalf("AniList cache/gate affected by TVmaze rate limit: %+v, %v", alAfter, err)
	}
}
func TestSeasonCountsCacheIsolationForceRefreshAndStaleSidebarProtection(t *testing.T) {
	firstStarted := make(chan struct{}, 1)
	releaseFirst := make(chan struct{})
	var epReq atomic.Int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/shows/42/episodes":
			n := epReq.Add(1)
			if n == 1 {
				firstStarted <- struct{}{}
				<-releaseFirst
				_, _ = w.Write([]byte(`[{"season":1,"number":1,"type":"regular","airdate":"2020-01-01"}]`))
				return
			}
			_, _ = w.Write([]byte(`[
				{"season":1,"number":1,"type":"regular","airdate":"2020-01-01"},
				{"season":1,"number":2,"type":"regular","airdate":"2020-01-08"}
			]`))
		case "/shows/42/seasons":
			_, _ = w.Write([]byte(`[{"number":1,"name":"Season 1","endDate":"2020-03-01"}]`))
		case "/shows/42":
			_, _ = w.Write([]byte(`{
				"id": 42,
				"name": "Ended Show 42",
				"status": "Ended",
				"_embedded": {
					"seasons": [{"id": 1, "number": 1, "name": "Season 1", "endDate": "2020-03-01"}]
				}
			}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tvmazeURL = server.URL

	sidebarDone := make(chan []SeasonDetail, 1)
	go func() {
		d, err := svc.LoadSeasonDetails(context.Background(), "TVmaze", "42", "")
		if err != nil {
			t.Errorf("sidebar LoadSeasonDetails error: %v", err)
		}
		sidebarDone <- d
	}()
	<-firstStarted

	fresh, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", true)
	if err != nil || fresh.Seasons[0].EpisodeCount != 2 {
		t.Fatalf("expected refreshed count=2, got %+v, %v", fresh.Seasons, err)
	}

	close(releaseFirst)
	<-sidebarDone

	cache, _, _ := svc.ensureShowStateFor("tvmaze")
	rawSnap, ok := cache.Get("seasoncounts:tvmaze:42")
	if !ok {
		t.Fatal("expected seasoncounts:tvmaze:42 to remain cached")
	}
	snap := rawSnap.(tvmazeSeasonCountSnapshot)
	if snap.Seasons[1].RegularCount != 2 {
		t.Fatalf("stale sidebar response overwrote fresher seasoncounts! got %d, want 2", snap.Seasons[1].RegularCount)
	}
	if _, ok := cache.Get("seasoncounts:anilist:42"); ok {
		t.Fatal("unexpected cross-provider seasoncounts entry")
	}
}

func TestDoShowJSONGetAndGraphQLResponseValidation(t *testing.T) {
	type sampleResp struct {
		ID   int    `json:"id"`
		Name string `json:"name"`
	}
	type gqlResp struct {
		Data struct {
			Media struct {
				ID int `json:"id"`
			} `json:"Media"`
		} `json:"data"`
	}

	boundaryName := strings.Repeat("a", 45)
	boundaryJSON := "{\"id\":42,\"name\":\"" + boundaryName + "\"}" // 64 bytes
	if len(boundaryJSON) != 64 {
		t.Fatalf("test setup error: expected 64 bytes, got %d", len(boundaryJSON))
	}
	gqlBoundary := "{\"data\":{\"Media\":{\"id\":42}}}"
	var gqlPadNeeded = 64 - len(gqlBoundary)
	gqlBoundaryPadded := gqlBoundary + strings.Repeat(" ", gqlPadNeeded)

	var mode string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch mode {
		case "get-boundary":
			_, _ = w.Write([]byte(boundaryJSON))
		case "get-whitespace":
			_, _ = w.Write([]byte("{\"id\":42,\"name\":\"ok\"}   \n\t "))
		case "get-oversized-single":
			_, _ = w.Write([]byte("{\"id\":42,\"name\":\"" + strings.Repeat("a", 46) + "\"}"))
		case "get-oversized-padded":
			_, _ = w.Write([]byte("{\"id\":42,\"name\":\"ok\"}" + strings.Repeat(" ", 256)))
		case "get-oversized-huge":
			_, _ = w.Write([]byte("{\"id\":42}" + strings.Repeat(" ", 262144)))
		case "get-malformed":
			_, _ = w.Write([]byte("{\"id\":42"))
		case "get-empty":
			_, _ = w.Write([]byte(""))
		case "get-trailing-json":
			_, _ = w.Write([]byte("{\"id\":42}{\"id\":99}"))
		case "get-trailing-scalar":
			_, _ = w.Write([]byte("{\"id\":42} null"))
		case "get-trailing-garbage":
			_, _ = w.Write([]byte("{\"id\":42} garbage"))
		case "get-429":
			w.Header().Set("Retry-After", "5")
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = w.Write([]byte("rate limited"))
		case "gql-boundary":
			_, _ = w.Write([]byte(gqlBoundaryPadded))
		case "gql-whitespace":
			_, _ = w.Write([]byte(gqlBoundary + " \n\t "))
		case "gql-oversized-padded":
			_, _ = w.Write([]byte(gqlBoundary + strings.Repeat(" ", 128)))
		case "gql-malformed":
			_, _ = w.Write([]byte("{\"data\":"))
		case "gql-trailing-json":
			_, _ = w.Write([]byte(gqlBoundary + "{\"extra\":1}"))
		case "gql-trailing-garbage":
			_, _ = w.Write([]byte(gqlBoundary + " trailing"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	client := NewClient(server.Client())
	client.maxResponseBytes = 64

	mode = "get-boundary"
	var okGet sampleResp
	if err := doShowJSONGet(context.Background(), client, server.URL, "TVmaze", "test", nil, &okGet); err != nil {
		t.Fatalf("exact boundary JSON should succeed: %v", err)
	}
	if okGet.ID != 42 || okGet.Name != boundaryName {
		t.Fatalf("unexpected decoded boundary struct: %+v", okGet)
	}

	mode = "get-whitespace"
	var wsGet sampleResp
	if err := doShowJSONGet(context.Background(), client, server.URL, "TVmaze", "test", nil, &wsGet); err != nil {
		t.Fatalf("valid JSON with trailing whitespace should succeed: %v", err)
	}
	if wsGet.ID != 42 || wsGet.Name != "ok" {
		t.Fatalf("unexpected whitespace struct: %+v", wsGet)
	}

	for _, badMode := range []string{
		"get-oversized-single",
		"get-oversized-padded",
		"get-oversized-huge",
		"get-malformed",
		"get-empty",
		"get-trailing-json",
		"get-trailing-scalar",
		"get-trailing-garbage",
	} {
		mode = badMode
		var out sampleResp
		err := doShowJSONGet(context.Background(), client, server.URL, "TVmaze", "test", nil, &out)
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("mode %s: expected ErrorBadResponse, got %#v", badMode, err)
		}
		if strings.HasPrefix(badMode, "get-oversized") && out.ID != 0 {
			t.Fatalf("mode %s: oversized payload must fail before decoding, got ID=%d", badMode, out.ID)
		}
	}

	gate := newShowRateGate()
	mode = "get-429"
	var rlOut sampleResp
	err429 := doShowJSONGet(context.Background(), client, server.URL, "TVmaze", "test", gate, &rlOut)
	var pe429 *ProviderError
	if !errors.As(err429, &pe429) || pe429.Code != ErrorRateLimited {
		t.Fatalf("expected ErrorRateLimited on 429, got %#v", err429)
	}

	cancelCtx, cancel := context.WithCancel(context.Background())
	cancel()
	errCancel := doShowJSONGet(cancelCtx, client, server.URL, "TVmaze", "test", nil, &rlOut)
	if !errors.Is(errCancel, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", errCancel)
	}

	mode = "gql-boundary"
	var okGQL gqlResp
	if err := doShowGraphQL(context.Background(), client, server.URL, "AniList", "test", "q", nil, nil, &okGQL); err != nil || okGQL.Data.Media.ID != 42 {
		t.Fatalf("gql boundary failed: err=%v out=%+v", err, okGQL)
	}
	mode = "gql-whitespace"
	var wsGQL gqlResp
	if err := doShowGraphQL(context.Background(), client, server.URL, "AniList", "test", "q", nil, nil, &wsGQL); err != nil || wsGQL.Data.Media.ID != 42 {
		t.Fatalf("gql trailing whitespace failed: err=%v out=%+v", err, wsGQL)
	}
	for _, badGQL := range []string{
		"gql-oversized-padded",
		"gql-malformed",
		"gql-trailing-json",
		"gql-trailing-garbage",
	} {
		mode = badGQL
		var out gqlResp
		err := doShowGraphQL(context.Background(), client, server.URL, "AniList", "test", "q", nil, nil, &out)
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorBadResponse {
			t.Fatalf("gql mode %s: expected ErrorBadResponse, got %#v", badGQL, err)
		}
		if badGQL == "gql-oversized-padded" && out.Data.Media.ID != 0 {
			t.Fatalf("gql oversized payload must fail before decoding, got ID=%d", out.Data.Media.ID)
		}
	}
}
func TestShowFlightGroupAttributesProviderAndOperationOnErrors(t *testing.T) {
	fg := newShowFlightGroup()

	_, panicErr := fg.DoFor(context.Background(), "tvmaze:ep:panic", "TVmaze", "show episodes", func(context.Context) (any, error) {
		panic("boom episodes")
	})
	var pePanic *ProviderError
	if !errors.As(panicErr, &pePanic) || pePanic.Provider != "TVmaze" || pePanic.Operation != "show episodes" || pePanic.Code != ErrorBadResponse {
		t.Fatalf("expected TVmaze show episodes panic attribution, got %#v", panicErr)
	}

	_, nilErr := fg.DoFor(context.Background(), "tvmaze:art:empty", "TVmaze", "artwork fallback", func(context.Context) (any, error) {
		return nil, nil
	})
	var peNil *ProviderError
	if !errors.As(nilErr, &peNil) || peNil.Provider != "TVmaze" || peNil.Operation != "artwork fallback" || peNil.Code != ErrorUnavailable {
		t.Fatalf("expected TVmaze artwork fallback nil-result attribution, got %#v", nilErr)
	}

	entered := make(chan struct{}, 1)
	release := make(chan struct{})
	joined := make(chan struct{}, 1)
	fg.onJoin = func(_ string, waiters int) {
		if waiters == 2 {
			joined <- struct{}{}
		}
	}
	err1Ch := make(chan error, 1)
	err2Ch := make(chan error, 1)
	go func() {
		_, err := fg.DoFor(context.Background(), "tvmaze:ep:shared-panic", "TVmaze", "show episodes", func(context.Context) (any, error) {
			entered <- struct{}{}
			<-release
			panic("shared boom")
		})
		err1Ch <- err
	}()
	<-entered
	go func() {
		_, err := fg.DoFor(context.Background(), "tvmaze:ep:shared-panic", "TVmaze", "show episodes", func(context.Context) (any, error) {
			return "unreachable", nil
		})
		err2Ch <- err
	}()
	<-joined
	close(release)
	for idx, gotErr := range []error{<-err1Ch, <-err2Ch} {
		var pe *ProviderError
		if !errors.As(gotErr, &pe) || pe.Provider != "TVmaze" || pe.Operation != "show episodes" {
			t.Fatalf("waiter %d got unexpected attribution: %#v", idx, gotErr)
		}
	}
}
func TestTheMovieDBCacheIsolationCredentialRotationAndRateLimit(t *testing.T) {
	var tmdb429 atomic.Bool
	var tmdbCalls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/tv/42":
			n := tmdbCalls.Add(1)
			if tmdb429.Load() {
				http.Error(w, "rate limited", http.StatusTooManyRequests)
				return
			}
			_, _ = fmt.Fprintf(w, `{"id":42,"name":"TMDB Show 42 v%d","status":"Ended","first_air_date":"2020-01-01","last_air_date":"2020-03-01","seasons":[{"id":1,"season_number":1,"name":"S1","episode_count":10,"air_date":"2020-01-01"}]}`, n)
		case "/shows/42":
			_, _ = w.Write([]byte(`{"id":42,"name":"TVmaze Show 42","url":"https://www.tvmaze.com/shows/42","_embedded":{"seasons":[]}}`))
		default:
			_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"AniList Show 42"}}}}`))
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.aniListURL = server.URL
	svc.tvmazeURL = server.URL
	svc.tmdbURL = server.URL

	al, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniList", "42", "", false)
	if err != nil || al.Title != "AniList Show 42" {
		t.Fatalf("AniList 42 = %+v, %v", al, err)
	}
	tv, err := svc.LoadShowDetailsWithCredential(context.Background(), "TVmaze", "42", "", false)
	if err != nil || tv.Title != "TVmaze Show 42" {
		t.Fatalf("TVmaze 42 = %+v, %v", tv, err)
	}
	tm1, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "42", "key-one", false)
	if err != nil || tm1.Title != "TMDB Show 42 v1" || tm1.Episodes != 10 {
		t.Fatalf("TMDB 42 = %+v, %v", tm1, err)
	}

	// Clearing TMDB credential MUST NOT return cached entry!
	_, missingErr := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "42", "", false)
	var pe *ProviderError
	if !errors.As(missingErr, &pe) || pe.Code != ErrorMissingCredentials {
		t.Fatalf("expected ErrorMissingCredentials when key removed despite warm cache, got %#v", missingErr)
	}

	// Rotating credential invalidates stale TMDB cache without disturbing AniList or TVmaze.
	tm2, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "42", "key-two", false)
	if err != nil || tm2.Title != "TMDB Show 42 v2" {
		t.Fatalf("expected credential rotation to re-fetch v2, got %+v (%v)", tm2, err)
	}
	if al2, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false); err != nil || al2.Title != "AniList Show 42" {
		t.Fatalf("AniList cache broken by TMDB rotation: %+v (%v)", al2, err)
	}

	// TMDB 429 activates TMDB rate gate without blocking TVmaze or AniList.
	tmdb429.Store(true)
	_, err429 := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "42", "key-two", true)
	if !errors.As(err429, &pe) || pe.Code != ErrorRateLimited {
		t.Fatalf("expected TMDB ErrorRateLimited, got %#v", err429)
	}
	callsAt429 := tmdbCalls.Load()
	_, errGate := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "43", "key-two", false)
	if !errors.As(errGate, &pe) || pe.Code != ErrorRateLimited || tmdbCalls.Load() != callsAt429 {
		t.Fatalf("expected TMDB local gate block; calls=%d/%d err=%#v", tmdbCalls.Load(), callsAt429, errGate)
	}
	if tv2, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", true); err != nil || tv2.Title != "TVmaze Show 42" {
		t.Fatalf("TVmaze affected by TMDB 429 gate: %+v (%v)", tv2, err)
	}
}

func TestTMDBCredentialRotationConcurrencyDoesNotJoinOldFlightOrPoisonNewCache(t *testing.T) {
	t.Run("cold-cache rotation isolates flights and blocks stale writeback across details, episodes, and people", func(t *testing.T) {
		oldDetailsStarted := make(chan struct{}, 1)
		releaseOldDetails := make(chan struct{})
		oldEpStarted := make(chan struct{}, 1)
		releaseOldEp := make(chan struct{})
		oldPeopleStarted := make(chan struct{}, 1)
		releaseOldPeople := make(chan struct{})

		var detCalls, epCalls, pplCalls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			key := r.URL.Query().Get("api_key")
			switch r.URL.Path {
			case "/tv/42":
				detCalls.Add(1)
				if key == "key-old" {
					oldDetailsStarted <- struct{}{}
					<-releaseOldDetails
					_, _ = w.Write([]byte(`{"id":42,"name":"Stale Old Details","status":"Ended","first_air_date":"2020-01-01","seasons":[{"id":1,"season_number":1,"episode_count":1,"air_date":"2020-01-01"}]}`))
					return
				}
				_, _ = w.Write([]byte(`{"id":42,"name":"Fresh New Details","status":"Ended","first_air_date":"2020-01-01","seasons":[{"id":1,"season_number":1,"episode_count":1,"air_date":"2020-01-01"}]}`))
			case "/tv/42/season/1":
				epCalls.Add(1)
				if key == "key-old" {
					oldEpStarted <- struct{}{}
					<-releaseOldEp
					_, _ = w.Write([]byte(`{"episodes":[{"id":1,"season_number":1,"episode_number":1,"name":"Stale Old Ep"}]}`))
					return
				}
				_, _ = w.Write([]byte(`{"episodes":[{"id":1,"season_number":1,"episode_number":1,"name":"Fresh New Ep"}]}`))
			case "/tv/42/aggregate_credits":
				pplCalls.Add(1)
				if key == "key-old" {
					oldPeopleStarted <- struct{}{}
					<-releaseOldPeople
					_, _ = w.Write([]byte(`{"cast":[{"id":1,"name":"Old Actor","order":1,"total_episode_count":1,"roles":[{"character":"Old Char"}]}],"crew":[]}`))
					return
				}
				_, _ = w.Write([]byte(`{"cast":[{"id":2,"name":"New Actor","order":1,"total_episode_count":1,"roles":[{"character":"New Char"}]}],"crew":[]}`))
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tmdbURL = server.URL
		_, _, flights := svc.ensureShowStateFor("themoviedb")
		flights.onJoin = func(flightKey string, waiters int) {
			if waiters > 1 {
				t.Errorf("unexpected singleflight join across rotated credentials on %s (waiters=%d)", flightKey, waiters)
			}
		}
		defer func() { flights.onJoin = nil }()

		// 1. Cold-cache ShowDetails: key-old starts in flight before any key exists in generations map.
		oldDetDone := make(chan ShowDetails, 1)
		go func() {
			res, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "42", "key-old", false)
			if err != nil {
				t.Errorf("old details failed: %v", err)
			}
			oldDetDone <- res
		}()
		select {
		case <-oldDetailsStarted:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for key-old details")
		}

		// Rotate to key-new while key-old is still in flight -> must NOT join key-old's flight.
		newDet, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "42", "key-new", false)
		if err != nil || newDet.Title != "Fresh New Details" || detCalls.Load() != 2 {
			t.Fatalf("expected independent fresh key-new details; got=%+v calls=%d err=%v", newDet, detCalls.Load(), err)
		}
		close(releaseOldDetails)
		if gotOld := <-oldDetDone; gotOld.Title != "Stale Old Details" {
			t.Fatalf("unexpected old caller result: %+v", gotOld)
		}
		cachedDet, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "42", "key-new", false)
		if err != nil || cachedDet.Title != "Fresh New Details" || detCalls.Load() != 2 {
			t.Fatalf("stale key-old overwrote new cache or missed cache! got=%+v calls=%d err=%v", cachedDet, detCalls.Load(), err)
		}

		// 2. Cold-cache ShowEpisodes rotation race (new service for true cold cache).
		svcEp := NewService(server.Client())
		svcEp.tmdbURL = server.URL
		oldEpDone := make(chan ShowEpisodes, 1)
		go func() {
			res, err := svcEp.LoadShowEpisodesWithCredential(context.Background(), "TheMovieDB", "42", "", 1, "key-old", false)
			if err != nil {
				t.Errorf("old ep failed: %v", err)
			}
			oldEpDone <- res
		}()
		select {
		case <-oldEpStarted:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for key-old episodes")
		}
		newEp, err := svcEp.LoadShowEpisodesWithCredential(context.Background(), "TheMovieDB", "42", "", 1, "key-new", false)
		if err != nil || len(newEp.Episodes) != 1 || newEp.Episodes[0].Title != "Fresh New Ep" || epCalls.Load() != 2 {
			t.Fatalf("expected fresh key-new ep; got=%+v calls=%d err=%v", newEp, epCalls.Load(), err)
		}
		close(releaseOldEp)
		<-oldEpDone
		cachedEp, err := svcEp.LoadShowEpisodesWithCredential(context.Background(), "TheMovieDB", "42", "", 1, "key-new", false)
		if err != nil || cachedEp.Episodes[0].Title != "Fresh New Ep" || epCalls.Load() != 2 {
			t.Fatalf("stale key-old overwrote episode cache! got=%+v calls=%d err=%v", cachedEp, epCalls.Load(), err)
		}

		// 3. Cold-cache ShowPeople rotation race.
		svcPpl := NewService(server.Client())
		svcPpl.tmdbURL = server.URL
		oldPplDone := make(chan ShowPeople, 1)
		go func() {
			res, err := svcPpl.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "42", "characters", 1, "key-old", false)
			if err != nil {
				t.Errorf("old people failed: %v", err)
			}
			oldPplDone <- res
		}()
		select {
		case <-oldPeopleStarted:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for key-old people")
		}
		newPpl, err := svcPpl.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "42", "characters", 1, "key-new", false)
		if err != nil || len(newPpl.People) != 1 || newPpl.People[0].Name != "New Char" || pplCalls.Load() != 2 {
			t.Fatalf("expected fresh key-new people; got=%+v calls=%d err=%v", newPpl, pplCalls.Load(), err)
		}
		close(releaseOldPeople)
		<-oldPplDone
		cachedPpl, err := svcPpl.LoadShowPeopleWithCredential(context.Background(), "TheMovieDB", "42", "characters", 1, "key-new", false)
		if err != nil || cachedPpl.People[0].Name != "New Char" || pplCalls.Load() != 2 {
			t.Fatalf("stale key-old overwrote people cache! got=%+v calls=%d err=%v", cachedPpl, pplCalls.Load(), err)
		}
	})

	t.Run("clearing credential while in-flight prevents stale writeback when old key returns", func(t *testing.T) {
		started := make(chan struct{}, 1)
		release := make(chan struct{})
		var calls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			started <- struct{}{}
			<-release
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":99,"name":"Stale After Clear","status":"Ended","seasons":[]}`))
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tmdbURL = server.URL

		done := make(chan struct{}, 1)
		go func() {
			_, _ = svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "99", "key-old", false)
			done <- struct{}{}
		}()
		select {
		case <-started:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for key-old flight")
		}

		// Clear credential while in-flight.
		_, missErr := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "99", "", false)
		var pe *ProviderError
		if !errors.As(missErr, &pe) || pe.Code != ErrorMissingCredentials {
			t.Fatalf("expected ErrorMissingCredentials, got %#v", missErr)
		}
		close(release)
		<-done

		// Re-entering key-old must NOT read stale writeback from pre-clear flight.
		_, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "99", "key-old", false)
		_ = err
		if calls.Load() != 2 {
			t.Fatalf("expected stale writeback rejected so re-entering key performs fresh call 2, got calls=%d", calls.Load())
		}
	})
}

func TestShowJSONGetTMDBRetryRateGateSingleflightAndIsolation(t *testing.T) {
	t.Run("rechecks showRateGate on every attempt and stops retrying if gate becomes blocked", func(t *testing.T) {
		var attempts atomic.Int32
		var delays []time.Duration
		gate := newShowRateGate()
		gate.now = func() time.Time { return time.Unix(1000, 0) }

		client := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				attempts.Add(1)
				return nil, &url.Error{Op: "Get", URL: r.URL.String(), Err: syscall.ECONNRESET}
			}),
		})

		err := doShowJSONGetWithOptions(context.Background(), client, "https://api.themoviedb.org/3/tv/95479?api_key=mysecret", "TheMovieDB", "show details", gate, &map[string]any{}, showJSONRequestOptions{
			Treat401And403AsCredential: true,
			MaxAttempts:                tmdbMaxGetAttempts,
			RetryWait: func(_ context.Context, d time.Duration) error {
				delays = append(delays, d)
				// Simulate a sibling caller observing a 429 Retry-After during backoff.
				gate.Observe(http.Header{"Retry-After": []string{"12"}}, http.StatusTooManyRequests)
				return nil
			},
		})
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorRateLimited {
			t.Fatalf("expected attempt 2 blocked by rate gate with ErrorRateLimited, got %#v", err)
		}
		if attempts.Load() != 1 || len(delays) != 1 {
			t.Fatalf("expected 1 network attempt before gate block; attempts=%d delays=%d", attempts.Load(), len(delays))
		}
	})

	t.Run("recovers mid-stream read drop via ShowDetails singleflight and isolates TVmaze/AniList", func(t *testing.T) {
		var tmdbCalls atomic.Int32
		var tvmazeCalls atomic.Int32
		var anilistCalls atomic.Int32
		var failedBodyCloses atomic.Int32

		svc := NewService(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				if r.URL.Host == "api.tvmaze.com" {
					tvmazeCalls.Add(1)
					return nil, &url.Error{Op: "Get", URL: r.URL.String(), Err: syscall.ECONNRESET}
				}
				if r.URL.Host == "graphql.anilist.co" {
					anilistCalls.Add(1)
					return nil, &url.Error{Op: "Post", URL: r.URL.String(), Err: syscall.ECONNRESET}
				}
				n := tmdbCalls.Add(1)
				if n == 1 {
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body: &testErrBody{
							data:     []byte(`{"id":95479,`),
							readErr:  io.ErrUnexpectedEOF,
							closeCnt: &failedBodyCloses,
						},
					}, nil
				}
				if n == 2 {
					if !r.Close {
						t.Errorf("expected retry attempt 2 to set req.Close=true")
					}
					return nil, &url.Error{Op: "Get", URL: r.URL.String(), Err: io.EOF}
				}
				if !r.Close {
					t.Errorf("expected retry attempt 3 to set req.Close=true")
				}
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"id":95479,"name":"JUJUTSU KAISEN","status":"Returning Series","seasons":[]}`)),
				}, nil
			}),
		})

		// Concurrent callers share one singleflight execution and recover cleanly within 3 attempts.
		var wg sync.WaitGroup
		var res1, res2 ShowDetails
		var err1, err2 error
		wg.Add(2)
		go func() {
			defer wg.Done()
			res1, err1 = svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "95479", "eyJ.valid.token", false)
		}()
		go func() {
			defer wg.Done()
			res2, err2 = svc.LoadShowDetailsWithCredential(context.Background(), "TheMovieDB", "95479", "eyJ.valid.token", false)
		}()
		wg.Wait()

		if err1 != nil || err2 != nil || res1.Title != "JUJUTSU KAISEN" || res2.Title != "JUJUTSU KAISEN" {
			t.Fatalf("expected coalesced TMDB recovery, got res1=%+v (%v) res2=%+v (%v)", res1, err1, res2, err2)
		}
		if tmdbCalls.Load() != 3 || failedBodyCloses.Load() != 1 {
			t.Fatalf("expected 3 TMDB attempts across singleflight and 1 closed failed body, got calls=%d closes=%d", tmdbCalls.Load(), failedBodyCloses.Load())
		}

		// TVmaze & AniList remain single-attempt only.
		if _, err := svc.LoadShowDetails(context.Background(), "TVmaze", "1", false); err == nil || tvmazeCalls.Load() != 1 {
			t.Fatalf("expected TVmaze single-attempt only; calls=%d err=%v", tvmazeCalls.Load(), err)
		}
		if _, err := svc.LoadShowDetails(context.Background(), "AniList", "1", false); err == nil || anilistCalls.Load() != 1 {
			t.Fatalf("expected AniList single-attempt only; calls=%d err=%v", anilistCalls.Load(), err)
		}
	})

	t.Run("doShowJSONGetWithOptions never retries 401/403/429/malformed JSON and aborts on context cancel", func(t *testing.T) {
		gate := newShowRateGate()
		var calls atomic.Int32
		client := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				calls.Add(1)
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     http.Header{"Content-Type": []string{"application/json"}},
					Body:       io.NopCloser(strings.NewReader(`{"id":`)),
				}, nil
			}),
		})
		err := doShowJSONGetWithOptions(context.Background(), client, "https://api.themoviedb.org/3/tv/1", "TheMovieDB", "show details", gate, &map[string]any{}, showJSONRequestOptions{
			MaxAttempts: tmdbMaxGetAttempts,
			RetryWait: func(context.Context, time.Duration) error {
				t.Fatal("malformed JSON must never enter retry wait")
				return nil
			},
		})
		if err == nil || calls.Load() != 1 {
			t.Fatalf("expected single attempt on malformed JSON, got calls=%d err=%v", calls.Load(), err)
		}

		// Context cancel during real backoff sleep aborts cleanly.
		ctx, cancel := context.WithCancel(context.Background())
		var cancelCalls atomic.Int32
		cancelClient := NewClient(&http.Client{
			Transport: testRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				cancelCalls.Add(1)
				go func() {
					time.Sleep(15 * time.Millisecond)
					cancel()
				}()
				return nil, &url.Error{Op: "Get", URL: r.URL.String(), Err: io.EOF}
			}),
		})
		errCancel := doShowJSONGetWithOptions(ctx, cancelClient, "https://api.themoviedb.org/3/tv/1", "TheMovieDB", "show details", gate, &map[string]any{}, showJSONRequestOptions{
			MaxAttempts: tmdbMaxGetAttempts,
		})
		if !errors.Is(errCancel, context.Canceled) || cancelCalls.Load() != 1 {
			t.Fatalf("expected context.Canceled after 1 attempt, got calls=%d err=%v", cancelCalls.Load(), errCancel)
		}
	})
}

func TestTMDBEpisodeGroupCacheIsolationRotationAndConcurrentSingleflight(t *testing.T) {
	var grpCalls atomic.Int32
	var tvCalls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/tv/95479":
			n := tvCalls.Add(1)
			_, _ = fmt.Fprintf(w, `{
				"id": 95479,
				"status": "Ended",
				"seasons": [{"season_number": 1}],
				"episode_groups": {"results": [{"id": "64a3fc4fe9da6900ae2fa807", "name": "Seasons v%d", "type": 6, "group_count": 2, "episode_count": 2}]}
			}`, n)
		case "/tv/episode_group/64a3fc4fe9da6900ae2fa807":
			n := grpCalls.Add(1)
			_, _ = fmt.Fprintf(w, `{
				"id": "64a3fc4fe9da6900ae2fa807",
				"name": "Seasons",
				"type": 6,
				"groups": [
					{"id": "g1", "name": "Season 1", "order": 1, "episodes": [{"id": 1, "show_id": 95479, "season_number": 1, "episode_number": 1, "order": 0, "name": "S1E1 v%d"}]},
					{"id": "g2", "name": "Season 2", "order": 2, "episodes": [{"id": 2, "show_id": 95479, "season_number": 1, "episode_number": 2, "order": 0, "name": "S2E1 v%d"}]}
				]
			}`, n, n)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tmdbURL = server.URL

	// Concurrent requests across Seasons 1 & 2 coalesce into 1 HTTP request for the group!
	var wg sync.WaitGroup
	var e1, e2 []EpisodeInfo
	var err1, err2 error
	wg.Add(2)
	go func() {
		defer wg.Done()
		e1, err1 = svc.LoadEpisodesWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", 1, "64a3fc4fe9da6900ae2fa807", "key-a")
	}()
	go func() {
		defer wg.Done()
		e2, err2 = svc.LoadEpisodesWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", 2, "64a3fc4fe9da6900ae2fa807", "key-a")
	}()
	wg.Wait()
	if err1 != nil || err2 != nil || len(e1) != 1 || len(e2) != 1 || e1[0].Title != "S1E1 v1" || e2[0].Title != "S2E1 v1" || grpCalls.Load() != 1 {
		t.Fatalf("expected coalesced single group HTTP fetch; grpCalls=%d e1=%+v (%v) e2=%+v (%v)", grpCalls.Load(), e1, err1, e2, err2)
	}

	// Rotating TMDB credential invalidates cached epgroups & epgroup entries immediately!
	eFresh, err := svc.LoadEpisodesWithEpisodeGroup(context.Background(), "TheMovieDB", "95479", 1, "64a3fc4fe9da6900ae2fa807", "key-b")
	if err != nil || eFresh[0].Title != "S1E1 v2" || grpCalls.Load() != 2 || tvCalls.Load() < 2 {
		t.Fatalf("expected credential rotation to evict epgroup cache; got %+v grpCalls=%d tvCalls=%d err=%v", eFresh, grpCalls.Load(), tvCalls.Load(), err)
	}

	catAfter, err := svc.LoadEpisodeGroupCatalog(context.Background(), "TheMovieDB", "95479", "key-b")
	if err != nil || len(catAfter.OriginalSeasons) != 1 || catAfter.Groups[0].Name != "Seasons v2" {
		t.Fatalf("expected rotated catalog: %+v (%v)", catAfter, err)
	}
	// ShowDetails InvalidateShow (forceRefresh=true) also invalidates epgroup caches.
	if _, err := svc.LoadShowEpisodeGroupWithCredential(context.Background(), "TheMovieDB", "95479", "64a3fc4fe9da6900ae2fa807", "key-b", true); err != nil {
		t.Fatal(err)
	}
	if grpCalls.Load() != 3 {
		t.Fatalf("expected forceRefresh on LoadShowEpisodeGroup to re-fetch v3, grpCalls=%d", grpCalls.Load())
	}
}

func TestKitsuBypassesShowSessionCacheAndRevalidatesETag(t *testing.T) {
	var calls atomic.Int32
	var seenIfNoneMatch atomic.Value
	seenIfNoneMatch.Store("")
	var mode atomic.Int32
	started := make(chan struct{}, 2)
	release := make(chan struct{})

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/anime/42":
			n := calls.Add(1)
			seenIfNoneMatch.Store(r.Header.Get("If-None-Match"))
			switch mode.Load() {
			case 1:
				if r.Header.Get("If-None-Match") == `W/"kitsu-v1"` {
					w.Header().Set("Cache-Control", "must-revalidate, max-age=0, private")
					w.Header().Set("ETag", `W/"kitsu-v1"`)
					w.WriteHeader(http.StatusNotModified)
					return
				}
			case 2:
				http.Error(w, "rate limited", http.StatusTooManyRequests)
				return
			case 3:
				select {
				case started <- struct{}{}:
				default:
				}
				<-release
			}
			w.Header().Set("Content-Type", "application/vnd.api+json")
			w.Header().Set("Cache-Control", "must-revalidate, max-age=0, private")
			w.Header().Set("ETag", fmt.Sprintf(`W/"kitsu-v%d"`, n))
			_, _ = fmt.Fprintf(w, `{"data":{"id":"42","type":"anime","attributes":{"slug":"show-42","canonicalTitle":"Kitsu Show %d","episodeCount":12}}}`, n)
		case "/shows/42":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":42,"name":"TVmaze 42","_embedded":{"seasons":[]}}`))
		default:
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"AniList 42"}}}}`))
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.kitsuURL = server.URL
	svc.tvmazeURL = server.URL
	svc.aniListURL = server.URL

	// 1. Initial call stores ETag in kitsuETagCache only (never in showSessionCache).
	first, err := svc.LoadShowDetails(context.Background(), "Kitsu", "42", false)
	if err != nil || first.Title != "Kitsu Show 1" || calls.Load() != 1 {
		t.Fatalf("first Kitsu call failed: %+v calls=%d err=%v", first, calls.Load(), err)
	}
	if svc.showCache != nil {
		svc.showCache.mu.Lock()
		for k := range svc.showCache.entries {
			if strings.Contains(k, "kitsu") {
				svc.showCache.mu.Unlock()
				t.Fatalf("Kitsu must not write to showSessionCache, found %q", k)
			}
		}
		svc.showCache.mu.Unlock()
	}

	// 2. Subsequent call revalidates with If-None-Match and accepts 304 without re-decoding.
	mode.Store(1)
	second, err := svc.LoadShowDetails(context.Background(), "Kitsu", "42", false)
	if err != nil || second.Title != "Kitsu Show 1" || calls.Load() != 2 {
		t.Fatalf("304 revalidation failed: %+v calls=%d err=%v", second, calls.Load(), err)
	}
	if got := seenIfNoneMatch.Load().(string); got != `W/"kitsu-v1"` {
		t.Fatalf("expected If-None-Match W/\"kitsu-v1\", got %q", got)
	}

	// 3. forceRefresh omits If-None-Match and fetches fresh data.
	mode.Store(0)
	refreshed, err := svc.LoadShowDetails(context.Background(), "Kitsu", "42", true)
	if err != nil || refreshed.Title != "Kitsu Show 3" {
		t.Fatalf("forceRefresh failed: %+v err=%v", refreshed, err)
	}
	if got := seenIfNoneMatch.Load().(string); got != "" {
		t.Fatalf("forceRefresh must omit If-None-Match, got %q", got)
	}

	// 4. Concurrent forceRefresh does not join stale flight & Kitsu 429 never falls back to stale data or blocks other providers.
	mode.Store(3)
	_, _, flights := svc.ensureShowStateFor("kitsu")
	flights.onJoin = func(flightKey string, waiters int) {
		if waiters > 1 {
			t.Errorf("forceRefresh joined stale flight: %s", flightKey)
		}
	}
	defer func() { flights.onJoin = nil }()

	oldDone := make(chan error, 1)
	go func() {
		_, e := svc.LoadShowDetails(context.Background(), "Kitsu", "42", false)
		oldDone <- e
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for slow Kitsu flight")
	}
	mode.Store(2)
	_, err429 := svc.LoadShowDetails(context.Background(), "Kitsu", "42", true)
	var pe *ProviderError
	if !errors.As(err429, &pe) || pe.Code != ErrorRateLimited {
		t.Fatalf("expected ErrorRateLimited on 429 (never stale value), got %#v", err429)
	}
	close(release)
	<-oldDone

	if tv, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false); err != nil || tv.Title != "TVmaze 42" {
		t.Fatalf("TVmaze impacted by Kitsu rate gate: %+v (%v)", tv, err)
	}
	if al, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false); err != nil || al.Title != "AniList 42" {
		t.Fatalf("AniList impacted by Kitsu rate gate: %+v (%v)", al, err)
	}
}

func TestKitsuOverlappingForceRefreshKeepsNewerETagAuthoritative(t *testing.T) {
	oldStarted := make(chan struct{}, 1)
	oldRelease := make(chan struct{})
	closed := false
	closeOld := func() {
		if !closed {
			closed = true
			close(oldRelease)
		}
	}
	defer closeOld()

	var revalHeader atomic.Value
	revalHeader.Store("")
	var freshHeader atomic.Value
	freshHeader.Store("unset")
	var calls atomic.Int32

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/anime/77" {
			http.NotFound(w, r)
			return
		}
		n := calls.Add(1)
		switch n {
		case 1:
			// Ordinary request blocks until newer Force Refresh completes first.
			select {
			case oldStarted <- struct{}{}:
			default:
			}
			<-oldRelease
			w.Header().Set("Content-Type", "application/vnd.api+json")
			w.Header().Set("Cache-Control", "must-revalidate, max-age=0, private")
			w.Header().Set("ETag", `W/"kitsu-old"`)
			_, _ = w.Write([]byte(`{"data":{"id":"77","type":"anime","attributes":{"slug":"show-77","canonicalTitle":"Kitsu Old","episodeCount":12}}}`))
		case 2:
			// Force Refresh completes first and stores W/"kitsu-new".
			freshHeader.Store(r.Header.Get("If-None-Match"))
			w.Header().Set("Content-Type", "application/vnd.api+json")
			w.Header().Set("Cache-Control", "must-revalidate, max-age=0, private")
			w.Header().Set("ETag", `W/"kitsu-new"`)
			_, _ = w.Write([]byte(`{"data":{"id":"77","type":"anime","attributes":{"slug":"show-77","canonicalTitle":"Kitsu New","episodeCount":12}}}`))
		case 3:
			// Subsequent conditional revalidation must send W/"kitsu-new".
			inm := r.Header.Get("If-None-Match")
			revalHeader.Store(inm)
			if inm != `W/"kitsu-new"` {
				http.Error(w, "unexpected etag", http.StatusBadRequest)
				return
			}
			w.Header().Set("Cache-Control", "must-revalidate, max-age=0, private")
			w.Header().Set("ETag", `W/"kitsu-new"`)
			w.WriteHeader(http.StatusNotModified)
		default:
			http.Error(w, "unexpected request", http.StatusInternalServerError)
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.kitsuURL = server.URL

	// 1. Start ordinary request and wait until it is in flight.
	oldResCh := make(chan ShowDetails, 1)
	oldErrCh := make(chan error, 1)
	go func() {
		res, err := svc.LoadShowDetails(context.Background(), "Kitsu", "77", false)
		oldResCh <- res
		oldErrCh <- err
	}()
	select {
	case <-oldStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for ordinary Kitsu request")
	}

	// 2. Trigger Force Refresh and complete it first.
	fresh, err := svc.LoadShowDetails(context.Background(), "Kitsu", "77", true)
	if err != nil {
		t.Fatalf("Force Refresh failed: %v", err)
	}
	if fresh.Title != "Kitsu New" {
		t.Fatalf("Force Refresh title = %q, want %q", fresh.Title, "Kitsu New")
	}
	if got := freshHeader.Load().(string); got != "" {
		t.Fatalf("Force Refresh must omit If-None-Match, got %q", got)
	}

	// 3. Complete the older ordinary request afterward.
	closeOld()
	if oldErr := <-oldErrCh; oldErr != nil {
		t.Fatalf("older request returned unexpected error: %v", oldErr)
	}
	if oldRes := <-oldResCh; oldRes.Title != "Kitsu Old" {
		t.Fatalf("older response title = %q, want %q", oldRes.Title, "Kitsu Old")
	}

	// 4. Newer cached value and ETag must remain authoritative.
	cachedETag, cachedVal, ok, gen := svc.kitsuETagCache.Snapshot("details:kitsu:77")
	if !ok || gen != 1 || cachedETag != `W/"kitsu-new"` {
		t.Fatalf("expected authoritative cache gen=1 etag=W/\"kitsu-new\", got ok=%v gen=%d etag=%q", ok, gen, cachedETag)
	}
	cachedDetails, isDetails := cachedVal.(ShowDetails)
	if !isDetails || cachedDetails.Title != "Kitsu New" {
		t.Fatalf("expected authoritative cached title %q, got %#v", "Kitsu New", cachedVal)
	}

	// 5. Subsequent conditional revalidation must send W/"kitsu-new" and return "Kitsu New" on 304.
	revalidated, err := svc.LoadShowDetails(context.Background(), "Kitsu", "77", false)
	if err != nil {
		t.Fatalf("revalidation failed: %v", err)
	}
	if got := revalHeader.Load().(string); got != `W/"kitsu-new"` {
		t.Fatalf("revalidation If-None-Match = %q, want W/\"kitsu-new\"", got)
	}
	if revalidated.Title != "Kitsu New" {
		t.Fatalf("revalidated title = %q, want %q", revalidated.Title, "Kitsu New")
	}
	if calls.Load() != 3 {
		t.Fatalf("expected 3 HTTP calls, got %d", calls.Load())
	}
}

func TestTVDBCacheIsolationTokenReuseRotationAndRateGate(t *testing.T) {
	oldStarted := make(chan struct{}, 1)
	oldRelease := make(chan struct{})
	closed := false
	closeOld := func() {
		if !closed {
			closed = true
			close(oldRelease)
		}
	}
	defer closeOld()

	var logins atomic.Int32
	var extCalls atomic.Int32
	var holdOld atomic.Bool
	var mode429 atomic.Bool

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/login":
			logins.Add(1)
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				http.Error(w, "bad", http.StatusBadRequest)
				return
			}
			switch body["apikey"] {
			case "tvdb-key-1":
				_, _ = w.Write([]byte(`{"data":{"token":"tok-k1"}}`))
			case "tvdb-key-2":
				_, _ = w.Write([]byte(`{"data":{"token":"tok-k2"}}`))
			default:
				http.Error(w, "unauthorized", http.StatusUnauthorized)
			}
		case "/series/42/extended":
			if mode429.Load() {
				w.Header().Set("Retry-After", "15")
				http.Error(w, "rate limited", http.StatusTooManyRequests)
				return
			}
			extCalls.Add(1)
			if r.Header.Get("Authorization") == "Bearer tok-k1" {
				if holdOld.Load() {
					select {
					case oldStarted <- struct{}{}:
					default:
					}
					<-oldRelease
				}
				_, _ = w.Write([]byte(`{"data":{"id":42,"name":"TVDB Key1","slug":"show-42","characters":[{"id":1,"name":"Hero","peopleId":9,"peopleType":"Actor","personName":"Actor One"}]}}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":{"id":42,"name":"TVDB Key2","slug":"show-42","characters":[{"id":1,"name":"Hero","peopleId":9,"peopleType":"Actor","personName":"Actor Two"}]}}`))
		case "/series/43/extended":
			extCalls.Add(1)
			_, _ = w.Write([]byte(`{"data":{"id":43,"name":"TVDB Show 43","slug":"show-43"}}`))
		case "/shows/42":
			_, _ = w.Write([]byte(`{"id":42,"name":"TVmaze 42","_embedded":{"seasons":[]}}`))
		default:
			_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"AniList 42"}}}}`))
		}
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.tvdbURL = server.URL
	svc.tvmazeURL = server.URL
	svc.aniListURL = server.URL

	d1, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "tvdb-key-1", false)
	if err != nil || d1.Title != "TVDB Key1" || logins.Load() != 1 || extCalls.Load() != 1 {
		t.Fatalf("first load mismatch: %+v logins=%d ext=%d err=%v", d1, logins.Load(), extCalls.Load(), err)
	}
	if _, err := svc.LoadShowPeopleWithCredential(context.Background(), "TheTVDB", "42", "characters", 1, "tvdb-key-1", false); err != nil || extCalls.Load() != 1 {
		t.Fatalf("expected backfilled cast cache hit, ext=%d err=%v", extCalls.Load(), err)
	}
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "43", "tvdb-key-1", false); err != nil || logins.Load() != 1 || extCalls.Load() != 2 {
		t.Fatalf("expected JWT reuse on show 43, logins=%d ext=%d err=%v", logins.Load(), extCalls.Load(), err)
	}

	tv, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false)
	if err != nil || tv.Title != "TVmaze 42" {
		t.Fatalf("TVmaze colliding ID failed: %+v err=%v", tv, err)
	}
	al, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false)
	if err != nil || al.Title != "AniList 42" {
		t.Fatalf("AniList colliding ID failed: %+v err=%v", al, err)
	}

	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "tvdb-key-1", true); err != nil || extCalls.Load() != 3 {
		t.Fatalf("forceRefresh show 42 failed: ext=%d err=%v", extCalls.Load(), err)
	}
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "43", "tvdb-key-1", false); err != nil || extCalls.Load() != 3 {
		t.Fatalf("show 43 should stay cached, ext=%d err=%v", extCalls.Load(), err)
	}

	holdOld.Store(true)
	oldDone := make(chan error, 1)
	go func() {
		_, e := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "tvdb-key-1", true)
		oldDone <- e
	}()
	select {
	case <-oldStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for in-flight old-key TVDB request")
	}
	holdOld.Store(false)
	fresh, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "tvdb-key-2", false)
	if err != nil || fresh.Title != "TVDB Key2" {
		t.Fatalf("expected rotated key-2 response, got %+v err=%v", fresh, err)
	}
	closeOld()
	<-oldDone
	cachedAfter, ok := svc.showCache.Get("details:thetvdb:42")
	if !ok || cachedAfter.(ShowDetails).Title != "TVDB Key2" {
		t.Fatalf("stale old-key flight overwrote newer cache: ok=%v val=%#v", ok, cachedAfter)
	}
	if svc.showCache.ProviderEpoch("thetvdb") != 1 {
		t.Fatalf("expected providerEpoch=1 after key rotation, got %d", svc.showCache.ProviderEpoch("thetvdb"))
	}

	var pe *ProviderError
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "", false); !errors.As(err, &pe) || pe.Code != ErrorMissingCredentials {
		t.Fatalf("expected ErrorMissingCredentials on cleared key, got %#v", err)
	}
	if _, ok := svc.showCache.Get("details:thetvdb:42"); ok || len(svc.tvdbTokens) != 0 {
		t.Fatalf("expected cleared key to wipe TVDB cache and JWTs")
	}

	mode429.Store(true)
	pe = nil
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "tvdb-key-2", true); !errors.As(err, &pe) || pe.Code != ErrorRateLimited {
		t.Fatalf("expected ErrorRateLimited, got %#v", err)
	}
	if _, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false); err != nil {
		t.Fatalf("TVmaze blocked by TVDB gate: %v", err)
	}
	if _, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false); err != nil {
		t.Fatalf("AniList blocked by TVDB gate: %v", err)
	}
}

func TestTVDBCredentialGenerationsStaleWritesDeletesPINAndConcurrency(t *testing.T) {
	t.Run("Service stale write, stale delete, A->B->A, PIN rotation, and clear", func(t *testing.T) {
		svc := NewService(nil)

		prepA, err := svc.prepareTVDBShowCallWithCredentials(
			Credentials{APIKey: "tvdb-a", PIN: "1111"},
			"show details", "42", "thetvdb:42", "details:thetvdb:42", false, false,
		)
		if err != nil || prepA.credGen == 0 {
			t.Fatalf("prepare A failed: gen=%d err=%v", prepA.credGen, err)
		}
		adapterA := svc.newTVDBAdapter(prepA.credGen)
		exp := time.Now().Add(time.Hour)
		adapterA.setCachedToken(prepA.credGen, "tok-a", exp)
		svc.showCache.Set("details:thetvdb:42", ShowDetails{Provider: "TheTVDB", ID: "42", Title: "Title A"})

		prepB, err := svc.prepareTVDBShowCallWithCredentials(
			Credentials{APIKey: "tvdb-b", PIN: "1111"},
			"show details", "42", "thetvdb:42", "details:thetvdb:42", false, false,
		)
		if err != nil || prepB.credGen <= prepA.credGen {
			t.Fatalf("prepare B expected gen > %d, got %d err=%v", prepA.credGen, prepB.credGen, err)
		}
		if _, ok := svc.showCache.Get("details:thetvdb:42"); ok || len(svc.tvdbTokens) != 0 {
			t.Fatalf("rotation A->B did not wipe cache/tokens")
		}
		adapterB := svc.newTVDBAdapter(prepB.credGen)
		adapterB.setCachedToken(prepB.credGen, "tok-b", exp)

		adapterA.setCachedToken(prepA.credGen, "tok-stale", exp)
		if got, ok := adapterA.getCachedToken(prepA.credGen); ok || got != "" {
			t.Fatalf("stale adapterA must not read token, got %q ok=%v", got, ok)
		}
		if got, ok := adapterB.getCachedToken(prepB.credGen); !ok || got != "tok-b" {
			t.Fatalf("stale write corrupted gen B token: got=%q ok=%v", got, ok)
		}
		adapterA.deleteCachedToken(prepA.credGen)
		if got, ok := adapterB.getCachedToken(prepB.credGen); !ok || got != "tok-b" || len(svc.tvdbTokens) != 1 {
			t.Fatalf("stale delete removed gen B token: got=%q ok=%v len=%d", got, ok, len(svc.tvdbTokens))
		}

		prepA2, err := svc.prepareTVDBShowCallWithCredentials(
			Credentials{APIKey: "tvdb-a", PIN: "1111"},
			"show details", "42", "thetvdb:42", "details:thetvdb:42", false, false,
		)
		if err != nil || prepA2.credGen <= prepB.credGen {
			t.Fatalf("prepare A2 expected gen > %d, got %d err=%v", prepB.credGen, prepA2.credGen, err)
		}
		adapterA2 := svc.newTVDBAdapter(prepA2.credGen)
		adapterA2.setCachedToken(prepA2.credGen, "tok-a2", exp)
		adapterA.setCachedToken(prepA.credGen, "tok-zombie", exp)
		adapterA.deleteCachedToken(prepA.credGen)
		if got, ok := adapterA2.getCachedToken(prepA2.credGen); !ok || got != "tok-a2" {
			t.Fatalf("old gen A interfered with new gen A2: got=%q ok=%v", got, ok)
		}

		svc.showCache.Set("details:thetvdb:42", ShowDetails{Provider: "TheTVDB", ID: "42", Title: "Title A2"})
		prepPIN, err := svc.prepareTVDBShowCallWithCredentials(
			Credentials{APIKey: "tvdb-a", PIN: "2222"},
			"show details", "42", "thetvdb:42", "details:thetvdb:42", false, false,
		)
		if err != nil || prepPIN.credGen <= prepA2.credGen {
			t.Fatalf("PIN rotation expected gen > %d, got %d err=%v", prepA2.credGen, prepPIN.credGen, err)
		}
		if _, ok := svc.showCache.Get("details:thetvdb:42"); ok || len(svc.tvdbTokens) != 0 {
			t.Fatalf("PIN-only rotation did not wipe cache/tokens")
		}

		_, clearErr := svc.prepareTVDBShowCallWithCredentials(
			Credentials{}, "show details", "42", "thetvdb:42", "details:thetvdb:42", false, false,
		)
		var pe *ProviderError
		if !errors.As(clearErr, &pe) || pe.Code != ErrorMissingCredentials {
			t.Fatalf("expected ErrorMissingCredentials on clear, got %#v", clearErr)
		}
		if len(svc.tvdbCredBytes) != 0 || len(svc.tvdbTokens) != 0 {
			t.Fatalf("clear did not wipe tvdbCredBytes/tvdbTokens")
		}
		adapterA2.setCachedToken(prepA2.credGen, "tok-after-clear", exp)
		if len(svc.tvdbTokens) != 0 {
			t.Fatalf("stale write succeeded after credential clear")
		}
	})

	t.Run("Direct TVDB adapter token rotation, PIN rotation, clear, and zero raw map keys", func(t *testing.T) {
		var logins atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if r.URL.Path == "/login" {
				n := logins.Add(1)
				var body map[string]string
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					http.Error(w, "bad", http.StatusBadRequest)
					return
				}
				_, _ = fmt.Fprintf(w, `{"data":{"token":"dir-tok-%d-%s"}}`, n, body["pin"])
				return
			}
			_, _ = w.Write([]byte(`{"data":{"id":42,"name":"Direct Show","slug":"direct-show"}}`))
		}))
		defer server.Close()

		p := newTVDBWithBaseURL(NewClient(server.Client()), server.URL)
		gate := newShowRateGate()
		cred1 := Credentials{APIKey: "direct-key-a", PIN: "1111"}
		cred2 := Credentials{APIKey: "direct-key-a", PIN: "2222"}
		cred3 := Credentials{APIKey: "direct-key-b", PIN: "2222"}

		if _, _, _, err := p.loadShowDetailsAndPeopleWithGate(context.Background(), "42", cred1, gate); err != nil || logins.Load() != 1 {
			t.Fatalf("direct load 1 failed: logins=%d err=%v", logins.Load(), err)
		}
		oldGen := p.localCredGen
		if _, _, _, err := p.loadShowDetailsAndPeopleWithGate(context.Background(), "42", cred1, gate); err != nil || logins.Load() != 1 {
			t.Fatalf("direct token reuse failed: logins=%d err=%v", logins.Load(), err)
		}
		if _, _, _, err := p.loadShowDetailsAndPeopleWithGate(context.Background(), "42", cred2, gate); err != nil || logins.Load() != 2 {
			t.Fatalf("direct PIN rotation failed: logins=%d err=%v", logins.Load(), err)
		}
		curTok, ok := p.getCachedToken(p.localCredGen)
		if !ok || !strings.HasSuffix(curTok, "-2222") {
			t.Fatalf("unexpected direct token after PIN rotation: %q ok=%v", curTok, ok)
		}
		p.setCachedToken(oldGen, "stale-local", time.Now().Add(time.Hour))
		p.deleteCachedToken(oldGen)
		if got, ok := p.getCachedToken(p.localCredGen); !ok || got != curTok {
			t.Fatalf("stale local write/delete corrupted direct token: got=%q want=%q", got, curTok)
		}
		if _, _, _, err := p.loadShowDetailsAndPeopleWithGate(context.Background(), "42", cred3, gate); err != nil || logins.Load() != 3 {
			t.Fatalf("direct key rotation failed: logins=%d err=%v", logins.Load(), err)
		}
		if len(p.tokens) != 0 {
			t.Fatalf("direct Show Details path must not populate p.tokens map, len=%d", len(p.tokens))
		}
		_, _, _, err := p.loadShowDetailsAndPeopleWithGate(context.Background(), "42", Credentials{}, gate)
		var pe *ProviderError
		if !errors.As(err, &pe) || pe.Code != ErrorMissingCredentials {
			t.Fatalf("direct clear expected ErrorMissingCredentials, got %#v", err)
		}
		if len(p.localCredBytes) != 0 || p.localToken.value != "" {
			t.Fatalf("direct clear did not wipe localCredBytes/localToken")
		}
	})

	t.Run("Concurrent login and credential rotation keeps newer JWT authoritative", func(t *testing.T) {
		oldLoginStarted := make(chan struct{}, 1)
		oldLoginRelease := make(chan struct{})
		released := false
		releaseOld := func() {
			if !released {
				released = true
				close(oldLoginRelease)
			}
		}
		defer releaseOld()

		var logins atomic.Int32
		var extCalls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			if r.URL.Path == "/login" {
				logins.Add(1)
				var body map[string]string
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					http.Error(w, "bad", http.StatusBadRequest)
					return
				}
				if body["apikey"] == "tvdb-old" {
					select {
					case oldLoginStarted <- struct{}{}:
					default:
					}
					<-oldLoginRelease
					_, _ = w.Write([]byte(`{"data":{"token":"tok-old"}}`))
					return
				}
				_, _ = w.Write([]byte(`{"data":{"token":"tok-new"}}`))
				return
			}
			extCalls.Add(1)
			if r.Header.Get("Authorization") == "Bearer tok-old" {
				_, _ = w.Write([]byte(`{"data":{"id":42,"name":"Old Title","slug":"show-42"}}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":{"id":42,"name":"New Title","slug":"show-42"}}`))
		}))
		defer server.Close()

		svc := NewService(server.Client())
		svc.tvdbURL = server.URL

		oldErrCh := make(chan error, 1)
		go func() {
			_, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "tvdb-old", false)
			oldErrCh <- err
		}()
		select {
		case <-oldLoginStarted:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for concurrent old login")
		}

		fresh, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "tvdb-new", false)
		if err != nil || fresh.Title != "New Title" {
			t.Fatalf("new-key request failed: %+v err=%v", fresh, err)
		}
		releaseOld()
		if oldErr := <-oldErrCh; oldErr != nil {
			t.Fatalf("old-key request returned unexpected error: %v", oldErr)
		}

		svc.showMu.Lock()
		activeGen := svc.tvdbCredGen
		tokCount := len(svc.tvdbTokens)
		activeTok := svc.tvdbTokens[activeGen].value
		svc.showMu.Unlock()
		if tokCount != 1 || activeTok != "tok-new" {
			t.Fatalf("expected only tok-new cached under active gen %d, got count=%d tok=%q", activeGen, tokCount, activeTok)
		}
		cached, ok := svc.showCache.Get("details:thetvdb:42")
		if !ok || cached.(ShowDetails).Title != "New Title" {
			t.Fatalf("expected New Title cached, got ok=%v val=%#v", ok, cached)
		}
		loginsBefore, extBefore := logins.Load(), extCalls.Load()
		reused, err := svc.LoadShowDetailsWithCredential(context.Background(), "TheTVDB", "42", "tvdb-new", false)
		if err != nil || reused.Title != "New Title" || logins.Load() != loginsBefore || extCalls.Load() != extBefore {
			t.Fatalf("expected cached reuse after rotation race: %+v logins %d->%d ext %d->%d err=%v", reused, loginsBefore, logins.Load(), extBefore, extCalls.Load(), err)
		}
	})
}

func TestOMDbCacheIsolationRotationClearAndRateGate(t *testing.T) {
	oldStarted := make(chan struct{}, 1)
	oldRelease := make(chan struct{})
	released := false
	releaseOld := func() {
		if !released {
			released = true
			close(oldRelease)
		}
	}
	defer releaseOld()

	var calls atomic.Int32
	var holdOld atomic.Bool
	var mode429 atomic.Bool

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodPost {
			_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"AniList 42"}}}}`))
			return
		}
		if r.URL.Path == "/shows/42" {
			_, _ = w.Write([]byte(`{"id":42,"name":"TVmaze 42","_embedded":{"seasons":[]}}`))
			return
		}
		if mode429.Load() {
			w.Header().Set("Retry-After", "10")
			http.Error(w, "rate limited", http.StatusTooManyRequests)
			return
		}
		calls.Add(1)
		key := r.URL.Query().Get("apikey")
		if r.URL.Query().Get("Season") == "1" {
			_, _ = w.Write([]byte(`{"Title":"Show A","Season":"1","Episodes":[{"Title":"Ep 1","Released":"2020-10-02","Episode":"1"}],"Response":"True"}`))
			return
		}
		if r.URL.Query().Get("i") == "tt0903747" {
			_, _ = w.Write([]byte(`{"Title":"Breaking Bad","Year":"2008–2013","imdbID":"tt0903747","Type":"series","totalSeasons":"5","Response":"True"}`))
			return
		}
		if key == "omdb-a" {
			if holdOld.Load() {
				select {
				case oldStarted <- struct{}{}:
				default:
				}
				<-oldRelease
			}
			_, _ = w.Write([]byte(`{"Title":"Show A","imdbID":"tt12343534","Type":"series","totalSeasons":"1","Actors":"Actor A","Response":"True"}`))
			return
		}
		_, _ = w.Write([]byte(`{"Title":"Show B","imdbID":"tt12343534","Type":"series","totalSeasons":"1","Actors":"Actor B","Response":"True"}`))
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.omdbURL = server.URL
	svc.tvmazeURL = server.URL
	svc.aniListURL = server.URL

	d1, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", "omdb-a", false)
	if err != nil || d1.Title != "Show A" || calls.Load() != 1 {
		t.Fatalf("first OMDb load mismatch: %+v calls=%d err=%v", d1, calls.Load(), err)
	}
	genA := svc.omdbCredGen
	if _, err := svc.LoadShowPeopleWithCredential(context.Background(), "OMDb", "tt12343534", "characters", 1, "omdb-a", false); err != nil || calls.Load() != 1 {
		t.Fatalf("expected backfilled OMDb cast hit, calls=%d err=%v", calls.Load(), err)
	}
	if _, err := svc.LoadShowEpisodesWithCredential(context.Background(), "OMDb", "tt12343534", "", 1, "omdb-a", false); err != nil || calls.Load() != 2 {
		t.Fatalf("expected lazy season 1 fetch: calls=%d err=%v", calls.Load(), err)
	}
	if _, err := svc.LoadShowEpisodesWithCredential(context.Background(), "OMDb", "tt12343534", "", 1, "omdb-a", false); err != nil || calls.Load() != 2 {
		t.Fatalf("expected season 1 cache hit: calls=%d err=%v", calls.Load(), err)
	}
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt0903747", "omdb-a", false); err != nil || calls.Load() != 3 {
		t.Fatalf("expected second show load reusing credGen %d, got gen=%d calls=%d err=%v", genA, svc.omdbCredGen, calls.Load(), err)
	}
	if svc.omdbCredGen != genA {
		t.Fatalf("matching credential should keep credGen=%d, got %d", genA, svc.omdbCredGen)
	}

	if tv, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false); err != nil || tv.Title != "TVmaze 42" {
		t.Fatalf("TVmaze isolation failed: %+v err=%v", tv, err)
	}

	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", "omdb-a", true); err != nil || calls.Load() != 4 {
		t.Fatalf("forceRefresh tt12343534 failed: calls=%d err=%v", calls.Load(), err)
	}
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt0903747", "omdb-a", false); err != nil || calls.Load() != 4 {
		t.Fatalf("tt0903747 should remain cached: calls=%d err=%v", calls.Load(), err)
	}

	holdOld.Store(true)
	oldDone := make(chan error, 1)
	go func() {
		_, e := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", "omdb-a", true)
		oldDone <- e
	}()
	select {
	case <-oldStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for in-flight old-key OMDb request")
	}
	holdOld.Store(false)
	detB, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", "omdb-b", false)
	if err != nil || detB.Title != "Show B" || svc.omdbCredGen <= genA {
		t.Fatalf("rotation A->B failed: %+v genA=%d curGen=%d err=%v", detB, genA, svc.omdbCredGen, err)
	}
	genB := svc.omdbCredGen
	releaseOld()
	<-oldDone
	cachedAfter, ok := svc.showCache.Get("details:omdb:tt12343534")
	if !ok || cachedAfter.(ShowDetails).Title != "Show B" {
		t.Fatalf("stale old-key flight overwrote B cache: ok=%v val=%#v", ok, cachedAfter)
	}

	detA2, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", "omdb-a", false)
	if err != nil || detA2.Title != "Show A" || svc.omdbCredGen <= genB {
		t.Fatalf("rotation B->A failed: %+v genB=%d curGen=%d err=%v", detA2, genB, svc.omdbCredGen, err)
	}

	var pe *ProviderError
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", "", false); !errors.As(err, &pe) || pe.Code != ErrorMissingCredentials {
		t.Fatalf("expected ErrorMissingCredentials on clear, got %#v", err)
	}
	if _, ok := svc.showCache.Get("details:omdb:tt12343534"); ok || len(svc.omdbCredBytes) != 0 {
		t.Fatalf("clear did not wipe OMDb cache/credBytes")
	}

	mode429.Store(true)
	pe = nil
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "OMDb", "tt12343534", "omdb-b", true); !errors.As(err, &pe) || pe.Code != ErrorRateLimited {
		t.Fatalf("expected ErrorRateLimited, got %#v", err)
	}
	if _, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false); err != nil {
		t.Fatalf("TVmaze blocked by OMDb rate gate: %v", err)
	}
	if _, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false); err != nil {
		t.Fatalf("AniList blocked by OMDb rate gate: %v", err)
	}
}

func TestAniDBCacheIsolationRotationBanCircuitBreakerAndRateGate(t *testing.T) {
	aniDBSharedThrottle.Lock()
	prevBlocked := aniDBSharedThrottle.blocked
	aniDBSharedThrottle.blocked = false
	aniDBSharedThrottle.Unlock()
	t.Cleanup(func() {
		aniDBSharedThrottle.Lock()
		aniDBSharedThrottle.blocked = prevBlocked
		aniDBSharedThrottle.Unlock()
	})

	oldStarted := make(chan struct{}, 1)
	oldRelease := make(chan struct{})
	released := false
	releaseOld := func() {
		if !released {
			released = true
			close(oldRelease)
		}
	}
	defer releaseOld()

	var calls atomic.Int32
	var holdOld atomic.Bool
	var modeBan atomic.Bool

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":{"Media":{"id":42,"title":{"english":"AniList 42"}}}}`))
			return
		}
		if r.URL.Path == "/shows/42" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":42,"name":"TVmaze 42","_embedded":{"seasons":[]}}`))
			return
		}
		w.Header().Set("Content-Type", "text/xml")
		calls.Add(1)
		if modeBan.Load() {
			_, _ = w.Write([]byte(`<error code="500">banned</error>`))
			return
		}
		client := r.URL.Query().Get("client")
		aid := r.URL.Query().Get("aid")
		if aid == "1" {
			_, _ = w.Write([]byte(`<anime id="1"><type>TV Series</type><episodecount>13</episodecount><titles><title xml:lang="en" type="official">Crest of the Stars</title></titles></anime>`))
			return
		}
		if client == "client-a" {
			if holdOld.Load() {
				select {
				case oldStarted <- struct{}{}:
				default:
				}
				<-oldRelease
			}
			_, _ = w.Write([]byte(`<anime id="15275"><type>TV Series</type><episodecount>24</episodecount><titles><title xml:lang="en" type="official">Show A</title></titles><characters><character id="7" type="main character in"><name>Hero A</name><charactertype id="1">Character</charactertype></character></characters><episodes><episode id="101"><epno type="1">1</epno><title xml:lang="en">Ep A1</title></episode></episodes></anime>`))
			return
		}
		_, _ = w.Write([]byte(`<anime id="15275"><type>TV Series</type><episodecount>24</episodecount><titles><title xml:lang="en" type="official">Show B</title></titles><characters><character id="7" type="main character in"><name>Hero B</name><charactertype id="1">Character</charactertype></character></characters><episodes><episode id="101"><epno type="1">1</epno><title xml:lang="en">Ep B1</title></episode></episodes></anime>`))
	}))
	defer server.Close()

	svc := NewService(server.Client())
	svc.anidbURL = server.URL
	svc.tvmazeURL = server.URL
	svc.aniListURL = server.URL

	// Concurrent singleflight deduplication on initial load.
	holdOld.Store(true)
	var wg sync.WaitGroup
	var d1, d2 ShowDetails
	var e1, e2 error
	wg.Add(2)
	go func() {
		defer wg.Done()
		d1, e1 = svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "client-a", false)
	}()
	select {
	case <-oldStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for first concurrent AniDB call")
	}
	go func() {
		defer wg.Done()
		d2, e2 = svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "client-a", false)
	}()
	time.Sleep(30 * time.Millisecond)
	holdOld.Store(false)
	releaseOld()
	wg.Wait()
	if e1 != nil || e2 != nil || d1.Title != "Show A" || d2.Title != "Show A" || calls.Load() != 1 {
		t.Fatalf("concurrent AniDB load mismatch: d1=%+v d2=%+v calls=%d e1=%v e2=%v", d1, d2, calls.Load(), e1, e2)
	}
	genA := svc.anidbCredGen

	if _, err := svc.LoadShowPeopleWithCredential(context.Background(), "AniDB", "15275", "characters", 1, "client-a", false); err != nil || calls.Load() != 1 {
		t.Fatalf("expected backfilled AniDB cast hit, calls=%d err=%v", calls.Load(), err)
	}
	if _, err := svc.LoadShowEpisodesPageWithCredential(context.Background(), "AniDB", "15275", "", 1, 1, "client-a", false); err != nil || calls.Load() != 1 {
		t.Fatalf("expected backfilled AniDB episodes hit, calls=%d err=%v", calls.Load(), err)
	}
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "1", "client-a", false); err != nil || calls.Load() != 2 || svc.anidbCredGen != genA {
		t.Fatalf("second show should reuse credGen=%d, got %d calls=%d err=%v", genA, svc.anidbCredGen, calls.Load(), err)
	}
	if tv, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false); err != nil || tv.Title != "TVmaze 42" {
		t.Fatalf("TVmaze isolation failed: %+v err=%v", tv, err)
	}

	// Concurrent rotation A -> B -> A must never let stale A overwrite B.
	oldStarted = make(chan struct{}, 1)
	oldRelease = make(chan struct{})
	released = false
	holdOld.Store(true)
	oldDone := make(chan error, 1)
	go func() {
		_, e := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "client-a", true)
		oldDone <- e
	}()
	select {
	case <-oldStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for in-flight old-client AniDB request")
	}
	holdOld.Store(false)
	detB, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "client-b", false)
	if err != nil || detB.Title != "Show B" || svc.anidbCredGen <= genA {
		t.Fatalf("rotation A->B failed: %+v genA=%d curGen=%d err=%v", detB, genA, svc.anidbCredGen, err)
	}
	genB := svc.anidbCredGen
	releaseOld()
	<-oldDone
	cachedAfter, ok := svc.showCache.Get("details:anidb:15275")
	if !ok || cachedAfter.(ShowDetails).Title != "Show B" {
		t.Fatalf("stale old-client flight overwrote B cache: ok=%v val=%#v", ok, cachedAfter)
	}

	detA2, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "client-a", false)
	if err != nil || detA2.Title != "Show A" || svc.anidbCredGen <= genB {
		t.Fatalf("rotation B->A failed: %+v genB=%d curGen=%d err=%v", detA2, genB, svc.anidbCredGen, err)
	}

	// Clearing credential wipes AniDB RAM cache & credBytes.
	var pe *ProviderError
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "", false); !errors.As(err, &pe) || pe.Code != ErrorMissingCredentials {
		t.Fatalf("expected ErrorMissingCredentials on clear, got %#v", err)
	}
	if _, ok := svc.showCache.Get("details:anidb:15275"); ok || len(svc.anidbCredBytes) != 0 {
		t.Fatalf("clear did not wipe AniDB cache/credBytes")
	}

	// Ban circuit breaker triggers once and stops subsequent live AniDB requests while leaving TVmaze/AniList unaffected.
	modeBan.Store(true)
	callsBeforeBan := calls.Load()
	pe = nil
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "15275", "client-b", true); !errors.As(err, &pe) || pe.Code != ErrorRateLimited {
		t.Fatalf("expected ErrorRateLimited on ban, got %#v", err)
	}
	if calls.Load() != callsBeforeBan+1 {
		t.Fatalf("expected 1 HTTP call triggering ban, got %d", calls.Load()-callsBeforeBan)
	}
	// Next uncached AID must be blocked immediately with zero HTTP call.
	pe = nil
	if _, err := svc.LoadShowDetailsWithCredential(context.Background(), "AniDB", "999", "client-b", true); !errors.As(err, &pe) || pe.Code != ErrorRateLimited || calls.Load() != callsBeforeBan+1 {
		t.Fatalf("expected ban circuit breaker to prevent live HTTP call, calls=%d err=%#v", calls.Load(), err)
	}
	if _, err := svc.LoadShowDetails(context.Background(), "TVmaze", "42", false); err != nil {
		t.Fatalf("TVmaze blocked by AniDB ban gate: %v", err)
	}
	if _, err := svc.LoadShowDetails(context.Background(), "AniList", "42", false); err != nil {
		t.Fatalf("AniList blocked by AniDB ban gate: %v", err)
	}
}

package metadata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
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

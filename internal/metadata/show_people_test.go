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
	_, err = svc.LoadShowPeople(context.Background(), "TVmaze", "42", "characters", 1, false)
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

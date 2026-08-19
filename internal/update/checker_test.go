package update

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestIsNewerUsesNumericSegments(t *testing.T) {
	tests := []struct {
		latest, current string
		want            bool
	}{
		{"1.5.2", "1.5.1", true}, {"1.10.0", "1.9.9", true}, {"2.0.0", "1.99.99", true},
		{"v1.5.1", "1.5.1", false}, {"1.4.9", "1.5.1", false},
	}
	for _, test := range tests {
		if got := IsNewer(test.latest, test.current); got != test.want {
			t.Fatalf("IsNewer(%q,%q)=%v", test.latest, test.current, got)
		}
	}
}

func TestCheckerReturnsOfficialUpdate(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"tag_name":"v1.10.0","html_url":"https://github.com/VFXGUY1111/AniLoom/releases/tag/v1.10.0","body":"Release notes","published_at":"2026-08-19T00:00:00Z"}`))
	}))
	defer server.Close()
	checker := New(server.Client())
	checker.endpoint = server.URL
	result, err := checker.Check(context.Background(), "1.5.1")
	if err != nil || !result.UpdateAvailable || result.LatestVersion != "1.10.0" {
		t.Fatalf("result=%+v err=%v", result, err)
	}
}

func TestCheckerRejectsUnofficialURL(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"tag_name":"v2.0.0","html_url":"https://example.com/release"}`))
	}))
	defer server.Close()
	checker := New(server.Client())
	checker.endpoint = server.URL
	if _, err := checker.Check(context.Background(), "1.5.1"); err == nil {
		t.Fatal("expected unofficial URL error")
	}
}

func TestOfficialReleaseURL(t *testing.T) {
	if !OfficialReleaseURL("https://github.com/VFXGUY1111/AniLoom/releases/tag/v1.6.0") {
		t.Fatal("official URL rejected")
	}
	if OfficialReleaseURL("https://github.com/other/AniLoom/releases/tag/v1.6.0") {
		t.Fatal("unofficial URL accepted")
	}
}

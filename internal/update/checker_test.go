package update

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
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
		_, _ = w.Write([]byte(`{"tag_name":"v1.10.0","html_url":"https://github.com/VFXGUY1111/Rensaku/releases/tag/v1.10.0","body":"Release notes","published_at":"2026-08-19T00:00:00Z"}`))
	}))
	defer server.Close()
	checker := New(server.Client())
	checker.endpoint = server.URL
	result, err := checker.Check(context.Background(), "1.5.1")
	if err != nil {
		t.Fatalf("Check() error = %v", err)
	}
	if result.CurrentVersion != "1.5.1" || result.LatestVersion != "1.10.0" || !result.UpdateAvailable {
		t.Fatalf("unexpected version result: %+v", result)
	}
	if result.ReleaseURL != "https://github.com/VFXGUY1111/Rensaku/releases/tag/v1.10.0" ||
		result.ReleaseNotes != "Release notes" || result.PublishedAt != "2026-08-19T00:00:00Z" {
		t.Fatalf("unexpected release details: %+v", result)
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
	tests := []struct {
		name string
		url  string
		want bool
	}{
		{name: "tag URL", url: "https://github.com/VFXGUY1111/Rensaku/releases/tag/v1.6.0", want: true},
		{name: "releases root", url: "https://github.com/VFXGUY1111/Rensaku/releases", want: true},
		{name: "case-insensitive repository", url: "https://github.com/vfxguy1111/rensaku/releases/latest", want: true},
		{name: "HTTP rejected", url: "http://github.com/VFXGUY1111/Rensaku/releases/tag/v1.6.0"},
		{name: "wrong repository", url: "https://github.com/other/Rensaku/releases/tag/v1.6.0"},
		{name: "deceptive path", url: "https://github.com/VFXGUY1111/Rensaku/releases-malicious/tag/v1.6.0"},
		{name: "GitHub subdomain", url: "https://releases.github.com/VFXGUY1111/Rensaku/releases/tag/v1.6.0"},
		{name: "userinfo host confusion", url: "https://github.com@evil.example/VFXGUY1111/Rensaku/releases/tag/v1.6.0"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := OfficialReleaseURL(test.url); got != test.want {
				t.Fatalf("OfficialReleaseURL(%q) = %v, want %v", test.url, got, test.want)
			}
		})
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (fn roundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return fn(request)
}

func TestCheckerHandlesNoPublishedRelease(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.NotFound(w, nil)
	}))
	defer server.Close()

	checker := New(server.Client())
	checker.endpoint = server.URL
	result, err := checker.Check(context.Background(), "v1.6.0")
	if err != nil {
		t.Fatalf("Check() error = %v", err)
	}
	if result.CurrentVersion != "1.6.0" || result.LatestVersion != "" || result.UpdateAvailable {
		t.Fatalf("unexpected result: %+v", result)
	}
	if result.ReleaseURL != ReleasesURL {
		t.Fatalf("ReleaseURL = %q, want %q", result.ReleaseURL, ReleasesURL)
	}
}

func TestCheckerTreatsDraftAndPrereleaseAsUnavailable(t *testing.T) {
	tests := []struct {
		name string
		flag string
	}{
		{name: "draft", flag: `"draft":true`},
		{name: "prerelease", flag: `"prerelease":true`},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = fmt.Fprintf(w, `{"tag_name":"v1.7.0","html_url":"https://github.com/VFXGUY1111/Rensaku/releases/tag/v1.7.0",%s}`, test.flag)
			}))
			defer server.Close()

			checker := New(server.Client())
			checker.endpoint = server.URL
			result, err := checker.Check(context.Background(), "1.6.0")
			if err != nil {
				t.Fatalf("Check() error = %v", err)
			}
			if result.UpdateAvailable || result.LatestVersion != "" || result.ReleaseURL != ReleasesURL {
				t.Fatalf("unexpected result: %+v", result)
			}
		})
	}
}

func TestCheckerRejectsInvalidVersions(t *testing.T) {
	t.Run("current version", func(t *testing.T) {
		checker := New(nil)
		if _, err := checker.Check(context.Background(), "not-a-version"); err == nil || !strings.Contains(err.Error(), "invalid current version") {
			t.Fatalf("error = %v", err)
		}
	})

	t.Run("release tag", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			_, _ = w.Write([]byte(`{"tag_name":"release-latest","html_url":"https://github.com/VFXGUY1111/Rensaku/releases/tag/release-latest"}`))
		}))
		defer server.Close()

		checker := New(server.Client())
		checker.endpoint = server.URL
		if _, err := checker.Check(context.Background(), "1.6.0"); err == nil || !strings.Contains(err.Error(), "invalid release version") {
			t.Fatalf("error = %v", err)
		}
	})
}

func TestCheckerReportsGitHubHTTPFailures(t *testing.T) {
	for _, status := range []int{http.StatusForbidden, http.StatusInternalServerError} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(status)
			}))
			defer server.Close()

			checker := New(server.Client())
			checker.endpoint = server.URL
			want := fmt.Sprintf("HTTP %d", status)
			if _, err := checker.Check(context.Background(), "1.6.0"); err == nil || !strings.Contains(err.Error(), want) {
				t.Fatalf("error = %v, want substring %q", err, want)
			}
		})
	}
}

func TestCheckerHonorsContextCancellation(t *testing.T) {
	client := &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		<-request.Context().Done()
		return nil, request.Context().Err()
	})}
	checker := New(client)

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := checker.Check(ctx, "1.6.0"); err == nil || !errors.Is(err, context.Canceled) {
		t.Fatalf("error = %v", err)
	}
}

func TestCheckerHonorsContextDeadline(t *testing.T) {
	client := &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		<-request.Context().Done()
		return nil, request.Context().Err()
	})}
	checker := New(client)

	ctx, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancel()
	if _, err := checker.Check(ctx, "1.6.0"); err == nil || !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("error = %v", err)
	}
}

func TestCheckerRejectsMalformedReleaseJSON(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"tag_name":`))
	}))
	defer server.Close()

	checker := New(server.Client())
	checker.endpoint = server.URL
	if _, err := checker.Check(context.Background(), "1.6.0"); err == nil || !strings.Contains(err.Error(), "decode GitHub release") {
		t.Fatalf("error = %v", err)
	}
}

func TestCheckerLimitsReleaseResponseSize(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"tag_name":"v1.7.0","html_url":"https://github.com/VFXGUY1111/Rensaku/releases/tag/v1.7.0","body":"`))
		_, _ = w.Write([]byte(strings.Repeat("a", maxResponseBytes)))
		_, _ = w.Write([]byte(`"}`))
	}))
	defer server.Close()

	checker := New(server.Client())
	checker.endpoint = server.URL
	if _, err := checker.Check(context.Background(), "1.6.0"); err == nil || !strings.Contains(err.Error(), "decode GitHub release") {
		t.Fatalf("error = %v", err)
	}
}

func TestCheckerSendsGitHubHeadersAndHandlesEqualOrOlderVersions(t *testing.T) {
	tests := []struct {
		name       string
		tag        string
		wantLatest string
	}{
		{name: "equal", tag: "v1.6.0", wantLatest: "1.6.0"},
		{name: "older", tag: "v1.5.9", wantLatest: "1.5.9"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
				if got := request.Header.Get("Accept"); got != "application/vnd.github+json" {
					t.Errorf("Accept = %q", got)
				}
				if got := request.Header.Get("X-GitHub-Api-Version"); got != "2022-11-28" {
					t.Errorf("X-GitHub-Api-Version = %q", got)
				}
				if got := request.Header.Get("User-Agent"); got != "Rensaku/1.6.0" {
					t.Errorf("User-Agent = %q", got)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = fmt.Fprintf(w, `{"tag_name":%q,"html_url":"https://github.com/VFXGUY1111/Rensaku/releases/tag/%s"}`, test.tag, test.tag)
			}))
			defer server.Close()

			checker := New(server.Client())
			checker.endpoint = server.URL
			result, err := checker.Check(context.Background(), "v1.6.0")
			if err != nil {
				t.Fatalf("Check() error = %v", err)
			}
			if result.CurrentVersion != "1.6.0" || result.LatestVersion != test.wantLatest || result.UpdateAvailable {
				t.Fatalf("unexpected result: %+v", result)
			}
		})
	}
}

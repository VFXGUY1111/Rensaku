package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

type checkSourcesRoundTripFunc func(*http.Request) (*http.Response, error)

func (fn checkSourcesRoundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return fn(req)
}

func stubHTTPResponse(req *http.Request, statusCode int, body string) *http.Response {
	return &http.Response{
		StatusCode: statusCode,
		Status:     fmt.Sprintf("%d %s", statusCode, http.StatusText(statusCode)),
		Header:     make(http.Header),
		Body:       io.NopCloser(strings.NewReader(body)),
		Request:    req,
	}
}

func findSourceStatus(t *testing.T, statuses []SourceStatus, name string) SourceStatus {
	t.Helper()
	for _, s := range statuses {
		if s.Name == name {
			return s
		}
	}
	t.Fatalf("missing SourceStatus for %q in %+v", name, statuses)
	return SourceStatus{}
}

func newHermeticCheckApp(rt checkSourcesRoundTripFunc) *App {
	return &App{
		client:          &http.Client{Transport: rt},
		aniDBUDPStatus:  "not-configured",
		aniDBUDPMessage: "Username and session password required",
	}
}

func TestCheckSourcesUsesKitsuAppAndHandlesResponses(t *testing.T) {
	const expectedKitsuURL = "https://kitsu.app/api/edge/anime?page[limit]=1"

	t.Run("HTTP 200 online with expected request contract", func(t *testing.T) {
		var (
			mu                sync.Mutex
			kitsuCalls        int
			kitsuMethod       string
			kitsuURL          string
			kitsuUserAgent    string
			kitsuAccept       string
			kitsuContentType  string
			kitsuHasDeadline  bool
			kitsuDeadlineSpan time.Duration
		)

		app := newHermeticCheckApp(func(req *http.Request) (*http.Response, error) {
			switch req.URL.Host {
			case "kitsu.app":
				deadline, hasDeadline := req.Context().Deadline()
				mu.Lock()
				kitsuCalls++
				kitsuMethod = req.Method
				kitsuURL = req.URL.String()
				kitsuUserAgent = req.Header.Get("User-Agent")
				kitsuAccept = req.Header.Get("Accept")
				kitsuContentType = req.Header.Get("Content-Type")
				kitsuHasDeadline = hasDeadline
				if hasDeadline {
					kitsuDeadlineSpan = time.Until(deadline)
				}
				mu.Unlock()
				return stubHTTPResponse(req, http.StatusOK, `{"data":[]}`), nil
			case "api.tvmaze.com":
				return stubHTTPResponse(req, http.StatusOK, `{"id":1}`), nil
			case "graphql.anilist.co":
				return stubHTTPResponse(req, http.StatusOK, `{"data":{}}`), nil
			default:
				return nil, fmt.Errorf("unexpected outbound host %q", req.URL.Host)
			}
		})

		statuses := app.CheckSources(Settings{})
		kitsu := findSourceStatus(t, statuses, "Kitsu")
		if kitsu.Status != "online" || kitsu.Message != "Service is online" {
			t.Fatalf("unexpected Kitsu status: %+v", kitsu)
		}
		if kitsuCalls != 1 {
			t.Fatalf("expected 1 Kitsu request, got %d", kitsuCalls)
		}
		if kitsuMethod != http.MethodGet || kitsuURL != expectedKitsuURL {
			t.Fatalf("unexpected Kitsu request: %s %s", kitsuMethod, kitsuURL)
		}
		if kitsuUserAgent != "Rensaku-Wails/1.0" {
			t.Fatalf("Kitsu User-Agent = %q, want Rensaku-Wails/1.0", kitsuUserAgent)
		}
		if kitsuAccept != "application/vnd.api+json" {
			t.Fatalf("Kitsu Accept = %q, want application/vnd.api+json", kitsuAccept)
		}
		if kitsuContentType != "" {
			t.Fatalf("expected no Content-Type on bodyless GET, got %q", kitsuContentType)
		}
		if !kitsuHasDeadline || kitsuDeadlineSpan <= 0 || kitsuDeadlineSpan > 10*time.Second {
			t.Fatalf("unexpected Kitsu timeout deadline: has=%t span=%s", kitsuHasDeadline, kitsuDeadlineSpan)
		}

		if got := findSourceStatus(t, statuses, "TVmaze"); got.Status != "online" {
			t.Fatalf("unexpected TVmaze status: %+v", got)
		}
		if got := findSourceStatus(t, statuses, "AniList"); got.Status != "online" {
			t.Fatalf("unexpected AniList status: %+v", got)
		}
		anidb := findSourceStatus(t, statuses, "AniDB")
		if anidb.Status != "not-configured" || anidb.UDPStatus != "not-configured" {
			t.Fatalf("unexpected AniDB status: %+v", anidb)
		}
	})

	t.Run("HTTP 503 offline", func(t *testing.T) {
		app := newHermeticCheckApp(func(req *http.Request) (*http.Response, error) {
			if req.URL.Host == "kitsu.app" {
				return stubHTTPResponse(req, http.StatusServiceUnavailable, "unavailable"), nil
			}
			return stubHTTPResponse(req, http.StatusOK, `{}`), nil
		})
		kitsu := findSourceStatus(t, app.CheckSources(Settings{}), "Kitsu")
		if kitsu.Status != "offline" || kitsu.Message != "Service returned HTTP 503" {
			t.Fatalf("unexpected Kitsu 503 status: %+v", kitsu)
		}
	})

	t.Run("transport context.DeadlineExceeded timed out", func(t *testing.T) {
		for _, tc := range []struct {
			name string
			err  error
		}{
			{name: "direct", err: context.DeadlineExceeded},
			{name: "wrapped", err: fmt.Errorf("dial timed out: %w", context.DeadlineExceeded)},
		} {
			t.Run(tc.name, func(t *testing.T) {
				app := newHermeticCheckApp(func(req *http.Request) (*http.Response, error) {
					if req.URL.Host == "kitsu.app" {
						return nil, tc.err
					}
					return stubHTTPResponse(req, http.StatusOK, `{}`), nil
				})
				kitsu := findSourceStatus(t, app.CheckSources(Settings{}), "Kitsu")
				if kitsu.Status != "offline" || kitsu.Message != "Status check timed out" {
					t.Fatalf("unexpected Kitsu timeout status: %+v", kitsu)
				}
			})
		}
	})

	t.Run("generic transport failure connection failed", func(t *testing.T) {
		app := newHermeticCheckApp(func(req *http.Request) (*http.Response, error) {
			if req.URL.Host == "kitsu.app" {
				return nil, errors.New("secret-internal-dial-detail")
			}
			return stubHTTPResponse(req, http.StatusOK, `{}`), nil
		})
		kitsu := findSourceStatus(t, app.CheckSources(Settings{}), "Kitsu")
		if kitsu.Status != "offline" || kitsu.Message != "Connection failed" {
			t.Fatalf("unexpected Kitsu connection failure status: %+v", kitsu)
		}
	})
}

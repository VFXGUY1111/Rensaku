package main

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (fn roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return fn(r)
}

func TestValidateProviderTMDBRetryMessagesAndKeyRedaction(t *testing.T) {
	t.Run("empty credential preserves Not configured", func(t *testing.T) {
		app := NewApp("test")
		res := app.ValidateProvider("tmdb", "   ")
		if !res.OK || res.Message != "Not configured" {
			t.Fatalf("unexpected empty validation result: %+v", res)
		}
	})

	t.Run("recovers from transient wsarecv drop and preserves Credential is valid", func(t *testing.T) {
		var attempts atomic.Int32
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
			n := attempts.Add(1)
			if n == 1 {
				return nil, &url.Error{
					Op:  "Get",
					URL: r.URL.String(),
					Err: fmt.Errorf("wsarecv: An existing connection was forcibly closed by the remote host"),
				}
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"success":true}`)),
			}, nil
		})
		res := app.ValidateProvider("tmdb", "eyJ.valid.token")
		if !res.OK || res.Message != "Credential is valid" || attempts.Load() != 2 {
			t.Fatalf("expected recovery in 2 attempts, got res=%+v attempts=%d", res, attempts.Load())
		}
	})

	t.Run("invalid credential maps to Rejected (HTTP 401) without retrying", func(t *testing.T) {
		var attempts atomic.Int32
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
			attempts.Add(1)
			return &http.Response{
				StatusCode: http.StatusUnauthorized,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"success":false}`)),
			}, nil
		})
		res := app.ValidateProvider("tmdb", "bad-v3-key")
		if res.OK || res.Message != "Rejected (HTTP 401)" || attempts.Load() != 1 {
			t.Fatalf("expected Rejected (HTTP 401) in 1 attempt, got res=%+v attempts=%d", res, attempts.Load())
		}
	})

	t.Run("redacts v3 api_key after 3 failed transport retries", func(t *testing.T) {
		secretKey := "tmdb-validate-v3-secret-777"
		var attempts atomic.Int32
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
			attempts.Add(1)
			return nil, &url.Error{Op: "Get", URL: r.URL.String(), Err: io.EOF}
		})
		res := app.ValidateProvider("tmdb", secretKey)
		if res.OK || attempts.Load() != 3 {
			t.Fatalf("expected failure after 3 attempts, got res=%+v attempts=%d", res, attempts.Load())
		}
		if strings.Contains(res.Message, secretKey) || !strings.Contains(res.Message, "REDACTED") || !strings.HasPrefix(res.Message, "Connection failed: ") {
			t.Fatalf("expected Connection failed with redacted key, got %q", res.Message)
		}
	})
}

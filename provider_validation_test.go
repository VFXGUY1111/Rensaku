package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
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

func setIsolatedUserCacheDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("LocalAppData", dir)
	t.Setenv("XDG_CACHE_HOME", dir)
	t.Setenv("HOME", dir)
	return dir
}

func gzipXMLBytes(t *testing.T, xmlBody string) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	if _, err := gz.Write([]byte(xmlBody)); err != nil {
		t.Fatal(err)
	}
	if err := gz.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestValidateProviderOMDbValidationAndRedaction(t *testing.T) {
	secretKey := "omdb-app-validate-secret-404"

	t.Run("empty credential preserves Not configured", func(t *testing.T) {
		app := NewApp("test")
		res := app.ValidateProvider("omdb", "  ")
		if !res.OK || res.Message != "Not configured" {
			t.Fatalf("unexpected empty OMDb result: %+v", res)
		}
	})

	t.Run("valid key returns Credential is valid", func(t *testing.T) {
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"Title":"The Shawshank Redemption","Response":"True"}`)),
			}, nil
		})
		res := app.ValidateProvider("omdb", secretKey)
		if !res.OK || res.Message != "Credential is valid" {
			t.Fatalf("expected valid OMDb credential, got %+v", res)
		}
	})

	t.Run("HTTP 200 Response=False invalid key and rate limit preserve clear sanitized messages", func(t *testing.T) {
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(fmt.Sprintf(`{"Response":"False","Error":"Invalid API key: %s"}`, secretKey))),
			}, nil
		})
		res := app.ValidateProvider("omdb", secretKey)
		if res.OK || res.Message != "OMDb rejected this key" || strings.Contains(res.Message, secretKey) {
			t.Fatalf("unexpected invalid OMDb result: %+v", res)
		}

		app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"Response":"False","Error":"Request limit reached!"}`)),
			}, nil
		})
		res = app.ValidateProvider("omdb", secretKey)
		if res.OK || !strings.Contains(res.Message, "Request limit reached!") || strings.HasPrefix(res.Message, "Connection failed:") {
			t.Fatalf("unexpected rate-limited OMDb result: %+v", res)
		}
	})

	t.Run("HTTP 401 maps to Rejected (HTTP 401)", func(t *testing.T) {
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusUnauthorized,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"Response":"False","Error":"Invalid API key!"}`)),
			}, nil
		})
		res := app.ValidateProvider("omdb", secretKey)
		if res.OK || res.Message != "Rejected (HTTP 401)" {
			t.Fatalf("expected Rejected (HTTP 401), got %+v", res)
		}
	})

	t.Run("transport error redacts OMDb API key completely", func(t *testing.T) {
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
			return nil, &url.Error{
				Op:  "Get",
				URL: r.URL.String(),
				Err: fmt.Errorf("dial tcp timeout using %s", secretKey),
			}
		})
		res := app.ValidateProvider("omdb", secretKey)
		if res.OK || !strings.HasPrefix(res.Message, "Connection failed: ") || strings.Contains(res.Message, secretKey) || !strings.Contains(res.Message, "REDACTED") {
			t.Fatalf("expected redacted Connection failed message, got %+v", res)
		}
	})
}

func TestValidateProviderTVDBAndMALValidationCancellationAndRedaction(t *testing.T) {
	t.Run("empty credentials preserve Not configured", func(t *testing.T) {
		app := NewApp("test")
		for _, provider := range []string{"tvdb", "mal"} {
			res := app.ValidateProvider(provider, "   ")
			if !res.OK || res.Message != "Not configured" {
				t.Fatalf("%s empty credential = %+v, want OK/Not configured", provider, res)
			}
		}
	})

	t.Run("TVDB valid login, literal single-string key without invented PIN format, and HTTP 401/403/429", func(t *testing.T) {
		app := NewApp("test")
		const sampleKey = "tvdb-key:1234"
		app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
			if r.Method != http.MethodPost || !strings.Contains(r.URL.String(), "api4.thetvdb.com/v4/login") {
				t.Fatalf("unexpected TVDB request: %s %s", r.Method, r.URL.String())
			}
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatalf("decode TVDB request body: %v", err)
			}
			if body["apikey"] != sampleKey {
				t.Fatalf("TVDB apikey = %q, want %q", body["apikey"], sampleKey)
			}
			if _, hasPIN := body["pin"]; hasPIN {
				t.Fatalf("unexpected invented pin field in TVDB login body: %+v", body)
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"status":"success","data":{"token":"ok"}}`)),
			}, nil
		})
		if res := app.ValidateProvider("tvdb", sampleKey); !res.OK || res.Message != "Credential is valid" {
			t.Fatalf("expected valid TVDB result, got %+v", res)
		}

		for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusTooManyRequests} {
			want := fmt.Sprintf("Rejected (HTTP %d)", status)
			app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
				return &http.Response{
					StatusCode: status,
					Body:       io.NopCloser(strings.NewReader(`{}`)),
				}, nil
			})
			if res := app.ValidateProvider("tvdb", "bad-tvdb-key"); res.OK || res.Message != want {
				t.Fatalf("TVDB HTTP %d = %+v, want %q", status, res, want)
			}
		}
	})

	t.Run("TVDB rejects HTTP 200 missing token, blank token, malformed JSON, and trailing data", func(t *testing.T) {
		cases := []struct {
			name string
			body string
			want string
		}{
			{name: "missing token", body: `{"data":{}}`, want: "response did not include a token"},
			{name: "blank token", body: `{"data":{"token":"   "}}`, want: "response did not include a token"},
			{name: "malformed json", body: `{broken`, want: "decode response:"},
			{name: "trailing data", body: `{"data":{"token":"ok"}} {}`, want: "unexpected trailing data"},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				app := NewApp("test")
				app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body:       io.NopCloser(strings.NewReader(tc.body)),
					}, nil
				})
				res := app.ValidateProvider("tvdb", "tvdb-key")
				if res.OK || strings.HasPrefix(res.Message, "Connection failed:") || !strings.Contains(res.Message, tc.want) {
					t.Fatalf("TVDB %s = %+v, want non-OK containing %q", tc.name, res, tc.want)
				}
			})
		}
	})

	t.Run("MAL valid client header, HTTP 401/403/429, and malformed HTTP 200 rejection", func(t *testing.T) {
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
			if r.Method != http.MethodGet || !strings.Contains(r.URL.String(), "api.myanimelist.net/v2/anime?q=Naruto&limit=1") {
				t.Fatalf("unexpected MAL request: %s %s", r.Method, r.URL.String())
			}
			if r.Header.Get("X-MAL-CLIENT-ID") != "mal-client" {
				t.Fatalf("missing X-MAL-CLIENT-ID header")
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       io.NopCloser(strings.NewReader(`{"data":[]}`)),
			}, nil
		})
		if res := app.ValidateProvider("mal", "mal-client"); !res.OK || res.Message != "Credential is valid" {
			t.Fatalf("expected valid MAL result, got %+v", res)
		}

		for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusTooManyRequests} {
			want := fmt.Sprintf("Rejected (HTTP %d)", status)
			app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
				return &http.Response{
					StatusCode: status,
					Body:       io.NopCloser(strings.NewReader(`{}`)),
				}, nil
			})
			if res := app.ValidateProvider("mal", "bad-mal"); res.OK || res.Message != want {
				t.Fatalf("MAL HTTP %d = %+v, want %q", status, res, want)
			}
		}

		for _, tc := range []struct {
			name string
			body string
			want string
		}{
			{name: "malformed json", body: `{broken`, want: "decode response:"},
			{name: "empty body", body: ``, want: "decode response:"},
			{name: "trailing data", body: `{"data":[]} {}`, want: "unexpected trailing data"},
		} {
			t.Run(tc.name, func(t *testing.T) {
				app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body:       io.NopCloser(strings.NewReader(tc.body)),
					}, nil
				})
				res := app.ValidateProvider("mal", "mal-client")
				if res.OK || strings.HasPrefix(res.Message, "Connection failed:") || !strings.Contains(res.Message, tc.want) {
					t.Fatalf("MAL %s = %+v, want non-OK containing %q", tc.name, res, tc.want)
				}
			})
		}
	})

	t.Run("propagates metadataContext cancellation for TVDB and MAL", func(t *testing.T) {
		for _, provider := range []string{"tvdb", "mal"} {
			t.Run(provider, func(t *testing.T) {
				ctx, cancel := context.WithCancel(context.Background())
				cancel()
				app := NewApp("test")
				app.ctx = ctx
				sawCanceled := false
				app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
					if err := r.Context().Err(); err != nil {
						sawCanceled = err == context.Canceled
						return nil, err
					}
					return &http.Response{
						StatusCode: http.StatusOK,
						Header:     http.Header{"Content-Type": []string{"application/json"}},
						Body:       io.NopCloser(strings.NewReader(`{"data":{"token":"ok"}}`)),
					}, nil
				})
				res := app.ValidateProvider(provider, "valid-key")
				if !sawCanceled {
					t.Fatalf("%s request did not receive canceled metadataContext", provider)
				}
				if res.OK || !strings.HasPrefix(res.Message, "Connection failed: ") || !strings.Contains(strings.ToLower(res.Message), "context canceled") {
					t.Fatalf("%s cancellation result = %+v", provider, res)
				}
			})
		}
	})

	t.Run("redacts raw and escaped secrets from TVDB and MAL transport errors", func(t *testing.T) {
		for _, tc := range []struct {
			provider string
			secret   string
		}{
			{provider: "tvdb", secret: "tvdb-secret/key+999"},
			{provider: "mal", secret: "mal-client/id+888"},
		} {
			t.Run(tc.provider, func(t *testing.T) {
				escaped := url.QueryEscape(tc.secret)
				app := NewApp("test")
				app.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
					return nil, &url.Error{
						Op:  r.Method,
						URL: r.URL.String(),
						Err: fmt.Errorf("upstream echoed %s and %s", tc.secret, escaped),
					}
				})
				res := app.ValidateProvider(tc.provider, tc.secret)
				if res.OK || !strings.HasPrefix(res.Message, "Connection failed: ") {
					t.Fatalf("%s unexpected result = %+v", tc.provider, res)
				}
				if strings.Contains(res.Message, tc.secret) || strings.Contains(res.Message, escaped) || !strings.Contains(res.Message, "REDACTED") {
					t.Fatalf("%s secret leaked or not redacted: %q", tc.provider, res.Message)
				}
			})
		}
	})

	t.Run("redactValidationSecret handles raw, query-escaped, and path-escaped secrets safely", func(t *testing.T) {
		secret := "sec/ret value+1"
		got := redactValidationSecret(
			fmt.Sprintf("err %s | %s | %s", secret, url.QueryEscape(secret), url.PathEscape(secret)),
			secret,
		)
		if got != "err REDACTED | REDACTED | REDACTED" {
			t.Fatalf("redactValidationSecret = %q", got)
		}
		if untouched := redactValidationSecret("Connection failed: EOF", "io"); untouched != "Connection failed: EOF" {
			t.Fatalf("short secret altered error message: %q", untouched)
		}
	})
}

func TestValidateProviderAniDBCacheValidationAndBan(t *testing.T) {
	t.Run("empty credential preserves Not configured", func(t *testing.T) {
		app := NewApp("test")
		res := app.ValidateProvider("anidb", "   ")
		if !res.OK || res.Message != "Not configured" {
			t.Fatalf("unexpected empty AniDB result: %+v", res)
		}
	})

	t.Run("valid gzipped XML reuses 24h cache and rejects mismatched cached anime ID", func(t *testing.T) {
		cacheBase := setIsolatedUserCacheDir(t)
		var calls atomic.Int32
		payload := gzipXMLBytes(t, `<anime id="1"><type>TV Series</type><episodecount>13</episodecount></anime>`)

		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			calls.Add(1)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"text/xml"}, "Content-Encoding": []string{"gzip"}},
				Body:       io.NopCloser(bytes.NewReader(payload)),
			}, nil
		})

		if res := app.ValidateProvider("anidb", "aniloom"); !res.OK || res.Message != "Credential is valid" {
			t.Fatalf("first AniDB validate failed: %+v", res)
		}
		if res := app.ValidateProvider("anidb", "aniloom"); !res.OK || res.Message != "Credential is valid" {
			t.Fatalf("cached AniDB validate failed: %+v", res)
		}
		if calls.Load() != 1 {
			t.Fatalf("expected 1 live call with 24h cache reuse, got %d", calls.Load())
		}

		cachePath := filepath.Join(cacheBase, "Rensaku", "anidb", "anime", "1.xml")
		if err := os.WriteFile(cachePath, []byte(`<anime id="999"><type>TV Series</type></anime>`), 0600); err != nil {
			t.Fatal(err)
		}
		if res := app.ValidateProvider("anidb", "aniloom"); !res.OK || calls.Load() != 2 {
			t.Fatalf("expected mismatched cached 1.xml to refetch, calls=%d res=%+v", calls.Load(), res)
		}
	})

	t.Run("HTTP 200 XML client error is rejected instead of reported valid", func(t *testing.T) {
		setIsolatedUserCacheDir(t)
		payload := gzipXMLBytes(t, `<error code="302">client invalid</error>`)
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"text/xml"}, "Content-Encoding": []string{"gzip"}},
				Body:       io.NopCloser(bytes.NewReader(payload)),
			}, nil
		})
		res := app.ValidateProvider("anidb", "badclient")
		if res.OK || !strings.Contains(res.Message, "302") || !strings.Contains(strings.ToLower(res.Message), "client invalid") {
			t.Fatalf("expected XML 302 rejection, got %+v", res)
		}
	})

	t.Run("HTTP 200 gzipped XML ban activates session block and stops follow-up live calls", func(t *testing.T) {
		setIsolatedUserCacheDir(t)
		var calls atomic.Int32
		payload := gzipXMLBytes(t, `<error code="500">banned</error>`)
		app := NewApp("test")
		app.client.Transport = roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			calls.Add(1)
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"text/xml"}, "Content-Encoding": []string{"gzip"}},
				Body:       io.NopCloser(bytes.NewReader(payload)),
			}, nil
		})
		res1 := app.ValidateProvider("anidb", "aniloom")
		if res1.OK || !strings.Contains(strings.ToLower(res1.Message), "temporarily blocked") {
			t.Fatalf("expected blocked message on XML 500 ban, got %+v", res1)
		}

		setIsolatedUserCacheDir(t)
		res2 := app.ValidateProvider("anidb", "aniloom")
		if res2.OK || !strings.Contains(strings.ToLower(res2.Message), "temporarily blocked") || calls.Load() != 1 {
			t.Fatalf("expected follow-up call blocked without network hit, calls=%d res=%+v", calls.Load(), res2)
		}
	})
}

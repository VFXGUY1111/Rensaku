package metadata

import (
	"context"
	"errors"
	"html"
	"io"
	"net"
	"net/url"
	"regexp"
	"strings"
	"syscall"
	"time"
)

var (
	htmlTagPattern            = regexp.MustCompile(`<[^>]*>`)
	sensitiveQueryParamRegexp = regexp.MustCompile(`(?i)([?&](?:api_key|apikey|access_token|token)=)([^&\s"'\])>]+)`)
	sensitiveBearerRegexp     = regexp.MustCompile(`(?i)(Bearer\s+)[A-Za-z0-9._~+/-]{4,}=*`)
	errEnterTitle             = errors.New("enter a title")
)

func stripHTML(value string) string {
	return strings.TrimSpace(html.UnescapeString(htmlTagPattern.ReplaceAllString(value, "")))
}

func sanitizeSensitiveURLString(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil {
		return redactSensitiveString(raw)
	}
	if parsed.RawQuery == "" {
		return redactSensitiveString(raw)
	}
	q := parsed.Query()
	changed := false
	for _, k := range []string{"api_key", "apikey", "access_token", "token"} {
		for existingKey := range q {
			if strings.EqualFold(existingKey, k) {
				q.Set(existingKey, "REDACTED")
				changed = true
			}
		}
	}
	if !changed {
		return redactSensitiveString(raw)
	}
	parsed.RawQuery = q.Encode()
	return parsed.String()
}

func redactSensitiveString(raw string) string {
	cleaned := sensitiveQueryParamRegexp.ReplaceAllString(raw, "${1}REDACTED")
	cleaned = sensitiveBearerRegexp.ReplaceAllString(cleaned, "${1}REDACTED")
	return cleaned
}

type redactedError struct {
	msg string
	err error
}

func (e *redactedError) Error() string { return e.msg }
func (e *redactedError) Unwrap() error { return e.err }

type redactedMultiError struct {
	msg  string
	errs []error
}

func (e *redactedMultiError) Error() string   { return e.msg }
func (e *redactedMultiError) Unwrap() []error { return e.errs }

func sanitizeMetadataRequestError(err error) error {
	if err == nil {
		return nil
	}
	if pe, ok := err.(*ProviderError); ok && pe != nil {
		cleanInner := sanitizeMetadataRequestError(pe.Err)
		if cleanInner != pe.Err {
			cp := *pe
			cp.Err = cleanInner
			return &cp
		}
		return pe
	}
	if urlErr, ok := err.(*url.Error); ok && urlErr != nil {
		cleanURL := sanitizeSensitiveURLString(urlErr.URL)
		cleanInner := sanitizeMetadataRequestError(urlErr.Err)
		if cleanURL != urlErr.URL || cleanInner != urlErr.Err {
			return &url.Error{
				Op:  urlErr.Op,
				URL: cleanURL,
				Err: cleanInner,
			}
		}
		return urlErr
	}
	if multi, ok := err.(interface{ Unwrap() []error }); ok {
		origSlice := multi.Unwrap()
		cleanSlice := make([]error, 0, len(origSlice))
		changed := false
		for _, item := range origSlice {
			cleanItem := sanitizeMetadataRequestError(item)
			if cleanItem != item {
				changed = true
			}
			if cleanItem != nil {
				cleanSlice = append(cleanSlice, cleanItem)
			}
		}
		origMsg := err.Error()
		cleanMsg := redactSensitiveString(origMsg)
		if changed || cleanMsg != origMsg {
			return &redactedMultiError{msg: cleanMsg, errs: cleanSlice}
		}
		return err
	}
	if single, ok := err.(interface{ Unwrap() error }); ok {
		origInner := single.Unwrap()
		cleanInner := sanitizeMetadataRequestError(origInner)
		origMsg := err.Error()
		cleanMsg := redactSensitiveString(origMsg)
		if cleanInner != origInner || cleanMsg != origMsg {
			return &redactedError{msg: cleanMsg, err: cleanInner}
		}
		return err
	}
	origMsg := err.Error()
	cleanMsg := redactSensitiveString(origMsg)
	if cleanMsg != origMsg {
		return &redactedError{msg: cleanMsg, err: nil}
	}
	return err
}

const tmdbMaxGetAttempts = 3

var tmdbTransientRetryDelays = []time.Duration{
	250 * time.Millisecond,
	750 * time.Millisecond,
}

func retryDelayForAttempt(attempt int) time.Duration {
	if attempt < 1 || len(tmdbTransientRetryDelays) == 0 {
		return 0
	}
	idx := attempt - 1
	if idx >= len(tmdbTransientRetryDelays) {
		idx = len(tmdbTransientRetryDelays) - 1
	}
	return tmdbTransientRetryDelays[idx]
}

func waitRetryBackoff(ctx context.Context, delay time.Duration) error {
	if delay <= 0 {
		if ctx != nil {
			return ctx.Err()
		}
		return nil
	}
	if ctx == nil {
		time.Sleep(delay)
		return nil
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func isRetryableTransientNetworkError(ctx context.Context, err error) bool {
	if err == nil {
		return false
	}
	if ctx != nil && ctx.Err() != nil {
		return false
	}
	if errors.Is(err, context.Canceled) {
		return false
	}
	var pe *ProviderError
	if errors.As(err, &pe) && pe != nil {
		if pe.Code != ErrorUnavailable || pe.Status > 0 {
			return false
		}
	}
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return true
	}
	if errors.Is(err, syscall.ECONNRESET) || errors.Is(err, syscall.ECONNABORTED) || errors.Is(err, syscall.EPIPE) || errors.Is(err, net.ErrClosed) {
		return true
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr != nil && netErr.Timeout() {
		return true
	}
	lower := strings.ToLower(err.Error())
	for _, needle := range []string{
		"forcibly closed by the remote host",
		"connection reset by peer",
		"connection aborted",
		"use of closed network connection",
		"tls handshake timeout",
		"http2: server sent goaway",
		"broken pipe",
		"unexpected eof",
	} {
		if strings.Contains(lower, needle) {
			return true
		}
	}
	return false
}

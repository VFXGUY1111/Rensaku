package metadata

import (
	"errors"
	"html"
	"net/url"
	"regexp"
	"strings"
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

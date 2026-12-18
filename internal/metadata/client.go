package metadata

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"time"
)

const defaultMaxResponseBytes int64 = 8 << 20

// Client centralizes safe HTTP behavior shared by metadata providers.
type Client struct {
	httpClient       *http.Client
	userAgent        string
	maxResponseBytes int64
	retryWait        func(context.Context, time.Duration) error
}

func NewClient(httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	return &Client{
		httpClient:       httpClient,
		userAgent:        "Rensaku-Wails/1.0",
		maxResponseBytes: defaultMaxResponseBytes,
	}
}

func (c *Client) DoJSON(ctx context.Context, method, requestURL, operation string, headers http.Header, target any) error {
	return c.DoJSONBody(ctx, method, requestURL, operation, headers, nil, target)
}

// DoJSONBody sends an optional JSON request body and decodes a JSON response once.
func (c *Client) DoJSONBody(ctx context.Context, method, requestURL, operation string, headers http.Header, body any, target any) error {
	_, err := c.doJSONAttempt(ctx, method, requestURL, operation, headers, body, target, false)
	return err
}

// DoJSONGetWithRetry performs a bounded transient-network retry loop for idempotent GET requests.
func (c *Client) DoJSONGetWithRetry(ctx context.Context, requestURL, operation string, headers http.Header, target any, maxAttempts int) error {
	if maxAttempts < 1 {
		maxAttempts = 1
	}
	waitFn := c.retryWait
	if waitFn == nil {
		waitFn = waitRetryBackoff
	}
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		if err := ctx.Err(); err != nil {
			return &ProviderError{Code: ErrorUnavailable, Operation: operation, Err: err}
		}
		retryable, err := c.doJSONAttempt(ctx, http.MethodGet, requestURL, operation, headers, nil, target, attempt > 1)
		if err == nil {
			return nil
		}
		if !retryable || attempt >= maxAttempts {
			return err
		}
		if waitErr := waitFn(ctx, retryDelayForAttempt(attempt)); waitErr != nil {
			return &ProviderError{Code: ErrorUnavailable, Operation: operation, Err: waitErr}
		}
	}
	return nil
}

func (c *Client) doJSONAttempt(ctx context.Context, method, requestURL, operation string, headers http.Header, body any, target any, closeConn bool) (bool, error) {
	var requestBody io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return false, fmt.Errorf("encode %s request: %w", operation, err)
		}
		requestBody = bytes.NewReader(encoded)
	}

	request, err := http.NewRequestWithContext(ctx, method, requestURL, requestBody)
	if err != nil {
		return false, fmt.Errorf("create %s request: %w", operation, sanitizeMetadataRequestError(err))
	}
	request.Header.Set("Accept", "application/json")
	request.Header.Set("User-Agent", c.userAgent)
	if closeConn {
		request.Close = true
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	// Provider-specific headers override the shared defaults. This is required
	// for JSON:API providers such as Kitsu, whose media type must replace
	// application/json rather than being appended as a second header value.
	for name, values := range headers {
		request.Header.Del(name)
		for _, value := range values {
			request.Header.Add(name, value)
		}
	}

	response, err := c.httpClient.Do(request)
	if err != nil {
		retryable := isRetryableTransientNetworkError(ctx, err)
		return retryable, &ProviderError{Code: ErrorUnavailable, Operation: operation, Err: sanitizeMetadataRequestError(err)}
	}
	defer response.Body.Close()

	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		code := ErrorBadResponse
		if response.StatusCode == http.StatusTooManyRequests {
			code = ErrorRateLimited
		}
		return false, &ProviderError{Code: code, Operation: operation, Status: response.StatusCode}
	}

	limit := c.maxResponseBytes
	if limit <= 0 {
		limit = defaultMaxResponseBytes
	}
	readLimit := limit
	if limit < math.MaxInt64 {
		readLimit = limit + 1
	}
	limited, readErr := io.ReadAll(io.LimitReader(response.Body, readLimit))
	if readErr != nil {
		retryable := isRetryableTransientNetworkError(ctx, readErr)
		code := ErrorBadResponse
		if retryable {
			code = ErrorUnavailable
		}
		return retryable, &ProviderError{Code: code, Operation: operation, Err: fmt.Errorf("read response: %w", sanitizeMetadataRequestError(readErr))}
	}
	if limit < math.MaxInt64 && int64(len(limited)) > limit {
		return false, &ProviderError{Code: ErrorBadResponse, Operation: operation, Err: fmt.Errorf("response exceeds %d byte limit", limit)}
	}
	decoder := json.NewDecoder(bytes.NewReader(limited))
	if err := decoder.Decode(target); err != nil {
		return false, &ProviderError{Code: ErrorBadResponse, Operation: operation, Err: fmt.Errorf("decode response: %w", err)}
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return false, &ProviderError{Code: ErrorBadResponse, Operation: operation, Err: fmt.Errorf("unexpected trailing data in response")}
	}
	return false, nil
}

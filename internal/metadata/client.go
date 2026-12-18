package metadata

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

const defaultMaxResponseBytes int64 = 8 << 20

// Client centralizes safe HTTP behavior shared by metadata providers.
type Client struct {
	httpClient       *http.Client
	userAgent        string
	maxResponseBytes int64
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

// DoJSONBody sends an optional JSON request body and decodes a JSON response.
func (c *Client) DoJSONBody(ctx context.Context, method, requestURL, operation string, headers http.Header, body any, target any) error {
	var requestBody io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("encode %s request: %w", operation, err)
		}
		requestBody = bytes.NewReader(encoded)
	}

	request, err := http.NewRequestWithContext(ctx, method, requestURL, requestBody)
	if err != nil {
		return fmt.Errorf("create %s request: %w", operation, sanitizeMetadataRequestError(err))
	}
	request.Header.Set("Accept", "application/json")
	request.Header.Set("User-Agent", c.userAgent)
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
		return &ProviderError{Code: ErrorUnavailable, Operation: operation, Err: sanitizeMetadataRequestError(err)}
	}
	defer response.Body.Close()

	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
		code := ErrorBadResponse
		if response.StatusCode == http.StatusTooManyRequests {
			code = ErrorRateLimited
		}
		return &ProviderError{Code: code, Operation: operation, Status: response.StatusCode}
	}

	reader := io.LimitReader(response.Body, c.maxResponseBytes+1)
	decoder := json.NewDecoder(reader)
	if err := decoder.Decode(target); err != nil {
		return &ProviderError{Code: ErrorBadResponse, Operation: operation, Err: fmt.Errorf("decode response: %w", err)}
	}
	return nil
}

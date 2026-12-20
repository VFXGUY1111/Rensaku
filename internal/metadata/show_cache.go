package metadata

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	showDetailsSessionTTL      = 15 * time.Minute
	showDetailsMaxCacheEntries = 64
)

type showSessionEntry struct {
	key       string
	expiresAt time.Time
	value     any
}

// showSessionCache keeps a bounded, in-memory-only session cache so navigating
// tabs or Related items avoids duplicate AniList requests without disk hoarding.
type showSessionCache struct {
	mu             sync.Mutex
	ttl            time.Duration
	maxEntries     int
	now            func() time.Time
	entries        map[string]showSessionEntry
	order          []string
	generations    map[string]uint64
	providerEpochs map[string]uint64
}

func newShowSessionCache() *showSessionCache {
	return &showSessionCache{
		ttl:            showDetailsSessionTTL,
		maxEntries:     showDetailsMaxCacheEntries,
		now:            time.Now,
		entries:        make(map[string]showSessionEntry),
		generations:    make(map[string]uint64),
		providerEpochs: make(map[string]uint64),
	}
}

// LookupOrSnapshot reads a fresh cache entry and captures both scope and key
// generations atomically under one mutex acquisition.
func (c *showSessionCache) LookupOrSnapshot(scopeKey, cacheKey string) (any, bool, uint64, uint64) {
	if c == nil {
		return nil, false, 0, 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	scopeGen := c.generations[scopeKey]
	keyGen := c.generations[cacheKey]
	entry, ok := c.entries[cacheKey]
	if !ok {
		return nil, false, scopeGen, keyGen
	}
	if !c.now().Before(entry.expiresAt) {
		delete(c.entries, cacheKey)
		c.removeOrderLocked(cacheKey)
		return nil, false, scopeGen, keyGen
	}
	c.touchOrderLocked(cacheKey)
	return entry.value, true, scopeGen, keyGen
}

// InvalidateShow evicts only the target anime's cached details, extras, and
// paginated people entries and returns the updated scope and details-key
// generations atomically under one mutex acquisition.
func (c *showSessionCache) InvalidateShow(providerKey, canonicalID string) (uint64, uint64) {
	if c == nil {
		return 0, 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	scopeKey := providerKey + ":" + canonicalID
	nextScopeGen := c.generations[scopeKey] + 1
	c.generations[scopeKey] = nextScopeGen

	detailsKey := "details:" + scopeKey
	for _, exact := range []string{detailsKey, "extras:" + scopeKey, "seasoncounts:" + scopeKey, "epgroups:" + scopeKey} {
		delete(c.entries, exact)
		c.removeOrderLocked(exact)
	}
	for _, prefix := range []string{"people:" + scopeKey + ":", "people_all:" + scopeKey + ":", "episodes:" + scopeKey + ":", "epgroup:" + scopeKey + ":"} {
		for existingKey := range c.entries {
			if strings.HasPrefix(existingKey, prefix) {
				delete(c.entries, existingKey)
				c.removeOrderLocked(existingKey)
			}
		}
	}
	return nextScopeGen, c.generations[detailsKey]
}

// InvalidateKeyAndSnapshot evicts one exact cache key, advances its key-level
// generation, and returns both scope and key generations atomically.
func (c *showSessionCache) InvalidateKeyAndSnapshot(scopeKey, cacheKey string) (uint64, uint64) {
	if c == nil {
		return 0, 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	nextKeyGen := c.generations[cacheKey] + 1
	c.generations[cacheKey] = nextKeyGen
	delete(c.entries, cacheKey)
	c.removeOrderLocked(cacheKey)
	return c.generations[scopeKey], nextKeyGen
}

// InvalidateProvider evicts every cached entry and advances every scope and key
// generation belonging to providerKey (used on credential change/rotation).
func (c *showSessionCache) ProviderEpoch(providerKey string) uint64 {
	if c == nil || strings.TrimSpace(providerKey) == "" {
		return 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.providerEpochs == nil {
		return 0
	}
	return c.providerEpochs[providerKey]
}

func (c *showSessionCache) LookupOrSnapshotWithProviderEpoch(providerKey, scopeKey, cacheKey string) (any, bool, uint64, uint64, uint64) {
	if c == nil {
		return nil, false, 0, 0, 0
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	var provEpoch uint64
	if c.providerEpochs != nil {
		provEpoch = c.providerEpochs[providerKey]
	}
	scopeGen := c.generations[scopeKey]
	keyGen := c.generations[cacheKey]
	entry, ok := c.entries[cacheKey]
	if !ok {
		return nil, false, provEpoch, scopeGen, keyGen
	}
	if !c.now().Before(entry.expiresAt) {
		delete(c.entries, cacheKey)
		c.removeOrderLocked(cacheKey)
		return nil, false, provEpoch, scopeGen, keyGen
	}
	c.touchOrderLocked(cacheKey)
	return entry.value, true, provEpoch, scopeGen, keyGen
}

// InvalidateProvider evicts every cached entry, advances the provider-wide epoch,
// and advances every scope and key generation belonging to providerKey.
func (c *showSessionCache) InvalidateProvider(providerKey string) {
	if c == nil || strings.TrimSpace(providerKey) == "" {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.providerEpochs == nil {
		c.providerEpochs = make(map[string]uint64)
	}
	c.providerEpochs[providerKey] = c.providerEpochs[providerKey] + 1
	scopePrefix := providerKey + ":"
	for scopeKey := range c.generations {
		if strings.HasPrefix(scopeKey, scopePrefix) {
			c.generations[scopeKey] = c.generations[scopeKey] + 1
		}
	}
	keyPrefixes := []string{
		"details:" + scopePrefix,
		"extras:" + scopePrefix,
		"seasoncounts:" + scopePrefix,
		"epgroups:" + scopePrefix,
		"epgroup:" + scopePrefix,
		"episodes:" + scopePrefix,
		"people:" + scopePrefix,
		"people_all:" + scopePrefix,
	}
	for existingKey := range c.entries {
		matched := false
		for _, pfx := range keyPrefixes {
			if strings.HasPrefix(existingKey, pfx) {
				matched = true
				break
			}
		}
		if matched {
			c.generations[existingKey] = c.generations[existingKey] + 1
			delete(c.entries, existingKey)
			c.removeOrderLocked(existingKey)
		}
	}
}

func (c *showSessionCache) Get(key string) (any, bool) {
	if c == nil {
		return nil, false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.entries[key]
	if !ok {
		return nil, false
	}
	if !c.now().Before(entry.expiresAt) {
		delete(c.entries, key)
		c.removeOrderLocked(key)
		return nil, false
	}
	c.touchOrderLocked(key)
	return entry.value, true
}

func (c *showSessionCache) Set(key string, value any) {
	if c == nil || value == nil {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.setLocked(key, value)
}

// SetIfGenerations stores value only if neither the anime scope nor the exact
// key was invalidated while the request was in flight.
func (c *showSessionCache) SetIfGenerations(scopeKey string, expectedScopeGen uint64, key string, expectedKeyGen uint64, value any) bool {
	if c == nil || value == nil {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.generations[scopeKey] != expectedScopeGen || c.generations[key] != expectedKeyGen {
		return false
	}
	c.setLocked(key, value)
	return true
}

func (c *showSessionCache) SetIfGenerationsAndEpoch(providerKey string, expectedProviderEpoch uint64, scopeKey string, expectedScopeGen uint64, key string, expectedKeyGen uint64, value any) bool {
	if c == nil || value == nil {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	var currentEpoch uint64
	if c.providerEpochs != nil {
		currentEpoch = c.providerEpochs[providerKey]
	}
	if currentEpoch != expectedProviderEpoch || c.generations[scopeKey] != expectedScopeGen || c.generations[key] != expectedKeyGen {
		return false
	}
	c.setLocked(key, value)
	return true
}

// UpdateKeyIfScopeMatches stores value under key and advances key's generation
// only while scopeKey remains at expectedScopeGen.
func (c *showSessionCache) UpdateKeyIfScopeMatches(scopeKey string, expectedScopeGen uint64, key string, value any) bool {
	if c == nil || value == nil {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.generations[scopeKey] != expectedScopeGen {
		return false
	}
	c.generations[key] = c.generations[key] + 1
	c.setLocked(key, value)
	return true
}

func (c *showSessionCache) setLocked(key string, value any) {
	ttl := c.ttl
	if ttl <= 0 {
		ttl = showDetailsSessionTTL
	}
	c.entries[key] = showSessionEntry{
		key:       key,
		expiresAt: c.now().Add(ttl),
		value:     value,
	}
	c.touchOrderLocked(key)
	for c.maxEntries > 0 && len(c.order) > c.maxEntries {
		oldest := c.order[0]
		c.order = c.order[1:]
		delete(c.entries, oldest)
	}
}

func (c *showSessionCache) touchOrderLocked(key string) {
	c.removeOrderLocked(key)
	c.order = append(c.order, key)
}

func (c *showSessionCache) removeOrderLocked(key string) {
	for i, existing := range c.order {
		if existing == key {
			c.order = append(c.order[:i], c.order[i+1:]...)
			return
		}
	}
}

type showFlightCall struct {
	done    chan struct{}
	cancel  context.CancelFunc
	waiters int
	val     any
	err     error
}

// showFlightGroup deduplicates concurrent requests by exact operation key.
// Canceling one caller never fails other active waiters; canceling the final
// waiter cancels the underlying HTTP request promptly; panics inside fn become
// explicit errors for every waiter instead of deadlocking or succeeding empty.
type showFlightGroup struct {
	mu     sync.Mutex
	calls  map[string]*showFlightCall
	onJoin func(key string, waiters int) // deterministic test hook; nil in production
}

func newShowFlightGroup() *showFlightGroup {
	return &showFlightGroup{calls: make(map[string]*showFlightCall)}
}

func (g *showFlightGroup) Do(ctx context.Context, key string, fn func(context.Context) (any, error)) (any, error) {
	return g.DoFor(ctx, key, "", "", fn)
}

func (g *showFlightGroup) DoFor(ctx context.Context, key, provider, operation string, fn func(context.Context) (any, error)) (any, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if g == nil {
		return fn(ctx)
	}

	g.mu.Lock()
	if g.calls == nil {
		g.calls = make(map[string]*showFlightCall)
	}
	call, exists := g.calls[key]
	if exists {
		call.waiters++
		waiters := call.waiters
		joinHook := g.onJoin
		g.mu.Unlock()
		if joinHook != nil {
			joinHook(key, waiters)
		}
	} else {
		flightCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
		call = &showFlightCall{
			done:    make(chan struct{}),
			cancel:  cancel,
			waiters: 1,
		}
		g.calls[key] = call
		joinHook := g.onJoin
		g.mu.Unlock()
		if joinHook != nil {
			joinHook(key, 1)
		}

		go func() {
			completed := false
			var val any
			var err error
			defer func() {
				if r := recover(); r != nil {
					val = nil
					err = &ProviderError{
						Code:      ErrorBadResponse,
						Provider:  provider,
						Operation: operation,
						Err:       fmt.Errorf("unexpected panic: %v", r),
					}
				} else if !completed && err == nil {
					val = nil
					err = &ProviderError{
						Code:      ErrorUnavailable,
						Provider:  provider,
						Operation: operation,
						Err:       fmt.Errorf("request terminated abnormally"),
					}
				}
				g.mu.Lock()
				call.val = val
				call.err = err
				if g.calls[key] == call {
					delete(g.calls, key)
				}
				cancel()
				close(call.done)
				g.mu.Unlock()
			}()

			val, err = fn(flightCtx)
			completed = true
		}()
	}

	select {
	case <-call.done:
		if ctxErr := ctx.Err(); ctxErr != nil {
			return nil, ctxErr
		}
		if call.err == nil && call.val == nil {
			return nil, &ProviderError{
				Code:      ErrorUnavailable,
				Provider:  provider,
				Operation: operation,
				Err:       fmt.Errorf("empty flight result"),
			}
		}
		return call.val, call.err
	case <-ctx.Done():
		g.mu.Lock()
		select {
		case <-call.done:
			g.mu.Unlock()
			return nil, ctx.Err()
		default:
		}
		call.waiters--
		if call.waiters <= 0 {
			if g.calls[key] == call {
				delete(g.calls, key)
			}
			call.cancel()
		}
		g.mu.Unlock()
		return nil, ctx.Err()
	}
}

// showRateGate respects rate-limit headers returned by AniList without
// assuming a fixed request quota.
type showRateGate struct {
	mu              sync.Mutex
	blockedUntil    time.Time
	now             func() time.Time
	defaultCooldown time.Duration
}

func newShowRateGate() *showRateGate {
	return &showRateGate{now: time.Now}
}

func (g *showRateGate) Check(provider, operation string) error {
	if g == nil {
		return nil
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.now()
	if g.blockedUntil.After(now) {
		waitSecs := int(math.Ceil(g.blockedUntil.Sub(now).Seconds()))
		if waitSecs < 1 {
			waitSecs = 1
		}
		return &ProviderError{
			Code:      ErrorRateLimited,
			Provider:  provider,
			Operation: operation,
			Status:    http.StatusTooManyRequests,
			Err:       fmt.Errorf("rate limit active; retry in %d seconds", waitSecs),
		}
	}
	return nil
}

func (g *showRateGate) Observe(headers http.Header, statusCode int) int {
	if g == nil {
		return 0
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.now()
	var until time.Time

	if headers != nil {
		if rawRetry := strings.TrimSpace(headers.Get("Retry-After")); rawRetry != "" {
			if secs, err := strconv.Atoi(rawRetry); err == nil && secs > 0 {
				until = now.Add(time.Duration(secs) * time.Second)
			} else if target, err := http.ParseTime(rawRetry); err == nil && target.After(now) {
				until = target
			}
		}
		rawRemaining := strings.TrimSpace(headers.Get("X-RateLimit-Remaining"))
		rawReset := strings.TrimSpace(headers.Get("X-RateLimit-Reset"))
		if rawRemaining != "" && rawReset != "" {
			rem, remErr := strconv.Atoi(rawRemaining)
			resetUnix, resetErr := strconv.ParseInt(rawReset, 10, 64)
			if remErr == nil && resetErr == nil && rem <= 0 {
				resetAt := time.Unix(resetUnix, 0)
				if resetAt.After(until) && resetAt.After(now) {
					until = resetAt
				}
			}
		}
	}

	if statusCode == http.StatusTooManyRequests && until.IsZero() {
		cooldown := g.defaultCooldown
		if cooldown <= 0 {
			cooldown = 30 * time.Second
		}
		until = now.Add(cooldown)
	}
	if until.After(g.blockedUntil) {
		g.blockedUntil = until
	}
	if g.blockedUntil.After(now) {
		secs := int(math.Ceil(g.blockedUntil.Sub(now).Seconds()))
		if secs < 1 {
			secs = 1
		}
		return secs
	}
	return 0
}

func decodeBoundedJSONResponse(
	ctx context.Context,
	body io.Reader,
	client *Client,
	provider string,
	operation string,
	target any,
) error {
	_, err := decodeBoundedJSONResponseAttempt(ctx, body, client, provider, operation, target)
	return err
}

func decodeBoundedJSONResponseAttempt(
	ctx context.Context,
	body io.Reader,
	client *Client,
	provider string,
	operation string,
	target any,
) (bool, error) {
	limit := defaultMaxResponseBytes
	if client != nil && client.maxResponseBytes > 0 {
		limit = client.maxResponseBytes
	}
	readLimit := limit
	if limit < math.MaxInt64 {
		readLimit = limit + 1
	}
	limited, err := io.ReadAll(io.LimitReader(body, readLimit))
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return false, ctxErr
		}
		retryable := isRetryableTransientNetworkError(ctx, err)
		code := ErrorBadResponse
		if retryable {
			code = ErrorUnavailable
		}
		return retryable, &ProviderError{Code: code, Provider: provider, Operation: operation, Err: fmt.Errorf("read response: %w", sanitizeMetadataRequestError(err))}
	}
	if limit < math.MaxInt64 && int64(len(limited)) > limit {
		return false, &ProviderError{Code: ErrorBadResponse, Provider: provider, Operation: operation, Err: fmt.Errorf("response exceeds %d byte limit", limit)}
	}
	dec := json.NewDecoder(bytes.NewReader(limited))
	if err := dec.Decode(target); err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return false, ctxErr
		}
		return false, &ProviderError{Code: ErrorBadResponse, Provider: provider, Operation: operation, Err: fmt.Errorf("decode response: %w", err)}
	}
	var trailing any
	if err := dec.Decode(&trailing); err != io.EOF {
		return false, &ProviderError{Code: ErrorBadResponse, Provider: provider, Operation: operation, Err: fmt.Errorf("unexpected trailing data in response")}
	}
	return false, nil
}

func doShowGraphQL(
	ctx context.Context,
	client *Client,
	endpoint string,
	provider string,
	operation string,
	query string,
	variables map[string]any,
	gate *showRateGate,
	target any,
) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := gate.Check(provider, operation); err != nil {
		return err
	}
	if client == nil {
		client = NewClient(nil)
	}
	encoded, err := json.Marshal(map[string]any{"query": query, "variables": variables})
	if err != nil {
		return fmt.Errorf("encode %s request: %w", operation, err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(encoded))
	if err != nil {
		return fmt.Errorf("create %s request: %w", operation, err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", client.userAgent)

	resp, err := client.httpClient.Do(req)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return ctxErr
		}
		return &ProviderError{Code: ErrorUnavailable, Provider: provider, Operation: operation, Err: err}
	}
	defer resp.Body.Close()

	retrySecs := gate.Observe(resp.Header, resp.StatusCode)
	if resp.StatusCode == http.StatusTooManyRequests {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		if retrySecs > 0 {
			return &ProviderError{
				Code:      ErrorRateLimited,
				Provider:  provider,
				Operation: operation,
				Status:    resp.StatusCode,
				Err:       fmt.Errorf("rate limit active; retry in %d seconds", retrySecs),
			}
		}
		return &ProviderError{Code: ErrorRateLimited, Provider: provider, Operation: operation, Status: resp.StatusCode}
	}
	if resp.StatusCode == http.StatusForbidden {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return &ProviderError{
			Code:      ErrorUnavailable,
			Provider:  provider,
			Operation: operation,
			Status:    resp.StatusCode,
			Err:       fmt.Errorf("AniList API temporarily unavailable or blocked"),
		}
	}
	if resp.StatusCode == http.StatusNotFound {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return &ProviderError{
			Code:      ErrorNoResults,
			Provider:  provider,
			Operation: operation,
			Status:    resp.StatusCode,
			Err:       fmt.Errorf("anime entry not found on AniList"),
		}
	}
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		code := ErrorBadResponse
		if resp.StatusCode >= http.StatusInternalServerError {
			code = ErrorUnavailable
		}
		return &ProviderError{Code: code, Provider: provider, Operation: operation, Status: resp.StatusCode}
	}

	return decodeBoundedJSONResponse(ctx, resp.Body, client, provider, operation, target)
}

type showJSONRequestOptions struct {
	Headers                    http.Header
	Treat401And403AsCredential bool
	MaxAttempts                int
	RetryWait                  func(context.Context, time.Duration) error
}

func doShowJSONGet(
	ctx context.Context,
	client *Client,
	requestURL string,
	provider string,
	operation string,
	gate *showRateGate,
	target any,
) error {
	return doShowJSONGetWithOptions(ctx, client, requestURL, provider, operation, gate, target, showJSONRequestOptions{})
}

func doShowJSONGetWithOptions(
	ctx context.Context,
	client *Client,
	requestURL string,
	provider string,
	operation string,
	gate *showRateGate,
	target any,
	opts showJSONRequestOptions,
) error {
	attempts := opts.MaxAttempts
	if attempts < 1 {
		attempts = 1
	}
	waitFn := opts.RetryWait
	if waitFn == nil {
		waitFn = waitRetryBackoff
	}
	for attempt := 1; attempt <= attempts; attempt++ {
		retryable, err := doShowJSONGetAttempt(ctx, client, requestURL, provider, operation, gate, target, opts, attempt > 1)
		if err == nil {
			return nil
		}
		if !retryable || attempt >= attempts || opts.MaxAttempts <= 1 {
			return err
		}
		if waitErr := waitFn(ctx, retryDelayForAttempt(attempt)); waitErr != nil {
			return waitErr
		}
	}
	return nil
}

func doShowJSONGetAttempt(
	ctx context.Context,
	client *Client,
	requestURL string,
	provider string,
	operation string,
	gate *showRateGate,
	target any,
	opts showJSONRequestOptions,
	closeConn bool,
) (bool, error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	if err := gate.Check(provider, operation); err != nil {
		return false, err
	}
	if client == nil {
		client = NewClient(nil)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, requestURL, nil)
	if err != nil {
		return false, fmt.Errorf("create %s request: %w", operation, sanitizeMetadataRequestError(err))
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", client.userAgent)
	if closeConn {
		req.Close = true
	}
	for name, values := range opts.Headers {
		req.Header.Del(name)
		for _, value := range values {
			req.Header.Add(name, value)
		}
	}

	resp, err := client.httpClient.Do(req)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return false, ctxErr
		}
		retryable := isRetryableTransientNetworkError(ctx, err)
		return retryable, &ProviderError{Code: ErrorUnavailable, Provider: provider, Operation: operation, Err: sanitizeMetadataRequestError(err)}
	}
	defer resp.Body.Close()

	retrySecs := gate.Observe(resp.Header, resp.StatusCode)
	if resp.StatusCode == http.StatusTooManyRequests {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		if retrySecs > 0 {
			return false, &ProviderError{
				Code:      ErrorRateLimited,
				Provider:  provider,
				Operation: operation,
				Status:    resp.StatusCode,
				Err:       fmt.Errorf("rate limit active; retry in %d seconds", retrySecs),
			}
		}
		return false, &ProviderError{Code: ErrorRateLimited, Provider: provider, Operation: operation, Status: resp.StatusCode}
	}
	if resp.StatusCode == http.StatusNotFound {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return false, &ProviderError{
			Code:      ErrorNoResults,
			Provider:  provider,
			Operation: operation,
			Status:    resp.StatusCode,
			Err:       fmt.Errorf("entry not found on %s", provider),
		}
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		if opts.Treat401And403AsCredential {
			return false, &ProviderError{
				Code:      ErrorInvalidCredentials,
				Provider:  provider,
				Operation: operation,
				Status:    resp.StatusCode,
				Err:       fmt.Errorf("%s rejected the configured credential", provider),
			}
		}
		if resp.StatusCode == http.StatusForbidden {
			return false, &ProviderError{
				Code:      ErrorUnavailable,
				Provider:  provider,
				Operation: operation,
				Status:    resp.StatusCode,
				Err:       fmt.Errorf("%s API temporarily unavailable or blocked", provider),
			}
		}
		return false, &ProviderError{Code: ErrorBadResponse, Provider: provider, Operation: operation, Status: resp.StatusCode}
	}
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		code := ErrorBadResponse
		if resp.StatusCode >= http.StatusInternalServerError {
			code = ErrorUnavailable
		}
		return false, &ProviderError{Code: code, Provider: provider, Operation: operation, Status: resp.StatusCode}
	}

	return decodeBoundedJSONResponseAttempt(ctx, resp.Body, client, provider, operation, target)
}

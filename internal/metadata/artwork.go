package metadata

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"time"
)

const (
	tvmazeArtworkHost           = "static.tvmaze.com"
	artworkRequestTimeout       = 8 * time.Second
	artworkMaxBytes             = 4 << 20
	artworkMaxWidth             = 4096
	artworkMaxHeight            = 4096
	artworkMaxPixels            = int64(16_000_000)
	artworkMaxRedirects         = 3
	artworkCacheMaxEntries      = 128
	artworkCacheMaxTotalBytes   = 32 << 20
	artworkCacheTTL             = 15 * time.Minute
	artworkMaxConcurrentFetches = 4
)

var (
	artworkCGNATPrefix    = netip.MustParsePrefix("100.64.0.0/10")
	artworkRestrictedIPv4 = []netip.Prefix{
		netip.MustParsePrefix("192.0.2.0/24"),
		netip.MustParsePrefix("198.18.0.0/15"),
		netip.MustParsePrefix("198.51.100.0/24"),
		netip.MustParsePrefix("203.0.113.0/24"),
		netip.MustParsePrefix("240.0.0.0/4"),
		netip.MustParsePrefix("2001:db8::/32"),
	}
)

type artworkCacheEntry struct {
	key       string
	dataURL   string
	sizeBytes int
	expiresAt time.Time
}

type artworkSessionCache struct {
	mu            sync.Mutex
	ttl           time.Duration
	maxEntries    int
	maxTotalBytes int
	totalBytes    int
	now           func() time.Time
	entries       map[string]artworkCacheEntry
	order         []string
}

func newArtworkSessionCache(maxEntries, maxTotalBytes int, ttl time.Duration) *artworkSessionCache {
	if ttl <= 0 {
		ttl = artworkCacheTTL
	}
	return &artworkSessionCache{
		ttl:           ttl,
		maxEntries:    maxEntries,
		maxTotalBytes: maxTotalBytes,
		now:           time.Now,
		entries:       make(map[string]artworkCacheEntry),
	}
}

func (c *artworkSessionCache) Get(key string) (string, bool) {
	if c == nil || key == "" {
		return "", false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.entries[key]
	if !ok {
		return "", false
	}
	if !c.now().Before(entry.expiresAt) {
		c.deleteLocked(key)
		return "", false
	}
	c.touchOrderLocked(key)
	return entry.dataURL, true
}

func (c *artworkSessionCache) Set(key, dataURL string) bool {
	if c == nil || key == "" || dataURL == "" {
		return false
	}
	sizeBytes := len(dataURL)
	if c.maxTotalBytes > 0 && sizeBytes > c.maxTotalBytes {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if existing, exists := c.entries[key]; exists {
		c.totalBytes -= existing.sizeBytes
	}
	ttl := c.ttl
	if ttl <= 0 {
		ttl = artworkCacheTTL
	}
	c.entries[key] = artworkCacheEntry{
		key:       key,
		dataURL:   dataURL,
		sizeBytes: sizeBytes,
		expiresAt: c.now().Add(ttl),
	}
	c.totalBytes += sizeBytes
	c.touchOrderLocked(key)

	for (c.maxEntries > 0 && len(c.order) > c.maxEntries) ||
		(c.maxTotalBytes > 0 && c.totalBytes > c.maxTotalBytes) {
		if len(c.order) == 0 {
			break
		}
		oldest := c.order[0]
		c.deleteLocked(oldest)
	}
	return true
}

func (c *artworkSessionCache) deleteLocked(key string) {
	if entry, ok := c.entries[key]; ok {
		c.totalBytes -= entry.sizeBytes
		if c.totalBytes < 0 {
			c.totalBytes = 0
		}
		delete(c.entries, key)
	}
	c.removeOrderLocked(key)
}

func (c *artworkSessionCache) touchOrderLocked(key string) {
	c.removeOrderLocked(key)
	c.order = append(c.order, key)
}

func (c *artworkSessionCache) removeOrderLocked(key string) {
	for i, existing := range c.order {
		if existing == key {
			c.order = append(c.order[:i], c.order[i+1:]...)
			return
		}
	}
}

func validateTVmazeArtworkURL(raw string) (*url.URL, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("artwork URL is required"),
		}
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("invalid artwork URL"),
		}
	}
	if !strings.EqualFold(parsed.Scheme, "https") {
		return nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("artwork fallback requires HTTPS"),
		}
	}
	if parsed.User != nil {
		return nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("artwork URL cannot include credentials"),
		}
	}
	if !strings.EqualFold(parsed.Hostname(), tvmazeArtworkHost) {
		return nil, &ProviderError{
			Code:      ErrorUnsupported,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("artwork host is not allowed"),
		}
	}
	if parsed.Port() != "" {
		return nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("artwork URL cannot specify a custom port"),
		}
	}
	parsed.Scheme = "https"
	parsed.Host = tvmazeArtworkHost
	parsed.Fragment = ""
	return parsed, nil
}

func isForbiddenArtworkIP(addr netip.Addr) bool {
	if !addr.IsValid() {
		return true
	}
	addr = addr.Unmap()
	if addr.IsLoopback() ||
		addr.IsPrivate() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() ||
		addr.IsMulticast() ||
		addr.IsInterfaceLocalMulticast() ||
		addr.IsUnspecified() ||
		!addr.IsGlobalUnicast() {
		return true
	}
	if artworkCGNATPrefix.Contains(addr) {
		return true
	}
	for _, prefix := range artworkRestrictedIPv4 {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

func validateArtworkDialIPs(addrs []net.IPAddr) ([]net.IP, error) {
	if len(addrs) == 0 {
		return nil, errors.New("artwork host resolved no IP addresses")
	}
	valid := make([]net.IP, 0, len(addrs))
	for _, item := range addrs {
		addr, ok := netip.AddrFromSlice(item.IP)
		if !ok || isForbiddenArtworkIP(addr) {
			return nil, errors.New("artwork host resolved to a restricted IP address")
		}
		valid = append(valid, item.IP)
	}
	if len(valid) == 0 {
		return nil, errors.New("no valid public IP address found for artwork host")
	}
	return valid, nil
}

func validateArtworkRedirect(req *http.Request, via []*http.Request) error {
	if len(via) > artworkMaxRedirects {
		return errors.New("too many artwork redirects")
	}
	if req == nil || req.URL == nil {
		return errors.New("missing redirect URL")
	}
	if _, err := validateTVmazeArtworkURL(req.URL.String()); err != nil {
		return err
	}
	return nil
}

type artworkIPResolver func(ctx context.Context, host string) ([]net.IPAddr, error)
type artworkIPDialer func(ctx context.Context, network, address string) (net.Conn, error)

func newArtworkDialContextWithDialer(resolve artworkIPResolver, dialFn artworkIPDialer) func(ctx context.Context, network, address string) (net.Conn, error) {
	if resolve == nil {
		resolve = func(ctx context.Context, host string) ([]net.IPAddr, error) {
			return net.DefaultResolver.LookupIPAddr(ctx, host)
		}
	}
	if dialFn == nil {
		dialer := &net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}
		dialFn = dialer.DialContext
	}
	return func(ctx context.Context, network, address string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(address)
		if err != nil {
			return nil, errors.New("invalid artwork dial address")
		}
		if !strings.EqualFold(host, tvmazeArtworkHost) || port != "443" {
			return nil, errors.New("artwork dial target is outside allowlist")
		}
		if ipAddr, err := netip.ParseAddr(host); err == nil {
			if isForbiddenArtworkIP(ipAddr) {
				return nil, errors.New("direct IP artwork target rejected")
			}
			return nil, errors.New("artwork host must match approved hostname")
		}
		addrs, err := resolve(ctx, host)
		if err != nil {
			return nil, err
		}
		safeIPs, err := validateArtworkDialIPs(addrs)
		if err != nil {
			return nil, err
		}
		var lastErr error
		for _, ip := range safeIPs {
			if ctxErr := ctx.Err(); ctxErr != nil {
				return nil, ctxErr
			}
			conn, dialErr := dialFn(ctx, network, net.JoinHostPort(ip.String(), port))
			if dialErr == nil {
				return conn, nil
			}
			lastErr = dialErr
		}
		if lastErr != nil {
			return nil, lastErr
		}
		return nil, errors.New("artwork dial failed")
	}
}

func newArtworkDialContext(resolve artworkIPResolver, dialer *net.Dialer) func(ctx context.Context, network, address string) (net.Conn, error) {
	var dialFn artworkIPDialer
	if dialer != nil {
		dialFn = dialer.DialContext
	}
	return newArtworkDialContextWithDialer(resolve, dialFn)
}

func newDedicatedArtworkTransport() *http.Transport {
	return &http.Transport{
		Proxy:               nil, // Explicitly disable proxies so DialContext governs every connection.
		DialContext:         newArtworkDialContext(nil, nil),
		ForceAttemptHTTP2:   true,
		MaxIdleConns:        16,
		IdleConnTimeout:     30 * time.Second,
		TLSHandshakeTimeout: 5 * time.Second,
		TLSClientConfig: &tls.Config{
			ServerName: tvmazeArtworkHost,
			MinVersion: tls.VersionTLS12,
		},
	}
}

func newDedicatedArtworkHTTPClient(rt http.RoundTripper) *http.Client {
	if rt == nil {
		rt = newDedicatedArtworkTransport()
	}
	return &http.Client{
		Timeout:       artworkRequestTimeout,
		Transport:     rt,
		CheckRedirect: validateArtworkRedirect,
	}
}

func decodeAndValidateArtworkDataURL(body io.Reader) (string, error) {
	limited, err := io.ReadAll(io.LimitReader(body, artworkMaxBytes+1))
	if err != nil {
		return "", &ProviderError{
			Code:      ErrorUnavailable,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       err,
		}
	}
	if len(limited) == 0 {
		return "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("empty artwork response"),
		}
	}
	if len(limited) > artworkMaxBytes {
		return "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("artwork response exceeds 4 MiB limit"),
		}
	}
	mimeType := http.DetectContentType(limited)
	switch mimeType {
	case "image/jpeg", "image/png", "image/gif":
	default:
		return "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       fmt.Errorf("unsupported artwork MIME type: %s", mimeType),
		}
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(limited))
	if err != nil || mimeType != "image/"+format {
		return "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("invalid or mismatched artwork image header"),
		}
	}
	if cfg.Width < 1 || cfg.Height < 1 ||
		cfg.Width > artworkMaxWidth || cfg.Height > artworkMaxHeight ||
		int64(cfg.Width)*int64(cfg.Height) > artworkMaxPixels {
		return "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("artwork dimensions exceed allowed bounds"),
		}
	}
	if _, _, err := image.Decode(bytes.NewReader(limited)); err != nil {
		return "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       errors.New("corrupt artwork image data"),
		}
	}
	return "data:" + mimeType + ";base64," + base64.StdEncoding.EncodeToString(limited), nil
}

func fetchValidatedArtworkDataURL(ctx context.Context, httpClient *http.Client, targetURL string) (string, error) {
	reqCtx, cancel := context.WithTimeout(ctx, artworkRequestTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, targetURL, nil)
	if err != nil {
		return "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       err,
		}
	}
	req.Header.Set("Accept", "image/jpeg,image/png,image/gif")
	req.Header.Set("User-Agent", NewClient(nil).userAgent)

	resp, err := httpClient.Do(req)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return "", ctxErr
		}
		return "", &ProviderError{
			Code:      ErrorUnavailable,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Err:       err,
		}
	}
	defer resp.Body.Close()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		code := ErrorBadResponse
		if resp.StatusCode == http.StatusNotFound {
			code = ErrorNoResults
		} else if resp.StatusCode == http.StatusTooManyRequests {
			code = ErrorRateLimited
		} else if resp.StatusCode >= http.StatusInternalServerError {
			code = ErrorUnavailable
		}
		return "", &ProviderError{
			Code:      code,
			Provider:  "TVmaze",
			Operation: "artwork fallback",
			Status:    resp.StatusCode,
		}
	}

	return decodeAndValidateArtworkDataURL(resp.Body)
}

func (s *Service) LoadArtworkDataURL(ctx context.Context, rawURL string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	parsed, err := validateTVmazeArtworkURL(rawURL)
	if err != nil {
		return "", err
	}
	targetURL := parsed.String()

	cache, sem, flights, httpClient := s.ensureArtworkState()
	if cached, ok := cache.Get(targetURL); ok {
		return cached, nil
	}

	raw, err := flights.DoFor(ctx, targetURL, "TVmaze", "artwork fallback", func(flightCtx context.Context) (any, error) {
		select {
		case sem <- struct{}{}:
			defer func() { <-sem }()
		case <-flightCtx.Done():
			return "", flightCtx.Err()
		}
		dataURL, err := fetchValidatedArtworkDataURL(flightCtx, httpClient, targetURL)
		if err != nil {
			return "", err
		}
		cache.Set(targetURL, dataURL)
		return dataURL, nil
	})
	if err != nil {
		return "", err
	}
	return raw.(string), nil
}

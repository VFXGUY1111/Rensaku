package metadata

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type artworkRoundTripFunc func(*http.Request) (*http.Response, error)

func (fn artworkRoundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return fn(req)
}

func encodeSampleJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{R: 12, G: 34, B: 56, A: 255})
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func encodeSamplePNG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{R: 99, G: 11, B: 22, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func encodeSampleGIF(t *testing.T, w, h int) []byte {
	t.Helper()
	pal := image.NewPaletted(image.Rect(0, 0, w, h), color.Palette{color.Black, color.White})
	var buf bytes.Buffer
	if err := gif.Encode(&buf, pal, nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestValidateTVmazeArtworkURLAndRedirects(t *testing.T) {
	valid, err := validateTVmazeArtworkURL("https://static.tvmaze.com/uploads/images/medium_portrait/499/1249019.jpg")
	if err != nil || valid.String() != "https://static.tvmaze.com/uploads/images/medium_portrait/499/1249019.jpg" {
		t.Fatalf("valid URL rejected: %v, %v", valid, err)
	}

	rejected := []string{
		"",
		"http://static.tvmaze.com/uploads/images/medium_portrait/1/1.jpg",
		"https://example.com/poster.jpg",
		"https://evil-static.tvmaze.com/poster.jpg",
		"https://static.tvmaze.com:8443/poster.jpg",
		"https://user:pass@static.tvmaze.com/poster.jpg",
		"file:///C:/Windows/win.ini",
		"javascript:alert(1)",
	}
	for _, raw := range rejected {
		if u, err := validateTVmazeArtworkURL(raw); err == nil {
			t.Fatalf("expected rejection for %q, got %v", raw, u)
		}
	}

	offHostReq, _ := http.NewRequest(http.MethodGet, "https://attacker.example/leak.jpg", nil)
	if err := validateArtworkRedirect(offHostReq, []*http.Request{offHostReq}); err == nil {
		t.Fatal("expected redirect off static.tvmaze.com to be rejected")
	}

	downgradeReq, _ := http.NewRequest(http.MethodGet, "http://static.tvmaze.com/a.jpg", nil)
	if err := validateArtworkRedirect(downgradeReq, []*http.Request{downgradeReq}); err == nil {
		t.Fatal("expected HTTP downgrade redirect to be rejected")
	}

	okReq, _ := http.NewRequest(http.MethodGet, "https://static.tvmaze.com/a.jpg", nil)
	if err := validateArtworkRedirect(okReq, []*http.Request{okReq, okReq, okReq}); err != nil {
		t.Fatalf("expected up to 3 redirects to be permitted, got %v", err)
	}
	if err := validateArtworkRedirect(okReq, []*http.Request{okReq, okReq, okReq, okReq}); err == nil {
		t.Fatal("expected 4th redirect (> 3 hops) to be rejected")
	}

	tr := newDedicatedArtworkTransport()
	if tr.Proxy != nil {
		t.Fatal("expected dedicated artwork transport Proxy to be nil")
	}
}

func TestArtworkDialContextRejectsRestrictedIPsAndSupportsDualStackFallback(t *testing.T) {
	forbidden := []string{
		"127.0.0.1",
		"::1",
		"10.0.0.5",
		"172.16.0.1",
		"192.168.1.1",
		"169.254.169.254",
		"100.64.0.1",
		"198.18.0.1",
		"240.0.0.1",
		"fc00::1",
		"fe80::1",
		"0.0.0.0",
	}
	for _, ipStr := range forbidden {
		dial := newArtworkDialContext(func(context.Context, string) ([]net.IPAddr, error) {
			return []net.IPAddr{{IP: net.ParseIP(ipStr)}}, nil
		}, nil)
		if _, err := dial(context.Background(), "tcp", "static.tvmaze.com:443"); err == nil {
			t.Fatalf("expected private/restricted IP %s to be blocked", ipStr)
		}
	}

	mixedDial := newArtworkDialContext(func(context.Context, string) ([]net.IPAddr, error) {
		return []net.IPAddr{
			{IP: net.ParseIP("104.21.1.1")},
			{IP: net.ParseIP("127.0.0.1")},
		}, nil
	}, nil)
	if _, err := mixedDial(context.Background(), "tcp", "static.tvmaze.com:443"); err == nil {
		t.Fatal("expected mixed public + loopback DNS result to be rejected")
	}

	// Dual-stack fallback: first public IPv6 fails to connect -> falls back to second public IPv4.
	var attempted []string
	c1, c2 := net.Pipe()
	defer c1.Close()
	defer c2.Close()
	dualDial := newArtworkDialContextWithDialer(
		func(context.Context, string) ([]net.IPAddr, error) {
			return []net.IPAddr{
				{IP: net.ParseIP("2606:4700:3030::6815:1001")},
				{IP: net.ParseIP("104.21.16.1")},
			}, nil
		},
		func(_ context.Context, _ string, addr string) (net.Conn, error) {
			attempted = append(attempted, addr)
			if strings.HasPrefix(addr, "[2606:") {
				return nil, errors.New("ipv6 unreachable")
			}
			return c1, nil
		},
	)
	conn, err := dualDial(context.Background(), "tcp", "static.tvmaze.com:443")
	if err != nil || conn != c1 || len(attempted) != 2 {
		t.Fatalf("dual-stack fallback failed: conn=%v err=%v attempted=%v", conn, err, attempted)
	}

	nonAllowedDial := newArtworkDialContext(func(context.Context, string) ([]net.IPAddr, error) {
		t.Fatal("DNS lookup must not run for unapproved host/port")
		return nil, nil
	}, nil)
	if _, err := nonAllowedDial(context.Background(), "tcp", "example.com:443"); err == nil {
		t.Fatal("expected non-TVmaze dial host rejection")
	}
	if _, err := nonAllowedDial(context.Background(), "tcp", "static.tvmaze.com:80"); err == nil {
		t.Fatal("expected non-443 port dial rejection")
	}
}

func TestArtworkValidationRejectsOversizedBadMIMECorruptAndExtremeDimensions(t *testing.T) {
	tooBig := make([]byte, artworkMaxBytes+10)
	if _, err := decodeAndValidateArtworkDataURL(bytes.NewReader(tooBig)); err == nil {
		t.Fatal("expected >4 MiB payload rejection")
	}

	if _, err := decodeAndValidateArtworkDataURL(strings.NewReader("<html><body>not an image</body></html>")); err == nil {
		t.Fatal("expected HTML response rejection")
	}

	corrupt := append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, []byte("not-valid-jpeg-payload")...)
	if _, err := decodeAndValidateArtworkDataURL(bytes.NewReader(corrupt)); err == nil {
		t.Fatal("expected corrupt JPEG rejection")
	}

	tiny := encodeSamplePNG(t, 2, 2)
	crafted := append([]byte(nil), tiny...)
	binary.BigEndian.PutUint32(crafted[16:20], 5000)
	binary.BigEndian.PutUint32(crafted[20:24], 5000)
	binary.BigEndian.PutUint32(crafted[29:33], crc32.ChecksumIEEE(crafted[12:29]))
	if _, err := decodeAndValidateArtworkDataURL(bytes.NewReader(crafted)); err == nil || !strings.Contains(err.Error(), "dimensions") {
		t.Fatalf("expected extreme dimension rejection before pixel decode, got %v", err)
	}

	for _, sample := range [][]byte{
		encodeSampleJPEG(t, 4, 6),
		encodeSamplePNG(t, 4, 6),
		encodeSampleGIF(t, 4, 6),
	} {
		dataURL, err := decodeAndValidateArtworkDataURL(bytes.NewReader(sample))
		if err != nil || !strings.HasPrefix(dataURL, "data:image/") {
			t.Fatalf("valid sample failed: %q, %v", dataURL, err)
		}
	}
}

func TestArtworkSessionCacheDualBoundedLRUCountAndBytes(t *testing.T) {
	c1 := newArtworkSessionCache(3, 10<<20, time.Minute)
	c1.Set("a", "data:image/jpeg;base64,AAAA")
	c1.Set("b", "data:image/jpeg;base64,BBBB")
	c1.Set("c", "data:image/jpeg;base64,CCCC")
	_, _ = c1.Get("a")
	c1.Set("d", "data:image/jpeg;base64,DDDD")
	if _, ok := c1.Get("b"); ok {
		t.Fatal("expected LRU entry 'b' to be evicted by entry limit")
	}
	if _, ok := c1.Get("a"); !ok {
		t.Fatal("expected recently read 'a' to stay cached")
	}

	c2 := newArtworkSessionCache(128, 60, time.Minute)
	v1 := "data:image/png;base64," + strings.Repeat("A", 10)
	v2 := "data:image/png;base64," + strings.Repeat("B", 10)
	c2.Set("k1", v1)
	c2.Set("k2", v2)
	if _, ok := c2.Get("k1"); ok {
		t.Fatal("expected k1 to be evicted when total stored bytes exceeded 60")
	}
	if _, ok := c2.Get("k2"); !ok || c2.totalBytes != len(v2) {
		t.Fatalf("expected k2 cached with totalBytes=%d, got %d", len(v2), c2.totalBytes)
	}
}

func TestLoadArtworkDataURLRealValidationDedupMaxConcurrencyAndCancellation(t *testing.T) {
	jpegBytes := encodeSampleJPEG(t, 4, 4)
	var active atomic.Int32
	var maxObserved atomic.Int32
	var totalHits atomic.Int32
	gateSlow := make(chan struct{})
	var closeSlowOnce sync.Once
	closeSlow := func() { closeSlowOnce.Do(func() { close(gateSlow) }) }
	defer closeSlow()

	rt := artworkRoundTripFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path == "/redirect-off-host.jpg" {
			return &http.Response{
				StatusCode: http.StatusFound,
				Header:     http.Header{"Location": {"https://evil.example/payload.jpg"}},
				Body:       io.NopCloser(strings.NewReader("")),
				Request:    r,
			}, nil
		}
		totalHits.Add(1)
		cur := active.Add(1)
		for {
			prev := maxObserved.Load()
			if cur <= prev || maxObserved.CompareAndSwap(prev, cur) {
				break
			}
		}
		defer active.Add(-1)

		if r.URL.Path == "/slow.jpg" {
			select {
			case <-gateSlow:
			case <-r.Context().Done():
				return nil, r.Context().Err()
			}
		} else {
			time.Sleep(25 * time.Millisecond)
		}
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"image/jpeg"}},
			Body:       io.NopCloser(bytes.NewReader(jpegBytes)),
			Request:    r,
		}, nil
	})

	svc := NewService(nil)
	svc.artworkTransport = rt

	// ensureArtworkState must reuse the exact same *http.Client instance across calls.
	_, _, _, clientA := svc.ensureArtworkState()
	_, _, _, clientB := svc.ensureArtworkState()
	if clientA != clientB {
		t.Fatal("expected ensureArtworkState to reuse cached *http.Client across calls")
	}

	if _, err := svc.LoadArtworkDataURL(context.Background(), "https://example.com/poster.jpg"); err == nil {
		t.Fatal("expected unapproved host rejection through Service.LoadArtworkDataURL")
	}
	if _, err := svc.LoadArtworkDataURL(context.Background(), "https://static.tvmaze.com/redirect-off-host.jpg"); err == nil {
		t.Fatal("expected off-host redirect rejection through Service.LoadArtworkDataURL")
	}

	sameURL := "https://static.tvmaze.com/uploads/images/medium_portrait/1/same.jpg"
	var wg sync.WaitGroup
	results := make([]string, 6)
	errs := make([]error, 6)
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			results[idx], errs[idx] = svc.LoadArtworkDataURL(context.Background(), sameURL)
		}(i)
	}
	wg.Wait()
	for i := 0; i < 6; i++ {
		if errs[i] != nil {
			t.Fatalf("concurrent request %d failed: %v", i, errs[i])
		}
		decoded, decErr := base64.StdEncoding.DecodeString(strings.TrimPrefix(results[i], "data:image/jpeg;base64,"))
		if decErr != nil || !bytes.Equal(decoded, jpegBytes) {
			t.Fatalf("unexpected decoded bytes on idx %d: %v", i, decErr)
		}
	}
	if totalHits.Load() != 1 {
		t.Fatalf("expected singleflight deduplication to make 1 download, got %d", totalHits.Load())
	}
	if _, err := svc.LoadArtworkDataURL(context.Background(), sameURL); err != nil || totalHits.Load() != 1 {
		t.Fatalf("expected cache hit; hits=%d err=%v", totalHits.Load(), err)
	}

	maxObserved.Store(0)
	var wgBurst sync.WaitGroup
	for i := 0; i < 10; i++ {
		wgBurst.Add(1)
		go func(idx int) {
			defer wgBurst.Done()
			u := "https://static.tvmaze.com/uploads/images/medium_portrait/1/burst-" + strconv.Itoa(idx) + ".jpg"
			if _, err := svc.LoadArtworkDataURL(context.Background(), u); err != nil {
				t.Errorf("burst %d failed: %v", idx, err)
			}
		}(i)
	}
	wgBurst.Wait()
	if maxObserved.Load() > artworkMaxConcurrentFetches {
		t.Fatalf("max concurrent downloads = %d, exceeded limit %d", maxObserved.Load(), artworkMaxConcurrentFetches)
	}

	cancelCtx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	slowURL := "https://static.tvmaze.com/slow.jpg"
	_, cancelErr := svc.LoadArtworkDataURL(cancelCtx, slowURL)
	if !errors.Is(cancelErr, context.DeadlineExceeded) && !errors.Is(cancelErr, context.Canceled) {
		t.Fatalf("expected context cancellation error, got %v", cancelErr)
	}
	cache, _, _, _ := svc.ensureArtworkState()
	if _, ok := cache.Get(slowURL); ok {
		t.Fatal("canceled request must not be cached")
	}
	closeSlow()
}

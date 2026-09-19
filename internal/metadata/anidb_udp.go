package metadata

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	aniDBUDPAddress       = "api.anidb.net:9000"
	aniDBUDPClientID      = "aniloomudp"
	aniDBUDPClientVersion = 1
	aniDBUDPLocalPort     = 19000
	aniDBUDPDelay         = 4100 * time.Millisecond
	aniDBUDPTimeout       = 12 * time.Second
)

var aniDBUDPBlockState struct {
	sync.RWMutex
	blocked bool
}

func markAniDBUDPBlocked() {
	aniDBUDPBlockState.Lock()
	aniDBUDPBlockState.blocked = true
	aniDBUDPBlockState.Unlock()
}

func aniDBUDPRequestsBlocked() bool {
	aniDBUDPBlockState.RLock()
	defer aniDBUDPBlockState.RUnlock()
	return aniDBUDPBlockState.blocked
}

func aniDBUDPBlockedError(operation string) error {
	return &ProviderError{
		Code:      ErrorUnavailable,
		Provider:  "AniDB",
		Operation: operation,
		Err:       fmt.Errorf("AniDB rejected or temporarily blocked this UDP client; episode-title requests are stopped for this AniLoom session. Wait before trying again and verify that the client identifier is registered and accepted for UDP use"),
	}
}

func handleAniDBUDPResponseCode(code int, operation string) error {
	if code != 504 {
		return nil
	}
	markAniDBUDPBlocked()
	return aniDBUDPBlockedError(operation)
}

type aniDBUDPClient struct {
	address string
	dial    func(context.Context, string) (net.Conn, error)
	delay   time.Duration
	timeout time.Duration
	now     func() time.Time
	sleep   func(context.Context, time.Duration) error

	mu          sync.Mutex
	conn        net.Conn
	session     string
	lastRequest time.Time
}

type aniDBEpisodeCache struct {
	AID       int           `json:"aid"`
	UpdatedAt time.Time     `json:"updatedAt"`
	Episodes  []EpisodeInfo `json:"episodes"`
}

func newAniDBUDPClient() *aniDBUDPClient {
	return &aniDBUDPClient{
		address: aniDBUDPAddress,
		dial: func(ctx context.Context, address string) (net.Conn, error) {
			return newAniDBUDPDialer().DialContext(ctx, "udp", address)
		},
		delay:   aniDBUDPDelay,
		timeout: aniDBUDPTimeout,
		now:     time.Now,
		sleep: func(ctx context.Context, delay time.Duration) error {
			timer := time.NewTimer(delay)
			defer timer.Stop()
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-timer.C:
				return nil
			}
		},
	}
}

func newAniDBUDPDialer() *net.Dialer {
	return &net.Dialer{LocalAddr: &net.UDPAddr{IP: net.IPv4zero, Port: aniDBUDPLocalPort}}
}

func aniDBUDPTimeoutError(operation string, err error) error {
	return &ProviderError{Code: ErrorUnavailable, Provider: "AniDB", Operation: operation, Err: fmt.Errorf("AniDB did not reply before the UDP timeout; UDP traffic may be filtered by Windows Firewall, the router or NAT, the network, or AniDB may be temporarily unavailable or dropping requests: %w", err)}
}

func (c *aniDBUDPClient) close() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.conn != nil {
		if c.session != "" {
			timeoutContext, cancel := context.WithTimeout(context.Background(), c.delay+c.timeout)
			_, _ = c.command(timeoutContext, "LOGOUT s="+url.QueryEscape(c.session))
			cancel()
		}
		_ = c.conn.Close()
	}
	c.conn = nil
	c.session = ""
}

func (c *aniDBUDPClient) loadEpisodes(ctx context.Context, aid, count int, credentials Credentials, cacheDir string) ([]EpisodeInfo, error) {
	if aid <= 0 || count <= 0 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: "AniDB", Operation: "load episodes"}
	}
	if cached, ok := readAniDBEpisodeCache(cacheDir, aid); ok {
		return cached, nil
	}
	if aniDBUDPRequestsBlocked() {
		return nil, aniDBUDPBlockedError("load episodes")
	}
	if strings.TrimSpace(credentials.Username) == "" || credentials.Password == "" {
		return nil, &ProviderError{Code: ErrorMissingCredentials, Provider: "AniDB", Operation: "UDP authentication", Err: fmt.Errorf("username and session password are required")}
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.ensureConnection(ctx); err != nil {
		return nil, err
	}
	if c.session == "" {
		if err := c.authenticate(ctx, credentials); err != nil {
			return nil, err
		}
	}

	episodes := make([]EpisodeInfo, 0, count)
	for number := 1; number <= count; number++ {
		response, err := c.command(ctx, fmt.Sprintf("EPISODE aid=%d&epno=%d&s=%s", aid, number, url.QueryEscape(c.session)))
		if err != nil {
			return nil, err
		}
		code, _, lines, err := parseAniDBUDPResponse(response)
		if err != nil {
			return nil, err
		}
		if err := handleAniDBUDPResponseCode(code, "load episodes"); err != nil {
			return nil, err
		}
		if code == 501 || code == 506 {
			c.session = ""
			if err := c.authenticate(ctx, credentials); err != nil {
				return nil, err
			}
			response, err = c.command(ctx, fmt.Sprintf("EPISODE aid=%d&epno=%d&s=%s", aid, number, url.QueryEscape(c.session)))
			if err != nil {
				return nil, err
			}
			code, _, lines, err = parseAniDBUDPResponse(response)
			if err != nil {
				return nil, err
			}
			if err := handleAniDBUDPResponseCode(code, "load episodes"); err != nil {
				return nil, err
			}
		}
		if code == 340 {
			continue
		}
		if code != 240 || len(lines) == 0 {
			return nil, &ProviderError{Code: ErrorBadResponse, Provider: "AniDB", Operation: "load episodes", Err: fmt.Errorf("UDP response code %d", code)}
		}
		fields := strings.Split(lines[0], "|")
		if len(fields) < 11 {
			return nil, &ProviderError{Code: ErrorBadResponse, Provider: "AniDB", Operation: "load episodes", Err: fmt.Errorf("incomplete EPISODE response")}
		}
		episodeType, _ := strconv.Atoi(strings.TrimSpace(fields[10]))
		if episodeType != 1 {
			continue
		}
		parsedNumber, err := strconv.Atoi(strings.TrimLeft(strings.TrimSpace(fields[5]), "0"))
		if err != nil || parsedNumber <= 0 {
			parsedNumber = number
		}
		title := unescapeAniDBUDPField(fields[6])
		if title == "" {
			title = unescapeAniDBUDPField(fields[7])
		}
		if title == "" {
			continue
		}
		episodes = append(episodes, EpisodeInfo{Number: parsedNumber, Title: title})
	}
	sort.Slice(episodes, func(i, j int) bool { return episodes[i].Number < episodes[j].Number })
	if len(episodes) == 0 {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: "AniDB", Operation: "load episodes", Err: fmt.Errorf("AniDB returned no titled regular episodes")}
	}
	if err := writeAniDBEpisodeCache(cacheDir, aid, episodes); err != nil {
		return nil, &ProviderError{Code: ErrorUnavailable, Provider: "AniDB", Operation: "cache episodes", Err: err}
	}
	return episodes, nil
}

func (c *aniDBUDPClient) ensureConnection(ctx context.Context) error {
	if c.conn != nil {
		return nil
	}
	conn, err := c.dial(ctx, c.address)
	if err != nil {
		return &ProviderError{Code: ErrorUnavailable, Provider: "AniDB", Operation: "UDP connection", Err: err}
	}
	c.conn = conn
	return nil
}

func buildAniDBUDPAuthCommand(credentials Credentials) string {
	return "AUTH user=" + url.QueryEscape(strings.TrimSpace(credentials.Username)) +
		"&pass=" + url.QueryEscape(credentials.Password) +
		"&protover=3&client=" + aniDBUDPClientID +
		"&clientver=" + strconv.Itoa(aniDBUDPClientVersion) + "&enc=UTF-8&nat=1"
}

func (c *aniDBUDPClient) authenticate(ctx context.Context, credentials Credentials) error {
	response, err := c.command(ctx, buildAniDBUDPAuthCommand(credentials))
	if err != nil {
		return err
	}
	code, header, _, err := parseAniDBUDPResponse(response)
	if err != nil {
		return err
	}
	if err := handleAniDBUDPResponseCode(code, "UDP authentication"); err != nil {
		return err
	}
	if code == 500 {
		return &ProviderError{Code: ErrorInvalidCredentials, Provider: "AniDB", Operation: "UDP authentication", Err: fmt.Errorf("AniDB username or password was rejected")}
	}
	if code == 503 {
		return &ProviderError{Code: ErrorInvalidCredentials, Provider: "AniDB", Operation: "UDP authentication", Err: fmt.Errorf("AniDB client version is outdated or not accepted")}
	}
	if code != 200 && code != 201 {
		return &ProviderError{Code: ErrorBadResponse, Provider: "AniDB", Operation: "UDP authentication", Err: fmt.Errorf("unexpected AniDB UDP response code %d", code)}
	}
	parts := strings.Fields(header)
	if len(parts) < 2 {
		return &ProviderError{Code: ErrorBadResponse, Provider: "AniDB", Operation: "UDP authentication", Err: fmt.Errorf("missing session key")}
	}
	c.session = parts[1]
	return nil
}

func (c *aniDBUDPClient) command(ctx context.Context, command string) (string, error) {
	if !c.lastRequest.IsZero() {
		remaining := c.delay - c.now().Sub(c.lastRequest)
		if remaining > 0 {
			if err := c.sleep(ctx, remaining); err != nil {
				return "", err
			}
		}
	}
	deadline := c.now().Add(c.timeout)
	if contextDeadline, ok := ctx.Deadline(); ok && contextDeadline.Before(deadline) {
		deadline = contextDeadline
	}
	if err := c.conn.SetDeadline(deadline); err != nil {
		return "", err
	}
	if _, err := c.conn.Write([]byte(command)); err != nil {
		return "", &ProviderError{Code: ErrorUnavailable, Provider: "AniDB", Operation: "UDP request", Err: err}
	}
	c.lastRequest = c.now()
	buffer := make([]byte, 1400)
	n, err := c.conn.Read(buffer)
	if err != nil {
		if errors.Is(ctx.Err(), context.Canceled) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return "", ctx.Err()
		}
		var networkError net.Error
		if errors.As(err, &networkError) && networkError.Timeout() {
			return "", aniDBUDPTimeoutError("UDP response", err)
		}
		return "", &ProviderError{Code: ErrorUnavailable, Provider: "AniDB", Operation: "UDP response", Err: err}
	}
	return string(buffer[:n]), nil
}

func parseAniDBUDPResponse(value string) (int, string, []string, error) {
	scanner := bufio.NewScanner(strings.NewReader(strings.ReplaceAll(value, "\r\n", "\n")))
	if !scanner.Scan() {
		return 0, "", nil, fmt.Errorf("empty AniDB UDP response")
	}
	header := strings.TrimSpace(scanner.Text())
	if len(header) < 3 {
		return 0, header, nil, fmt.Errorf("invalid AniDB UDP response")
	}
	code, err := strconv.Atoi(header[:3])
	if err != nil {
		return 0, header, nil, err
	}
	var lines []string
	for scanner.Scan() {
		if line := strings.TrimSpace(scanner.Text()); line != "" {
			lines = append(lines, line)
		}
	}
	return code, header, lines, scanner.Err()
}

func unescapeAniDBUDPField(value string) string {
	value = strings.ReplaceAll(value, "`", "'")
	value = strings.ReplaceAll(value, "<br />", " ")
	value = strings.ReplaceAll(value, "/", "|")
	return strings.TrimSpace(value)
}

func aniDBEpisodeCachePath(cacheDir string, aid int) string {
	return filepath.Join(cacheDir, "episodes", strconv.Itoa(aid)+".json")
}
func readAniDBEpisodeCache(cacheDir string, aid int) ([]EpisodeInfo, bool) {
	data, err := os.ReadFile(aniDBEpisodeCachePath(cacheDir, aid))
	if err != nil {
		return nil, false
	}
	var cached aniDBEpisodeCache
	if json.Unmarshal(data, &cached) != nil || cached.AID != aid || len(cached.Episodes) == 0 {
		return nil, false
	}
	return cached.Episodes, true
}
func writeAniDBEpisodeCache(cacheDir string, aid int, episodes []EpisodeInfo) error {
	path := aniDBEpisodeCachePath(cacheDir, aid)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(aniDBEpisodeCache{AID: aid, UpdatedAt: time.Now().UTC(), Episodes: episodes}, "", "  ")
	if err != nil {
		return err
	}
	temporary := path + ".tmp"
	if err := os.WriteFile(temporary, data, 0600); err != nil {
		return err
	}
	return os.Rename(temporary, path)
}

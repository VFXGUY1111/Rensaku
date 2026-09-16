package metadata

import (
	"context"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type udpScriptConn struct {
	mu        sync.Mutex
	requests  []string
	responses []string
	deadline  time.Time
}

func (c *udpScriptConn) Read(buffer []byte) (int, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	response := c.responses[0]
	c.responses = c.responses[1:]
	return copy(buffer, response), nil
}
func (c *udpScriptConn) Write(buffer []byte) (int, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.requests = append(c.requests, string(buffer))
	return len(buffer), nil
}
func (c *udpScriptConn) Close() error                      { return nil }
func (c *udpScriptConn) LocalAddr() net.Addr               { return &net.UDPAddr{} }
func (c *udpScriptConn) RemoteAddr() net.Addr              { return &net.UDPAddr{} }
func (c *udpScriptConn) SetDeadline(value time.Time) error { c.deadline = value; return nil }
func (c *udpScriptConn) SetReadDeadline(time.Time) error   { return nil }
func (c *udpScriptConn) SetWriteDeadline(time.Time) error  { return nil }

func TestAniDBUDPLoadsCachesAndProtectsPassword(t *testing.T) {
	conn := &udpScriptConn{responses: []string{
		"200 SESSION123 LOGIN ACCEPTED\n",
		"240 EPISODE\n1|99|24|800|1|01|First Title|Dai Ichi|native|0|1\n",
		"240 EPISODE\n2|99|24|800|1|02||Second Romaji|native|0|1\n",
	}}
	client := newAniDBUDPClient()
	client.dial = func(context.Context, string) (net.Conn, error) { return conn, nil }
	client.delay = 0
	cacheDir := t.TempDir()
	credentials := Credentials{ClientID: "aniloom", ClientVer: 1, Username: "user", Password: "secret-password"}
	episodes, err := client.loadEpisodes(context.Background(), 99, 2, credentials, cacheDir)
	if err != nil || len(episodes) != 2 || episodes[0].Title != "First Title" || episodes[1].Title != "Second Romaji" {
		t.Fatalf("episodes = %+v, %v", episodes, err)
	}
	cacheData, err := os.ReadFile(filepath.Join(cacheDir, "episodes", "99.json"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(cacheData), "secret-password") || strings.Contains(string(cacheData), "SESSION123") {
		t.Fatal("cache contains authentication data")
	}
	requests := len(conn.requests)
	cached, err := client.loadEpisodes(context.Background(), 99, 2, Credentials{}, cacheDir)
	if err != nil || len(cached) != 2 || len(conn.requests) != requests {
		t.Fatalf("cached = %+v, %v, requests=%d", cached, err, len(conn.requests))
	}
}

func TestAniDBUDPSkipsSpecialEpisodes(t *testing.T) {
	conn := &udpScriptConn{responses: []string{
		"200 SESSION LOGIN ACCEPTED\n",
		"240 EPISODE\n1|99|24|800|1|01|Regular|Regular|native|0|1\n",
		"240 EPISODE\n2|99|24|800|1|S1|Special|Special|native|0|2\n",
	}}
	client := newAniDBUDPClient()
	client.dial = func(context.Context, string) (net.Conn, error) { return conn, nil }
	client.delay = 0
	episodes, err := client.loadEpisodes(context.Background(), 99, 2, Credentials{ClientID: "aniloom", ClientVer: 1, Username: "u", Password: "p"}, t.TempDir())
	if err != nil || len(episodes) != 1 || episodes[0].Number != 1 {
		t.Fatalf("episodes = %+v, %v", episodes, err)
	}
}

func TestParseAniDBUDPResponse(t *testing.T) {
	code, header, lines, err := parseAniDBUDPResponse("240 EPISODE\n1|2|3\n")
	if err != nil || code != 240 || header != "240 EPISODE" || len(lines) != 1 {
		t.Fatalf("parse = %d %q %+v %v", code, header, lines, err)
	}
}

func TestAniDBUDPClientBanStopsFurtherRequests(t *testing.T) {
	aniDBUDPBlockState.Lock()
	aniDBUDPBlockState.blocked = false
	aniDBUDPBlockState.Unlock()
	t.Cleanup(func() {
		aniDBUDPBlockState.Lock()
		aniDBUDPBlockState.blocked = false
		aniDBUDPBlockState.Unlock()
	})

	conn := &udpScriptConn{responses: []string{"504 CLIENT BANNED\n"}}
	client := newAniDBUDPClient()
	client.dial = func(context.Context, string) (net.Conn, error) { return conn, nil }
	client.delay = 0
	credentials := Credentials{ClientID: "aniloom", ClientVer: 1, Username: "user", Password: "password"}

	_, err := client.loadEpisodes(context.Background(), 99, 1, credentials, t.TempDir())
	if err == nil || !strings.Contains(strings.ToLower(err.Error()), "temporarily blocked") {
		t.Fatalf("blocked error = %v", err)
	}
	requests := len(conn.requests)

	second := newAniDBUDPClient()
	second.dial = func(context.Context, string) (net.Conn, error) {
		t.Fatal("blocked session must not create another UDP connection")
		return nil, nil
	}
	_, err = second.loadEpisodes(context.Background(), 100, 1, credentials, t.TempDir())
	if err == nil || !strings.Contains(strings.ToLower(err.Error()), "stopped for this aniloom session") {
		t.Fatalf("follow-up blocked error = %v", err)
	}
	if len(conn.requests) != requests {
		t.Fatalf("requests after block = %d, want %d", len(conn.requests), requests)
	}
}
func TestAniDBUDPLogoutUsesCommandPacing(t *testing.T) {
	conn := &udpScriptConn{responses: []string{"203 LOGGED OUT\n"}}
	client := newAniDBUDPClient()
	client.conn = conn
	client.session = "SESSION123"
	client.delay = 4100 * time.Millisecond
	client.timeout = time.Second

	current := time.Unix(100, 0)
	client.now = func() time.Time { return current }
	client.lastRequest = current

	var waited time.Duration
	client.sleep = func(_ context.Context, delay time.Duration) error {
		waited = delay
		current = current.Add(delay)
		return nil
	}

	client.close()

	if waited != 4100*time.Millisecond {
		t.Fatalf("logout wait = %v, want %v", waited, 4100*time.Millisecond)
	}
	if len(conn.requests) != 1 || conn.requests[0] != "LOGOUT s=SESSION123" {
		t.Fatalf("logout requests = %#v", conn.requests)
	}
}

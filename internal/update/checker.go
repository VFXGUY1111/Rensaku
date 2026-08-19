package update

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	LatestReleaseAPI = "https://api.github.com/repos/VFXGUY1111/AniLoom/releases/latest"
	ReleasesURL      = "https://github.com/VFXGUY1111/AniLoom/releases/latest"
	maxResponseBytes = 1 << 20
)

type Result struct {
	CurrentVersion  string `json:"currentVersion"`
	LatestVersion   string `json:"latestVersion"`
	UpdateAvailable bool   `json:"updateAvailable"`
	ReleaseURL      string `json:"releaseUrl"`
	ReleaseNotes    string `json:"releaseNotes"`
	PublishedAt     string `json:"publishedAt"`
}

type githubRelease struct {
	TagName     string `json:"tag_name"`
	HTMLURL     string `json:"html_url"`
	Body        string `json:"body"`
	PublishedAt string `json:"published_at"`
	Draft       bool   `json:"draft"`
	Prerelease  bool   `json:"prerelease"`
}

type Checker struct {
	client   *http.Client
	endpoint string
}

func New(client *http.Client) *Checker {
	if client == nil {
		client = &http.Client{Timeout: 12 * time.Second}
	}
	return &Checker{client: client, endpoint: LatestReleaseAPI}
}

func (c *Checker) Check(ctx context.Context, current string) (Result, error) {
	current = NormalizeVersion(current)
	if _, err := parseVersion(current); err != nil {
		return Result{}, fmt.Errorf("invalid current version: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.endpoint, nil)
	if err != nil {
		return Result{}, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "AniLoom/"+current)
	resp, err := c.client.Do(req)
	if err != nil {
		return Result{}, fmt.Errorf("check GitHub releases: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return Result{CurrentVersion: current, ReleaseURL: ReleasesURL}, nil
	}
	if resp.StatusCode != http.StatusOK {
		return Result{}, fmt.Errorf("GitHub releases returned HTTP %d", resp.StatusCode)
	}
	var release githubRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxResponseBytes)).Decode(&release); err != nil {
		return Result{}, fmt.Errorf("decode GitHub release: %w", err)
	}
	if release.Draft || release.Prerelease {
		return Result{CurrentVersion: current, ReleaseURL: ReleasesURL}, nil
	}
	latest := NormalizeVersion(release.TagName)
	if _, err := parseVersion(latest); err != nil {
		return Result{}, fmt.Errorf("invalid release version: %w", err)
	}
	releaseURL := strings.TrimSpace(release.HTMLURL)
	if !OfficialReleaseURL(releaseURL) {
		return Result{}, errors.New("release URL is not from the official AniLoom repository")
	}
	return Result{CurrentVersion: current, LatestVersion: latest, UpdateAvailable: IsNewer(latest, current), ReleaseURL: releaseURL, ReleaseNotes: strings.TrimSpace(release.Body), PublishedAt: release.PublishedAt}, nil
}

func NormalizeVersion(value string) string { return strings.TrimPrefix(strings.TrimSpace(value), "v") }

func parseVersion(value string) ([]int, error) {
	value = strings.SplitN(strings.SplitN(NormalizeVersion(value), "+", 2)[0], "-", 2)[0]
	parts := strings.Split(value, ".")
	if len(parts) < 2 || len(parts) > 4 {
		return nil, errors.New("version must contain 2 to 4 numeric parts")
	}
	numbers := make([]int, len(parts))
	for i, part := range parts {
		if part == "" {
			return nil, errors.New("empty version part")
		}
		number, err := strconv.Atoi(part)
		if err != nil || number < 0 {
			return nil, fmt.Errorf("invalid version part %q", part)
		}
		numbers[i] = number
	}
	return numbers, nil
}

func IsNewer(latest, current string) bool {
	a, errA := parseVersion(latest)
	b, errB := parseVersion(current)
	if errA != nil || errB != nil {
		return false
	}
	length := len(a)
	if len(b) > length {
		length = len(b)
	}
	for i := 0; i < length; i++ {
		av, bv := 0, 0
		if i < len(a) {
			av = a[i]
		}
		if i < len(b) {
			bv = b[i]
		}
		if av != bv {
			return av > bv
		}
	}
	return false
}

func OfficialReleaseURL(value string) bool {
	parsed, err := url.Parse(value)
	if err != nil || parsed.Scheme != "https" || !strings.EqualFold(parsed.Host, "github.com") {
		return false
	}
	path := strings.TrimSuffix(parsed.EscapedPath(), "/")
	return strings.HasPrefix(strings.ToLower(path), "/vfxguy1111/aniloom/releases/") || strings.EqualFold(path, "/VFXGUY1111/AniLoom/releases")
}

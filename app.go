package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"rensaku/internal/folderwatch"
	"rensaku/internal/libraryorganization"
	"rensaku/internal/libraryscan"
	"rensaku/internal/metadata"
	"rensaku/internal/secrets"
	appupdate "rensaku/internal/update"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type App struct {
	ctx                    context.Context
	folder                 string
	undo                   []RenamePair
	undoCreatedDirectories []string
	undoOriginalFolder     string
	undoDestinationFolder  string
	undoWatcherActive      bool
	client                 *http.Client
	metadata               *metadata.Service
	updater                *appupdate.Checker
	version                string

	aniDBPasswordMu sync.RWMutex
	aniDBPassword   string
	aniDBStatusMu   sync.RWMutex
	aniDBUDPStatus  string
	aniDBUDPMessage string

	watcherMu      sync.Mutex
	watcher        *folderwatch.Watcher
	libraryWatcher *folderwatch.Watcher

	organizationMu                 sync.Mutex
	organizationTransaction        *libraryorganization.Transaction
	organizationWatchState         organizationWatcherState
	organizationRecoveryUnresolved bool

	directRenameMu           sync.Mutex
	directRecoveryUnresolved bool
	directRecoveryMessage    string
	directRecoveryArtifacts  []string

	undoCreatedDirectoryRecords []createdDirectoryRecord
}
type SubtitleSidecar struct {
	Original string `json:"original"`
	NewName  string `json:"newName"`
	FullPath string `json:"fullPath"`
	Language string `json:"language"`
	Flags    string `json:"flags,omitempty"`
	Matched  bool   `json:"matched"`
}
type FileRow struct {
	Original              string            `json:"original"`
	NewName               string            `json:"newName"`
	FullPath              string            `json:"fullPath"`
	Included              bool              `json:"included"`
	Episode               int               `json:"episode"`
	DetectedEpisode       int               `json:"detectedEpisode"`
	EpisodeTitle          string            `json:"episodeTitle"`
	AbsoluteEpisode       int               `json:"absoluteEpisode,omitempty"`
	AbsoluteEpisodeSource string            `json:"absoluteEpisodeSource,omitempty"`
	DetectedSeason        int               `json:"detectedSeason,omitempty"`
	EpisodeEnd            int               `json:"episodeEnd,omitempty"`
	AbsoluteEpisodeEnd    int               `json:"absoluteEpisodeEnd,omitempty"`
	EpisodePart           string            `json:"episodePart,omitempty"`
	ReleaseVersion        int               `json:"releaseVersion,omitempty"`
	NumberingKind         string            `json:"numberingKind,omitempty"`
	NumberingConfidence   string            `json:"numberingConfidence,omitempty"`
	NumberingSource       string            `json:"numberingSource,omitempty"`
	AbsoluteCandidate     int               `json:"absoluteCandidate,omitempty"`
	TemplateYear          string            `json:"templateYear,omitempty"`
	TemplateProvider      string            `json:"templateProvider,omitempty"`
	TemplateType          string            `json:"templateType,omitempty"`
	TemplateLanguage      string            `json:"templateLanguage,omitempty"`
	SubtitleSidecars      []SubtitleSidecar `json:"subtitleSidecars,omitempty"`
	SubtitleOnly          bool              `json:"subtitleOnly,omitempty"`
	SubtitleLanguage      string            `json:"subtitleLanguage,omitempty"`
	SubtitleFlags         string            `json:"subtitleFlags,omitempty"`
}
type RenamePair struct {
	Old string `json:"old"`
	New string `json:"new"`
}

type RenameResult struct {
	Renamed           []RenamePair `json:"renamed"`
	Skipped           []string     `json:"skipped"`
	ResolvedConflicts int          `json:"resolvedConflicts"`
}
type Settings struct {
	Theme                   string `json:"theme"`
	BaseColor               string `json:"baseColor"`
	DefaultMetadataProvider string `json:"defaultMetadataProvider"`
	Accent                  string `json:"accent"`
	Font                    string `json:"font"`
	CustomFont              string `json:"customFont"`
	SoundEffects            bool   `json:"soundEffects"`
	UpdateNotifications     bool   `json:"updateNotifications"`

	TMDB                       string `json:"tmdb"`
	TVDB                       string `json:"tvdb"`
	OMDB                       string `json:"omdb"`
	MAL                        string `json:"mal"`
	AniDB                      string `json:"anidb"`
	AniDBUsername              string `json:"anidbUsername"`
	RememberAniDBPassword      bool   `json:"rememberAniDBPassword"`
	RenameConflictBehavior     string `json:"renameConflictBehavior"`
	FolderOrganizationEnabled  bool   `json:"folderOrganizationEnabled"`
	FolderOrganizationTemplate string `json:"folderOrganizationTemplate"`
}

type SettingsBackup struct {
	Version               int      `json:"version"`
	Settings              Settings `json:"settings"`
	AddedFonts            []string `json:"addedFonts"`
	CustomNaming          string   `json:"customNaming"`
	FilenameFormat        string   `json:"filenameFormat"`
	FilenameQuotes        bool     `json:"filenameQuotes"`
	FullMetadataTitle     bool     `json:"fullMetadataTitle"`
	SpecialFilenameFormat string   `json:"specialFilenameFormat,omitempty"`
	SpecialCustomNaming   string   `json:"specialCustomNaming,omitempty"`
	MovieFilenameFormat   string   `json:"movieFilenameFormat,omitempty"`
	MovieCustomNaming     string   `json:"movieCustomNaming,omitempty"`
}
type SettingsBackupPayload struct {
	AddedFonts            []string `json:"addedFonts"`
	CustomNaming          string   `json:"customNaming"`
	FilenameFormat        string   `json:"filenameFormat"`
	FilenameQuotes        bool     `json:"filenameQuotes"`
	FullMetadataTitle     bool     `json:"fullMetadataTitle"`
	SpecialFilenameFormat string   `json:"specialFilenameFormat"`
	SpecialCustomNaming   string   `json:"specialCustomNaming"`
	MovieFilenameFormat   string   `json:"movieFilenameFormat"`
	MovieCustomNaming     string   `json:"movieCustomNaming"`
}

type ValidationResult struct {
	OK      bool   `json:"ok"`
	Message string `json:"message"`
}
type ScanResult struct {
	Rows              []FileRow `json:"rows"`
	Title             string    `json:"title"`
	Seasons           []int     `json:"seasons"`
	SelectedSeason    int       `json:"selectedSeason"`
	WatchFolder       bool      `json:"watchFolder"`
	NeedsMetadata     bool      `json:"needsMetadata"`
	SubtitleMatched   int       `json:"subtitleMatched,omitempty"`
	SubtitleUnmatched int       `json:"subtitleUnmatched,omitempty"`
}
type SearchHit = metadata.SearchHit
type EpisodeInfo = metadata.EpisodeInfo
type SeasonDetail = metadata.SeasonDetail
type EpisodeGroupSummary = metadata.EpisodeGroupSummary
type EpisodeGroupCatalog = metadata.EpisodeGroupCatalog

type SourceStatus struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Status      string `json:"status"`
	Message     string `json:"message"`
	LatencyMS   int64  `json:"latencyMs"`
	UDPStatus   string `json:"udpStatus,omitempty"`
	UDPMessage  string `json:"udpMessage,omitempty"`
}

func NewApp(version string) *App {
	client := &http.Client{Timeout: 25 * time.Second}

	app := &App{
		client: client, metadata: metadata.NewService(client),
		aniDBUDPStatus:  "not-configured",
		aniDBUDPMessage: "Username and session password required",
		updater:         appupdate.New(&http.Client{Timeout: 12 * time.Second}),
		version:         strings.TrimSpace(version),
	}

	app.watcher = folderwatch.New(
		450*time.Millisecond,
		func(path string) {
			if app.ctx == nil {
				return
			}

			runtime.EventsEmit(
				app.ctx,
				"folder:changed",
				path,
			)
		},
	)
	app.libraryWatcher = folderwatch.New(
		450*time.Millisecond,
		func(path string) {
			if app.ctx == nil {
				return
			}
			runtime.EventsEmit(app.ctx, "library:changed", path)
		},
	)

	return app
}

func (a *App) Startup(ctx context.Context) {
	a.ctx = ctx

	settings := a.LoadSettings()
	if !settings.RememberAniDBPassword {
		return
	}

	password, found, err := secrets.LoadAniDB(appDir())
	if err != nil {
		_ = secrets.DeleteAniDB(appDir())
		a.updateAniDBUDPStatus(
			"credentials",
			"Saved AniDB password could not be restored; enter it again",
		)
		return
	}
	if !found {
		return
	}

	a.aniDBPasswordMu.Lock()
	a.aniDBPassword = password
	a.aniDBPasswordMu.Unlock()

	if strings.TrimSpace(settings.AniDBUsername) == "" {
		a.updateAniDBUDPStatus(
			"not-configured",
			"AniDB username is required",
		)
		return
	}

	a.updateAniDBUDPStatus(
		"not-checked",
		"Saved session password restored securely",
	)
}

func (a *App) Shutdown(context.Context) {
	a.stopFolderWatcher()
	a.StopLibraryPreviewWatcher()
	a.aniDBPasswordMu.Lock()
	a.aniDBPassword = ""
	a.aniDBPasswordMu.Unlock()
}
func (a *App) DomReady(ctx context.Context) { runtime.WindowShow(ctx) }
func (a *App) WindowMinimise()              { runtime.WindowMinimise(a.ctx) }
func (a *App) WindowToggleMaximise() {
	if runtime.WindowIsMaximised(a.ctx) {
		runtime.WindowUnmaximise(a.ctx)
	} else {
		runtime.WindowMaximise(a.ctx)
	}
}
func (a *App) WindowClose() { runtime.Quit(a.ctx) }

func appDir() string             { d, _ := os.UserConfigDir(); return filepath.Join(d, "Rensaku") }
func legacyAppDir() string       { d, _ := os.UserConfigDir(); return filepath.Join(d, "AniLoom") }
func settingsPath() string       { return filepath.Join(appDir(), "settings.json") }
func legacySettingsPath() string { return filepath.Join(legacyAppDir(), "settings.json") }

func writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	tmpFile, err := os.CreateTemp(dir, "."+filepath.Base(path)+"-*.tmp")
	if err != nil {
		return err
	}
	tmpPath := tmpFile.Name()
	cleanupTemp := true
	defer func() {
		if cleanupTemp {
			_ = os.Remove(tmpPath)
		}
	}()
	if err := tmpFile.Chmod(perm); err != nil {
		_ = tmpFile.Close()
		return err
	}
	if _, err := tmpFile.Write(data); err != nil {
		_ = tmpFile.Close()
		return err
	}
	if err := tmpFile.Sync(); err != nil {
		_ = tmpFile.Close()
		return err
	}
	if err := tmpFile.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		return err
	}
	cleanupTemp = false
	return nil
}

func migrateLegacySettings(destination, legacy string) ([]byte, error) {
	if data, err := os.ReadFile(destination); err == nil {
		return data, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	data, err := os.ReadFile(legacy)
	if err != nil {
		return nil, err
	}
	var decoded Settings
	if err := json.Unmarshal(data, &decoded); err != nil {
		return nil, fmt.Errorf("decode legacy settings: %w", err)
	}
	if err := writeFileAtomic(destination, data, 0600); err != nil {
		return nil, fmt.Errorf("finish settings migration: %w", err)
	}
	return data, nil
}

func loadSettingsData() ([]byte, error) {
	data, err := os.ReadFile(settingsPath())
	if err == nil || !os.IsNotExist(err) {
		return data, err
	}
	return migrateLegacySettings(settingsPath(), legacySettingsPath())
}
func defaultSettings() Settings {
	return Settings{
		Theme:                      "system",
		BaseColor:                  "neutral",
		DefaultMetadataProvider:    "TVmaze",
		Accent:                     "sky",
		Font:                       "Google Sans",
		CustomFont:                 "",
		SoundEffects:               true,
		UpdateNotifications:        true,
		TMDB:                       "",
		TVDB:                       "",
		OMDB:                       "",
		MAL:                        "",
		AniDB:                      "aniloom",
		RememberAniDBPassword:      false,
		RenameConflictBehavior:     "stop",
		FolderOrganizationEnabled:  false,
		FolderOrganizationTemplate: "{series_title}/Season {season:02}",
	}
}
func normalizeSettings(s Settings) Settings {
	if s.Theme == "" {
		s.Theme = "system"
	}
	if !validBaseColor(s.BaseColor) {
		s.BaseColor = "neutral"
	}
	if !validMetadataProvider(s.DefaultMetadataProvider) {
		s.DefaultMetadataProvider = "TVmaze"
	}
	if s.Accent == "" {
		s.Accent = "sky"
	}
	if s.Font == "" {
		s.Font = "Google Sans"
	}
	if !validRenameConflictBehavior(s.RenameConflictBehavior) {
		s.RenameConflictBehavior = "stop"
	}
	if strings.TrimSpace(s.FolderOrganizationTemplate) == "" {
		s.FolderOrganizationTemplate = "{series_title}/Season {season:02}"
	}
	s.AniDB = "aniloom"
	return s
}

func decodeSettings(data []byte) Settings {
	s := defaultSettings()
	if json.Unmarshal(data, &s) != nil {
		return defaultSettings()
	}
	return normalizeSettings(s)
}

func (a *App) LoadSettings() Settings {
	b, e := loadSettingsData()
	if e != nil {
		return defaultSettings()
	}
	return decodeSettings(b)
}
func validMetadataProvider(value string) bool {
	switch value {
	case "TVmaze", "MyAnimeList", "AniList", "Kitsu", "TheMovieDB", "TheTVDB", "OMDb", "AniDB":
		return true
	default:
		return false
	}
}

func validRenameConflictBehavior(value string) bool {
	switch value {
	case "stop", "skip", "suffix":
		return true
	default:
		return false
	}
}

func validBaseColor(value string) bool {
	switch value {
	case "neutral", "stone", "zinc", "mauve", "olive", "mist", "taupe":
		return true
	default:
		return false
	}
}
func saveSettingsAt(path string, s Settings) error {
	s = normalizeSettings(s)
	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(path, data, 0600)
}

func (a *App) SaveSettings(s Settings) error {
	return saveSettingsAt(settingsPath(), s)
}

func backupSafeSettings(settings Settings) Settings {
	settings.TMDB = ""
	settings.TVDB = ""
	settings.OMDB = ""
	settings.MAL = ""
	settings.AniDBUsername = ""
	settings.RememberAniDBPassword = false
	settings.AniDB = "aniloom"
	return settings
}

func writeSettingsBackup(path string, backup SettingsBackup) error {
	data, err := json.MarshalIndent(backup, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(path, data, 0600)
}

func (a *App) ExportSettingsBackup(payload SettingsBackupPayload) (bool, error) {
	backup := SettingsBackup{
		Version:               1,
		Settings:              backupSafeSettings(a.LoadSettings()),
		AddedFonts:            payload.AddedFonts,
		CustomNaming:          payload.CustomNaming,
		FilenameFormat:        payload.FilenameFormat,
		FilenameQuotes:        payload.FilenameQuotes,
		FullMetadataTitle:     payload.FullMetadataTitle,
		SpecialFilenameFormat: payload.SpecialFilenameFormat,
		SpecialCustomNaming:   payload.SpecialCustomNaming,
		MovieFilenameFormat:   payload.MovieFilenameFormat,
		MovieCustomNaming:     payload.MovieCustomNaming,
	}
	path, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "Export Rensaku settings backup",
		DefaultFilename: "rensaku-settings-backup.json",
		Filters:         []runtime.FileFilter{{DisplayName: "JSON backup", Pattern: "*.json"}},
	})
	if err != nil || path == "" {
		return false, err
	}
	if err := writeSettingsBackup(path, backup); err != nil {
		return false, err
	}
	return true, nil
}

func (a *App) RestoreSettingsBackup() (SettingsBackup, error) {
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title:   "Restore Rensaku settings backup",
		Filters: []runtime.FileFilter{{DisplayName: "JSON backup", Pattern: "*.json"}},
	})
	if err != nil || path == "" {
		return SettingsBackup{}, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return SettingsBackup{}, err
	}
	var backup SettingsBackup
	if err := json.Unmarshal(data, &backup); err != nil {
		return SettingsBackup{}, errors.New("invalid Rensaku settings backup")
	}
	if backup.Version != 1 {
		return SettingsBackup{}, errors.New("unsupported Rensaku settings backup version")
	}
	current := a.LoadSettings()
	restored := backup.Settings
	restored.TMDB = current.TMDB
	restored.TVDB = current.TVDB
	restored.OMDB = current.OMDB
	restored.MAL = current.MAL
	restored.AniDBUsername = current.AniDBUsername
	restored.RememberAniDBPassword = current.RememberAniDBPassword
	restored = normalizeSettings(restored)
	if err := a.SaveSettings(restored); err != nil {
		return SettingsBackup{}, err
	}
	backup.Settings = restored
	return backup, nil
}

func (a *App) ExportDiagnostics(report string) (bool, error) {
	report = strings.TrimSpace(report)
	if report == "" {
		return false, errors.New("there are no failed operations to export")
	}
	path, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "Export Rensaku failed-operation log",
		DefaultFilename: "Rensaku-Diagnostics-" + time.Now().Format("2006-01-02-150405") + ".txt",
		Filters:         []runtime.FileFilter{{DisplayName: "Text log", Pattern: "*.txt"}},
	})
	if err != nil || path == "" {
		return false, err
	}
	if err := os.WriteFile(path, []byte(report+"\n"), 0600); err != nil {
		return false, err
	}
	return true, nil
}

func (a *App) OpenConfigFolder() error {
	configDir := appDir()

	if err := os.MkdirAll(configDir, 0700); err != nil {
		return fmt.Errorf("create configuration folder: %w", err)
	}

	if err := exec.Command("explorer.exe", configDir).Start(); err != nil {
		return fmt.Errorf("open configuration folder: %w", err)
	}

	return nil
}

func (a *App) SettingsPath() string { return settingsPath() }
func (a *App) AppVersion() string   { return a.version }
func (a *App) CheckForUpdates() (appupdate.Result, error) {
	ctx, cancel := context.WithTimeout(a.metadataContext(), 12*time.Second)
	defer cancel()
	return a.updater.Check(ctx, a.version)
}
func (a *App) OpenRensakuReleases() { runtime.BrowserOpenURL(a.ctx, appupdate.ReleasesURL) }
func (a *App) OpenNextEpisode(title string) {
	q := strings.TrimSpace(title)
	if q == "" {
		runtime.BrowserOpenURL(a.ctx, "https://next-episode.net/")
		return
	}
	// Next Episode show pages use lowercase, hyphen-separated title slugs.
	slug := strings.ToLower(q)
	slug = strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return r
		}
		return '-'
	}, slug)
	slug = strings.Trim(slug, "-")
	for strings.Contains(slug, "--") {
		slug = strings.ReplaceAll(slug, "--", "-")
	}
	if slug == "" {
		runtime.BrowserOpenURL(a.ctx, "https://next-episode.net/")
		return
	}
	runtime.BrowserOpenURL(a.ctx, "https://next-episode.net/"+url.PathEscape(slug))
}

var supportedVideoExtensions = map[string]bool{
	".mkv": true, ".mp4": true, ".m4v": true, ".avi": true,
	".mov": true, ".webm": true, ".ts": true, ".m2ts": true,
}

func supportedVideoExtension(path string) bool {
	return supportedVideoExtensions[strings.ToLower(filepath.Ext(path))]
}
func titleFromVideoFilename(name string) string {
	title := strings.TrimSuffix(filepath.Base(name), filepath.Ext(name))
	title = regexp.MustCompile(`(?i)\s*[\[(]((?:19|20)\d{2})[\])]\s*$`).ReplaceAllString(title, "")
	title = regexp.MustCompile(`[._]+`).ReplaceAllString(title, " ")
	title = regexp.MustCompile(`\s+`).ReplaceAllString(title, " ")
	return strings.TrimSpace(title)
}

var supportedSubtitleExtensions = map[string]bool{
	".srt": true, ".ass": true, ".ssa": true, ".vtt": true, ".sub": true,
}

func supportedSubtitleExtension(path string) bool {
	return supportedSubtitleExtensions[strings.ToLower(filepath.Ext(path))]
}

var subtitleLanguageAliases = map[string]string{
	"en": "en", "eng": "en", "en-us": "en-us", "en-gb": "en-gb",
	"ja": "ja", "jpn": "ja", "hi": "hi", "hin": "hi",
	"es": "es", "spa": "es", "fr": "fr", "fra": "fr", "fre": "fr",
	"de": "de", "deu": "de", "ger": "de", "pt": "pt", "por": "pt",
	"ar": "ar", "ara": "ar", "zh": "zh", "zho": "zh", "chi": "zh",
	"ko": "ko", "kor": "ko", "und": "und",
}

func normalizedMediaStem(value string) string {
	stem := strings.TrimSuffix(filepath.Base(value), filepath.Ext(value))
	stem = regexp.MustCompile(`(?i)(?:[._ -]+track\s*\d+)$`).ReplaceAllString(stem, "")
	languageTokens := make([]string, 0, len(subtitleLanguageAliases))
	for token := range subtitleLanguageAliases {
		languageTokens = append(languageTokens, regexp.QuoteMeta(token))
	}
	sort.Slice(languageTokens, func(i, j int) bool { return len(languageTokens[i]) > len(languageTokens[j]) })
	stem = regexp.MustCompile(`(?i)(?:[._ -]+(?:`+strings.Join(languageTokens, "|")+`|forced|default|sdh))+$`).ReplaceAllString(stem, "")
	stem = strings.ToLower(stem)
	stem = regexp.MustCompile(`[^a-z0-9]+`).ReplaceAllString(stem, "")
	return stem
}
func mediaEpisodeKey(value string) string {
	parsed := parseReleaseFilename(value)
	if parsed.Season <= 0 || parsed.Episode <= 0 {
		return ""
	}
	series := regexp.MustCompile(`[^a-z0-9]+`).ReplaceAllString(strings.ToLower(parsed.Title), "")
	if series == "" {
		return ""
	}
	return fmt.Sprintf("%s:s%d:e%d", series, parsed.Season, parsed.Episode)
}

func subtitleFlags(value string) string {
	lower := strings.ToLower(strings.TrimSuffix(filepath.Base(value), filepath.Ext(value)))
	flags := []string{}
	for _, flag := range []string{"forced", "default", "sdh"} {
		if regexp.MustCompile(`(?:^|[._ -])` + flag + `(?:$|[._ -])`).MatchString(lower) {
			flags = append(flags, flag)
		}
	}
	return strings.Join(flags, ".")
}
func subtitleLanguage(value, fallback string) string {
	lower := strings.ToLower(strings.TrimSuffix(filepath.Base(value), filepath.Ext(value)))
	tokens := make([]string, 0, len(subtitleLanguageAliases))
	for token := range subtitleLanguageAliases {
		tokens = append(tokens, token)
	}
	sort.Slice(tokens, func(i, j int) bool { return len(tokens[i]) > len(tokens[j]) })
	for _, token := range tokens {
		if regexp.MustCompile(`(?:^|[._ -])` + regexp.QuoteMeta(token) + `(?:$|[._ -])`).MatchString(lower) {
			return subtitleLanguageAliases[token]
		}
	}
	fallback = strings.ToLower(strings.TrimSpace(fallback))
	if alias, exists := subtitleLanguageAliases[fallback]; exists {
		return alias
	}
	if !regexp.MustCompile(`^[a-z]{2,3}(?:-[a-z]{2})?$`).MatchString(fallback) {
		return "und"
	}
	return fallback
}
func matchSubtitleRows(rows []FileRow, subtitlePaths []string, language string) ([]FileRow, int, int) {
	matched, unmatched := 0, 0
	for _, subtitlePath := range subtitlePaths {
		needle := normalizedMediaStem(subtitlePath)
		subtitleEpisodeKey := mediaEpisodeKey(subtitlePath)
		exactCandidates := []int{}
		prefixCandidates := []int{}
		for index, row := range rows {
			exactMatch := false
			prefixMatch := false
			for _, name := range []string{row.Original, row.NewName} {
				stem := normalizedMediaStem(name)
				if stem == "" || needle == "" {
					continue
				}
				if needle == stem {
					exactMatch = true
					break
				}
				if strings.HasPrefix(needle, stem) || strings.HasPrefix(stem, needle) {
					prefixMatch = true
				}
			}
			if exactMatch {
				exactCandidates = append(exactCandidates, index)
			} else if prefixMatch {
				prefixCandidates = append(prefixCandidates, index)
			}
		}
		candidates := exactCandidates
		if len(candidates) == 0 {
			candidates = prefixCandidates
		}
		if len(candidates) == 0 && subtitleEpisodeKey != "" {
			for index, row := range rows {
				if mediaEpisodeKey(row.Original) == subtitleEpisodeKey || mediaEpisodeKey(row.NewName) == subtitleEpisodeKey {
					candidates = append(candidates, index)
				}
			}
		}
		if len(candidates) != 1 {
			unmatched++
			continue
		}
		index := candidates[0]
		lang := subtitleLanguage(subtitlePath, language)
		flags := subtitleFlags(subtitlePath)
		ext := strings.ToLower(filepath.Ext(subtitlePath))
		base := strings.TrimSuffix(rows[index].NewName, filepath.Ext(rows[index].NewName))
		suffix := "." + lang
		if flags != "" {
			suffix += "." + flags
		}
		sidecar := SubtitleSidecar{Original: filepath.Base(subtitlePath), NewName: base + suffix + ext, FullPath: subtitlePath, Language: lang, Flags: flags, Matched: true}
		exists := false
		for i, current := range rows[index].SubtitleSidecars {
			if strings.EqualFold(current.FullPath, subtitlePath) {
				rows[index].SubtitleSidecars[i] = sidecar
				exists = true
				break
			}
		}
		if !exists {
			rows[index].SubtitleSidecars = append(rows[index].SubtitleSidecars, sidecar)
		}
		matched++
	}
	return rows, matched, unmatched
}
func (a *App) PickFolder() (ScanResult, error) {
	dir, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: "Select anime show or movie folder"})
	if err != nil || dir == "" {
		return ScanResult{}, err
	}
	return a.loadFolder(dir)
}
func (a *App) PickFiles() (ScanResult, error) {
	paths, err := runtime.OpenMultipleFilesDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Select anime episodes or a movie",
		Filters: []runtime.FileFilter{{
			DisplayName: "Video files",
			Pattern:     "*.mkv;*.mp4;*.m4v;*.avi;*.mov;*.webm;*.ts;*.m2ts",
		}},
	})
	if err != nil || len(paths) == 0 {
		return ScanResult{}, err
	}
	return a.loadFiles(paths)
}
func normalizeTrailingNumericTitlePart(stem string) string {
	// Extraction tools may separate a final numbered title part as " - 2".
	// Normalize only a terminal numeric continuation. Other title dashes remain.
	return regexp.MustCompile(`\s+-\s+(\d+)$`).ReplaceAllString(stem, " $1")
}
func cleanedSubtitleFilename(name, language string) string {
	ext := strings.ToLower(filepath.Ext(name))
	stem := strings.TrimSuffix(filepath.Base(name), filepath.Ext(name))
	stem = regexp.MustCompile(`(?i)(?:[._ -]+track\s*\d+)$`).ReplaceAllString(stem, "")
	flags := subtitleFlags(name)
	lang := subtitleLanguage(name, language)
	languageTokens := make([]string, 0, len(subtitleLanguageAliases))
	for token := range subtitleLanguageAliases {
		languageTokens = append(languageTokens, regexp.QuoteMeta(token))
	}
	sort.Slice(languageTokens, func(i, j int) bool { return len(languageTokens[i]) > len(languageTokens[j]) })
	stem = regexp.MustCompile(`(?i)(?:[._ -]+(?:`+strings.Join(languageTokens, "|")+`|forced|default|sdh))+$`).ReplaceAllString(stem, "")
	stem = strings.TrimSpace(strings.TrimRight(stem, "._ -"))
	stem = normalizeTrailingNumericTitlePart(stem)
	if stem == "" || regexp.MustCompile(`(?i)^track\s*\d+$`).MatchString(stem) {
		return filepath.Base(name)
	}
	suffix := "." + lang
	if flags != "" {
		suffix += "." + flags
	}
	return stem + suffix + ext
}
func subtitleOnlyRows(paths []string, language string) ScanResult {
	rows := make([]FileRow, 0, len(paths))
	title := ""
	seasons := map[int]bool{}
	selectedSeason := 1
	for index, path := range paths {
		name := filepath.Base(path)
		episode := index + 1
		stem := strings.TrimSuffix(name, filepath.Ext(name))
		if key := mediaEpisodeKey(name); key != "" {
			parts := strings.Split(key, ":")
			if len(parts) == 3 {
				fmt.Sscanf(parts[1], "s%d", &selectedSeason)
				fmt.Sscanf(parts[2], "e%d", &episode)
				seasons[selectedSeason] = true
				if title == "" {
					title = strings.TrimSpace(regexp.MustCompile(`(?i)[ ._-]+S(?:eason)?[ ._-]*0*\d{1,4}[ ._-]*(?:E|EP|Episode)[ ._-]*0*\d{1,4}.*$`).ReplaceAllString(stem, ""))
				}
			}
		}
		lang := subtitleLanguage(name, language)
		flags := subtitleFlags(name)
		cleaned := cleanedSubtitleFilename(name, lang)
		rows = append(rows, FileRow{Original: name, NewName: cleaned, FullPath: path, Included: true, Episode: episode, DetectedEpisode: episode, EpisodeTitle: "Episode " + strconv.Itoa(episode), SubtitleOnly: true, SubtitleLanguage: lang, SubtitleFlags: flags})
	}
	if title == "" && len(paths) > 0 {
		title = strings.TrimSpace(regexp.MustCompile(`[._]+`).ReplaceAllString(strings.TrimSuffix(filepath.Base(paths[0]), filepath.Ext(paths[0])), " "))
	}
	seasonList := []int{}
	for season := range seasons {
		seasonList = append(seasonList, season)
	}
	if len(seasonList) == 0 {
		seasonList = []int{1}
	}
	sort.Ints(seasonList)
	return ScanResult{Rows: rows, Title: title, Seasons: seasonList, SelectedSeason: selectedSeason, NeedsMetadata: true, SubtitleMatched: len(rows)}
}

const emptySubtitleFolderErrorMessage = "the selected folder does not contain supported subtitle files"

func loadSubtitleFolder(dir string, rows []FileRow, language string) (ScanResult, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ScanResult{}, err
	}
	paths := []string{}
	for _, entry := range entries {
		if !entry.IsDir() && supportedSubtitleExtension(entry.Name()) {
			paths = append(paths, filepath.Join(dir, entry.Name()))
		}
	}
	if len(paths) == 0 {
		return ScanResult{}, errors.New(emptySubtitleFolderErrorMessage)
	}
	if len(rows) == 0 {
		result := subtitleOnlyRows(paths, language)
		result.WatchFolder = false
		return result, nil
	}
	updated, matched, unmatched := matchSubtitleRows(rows, paths, language)
	if matched == 0 {
		return ScanResult{}, fmt.Errorf("no subtitle files matched the loaded videos; %d left unchanged", unmatched)
	}
	return ScanResult{Rows: updated, SubtitleMatched: matched, SubtitleUnmatched: unmatched}, nil
}

func (a *App) PickSubtitleFolder(rows []FileRow, language string) (ScanResult, error) {
	dir, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: "Select extracted subtitle folder"})
	if err != nil || dir == "" {
		return ScanResult{}, err
	}
	result, err := loadSubtitleFolder(dir, rows, language)
	if err != nil {
		return ScanResult{}, err
	}
	if len(rows) == 0 {
		a.stopFolderWatcher()
		a.folder = filepath.Clean(dir)
	}
	return result, nil
}
func (a *App) ScanFolder(path string) (ScanResult, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return ScanResult{}, errors.New("drop a folder containing video files")
	}
	info, err := os.Stat(path)
	if err != nil {
		return ScanResult{}, err
	}
	if !info.IsDir() {
		return ScanResult{}, errors.New("drop a folder, not an individual file")
	}
	return a.loadFolder(path)
}

func (a *App) loadFolder(dir string) (ScanResult, error) {
	result, err := scanFolderContents(dir)
	if err != nil {
		return ScanResult{}, err
	}

	if err := a.startFolderWatcher(dir); err != nil {
		return ScanResult{}, fmt.Errorf(
			"watch selected folder: %w",
			err,
		)
	}

	a.folder = filepath.Clean(dir)

	result.WatchFolder = true
	return result, nil
}

func (a *App) RefreshCurrentFolder() (ScanResult, error) {
	if strings.TrimSpace(a.folder) == "" {
		return ScanResult{}, errors.New(
			"there is no selected folder to refresh",
		)
	}

	result, err := scanFolderContents(a.folder)
	if errors.Is(err, errNoDirectVideoFiles) {
		return ScanResult{
			Rows:           []FileRow{},
			Title:          filepath.Base(a.folder),
			Seasons:        []int{1},
			SelectedSeason: 1,
		}, nil
	}

	return result, err
}

func (a *App) StopFolderWatch() {
	a.stopFolderWatcher()
	a.folder = ""
}

func (a *App) startFolderWatcher(dir string) error {
	a.watcherMu.Lock()
	defer a.watcherMu.Unlock()

	if a.watcher == nil {
		return errors.New("folder watcher is unavailable")
	}

	return a.watcher.Start(dir)
}

func (a *App) stopFolderWatcher() {
	a.watcherMu.Lock()
	defer a.watcherMu.Unlock()

	if a.watcher != nil {
		a.watcher.Stop()
	}
}

func (a *App) suppressFolderWatcher() {
	a.watcherMu.Lock()
	defer a.watcherMu.Unlock()

	if a.watcher != nil {
		a.watcher.Suppress(1500 * time.Millisecond)
	}
}

func (a *App) loadFiles(paths []string) (ScanResult, error) {
	cleaned := make([]string, 0, len(paths))
	seen := map[string]bool{}
	folder := ""
	for _, path := range paths {
		path = filepath.Clean(strings.TrimSpace(path))
		if path == "" || !supportedVideoExtension(path) {
			continue
		}
		info, err := os.Stat(path)
		if err != nil {
			return ScanResult{}, err
		}
		if info.IsDir() {
			return ScanResult{}, errors.New("select video files, not folders")
		}
		currentFolder := filepath.Dir(path)
		if folder == "" {
			folder = currentFolder
		} else if !strings.EqualFold(folder, currentFolder) {
			return ScanResult{}, errors.New("select files from one folder at a time")
		}
		normalized := strings.ToLower(path)
		if !seen[normalized] {
			seen[normalized] = true
			cleaned = append(cleaned, path)
		}
	}
	if len(cleaned) == 0 {
		return ScanResult{}, errors.New("select at least one supported video file")
	}
	sort.Slice(cleaned, func(i, j int) bool {
		return strings.ToLower(filepath.Base(cleaned[i])) < strings.ToLower(filepath.Base(cleaned[j]))
	})
	result := scanSelectedFiles(cleaned)
	a.stopFolderWatcher()
	a.folder = folder
	result.WatchFolder = false
	return result, nil
}

type ParsedReleaseFilename struct {
	Title             string
	Season            int
	Episode           int
	EpisodeEnd        int
	Absolute          int
	AbsoluteEnd       int
	AbsoluteCandidate int
	Part              string
	Version           int
	Kind              string
	Confidence        string
	Source            string
}

var releaseNoise = regexp.MustCompile(`(?i)\s*(?:\[(?:2160p|1080p|720p|480p|4k|uhd|hdr(?:10)?|dv|web(?:-?dl|rip)?|blu-?ray|bdrip|bdremux|hdtv|hevc|h\.?26[45]|x26[45]|av1|vp9|aac(?:\d(?:\.\d)?)?|ddp?(?:\d(?:\.\d)?)?|flac|opus|dual(?:-?audio)?|multi(?:-?subs?)?|[0-9A-F]{8})\]|(?:2160p|1080p|720p|480p|4k|uhd|hdr(?:10)?|web-?dl|webrip|bdrip|bdremux|hdtv|hevc|h\.?26[45]|x26[45]|av1|aac|flac|opus))(?:\s*[-_. ]*)`)

func cleanReleaseTitle(value string) string {
	value = releaseNoise.ReplaceAllString(value, " ")
	value = regexp.MustCompile(`^\s*\[[^\]]+\]\s*`).ReplaceAllString(value, "")
	value = regexp.MustCompile(`[._]+`).ReplaceAllString(value, " ")
	value = regexp.MustCompile(`\s+`).ReplaceAllString(value, " ")
	return strings.Trim(value, " -_.")
}

func parseReleaseFilename(name string) ParsedReleaseFilename {
	stem := strings.TrimSuffix(filepath.Base(name), filepath.Ext(name))
	parsed := ParsedReleaseFilename{Confidence: "unresolved", Source: "filename"}
	patterns := []struct {
		kind, confidence string
		rx               *regexp.Regexp
	}{
		{"season-episode", "high", regexp.MustCompile(`(?i)(?:^|^(.*?)[ ._-]+)(?:S(?:eason)?[ ._-]*0*(\d{1,4})[ ._-]*(?:E|EP|Episode)[ ._-]*0*(\d{1,4})|0*(\d{1,3})x0*(\d{1,4}))(?:(?:[ ._-]+(?:-[ ._-]*(?:E|EP|Episode)|to[ ._-]*(?:E|EP|Episode)?)[ ._-]*0*(\d{1,4}))|(?:[ ._-]*(?:E|EP|Episode)[ ._-]*0*(\d{1,4})))?([ab])?(?:v(\d+))?`)},
		{"season-shorthand", "high", regexp.MustCompile(`(?i)(?:^|^(.*?)[ ._-]+)(?:S(?:eason)?[ ._-]*0*(\d{1,4}))[ ._-]+(?:E(?:pisode)?[ ._-]*)?0*(\d{1,4})(?:[ ._-]*\([ ]*0*(\d{1,4})[ ]*\))?(?:v(\d+))?`)},
		{"special", "high", regexp.MustCompile(`(?i)(?:^|^(.*?)[ ._-]+)(?:SP|Special|OVA)[ ._-]*0*(\d{1,4})(?:v(\d+))?`)},
		{"episode-only", "medium", regexp.MustCompile(`(?i)(?:^|^(.*?)[ ._-]+)(?:E|EP|Episode)[ ._-]*0*(\d{1,4})(?:([ab]))?(?:v(\d+))?`)},
		{"absolute-candidate", "metadata-required", regexp.MustCompile(`(?i)^(.*?)[ ._]*-[ ._]*0*(\d{1,4})(?:[ ._-]*-[ ._-]*0*(\d{1,4}))?(?:v(\d+))?(?:[ ._-]|$)`)},
	}
	for _, pattern := range patterns {
		m := pattern.rx.FindStringSubmatch(stem)
		if len(m) == 0 {
			continue
		}
		parsed.Kind, parsed.Confidence = pattern.kind, pattern.confidence
		parsed.Title = cleanReleaseTitle(m[1])
		num := func(i int) int {
			if i >= len(m) || m[i] == "" {
				return 0
			}
			v, _ := strconv.Atoi(m[i])
			return v
		}
		switch pattern.kind {
		case "season-episode":
			if num(2) > 0 {
				parsed.Season, parsed.Episode = num(2), num(3)
			} else {
				parsed.Season, parsed.Episode = num(4), num(5)
			}
			parsed.EpisodeEnd = num(6)
			if parsed.EpisodeEnd == 0 {
				parsed.EpisodeEnd = num(7)
			}
			if len(m) > 7 {
				parsed.Part = strings.ToLower(m[8])
			}
			parsed.Version = num(9)
		case "season-shorthand":
			parsed.Season, parsed.Episode, parsed.Absolute = num(2), num(3), num(4)
			parsed.Version = num(5)
		case "special":
			parsed.Season, parsed.Episode, parsed.Version, parsed.Kind = 0, num(2), num(3), "special"
		case "episode-only":
			parsed.Episode = num(2)
			if len(m) > 3 {
				parsed.Part = strings.ToLower(m[3])
			}
			parsed.Version = num(4)
		case "absolute-candidate":
			parsed.AbsoluteCandidate, parsed.AbsoluteEnd, parsed.Version = num(2), num(3), num(4)
		}
		return parsed
	}
	parsed.Title = cleanReleaseTitle(stem)
	return parsed
}

var (
	pureSeasonLabelPattern     = regexp.MustCompile(`(?i)^(?:(?:season|s)[ ._-]*0*\d{1,4}|0*\d{1,2}(?:st|nd|rd|th)[ ._-]+season|(?:part|cour)[ ._-]*0*\d{1,2})(?:[ ._-]+(?:part|cour)[ ._-]*0*\d{1,2})?$`)
	trailingSeasonLabelPattern = regexp.MustCompile(`(?i)(?:[ ._-]+(?:season|s)[ ._-]*0*\d{1,4}|[ ._-]+0*\d{1,2}(?:st|nd|rd|th)[ ._-]+season)(?:[ ._-]+(?:part|cour)[ ._-]*0*\d{1,2})?$`)
	structuralFolderPattern    = regexp.MustCompile(`(?i)^(?:specials?|ovas?|onas?|extras?|bonus|subbed|dubbed|subs?|dubs?|dual[ ._-]*audio|english|japanese|raws?|bd|blu-?ray|web(?:-?dl|rip)?|dvd|tv|ncop|nced|creditless|trailers?|pvs?|(?:disc|disk|vol(?:ume)?)[ ._-]*0*\d{1,2})$`)
	leadingEpisodeStemPattern  = regexp.MustCompile(`(?i)^(?:0*\d{1,4}(?:[ ._-]*-[ ._-]+.+)?|0*\d{1,4}[ ._]+(?:episode|ep)[ ._-]*0*\d{1,4}.*|s(?:eason)?[ ._-]*0*\d{1,4}[ ._-]*(?:e|ep|episode)[ ._-]*0*\d{1,4}.*|(?:e|ep|episode)[ ._-]*0*\d{1,4}(?:$|[ ._-]+.*))$`)
	seriesKeyStripPattern      = regexp.MustCompile(`[^\p{L}\p{N}]+`)
	trailingYearPattern        = regexp.MustCompile(`(?i)\s*[\[(]((?:19|20)\d{2})[\])]\s*$`)
)

var genericContainerFolders = map[string]bool{
	"anime": true, "animes": true, "tv": true, "tv shows": true, "tv show": true,
	"series": true, "shows": true, "videos": true, "movies": true, "films": true,
	"media": true, "library": true, "downloads": true, "desktop": true,
	"documents": true, "new folder": true, "temp": true, "tmp": true,
	"incoming": true, "completed": true, "complete": true, "torrents": true,
	"unsorted": true, "misc": true, "other": true, "files": true, "watch": true,
	"test": true, "tests": true, "testing": true,
}

func normalizeSeriesKey(value string) string {
	return strings.TrimSpace(seriesKeyStripPattern.ReplaceAllString(strings.ToLower(strings.TrimSpace(value)), " "))
}

func cleanSeriesFolderCandidate(name string) (string, bool) {
	cleaned := strings.TrimSpace(name)
	if cleaned == "" || cleaned == "." || cleaned == string(filepath.Separator) || strings.HasSuffix(cleaned, ":") {
		return "", false
	}
	cleaned = cleanReleaseTitle(trailingYearPattern.ReplaceAllString(cleaned, ""))
	if cleaned == "" || pureSeasonLabelPattern.MatchString(cleaned) || structuralFolderPattern.MatchString(cleaned) {
		return "", true
	}
	stripped := strings.TrimSpace(strings.TrimRight(trailingSeasonLabelPattern.ReplaceAllString(cleaned, ""), " -_."))
	if stripped != cleaned {
		if stripped == "" {
			return "", true
		}
		cleaned = stripped
	}
	if genericContainerFolders[normalizeSeriesKey(cleaned)] {
		return "", false
	}
	return cleaned, false
}

func isSeasonOrStructuralDirectory(dir string) bool {
	cleaned := strings.TrimSpace(filepath.Base(filepath.Clean(dir)))
	if cleaned == "" || cleaned == "." || cleaned == string(filepath.Separator) || strings.HasSuffix(cleaned, ":") {
		return false
	}
	cleaned = cleanReleaseTitle(trailingYearPattern.ReplaceAllString(cleaned, ""))
	return pureSeasonLabelPattern.MatchString(cleaned)
}

func seriesTitleFromPath(fullPath string) string {
	trimmed := strings.TrimSpace(fullPath)
	if trimmed == "" {
		return ""
	}
	dir := filepath.Dir(filepath.Clean(trimmed))
	for depth := 0; depth < 4; depth++ {
		if dir == "" || dir == "." {
			return ""
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return ""
		}
		candidate, structural := cleanSeriesFolderCandidate(filepath.Base(dir))
		if candidate != "" {
			return candidate
		}
		if !structural {
			return ""
		}
		dir = parent
	}
	return ""
}

func resolveSeriesTitle(rows []FileRow, fallbackTitle string) string {
	if len(rows) == 0 {
		candidate, _ := cleanSeriesFolderCandidate(fallbackTitle)
		return candidate
	}
	byKey := map[string]string{}
	orderedKeys := []string{}
	record := func(candidate string) {
		key := normalizeSeriesKey(candidate)
		if key == "" {
			return
		}
		if _, exists := byKey[key]; !exists {
			byKey[key] = candidate
			orderedKeys = append(orderedKeys, key)
		}
	}
	for _, row := range rows {
		parsed := parseReleaseFilename(row.Original)
		candidate := ""
		if parsed.Confidence != "unresolved" && parsed.Title != "" &&
			!pureSeasonLabelPattern.MatchString(parsed.Title) && !structuralFolderPattern.MatchString(parsed.Title) {
			candidate = parsed.Title
		}
		if candidate == "" && len(rows) == 1 && parsed.Confidence == "unresolved" {
			stem := strings.TrimSpace(strings.TrimSuffix(filepath.Base(row.Original), filepath.Ext(row.Original)))
			inSeasonDir := strings.TrimSpace(row.FullPath) != "" && isSeasonOrStructuralDirectory(filepath.Dir(row.FullPath))
			if !inSeasonDir && !leadingEpisodeStemPattern.MatchString(stem) {
				movieTitle := titleFromVideoFilename(row.Original)
				if !pureSeasonLabelPattern.MatchString(movieTitle) && !structuralFolderPattern.MatchString(movieTitle) {
					candidate = movieTitle
				}
			}
		}
		if candidate == "" {
			candidate = seriesTitleFromPath(row.FullPath)
		}
		if candidate == "" && len(rows) == 1 && parsed.Confidence == "unresolved" {
			stem := strings.TrimSpace(strings.TrimSuffix(filepath.Base(row.Original), filepath.Ext(row.Original)))
			if !leadingEpisodeStemPattern.MatchString(stem) {
				movieTitle := titleFromVideoFilename(row.Original)
				if !pureSeasonLabelPattern.MatchString(movieTitle) && !structuralFolderPattern.MatchString(movieTitle) {
					candidate = movieTitle
				}
			}
		}
		record(candidate)
	}
	if len(orderedKeys) > 1 {
		return ""
	}
	if len(orderedKeys) == 1 {
		return byKey[orderedKeys[0]]
	}
	fallbackCandidate, _ := cleanSeriesFolderCandidate(fallbackTitle)
	return fallbackCandidate
}

func scanSelectedFiles(paths []string) ScanResult {
	names := make([]string, len(paths))
	for index, path := range paths {
		names[index] = filepath.Base(path)
	}
	result := buildScanResult(paths, names, "")
	if len(names) == 1 && !regexp.MustCompile(`(?i)(?:^|[ ._-]+)S\d{1,4}[ ._-]*(?:E|EP)\d{1,3}`).MatchString(names[0]) {
		result.NeedsMetadata = true
	}
	return result
}

var errNoDirectVideoFiles = errors.New("No supported video files were found directly in the selected folder. Use “Select folder & subfolders” to scan nested folders.")

func scanFolderContents(dir string) (ScanResult, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ScanResult{}, err
	}
	var names []string
	for _, entry := range entries {
		if !entry.IsDir() && supportedVideoExtension(entry.Name()) {
			names = append(names, entry.Name())
		}
	}
	if len(names) == 0 {
		return ScanResult{}, errNoDirectVideoFiles
	}
	sort.Strings(names)
	paths := make([]string, len(names))
	for index, name := range names {
		paths[index] = filepath.Join(dir, name)
	}
	result := buildScanResult(paths, names, filepath.Base(dir))
	subtitles := []string{}
	for _, entry := range entries {
		if !entry.IsDir() && supportedSubtitleExtension(entry.Name()) {
			subtitles = append(subtitles, filepath.Join(dir, entry.Name()))
		}
	}
	result.Rows, result.SubtitleMatched, result.SubtitleUnmatched = matchSubtitleRows(result.Rows, subtitles, "und")
	return result, nil
}
func buildScanResult(paths, names []string, fallbackTitle string) ScanResult {
	rows := make([]FileRow, 0, len(names))
	seasonsSet := map[int]bool{}
	selectedSeason := 1
	for index, name := range names {
		parsed := parseReleaseFilename(name)
		episode := parsed.Episode
		if episode < 1 {
			if parsed.AbsoluteCandidate > 0 {
				episode = parsed.AbsoluteCandidate
			} else {
				episode = index + 1
			}
		}
		if parsed.Season > 0 {
			seasonsSet[parsed.Season] = true
			selectedSeason = parsed.Season
		}
		rows = append(rows, FileRow{Original: name, NewName: name, FullPath: paths[index], Included: true, Episode: episode, DetectedEpisode: episode, DetectedSeason: parsed.Season, EpisodeEnd: parsed.EpisodeEnd, AbsoluteEpisode: parsed.Absolute, AbsoluteEpisodeEnd: parsed.AbsoluteEnd, AbsoluteCandidate: parsed.AbsoluteCandidate, EpisodePart: parsed.Part, ReleaseVersion: parsed.Version, NumberingKind: parsed.Kind, NumberingConfidence: parsed.Confidence, NumberingSource: parsed.Source})
	}
	detectedTitle := resolveSeriesTitle(rows, fallbackTitle)
	var seasons []int
	for v := range seasonsSet {
		seasons = append(seasons, v)
	}
	if len(seasons) == 0 {
		seasons = []int{1}
	}
	sort.Ints(seasons)
	return ScanResult{Rows: rows, Title: detectedTitle, Seasons: seasons, SelectedSeason: selectedSeason, NeedsMetadata: rows[0].NumberingConfidence == "metadata-required" || rows[0].NumberingConfidence == "unresolved"}
}

func (a *App) metadataContext() context.Context {
	if a.ctx != nil {
		return a.ctx
	}
	return context.Background()
}

func (a *App) metadataCredential(providerName string) string {
	settings := a.LoadSettings()
	switch strings.ToLower(strings.TrimSpace(providerName)) {
	case "themoviedb":
		return settings.TMDB
	case "thetvdb":
		return settings.TVDB
	case "omdb":
		return settings.OMDB
	case "myanimelist":
		return settings.MAL
	case "anidb":
		return settings.AniDB
	default:
		return ""
	}
}

func (a *App) SearchMetadata(providerName, query, key string) ([]SearchHit, error) {
	return a.metadata.Search(a.metadataContext(), providerName, query, key)
}

func (a *App) LoadEpisodes(providerName, id string, season int) ([]EpisodeInfo, error) {
	if strings.EqualFold(strings.TrimSpace(providerName), "AniDB") {
		settings := a.LoadSettings()
		a.aniDBPasswordMu.RLock()
		password := a.aniDBPassword
		a.aniDBPasswordMu.RUnlock()
		credentials := metadata.CredentialsFromLegacy(providerName, settings.AniDB)
		credentials.Username = strings.TrimSpace(settings.AniDBUsername)
		credentials.Password = password
		episodes, err := a.metadata.LoadEpisodesWithCredentials(a.metadataContext(), providerName, id, season, credentials)
		if err != nil {
			udpStatus, udpMessage := classifyAniDBUDPError(err)
			a.updateAniDBUDPStatus(udpStatus, udpMessage)
			return nil, err
		}
		a.updateAniDBUDPStatus("online", "UDP authentication succeeded; episode titles are available")
		return episodes, nil
	}
	return a.metadata.LoadEpisodes(a.metadataContext(), providerName, id, season, a.metadataCredential(providerName))
}

func (a *App) SetAniDBSessionPassword(password string) {
	a.aniDBPasswordMu.Lock()
	a.aniDBPassword = password
	a.aniDBPasswordMu.Unlock()
	settings := a.LoadSettings()
	if strings.TrimSpace(settings.AniDBUsername) == "" || password == "" {
		a.updateAniDBUDPStatus("not-configured", "Username and session password required")
	} else {
		a.updateAniDBUDPStatus("not-checked", "Configured, but UDP access has not been tested in this session")
	}
}

func (a *App) ConfigureAniDBSessionPassword(
	password string,
	remember bool,
) error {
	if remember {
		if password == "" {
			savedPassword, found, err := secrets.LoadAniDB(appDir())
			if err != nil {
				return fmt.Errorf(
					"restore saved AniDB password: %w",
					err,
				)
			}
			if !found {
				return errors.New(
					"enter an AniDB session password before enabling secure storage",
				)
			}
			password = savedPassword
		} else if err := secrets.SaveAniDB(appDir(), password); err != nil {
			return fmt.Errorf(
				"save AniDB password securely: %w",
				err,
			)
		}
	} else if err := secrets.DeleteAniDB(appDir()); err != nil {
		return fmt.Errorf(
			"remove saved AniDB password: %w",
			err,
		)
	}

	a.SetAniDBSessionPassword(password)
	return nil
}

func (a *App) HasSavedAniDBSessionPassword() bool {
	_, found, err := secrets.LoadAniDB(appDir())
	return err == nil && found
}

func (a *App) ForgetSavedAniDBSessionPassword() error {
	if err := secrets.DeleteAniDB(appDir()); err != nil {
		return err
	}
	a.SetAniDBSessionPassword("")
	return nil
}
func (a *App) updateAniDBUDPStatus(status, message string) {
	a.aniDBStatusMu.Lock()
	a.aniDBUDPStatus, a.aniDBUDPMessage = status, message
	a.aniDBStatusMu.Unlock()
}
func (a *App) aniDBUDPSourceStatus() (string, string) {
	a.aniDBStatusMu.RLock()
	defer a.aniDBStatusMu.RUnlock()
	return a.aniDBUDPStatus, a.aniDBUDPMessage
}
func classifyAniDBUDPError(err error) (string, string) {
	message := strings.TrimSpace(err.Error())
	lower := strings.ToLower(message)
	if strings.Contains(lower, "blocked") || strings.Contains(lower, "banned") {
		return "error", "UDP requests are blocked for this Rensaku session"
	}
	if strings.Contains(lower, "credential") || strings.Contains(lower, "username") || strings.Contains(lower, "password") {
		return "credentials", "UDP credentials were rejected or are incomplete"
	}
	return "error", message
}

// LoadShowPeople retrieves one page of provider cast/characters or crew/staff without mutating app state.
func (a *App) LoadShowPeople(providerName, id, kind string, page int, forceRefresh bool) (metadata.ShowPeople, error) {
	return a.metadata.LoadShowPeopleWithCredential(a.metadataContext(), providerName, id, kind, page, a.metadataCredential(providerName), forceRefresh)
}

// LoadShowDetails reads one provider show profile without changing selection state.
func (a *App) LoadShowDetails(providerName, id string, forceRefresh bool) (metadata.ShowDetails, error) {
	return a.metadata.LoadShowDetailsWithCredential(a.metadataContext(), providerName, id, a.metadataCredential(providerName), forceRefresh)
}

// LoadShowEpisodesPage reads one bounded episode page without changing selection state.
func (a *App) LoadShowEpisodesPage(providerName, id, seasonID string, season, page int, forceRefresh bool) (metadata.ShowEpisodes, error) {
	return a.metadata.LoadShowEpisodesPageWithCredential(a.metadataContext(), providerName, id, seasonID, season, page, a.metadataCredential(providerName), forceRefresh)
}

// LoadShowEpisodes lazily retrieves episodes for one season without mutating app state.
func (a *App) LoadShowEpisodes(providerName, id, seasonID string, season int, forceRefresh bool) (metadata.ShowEpisodes, error) {
	return a.metadata.LoadShowEpisodesWithCredential(a.metadataContext(), providerName, id, seasonID, season, a.metadataCredential(providerName), forceRefresh)
}

// LoadArtworkDataURL loads a validated TVmaze artwork data URL fallback when WebView2 fails or stalls.
func (a *App) LoadArtworkDataURL(rawURL string) (string, error) {
	return a.metadata.LoadArtworkDataURL(a.metadataContext(), rawURL)
}

func (a *App) LoadSeasonDetails(providerName, id string) ([]SeasonDetail, error) {
	return a.metadata.LoadSeasonDetails(a.metadataContext(), providerName, id, a.metadataCredential(providerName))
}

func (a *App) LoadSeasons(providerName, id string) ([]int, error) {
	return a.metadata.LoadSeasons(a.metadataContext(), providerName, id, a.metadataCredential(providerName))
}

func (a *App) LoadEpisodeGroupCatalog(providerName, id string) (EpisodeGroupCatalog, error) {
	return a.metadata.LoadEpisodeGroupCatalog(a.metadataContext(), providerName, id, a.metadataCredential(providerName))
}

func (a *App) LoadEpisodeGroups(providerName, id string) ([]EpisodeGroupSummary, error) {
	return a.metadata.LoadEpisodeGroups(a.metadataContext(), providerName, id, a.metadataCredential(providerName))
}

func (a *App) LoadSeasonDetailsWithEpisodeGroup(providerName, id, episodeGroupID string) ([]SeasonDetail, error) {
	return a.metadata.LoadSeasonDetailsWithEpisodeGroup(a.metadataContext(), providerName, id, episodeGroupID, a.metadataCredential(providerName))
}

func (a *App) LoadEpisodesWithEpisodeGroup(providerName, id string, season int, episodeGroupID string) ([]EpisodeInfo, error) {
	return a.metadata.LoadEpisodesWithEpisodeGroup(a.metadataContext(), providerName, id, season, episodeGroupID, a.metadataCredential(providerName))
}

// LoadShowEpisodeGroup reads one TMDB Episode Group structure and its episodes without mutating app state.
func (a *App) LoadShowEpisodeGroup(providerName, id, groupID string, forceRefresh bool) (metadata.ShowEpisodeGroupDetails, error) {
	return a.metadata.LoadShowEpisodeGroupWithCredential(a.metadataContext(), providerName, id, groupID, a.metadataCredential(providerName), forceRefresh)
}

func sanitize(v string) string {
	bad := regexp.MustCompile(`[<>:"/\|?*]`)
	v = bad.ReplaceAllString(v, "")
	v = regexp.MustCompile(`\s+`).ReplaceAllString(v, " ")
	return strings.Trim(v, " .-")
}

func cleanRenderedFilename(name string) string {
	extension := filepath.Ext(name)
	stem := strings.TrimSuffix(name, extension)
	stem = strings.TrimSpace(strings.TrimRight(stem, " .-_–—"))
	stem = sanitize(stem)
	if stem == "" {
		return sanitize(name)
	}
	return stem + extension
}

func dottedFilenamePart(v string) string {
	v = sanitize(v)
	v = regexp.MustCompile(`[^\p{L}\p{N}]+`).ReplaceAllString(v, ".")
	v = regexp.MustCompile(`\.{2,}`).ReplaceAllString(v, ".")
	return strings.Trim(v, ".")
}
func filenameTemplateHasToken(format, name string) bool {
	rx := regexp.MustCompile(`\{` + regexp.QuoteMeta(name) + `(?::\d+)?\}`)
	return rx.MatchString(format)
}

func filenameEpisodeSuffix(values map[string]string, base int, width int, absolute bool, format string) string {
	part := strings.ToLower(strings.TrimSpace(values["episode_part"]))
	version, _ := strconv.Atoi(values["version"])
	endKey := "episode_end"
	if absolute {
		endKey = "absolute_episode_end"
	}
	end, _ := strconv.Atoi(values[endKey])
	suffix := ""
	if part != "" && !filenameTemplateHasToken(format, "episode_part") {
		suffix += part
	}
	if end > base && !filenameTemplateHasToken(format, endKey) {
		if width == 0 {
			width = 2
		}
		marker := "E"
		if absolute {
			marker = ""
		}
		suffix += "-" + marker + fmt.Sprintf("%0*d", width, end)
	}
	if version > 1 && !filenameTemplateHasToken(format, "version") {
		suffix += "v" + strconv.Itoa(version)
	}
	return suffix
}

func renderFilenameTemplate(format string, values map[string]string, season, episode int) string {
	rx := regexp.MustCompile(`\{([A-Za-z_][A-Za-z0-9_]*)(?::(\d+))?\}`)
	return rx.ReplaceAllStringFunc(format, func(token string) string {
		m := rx.FindStringSubmatch(token)
		name := m[1]
		width := 0
		if m[2] != "" {
			width, _ = strconv.Atoi(m[2])
		}
		switch name {
		case "title", "series_title":
			return values["series_title"]
		case "episodeTitle", "episode_title":
			return values["episode_title"]
		case "season":
			if width == 0 {
				width = 2
			}
			return fmt.Sprintf("%0*d", width, season)
		case "episode":
			if width == 0 {
				width = 2
			}
			return fmt.Sprintf("%0*d", width, episode) + filenameEpisodeSuffix(values, episode, width, false, format)
		case "episode_end":
			end, _ := strconv.Atoi(values["episode_end"])
			if end <= 0 {
				return ""
			}
			if width == 0 {
				width = 2
			}
			return fmt.Sprintf("%0*d", width, end)
		case "episode_part":
			return values["episode_part"]
		case "version":
			version, _ := strconv.Atoi(values["version"])
			if version <= 1 {
				return ""
			}
			return "v" + strconv.Itoa(version)
		case "absolute_episode":
			absolute, _ := strconv.Atoi(values["absolute_episode"])
			if absolute <= 0 {
				return token
			}
			rendered := strconv.Itoa(absolute)
			if width > 0 {
				rendered = fmt.Sprintf("%0*d", width, absolute)
			}
			if !filenameTemplateHasToken(format, "episode") {
				rendered += filenameEpisodeSuffix(values, absolute, width, true, format)
			}
			return rendered
		case "absolute_episode_end":
			end, _ := strconv.Atoi(values["absolute_episode_end"])
			if end <= 0 {
				return ""
			}
			if width == 0 {
				return strconv.Itoa(end)
			}
			return fmt.Sprintf("%0*d", width, end)
		case "year", "provider", "type", "language", "extension":
			return values[name]
		default:
			return token
		}
	})
}

func (a *App) BuildPreview(
	rows []FileRow,
	title string,
	season int,
	first int,
	format string,
	quotes bool,
) []FileRow {
	if season < 1 {
		season = 1
	}

	if first < 1 {
		first = 1
	}
	if first > 9999 {
		first = 9999
	}

	format = strings.TrimSpace(format)
	if format == "" {
		for index := range rows {
			rows[index].NewName = rows[index].Original
		}
		return rows
	}

	dottedFormat := format == "{title}.S{season}E{episode}.{episodeTitle}"
	title = sanitize(title)
	if dottedFormat {
		title = dottedFilenamePart(title)
	}

	if len(rows) == 0 {
		return rows
	}

	distinctSeasons := map[int]bool{}
	for index := range rows {
		if rows[index].DetectedSeason > 0 {
			distinctSeasons[rows[index].DetectedSeason] = true
		}
	}
	multiSeason := len(distinctSeasons) > 1

	baseDetectedEpisode := 0

	for index := range rows {
		detectedEpisode := rows[index].DetectedEpisode

		// Compatibility with rows created before DetectedEpisode existed.
		if detectedEpisode < 1 {
			detectedEpisode = rows[index].Episode
		}

		if detectedEpisode > 0 {
			baseDetectedEpisode = detectedEpisode
			break
		}
	}

	if baseDetectedEpisode < 1 {
		baseDetectedEpisode = 1
	}
	maxDetectedEpisode := baseDetectedEpisode
	for index := range rows {
		detectedEpisode := rows[index].DetectedEpisode
		if detectedEpisode < 1 {
			detectedEpisode = rows[index].Episode
		}
		if detectedEpisode > maxDetectedEpisode {
			maxDetectedEpisode = detectedEpisode
		}
	}
	maxFirstEpisode := 9999 - (maxDetectedEpisode - baseDetectedEpisode)
	if maxFirstEpisode < 1 {
		maxFirstEpisode = 1
	}
	if first > maxFirstEpisode {
		first = maxFirstEpisode
	}

	for index := range rows {
		detectedEpisode := rows[index].DetectedEpisode

		if detectedEpisode < 1 {
			detectedEpisode = rows[index].Episode
		}

		if detectedEpisode < 1 {
			detectedEpisode = baseDetectedEpisode + index
		}

		rows[index].DetectedEpisode = detectedEpisode

		/*
			Preserve gaps between detected episodes.

			Detected 15, 16, 18 with first=15 becomes 15, 16, 18.
			Detected 15, 16, 18 with first=1 becomes 1, 2, 4.
		*/
		episodeNumber := detectedEpisode
		if !multiSeason {
			episodeNumber =
				first +
					(detectedEpisode - baseDetectedEpisode)
		}

		if episodeNumber < 1 {
			episodeNumber = 1
		}

		rows[index].Episode = episodeNumber

		episodeTitle :=
			strings.TrimSpace(
				rows[index].EpisodeTitle,
			)

		if episodeTitle == "" ||
			regexp.MustCompile(
				`(?i)^Episode\s+\d+$`,
			).MatchString(episodeTitle) {
			episodeTitle =
				"Episode " +
					strconv.Itoa(episodeNumber)
		}

		// Normalize decorative terminal part markers before removing leftover separators.
		episodeTitle = strings.TrimSpace(strings.TrimRight(episodeTitle, "-–— "))
		episodeTitle = regexp.MustCompile(
			`\s*-\s*([IVXLCDM]+|\d+)\s*-?\s*$`,
		).ReplaceAllString(episodeTitle, " $1")
		episodeTitle = strings.TrimSpace(strings.TrimRight(episodeTitle, "-–— "))

		rows[index].EpisodeTitle = episodeTitle

		formattedEpisodeTitle := episodeTitle
		if dottedFormat {
			formattedEpisodeTitle = dottedFilenamePart(formattedEpisodeTitle)
		}

		if quotes && formattedEpisodeTitle != "" {
			formattedEpisodeTitle =
				"“" + formattedEpisodeTitle + "”"
		}

		extension := strings.TrimPrefix(strings.ToLower(filepath.Ext(rows[index].Original)), ".")
		if extension == "" {
			extension = "mkv"
		}
		if strings.Contains(format, "{absolute_episode") && rows[index].AbsoluteEpisode <= 0 {
			// An unresolved token must never become a literal filename target.
			rows[index].NewName = rows[index].Original
			for sidecarIndex := range rows[index].SubtitleSidecars {
				rows[index].SubtitleSidecars[sidecarIndex].NewName = rows[index].SubtitleSidecars[sidecarIndex].Original
			}
			continue
		}
		values := map[string]string{"series_title": title, "episode_title": formattedEpisodeTitle, "year": sanitize(rows[index].TemplateYear), "provider": sanitize(rows[index].TemplateProvider), "type": sanitize(rows[index].TemplateType), "language": sanitize(rows[index].TemplateLanguage), "extension": extension, "absolute_episode": strconv.Itoa(rows[index].AbsoluteEpisode), "episode_end": strconv.Itoa(rows[index].EpisodeEnd), "absolute_episode_end": strconv.Itoa(rows[index].AbsoluteEpisodeEnd), "episode_part": rows[index].EpisodePart, "version": strconv.Itoa(rows[index].ReleaseVersion)}
		effectiveSeason := season
		if rows[index].DetectedSeason > 0 {
			effectiveSeason = rows[index].DetectedSeason
		}
		name := renderFilenameTemplate(format, values, effectiveSeason, episodeNumber)
		if strings.Contains(format, "{extension}") {
			rows[index].NewName = cleanRenderedFilename(name)
		} else {
			rows[index].NewName = cleanRenderedFilename(name + "." + extension)
		}
		if rows[index].SubtitleOnly {
			base := strings.TrimSuffix(rows[index].NewName, filepath.Ext(rows[index].NewName))
			lang := rows[index].SubtitleLanguage
			if lang == "" {
				lang = "und"
			}
			suffix := "." + lang
			if rows[index].SubtitleFlags != "" {
				suffix += "." + rows[index].SubtitleFlags
			}
			rows[index].NewName = base + suffix + strings.ToLower(filepath.Ext(rows[index].Original))
		}
		videoBase := strings.TrimSuffix(rows[index].NewName, filepath.Ext(rows[index].NewName))
		for sidecarIndex := range rows[index].SubtitleSidecars {
			sidecar := &rows[index].SubtitleSidecars[sidecarIndex]
			suffix := "." + sidecar.Language
			if sidecar.Flags != "" {
				suffix += "." + sidecar.Flags
			}
			sidecar.NewName = videoBase + suffix + strings.ToLower(filepath.Ext(sidecar.Original))
		}
	}

	return rows
}

var folderTemplateToken = regexp.MustCompile(`\{([A-Za-z_][A-Za-z0-9_]*)(?::(\d+))?\}`)
var windowsDriveAbsolute = regexp.MustCompile(`^[A-Za-z]:[\\/]`)

func renderFolderTemplate(format string, values map[string]string, season int) (string, error) {
	format = strings.TrimSpace(format)
	if format == "" {
		return "", errors.New("enter a folder template")
	}
	if filepath.IsAbs(format) || filepath.VolumeName(format) != "" || windowsDriveAbsolute.MatchString(format) || strings.HasPrefix(format, "/") || strings.HasPrefix(format, `\`) {
		return "", errors.New("folder template must be relative to the selected folder")
	}
	unresolved := ""
	rendered := folderTemplateToken.ReplaceAllStringFunc(format, func(token string) string {
		match := folderTemplateToken.FindStringSubmatch(token)
		name, width := match[1], 0
		if match[2] != "" {
			width, _ = strconv.Atoi(match[2])
		}
		switch name {
		case "title", "series_title":
			return values["series_title"]
		case "season":
			if width == 0 {
				width = 2
			}
			return fmt.Sprintf("%0*d", width, season)
		case "year", "provider", "type", "language":
			return values[name]
		default:
			unresolved = token
			return token
		}
	})
	if unresolved != "" {
		return "", fmt.Errorf("unsupported folder token: %s", unresolved)
	}
	rendered = strings.ReplaceAll(rendered, `\`, `/`)
	parts := strings.Split(rendered, "/")
	cleaned := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" || part == "." {
			continue
		}
		if part == ".." {
			return "", errors.New("folder template cannot leave the selected folder")
		}
		part = sanitize(part)
		if part == "" || part == "." || part == ".." {
			return "", errors.New("folder template contains an invalid folder name")
		}
		cleaned = append(cleaned, part)
	}
	if len(cleaned) == 0 {
		return "", errors.New("folder template must create at least one folder")
	}
	return filepath.Join(cleaned...), nil
}

var uncSharePrefixPattern = regexp.MustCompile(`^(?:\\\\|//)[^\\/]+[\\/][^\\/]+(?:[\\/]|$)`)

func directoryTailSegments(dir string) []string {
	trimmed := strings.TrimSpace(dir)
	if trimmed == "" || trimmed == "." {
		return nil
	}
	normalized := strings.ReplaceAll(trimmed, `\`, `/`)
	if vol := filepath.VolumeName(filepath.Clean(trimmed)); vol != "" {
		volSlash := strings.ReplaceAll(vol, `\`, `/`)
		normalized = strings.TrimPrefix(normalized, volSlash)
	} else if match := uncSharePrefixPattern.FindString(normalized); match != "" {
		normalized = normalized[len(match):]
	} else if len(normalized) >= 2 && ((normalized[0] >= 'A' && normalized[0] <= 'Z') || (normalized[0] >= 'a' && normalized[0] <= 'z')) && normalized[1] == ':' && (len(normalized) == 2 || normalized[2] == '/') {
		normalized = normalized[2:]
	}
	normalized = strings.Trim(normalized, "/")
	if normalized == "" {
		return nil
	}
	parts := strings.Split(normalized, "/")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" && part != "." {
			out = append(out, part)
		}
	}
	return out
}

func splitRelativeSegments(relative string) []string {
	normalized := strings.ReplaceAll(strings.TrimSpace(relative), `\`, `/`)
	if normalized == "" || normalized == "." {
		return nil
	}
	parts := strings.Split(normalized, "/")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" && part != "." {
			out = append(out, part)
		}
	}
	return out
}

func folderSegmentOverlap(rootSegments, relSegments []string) int {
	maxOverlap := len(rootSegments)
	if len(relSegments) < maxOverlap {
		maxOverlap = len(relSegments)
	}
	for overlap := maxOverlap; overlap > 0; overlap-- {
		matched := true
		rootOffset := len(rootSegments) - overlap
		for i := 0; i < overlap; i++ {
			if !strings.EqualFold(rootSegments[rootOffset+i], relSegments[i]) {
				matched = false
				break
			}
		}
		if matched {
			return overlap
		}
	}
	return 0
}

func organizedDestinationDirectory(root, relative string) string {
	root = filepath.Clean(root)
	rootSegments := directoryTailSegments(root)
	relSegments := splitRelativeSegments(relative)
	if len(relSegments) == 0 {
		return root
	}
	overlap := folderSegmentOverlap(rootSegments, relSegments)
	if overlap >= len(relSegments) {
		return root
	}
	return filepath.Join(append([]string{root}, relSegments[overlap:]...)...)
}

func sameCleanPath(left, right string) bool {
	return strings.EqualFold(filepath.Clean(left), filepath.Clean(right))
}

func (a *App) watcherActiveFor(folder string) bool {
	a.watcherMu.Lock()
	watcher := a.watcher
	a.watcherMu.Unlock()
	return watcher != nil && sameCleanPath(watcher.Folder(), folder)
}

func validateDestinationDirectory(root, destination string, lstat func(string) (os.FileInfo, error)) (string, string, error) {
	trimmedRoot := strings.TrimSpace(root)
	trimmedDest := strings.TrimSpace(destination)
	if trimmedRoot == "" || trimmedDest == "" {
		return "", "", errors.New("destination folder must stay inside the selected folder")
	}
	absRoot, err := filepath.Abs(filepath.Clean(trimmedRoot))
	if err != nil {
		return "", "", err
	}
	absDest, err := filepath.Abs(filepath.Clean(trimmedDest))
	if err != nil {
		return "", "", err
	}
	relative, err := filepath.Rel(absRoot, absDest)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
		return "", "", errors.New("destination folder must stay inside the selected folder")
	}
	validatedRoot, err := libraryscan.ValidateRoot(absRoot)
	if err != nil {
		return "", "", err
	}
	validatedDest := filepath.Join(validatedRoot, relative)
	if lstat == nil {
		lstat = os.Lstat
	}
	current := validatedRoot
	for _, part := range strings.Split(relative, string(os.PathSeparator)) {
		if part == "" || part == "." {
			continue
		}
		current = filepath.Join(current, part)
		info, statErr := lstat(current)
		if os.IsNotExist(statErr) {
			break
		}
		if statErr != nil {
			return "", "", statErr
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return "", "", errors.New("path cannot traverse a symbolic link, junction, or reparse point")
		}
		if err := libraryscan.ValidateExistingPathComponents(validatedRoot, current); err != nil {
			return "", "", err
		}
		if !info.IsDir() {
			return "", "", fmt.Errorf("destination path is not a folder: %s", filepath.Base(current))
		}
	}
	return validatedRoot, validatedDest, nil
}

type createdDirectoryRecord struct {
	path string
	info os.FileInfo
}

func createdDirectoryPaths(records []createdDirectoryRecord) []string {
	if len(records) == 0 {
		return nil
	}
	paths := make([]string, len(records))
	for i, record := range records {
		paths[i] = record.path
	}
	return paths
}

func ensureDestinationDirectory(root, destination string) ([]string, error) {
	return ensureDestinationDirectoryWithLstat(root, destination, os.Lstat)
}

func ensureDestinationDirectoryWithLstat(root, destination string, lstat func(string) (os.FileInfo, error)) ([]string, error) {
	records, err := ensureDestinationDirectoryWithFS(root, destination, directRenameFS{lstat: lstat})
	return createdDirectoryPaths(records), err
}

func ensureDestinationDirectoryWithFS(root, destination string, fs directRenameFS) ([]createdDirectoryRecord, error) {
	lstat := fs.lstat
	if lstat == nil {
		lstat = os.Lstat
	}
	mkdir := fs.mkdir
	if mkdir == nil {
		mkdir = os.Mkdir
	}
	validatedRoot, validatedDest, err := validateDestinationDirectory(root, destination, lstat)
	if err != nil {
		return nil, err
	}
	relative, err := filepath.Rel(validatedRoot, validatedDest)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
		return nil, errors.New("destination folder must stay inside the selected folder")
	}
	created := []createdDirectoryRecord{}
	current := validatedRoot
	for _, part := range strings.Split(relative, string(os.PathSeparator)) {
		if part == "" || part == "." {
			continue
		}
		current = filepath.Join(current, part)
		info, statErr := lstat(current)
		if statErr == nil {
			if info.Mode()&os.ModeSymlink != 0 {
				return created, errors.New("path cannot traverse a symbolic link, junction, or reparse point")
			}
			if err := libraryscan.ValidateExistingPathComponents(validatedRoot, current); err != nil {
				return created, err
			}
			if !info.IsDir() {
				return created, fmt.Errorf("destination path is not a folder: %s", filepath.Base(current))
			}
			continue
		}
		if !os.IsNotExist(statErr) {
			return created, statErr
		}
		if mkdirErr := mkdir(current, 0755); mkdirErr != nil {
			return created, mkdirErr
		}
		createdInfo, captureErr := lstat(current)
		if captureErr != nil {
			// Preserve the created path without an ownership record so cleanup fails closed.
			created = append(created, createdDirectoryRecord{path: current})
			return created, fmt.Errorf("capture created directory identity for %s: %w", filepath.Base(current), captureErr)
		}
		if createdInfo.Mode()&os.ModeSymlink != 0 {
			created = append(created, createdDirectoryRecord{path: current})
			return created, fmt.Errorf("created directory became unsafe: %s", filepath.Base(current))
		}
		if valErr := libraryscan.ValidateExistingPathComponents(validatedRoot, current); valErr != nil {
			created = append(created, createdDirectoryRecord{path: current})
			return created, fmt.Errorf("verify created directory %s: %w", filepath.Base(current), valErr)
		}
		if !createdInfo.IsDir() {
			created = append(created, createdDirectoryRecord{path: current})
			return created, fmt.Errorf("created path is not a folder: %s", filepath.Base(current))
		}
		// Eagerly populate cached file identity on Windows before any external replacement.
		_ = os.SameFile(createdInfo, createdInfo)
		created = append(created, createdDirectoryRecord{path: current, info: createdInfo})
	}
	return created, nil
}

// cleanupCreatedDirectories mitigates TOCTOU races with path-based validation and os.SameFile
// ownership checks; it does not provide kernel-atomic directory-handle containment.
func cleanupCreatedDirectories(root string, records []createdDirectoryRecord, fs directRenameFS, requireOwnership bool) []string {
	if len(records) == 0 {
		return nil
	}
	lstat := fs.lstat
	if lstat == nil {
		lstat = os.Lstat
	}
	readDir := fs.readDir
	if readDir == nil {
		readDir = os.ReadDir
	}
	remove := fs.remove
	if remove == nil {
		remove = os.Remove
	}

	warnings := []string{}
	for index := len(records) - 1; index >= 0; index-- {
		rec := records[index]
		cleanPath := filepath.Clean(rec.path)
		if strings.TrimSpace(cleanPath) == "" || cleanPath == "." {
			continue
		}
		validatedRoot, rootErr := libraryscan.ValidateRoot(strings.TrimSpace(root))
		if rootErr != nil {
			warnings = append(warnings, fmt.Sprintf("skip unsafe cleanup root for %s: %v", cleanPath, rootErr))
			continue
		}
		absTarget, absErr := filepath.Abs(cleanPath)
		if absErr != nil {
			warnings = append(warnings, fmt.Sprintf("inspect created directory %s: %v", cleanPath, absErr))
			continue
		}
		relative, relErr := filepath.Rel(validatedRoot, absTarget)
		if relErr != nil || relative == "." || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
			warnings = append(warnings, fmt.Sprintf("skip directory outside selected folder: %s", cleanPath))
			continue
		}

		current := validatedRoot
		parts := strings.Split(relative, string(os.PathSeparator))
		skipEntry := false
		for _, part := range parts[:len(parts)-1] {
			if part == "" || part == "." {
				continue
			}
			current = filepath.Join(current, part)
			ancInfo, ancErr := lstat(current)
			if os.IsNotExist(ancErr) {
				skipEntry = true
				break
			}
			if ancErr != nil {
				warnings = append(warnings, fmt.Sprintf("inspect parent directory %s: %v", current, ancErr))
				skipEntry = true
				break
			}
			if ancInfo.Mode()&os.ModeSymlink != 0 {
				warnings = append(warnings, fmt.Sprintf("skip cleanup under unsafe path %s: path cannot traverse a symbolic link, junction, or reparse point", cleanPath))
				skipEntry = true
				break
			}
			if valErr := libraryscan.ValidateExistingPathComponents(validatedRoot, current); valErr != nil {
				warnings = append(warnings, fmt.Sprintf("skip cleanup under unsafe path %s: %v", cleanPath, valErr))
				skipEntry = true
				break
			}
			if !ancInfo.IsDir() {
				warnings = append(warnings, fmt.Sprintf("skip cleanup under non-folder parent %s", current))
				skipEntry = true
				break
			}
		}
		if skipEntry {
			continue
		}

		curInfo, statErr := lstat(absTarget)
		if os.IsNotExist(statErr) {
			continue
		}
		if statErr != nil {
			warnings = append(warnings, fmt.Sprintf("inspect created directory %s: %v", cleanPath, statErr))
			continue
		}
		if curInfo.Mode()&os.ModeSymlink != 0 {
			warnings = append(warnings, fmt.Sprintf("skip unowned or unsafe path %s: path cannot traverse a symbolic link, junction, or reparse point", cleanPath))
			continue
		}
		if valErr := libraryscan.ValidateExistingPathComponents(validatedRoot, absTarget); valErr != nil {
			warnings = append(warnings, fmt.Sprintf("skip unowned or unsafe path %s: %v", cleanPath, valErr))
			continue
		}
		if !curInfo.IsDir() {
			warnings = append(warnings, fmt.Sprintf("skip non-folder path at %s", cleanPath))
			continue
		}
		if requireOwnership {
			if rec.info == nil {
				warnings = append(warnings, fmt.Sprintf("skip directory without recorded ownership %s", cleanPath))
				continue
			}
			if !os.SameFile(rec.info, curInfo) {
				warnings = append(warnings, fmt.Sprintf("skip replaced directory %s", cleanPath))
				continue
			}
		}

		entries, readErr := readDir(absTarget)
		if os.IsNotExist(readErr) {
			continue
		}
		if readErr != nil {
			warnings = append(warnings, fmt.Sprintf("inspect created directory %s: %v", cleanPath, readErr))
			continue
		}
		if len(entries) != 0 {
			continue
		}
		if rmErr := remove(absTarget); rmErr != nil && !os.IsNotExist(rmErr) {
			if postEntries, postErr := readDir(absTarget); postErr == nil && len(postEntries) != 0 {
				continue
			}
			warnings = append(warnings, fmt.Sprintf("remove empty directory %s: %v", cleanPath, rmErr))
		}
	}
	return warnings
}

func appendDirectoryCleanupWarnings(err error, warnings []string) error {
	if len(warnings) == 0 {
		return err
	}
	return fmt.Errorf("%w (directory cleanup warnings: %s)", err, strings.Join(warnings, "; "))
}

func removeCreatedEmptyDirectories(created []string) {
	fs := defaultDirectRenameFS()
	for index := len(created) - 1; index >= 0; index-- {
		cleanPath := filepath.Clean(created[index])
		if strings.TrimSpace(cleanPath) == "" || cleanPath == "." {
			continue
		}
		parentRoot := filepath.Dir(cleanPath)
		_ = cleanupCreatedDirectories(parentRoot, []createdDirectoryRecord{{path: cleanPath}}, fs, false)
	}
}

const directTempPathAttempts = 1000

var windowsDrivePrefixPattern = regexp.MustCompile(`^[A-Za-z]:`)

type directEntryState int

const (
	directStatePlanned directEntryState = iota
	directStateStaged
	directStateFinalized
	directStateRolledBack
)

type directRenameEntry struct {
	pair            RenamePair
	tempPath        string
	placeholderInfo os.FileInfo
	state           directEntryState
}

type directRenameFS struct {
	lstat           func(path string) (os.FileInfo, error)
	rename          func(oldPath, newPath string) error
	remove          func(path string) error
	createExclusive func(path string) (os.FileInfo, error)
	tempCandidate   func(dir string, index, attempt int) (string, error)
	sameVolume      func(srcPath, dstPath string) (bool, error)
	startWatcher    func(dir string) error
	validateTarget  func(target string) error
	mkdir           func(path string, perm os.FileMode) error
	readDir         func(path string) ([]os.DirEntry, error)
}

func defaultTempCandidate(dir string, index, attempt int) (string, error) {
	var token [16]byte
	if _, err := rand.Read(token[:]); err != nil {
		return "", fmt.Errorf("generate temporary filename token: %w", err)
	}
	return filepath.Join(dir, fmt.Sprintf(".rensaku-tmp-%s-%d-%d.tmp", hex.EncodeToString(token[:]), index, attempt)), nil
}

func defaultCreateExclusive(path string) (os.FileInfo, error) {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return nil, err
	}
	closeErr := file.Close()
	info, statErr := os.Lstat(path)
	if closeErr != nil {
		if statErr == nil {
			_ = os.Remove(path)
		}
		return nil, closeErr
	}
	if statErr != nil {
		_ = os.Remove(path)
		return nil, statErr
	}
	return info, nil
}

func pathVolumeName(path string) string {
	cleaned := strings.TrimSpace(path)
	if m := windowsDrivePrefixPattern.FindString(cleaned); m != "" {
		return strings.ToUpper(m)
	}
	if m := uncSharePrefixPattern.FindString(cleaned); m != "" {
		return strings.ToUpper(strings.TrimRight(strings.ReplaceAll(m, `/`, `\`), `\`))
	}
	return strings.ToUpper(filepath.VolumeName(cleaned))
}

func deviceID(info os.FileInfo) (uint64, bool) {
	if info == nil || info.Sys() == nil {
		return 0, false
	}
	value := reflect.ValueOf(info.Sys())
	if value.Kind() == reflect.Ptr {
		if value.IsNil() {
			return 0, false
		}
		value = value.Elem()
	}
	if value.Kind() != reflect.Struct {
		return 0, false
	}
	field := value.FieldByName("Dev")
	if !field.IsValid() {
		return 0, false
	}
	switch field.Kind() {
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return field.Uint(), true
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return uint64(field.Int()), true
	default:
		return 0, false
	}
}

func compareNonHostVolumes(srcPath, dstPath, srcHostVol, dstHostVol string) (bool, bool) {
	srcRawVol := pathVolumeName(srcPath)
	dstRawVol := pathVolumeName(dstPath)
	// On non-Windows hosts, filepath.VolumeName returns "" for Windows drive/UNC syntax
	// and filepath.Clean/Dir would collapse backslash paths to ".".
	if (srcRawVol != "" || dstRawVol != "") && srcHostVol == "" && dstHostVol == "" {
		return srcRawVol == dstRawVol, true
	}
	return false, false
}

func nearestExistingAncestor(dir string, lstat func(string) (os.FileInfo, error)) (string, bool, error) {
	current := filepath.Clean(dir)
	for {
		if _, err := lstat(current); err == nil {
			return current, true, nil
		} else if !os.IsNotExist(err) {
			return current, false, err
		}
		parent := filepath.Dir(current)
		if parent == current {
			return current, false, nil
		}
		current = parent
	}
}

func defaultSameVolume(srcPath, dstPath string, lstat func(string) (os.FileInfo, error)) (bool, error) {
	srcRawVol := pathVolumeName(srcPath)
	dstRawVol := pathVolumeName(dstPath)
	if same, handled := compareNonHostVolumes(srcPath, dstPath, filepath.VolumeName(srcPath), filepath.VolumeName(dstPath)); handled {
		return same, nil
	}

	srcClean := filepath.Clean(srcPath)
	dstClean := filepath.Clean(dstPath)
	if srcRawVol == "" {
		abs, err := filepath.Abs(srcClean)
		if err != nil {
			return false, err
		}
		srcClean = abs
		srcRawVol = pathVolumeName(srcClean)
	}
	if dstRawVol == "" {
		abs, err := filepath.Abs(dstClean)
		if err != nil {
			return false, err
		}
		dstClean = abs
		dstRawVol = pathVolumeName(dstClean)
	}

	srcDir := filepath.Dir(srcClean)
	dstDir := filepath.Dir(dstClean)
	srcAnchor, srcExists, srcAnchorErr := nearestExistingAncestor(srcDir, lstat)
	if srcAnchorErr != nil {
		return false, srcAnchorErr
	}
	dstAnchor, dstExists, dstAnchorErr := nearestExistingAncestor(dstDir, lstat)
	if dstAnchorErr != nil {
		return false, dstAnchorErr
	}

	srcResolved := srcAnchor
	if srcExists {
		if resolved, err := filepath.EvalSymlinks(srcAnchor); err == nil {
			srcResolved = resolved
		} else if !os.IsNotExist(err) {
			return false, err
		}
	}
	dstResolved := dstAnchor
	if dstExists {
		if resolved, err := filepath.EvalSymlinks(dstAnchor); err == nil {
			dstResolved = resolved
		} else if !os.IsNotExist(err) {
			return false, err
		}
	}

	srcVol := pathVolumeName(srcResolved)
	if srcVol == "" {
		srcVol = srcRawVol
	}
	dstVol := pathVolumeName(dstResolved)
	if dstVol == "" {
		dstVol = dstRawVol
	}
	if srcVol != "" || dstVol != "" {
		if srcVol != dstVol {
			return false, nil
		}
	}

	if srcExists && dstExists {
		srcInfo, srcErr := lstat(srcResolved)
		if srcErr != nil && !os.IsNotExist(srcErr) {
			return false, srcErr
		}
		dstInfo, dstErr := lstat(dstResolved)
		if dstErr != nil && !os.IsNotExist(dstErr) {
			return false, dstErr
		}
		if srcErr == nil && dstErr == nil {
			srcDev, srcOK := deviceID(srcInfo)
			dstDev, dstOK := deviceID(dstInfo)
			if srcOK && dstOK && srcDev != dstDev {
				return false, nil
			}
		}
	}
	return true, nil
}

func defaultDirectRenameFS() directRenameFS {
	return directRenameFS{
		lstat:           os.Lstat,
		rename:          os.Rename,
		remove:          os.Remove,
		createExclusive: defaultCreateExclusive,
		tempCandidate:   defaultTempCandidate,
		sameVolume: func(srcPath, dstPath string) (bool, error) {
			return defaultSameVolume(srcPath, dstPath, os.Lstat)
		},
	}
}

func isCaseOnlySelfMatch(srcPath, dstPath string, srcInfo, dstInfo os.FileInfo) bool {
	if srcInfo == nil || dstInfo == nil {
		return false
	}
	return sameCleanPath(srcPath, dstPath) && os.SameFile(srcInfo, dstInfo)
}

func reserveUniqueTempPath(dir string, index int, fs directRenameFS) (string, os.FileInfo, error) {
	for attempt := 0; attempt < directTempPathAttempts; attempt++ {
		candidate, err := fs.tempCandidate(dir, index, attempt)
		if err != nil {
			return "", nil, err
		}
		if _, err := fs.lstat(candidate); err == nil {
			continue
		} else if !os.IsNotExist(err) {
			return "", nil, err
		}
		info, err := fs.createExclusive(candidate)
		if err == nil {
			return candidate, info, nil
		}
		if os.IsExist(err) {
			continue
		}
		return "", nil, err
	}
	return "", nil, errors.New("could not reserve a unique temporary filename")
}

func removeOwnedPlaceholder(path string, expectedInfo os.FileInfo, fs directRenameFS) bool {
	if path == "" {
		return true
	}
	curInfo, err := fs.lstat(path)
	if os.IsNotExist(err) {
		return true
	}
	if err != nil || expectedInfo == nil || !os.SameFile(expectedInfo, curInfo) {
		return false
	}
	if err := fs.remove(path); err != nil && !os.IsNotExist(err) {
		return false
	}
	return true
}

func verifyOwnedPlaceholder(path string, expectedInfo os.FileInfo, fs directRenameFS) error {
	curInfo, err := fs.lstat(path)
	if err != nil {
		return fmt.Errorf("verify temporary staging file %s: %w", filepath.Base(path), err)
	}
	if expectedInfo == nil || !os.SameFile(expectedInfo, curInfo) {
		return fmt.Errorf("temporary staging path changed before rename: %s", filepath.Base(path))
	}
	return nil
}

func uniquePaths(paths []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(paths))
	for _, p := range paths {
		trimmed := strings.TrimSpace(p)
		if trimmed == "" {
			continue
		}
		key := strings.ToLower(filepath.Clean(trimmed))
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, filepath.Clean(trimmed))
	}
	return out
}

func rollbackDirectEntries(entries []directRenameEntry, fs directRenameFS) ([]string, []string) {
	failures := []string{}
	artifacts := []string{}
	finalizedTargets := make(map[string]bool, len(entries))
	for i := range entries {
		if entries[i].state == directStateFinalized {
			finalizedTargets[strings.ToLower(filepath.Clean(entries[i].pair.New))] = true
		}
	}

	// Phase 1: vacate finalized targets into fresh exclusively reserved temps in their own directory.
	for i := len(entries) - 1; i >= 0; i-- {
		entry := &entries[i]
		if entry.state != directStateFinalized {
			continue
		}
		oldKey := strings.ToLower(filepath.Clean(entry.pair.Old))
		if _, err := fs.lstat(entry.pair.Old); err == nil {
			if !finalizedTargets[oldKey] {
				failures = append(failures, fmt.Sprintf("%s -> %s: rollback destination is occupied", entry.pair.New, entry.pair.Old))
				artifacts = append(artifacts, entry.pair.New)
				continue
			}
		} else if !os.IsNotExist(err) {
			failures = append(failures, fmt.Sprintf("%s -> %s: %v", entry.pair.New, entry.pair.Old, err))
			artifacts = append(artifacts, entry.pair.New)
			continue
		}
		recoveryTemp, recInfo, err := reserveUniqueTempPath(filepath.Dir(entry.pair.New), len(entries)+i, fs)
		if err != nil {
			failures = append(failures, fmt.Sprintf("%s -> %s: reserve recovery temp: %v", entry.pair.New, entry.pair.Old, err))
			artifacts = append(artifacts, entry.pair.New)
			continue
		}
		if err := verifyOwnedPlaceholder(recoveryTemp, recInfo, fs); err != nil {
			if !removeOwnedPlaceholder(recoveryTemp, recInfo, fs) {
				artifacts = append(artifacts, recoveryTemp)
			}
			failures = append(failures, fmt.Sprintf("%s -> %s: %v", entry.pair.New, entry.pair.Old, err))
			artifacts = append(artifacts, entry.pair.New)
			continue
		}
		if err := fs.rename(entry.pair.New, recoveryTemp); err != nil {
			if !removeOwnedPlaceholder(recoveryTemp, recInfo, fs) {
				artifacts = append(artifacts, recoveryTemp)
			}
			failures = append(failures, fmt.Sprintf("%s -> %s: restage for rollback: %v", entry.pair.New, entry.pair.Old, err))
			artifacts = append(artifacts, entry.pair.New)
			continue
		}
		entry.tempPath = recoveryTemp
		entry.placeholderInfo = recInfo
		entry.state = directStateStaged
	}

	// Phase 2: restore every staged entry back to its original path without overwriting intruders.
	for i := len(entries) - 1; i >= 0; i-- {
		entry := &entries[i]
		if entry.state != directStateStaged {
			continue
		}
		if _, err := fs.lstat(entry.pair.Old); err == nil {
			failures = append(failures, fmt.Sprintf("%s -> %s: rollback destination is occupied", entry.tempPath, entry.pair.Old))
			artifacts = append(artifacts, entry.tempPath)
			continue
		} else if !os.IsNotExist(err) {
			failures = append(failures, fmt.Sprintf("%s -> %s: %v", entry.tempPath, entry.pair.Old, err))
			artifacts = append(artifacts, entry.tempPath)
			continue
		}
		if err := fs.rename(entry.tempPath, entry.pair.Old); err != nil {
			failures = append(failures, fmt.Sprintf("%s -> %s: %v", entry.tempPath, entry.pair.Old, err))
			artifacts = append(artifacts, entry.tempPath)
			continue
		}
		entry.tempPath = ""
		entry.placeholderInfo = nil
		entry.state = directStateRolledBack
	}

	for i := range entries {
		if entries[i].tempPath != "" {
			if _, err := fs.lstat(entries[i].tempPath); err == nil || !os.IsNotExist(err) {
				artifacts = append(artifacts, entries[i].tempPath)
			}
		}
	}
	return failures, uniquePaths(artifacts)
}

func executeDirectPairs(pairs []RenamePair, fs directRenameFS) ([]directRenameEntry, error, []string, []string) {
	entries := make([]directRenameEntry, len(pairs))
	for i, pair := range pairs {
		entries[i] = directRenameEntry{pair: pair, state: directStatePlanned}
	}

	for i := range entries {
		entry := &entries[i]
		tempPath, placeholderInfo, err := reserveUniqueTempPath(filepath.Dir(entry.pair.Old), i, fs)
		if err != nil {
			failures, artifacts := rollbackDirectEntries(entries, fs)
			return entries, err, failures, artifacts
		}
		if err := verifyOwnedPlaceholder(tempPath, placeholderInfo, fs); err != nil {
			extra := []string{}
			if !removeOwnedPlaceholder(tempPath, placeholderInfo, fs) {
				extra = append(extra, tempPath)
			}
			failures, artifacts := rollbackDirectEntries(entries, fs)
			return entries, err, failures, uniquePaths(append(artifacts, extra...))
		}
		if err := fs.rename(entry.pair.Old, tempPath); err != nil {
			extra := []string{}
			if !removeOwnedPlaceholder(tempPath, placeholderInfo, fs) {
				extra = append(extra, tempPath)
			}
			failures, artifacts := rollbackDirectEntries(entries, fs)
			return entries, fmt.Errorf("stage %s: %w", filepath.Base(entry.pair.Old), err), failures, uniquePaths(append(artifacts, extra...))
		}
		entry.tempPath = tempPath
		entry.placeholderInfo = placeholderInfo
		entry.state = directStateStaged
	}

	for i := range entries {
		entry := &entries[i]
		if fs.validateTarget != nil {
			if err := fs.validateTarget(entry.pair.New); err != nil {
				failures, artifacts := rollbackDirectEntries(entries, fs)
				return entries, fmt.Errorf("revalidate target %s: %w", filepath.Base(entry.pair.New), err), failures, artifacts
			}
		}
		if _, err := fs.lstat(entry.pair.New); err == nil {
			failures, artifacts := rollbackDirectEntries(entries, fs)
			return entries, fmt.Errorf("final target became occupied: %s", filepath.Base(entry.pair.New)), failures, artifacts
		} else if !os.IsNotExist(err) {
			failures, artifacts := rollbackDirectEntries(entries, fs)
			return entries, err, failures, artifacts
		}
		if err := fs.rename(entry.tempPath, entry.pair.New); err != nil {
			failures, artifacts := rollbackDirectEntries(entries, fs)
			return entries, fmt.Errorf("finalize %s: %w", filepath.Base(entry.pair.New), err), failures, artifacts
		}
		entry.tempPath = ""
		entry.placeholderInfo = nil
		entry.state = directStateFinalized
	}

	return entries, nil, nil, nil
}

func (a *App) recordIncompleteDirectRecovery(action string, cause error, failures, artifacts []string) error {
	artifacts = uniquePaths(artifacts)
	parts := []string{fmt.Sprintf("%s failed and recovery is incomplete: %v", action, cause)}
	if len(failures) > 0 {
		parts = append(parts, "failures: "+strings.Join(failures, "; "))
	}
	if len(artifacts) > 0 {
		parts = append(parts, "remaining paths: "+strings.Join(artifacts, ", "))
	}
	parts = append(parts, "further direct Rename and Undo operations are blocked until resolved")
	message := strings.Join(parts, " | ")
	a.directRecoveryUnresolved = true
	a.directRecoveryMessage = message
	a.directRecoveryArtifacts = artifacts
	return errors.New(message)
}

func validatePairPreconditions(pair RenamePair, fs directRenameFS, missingErrPrefix, existsErrPrefix string) error {
	srcInfo, err := fs.lstat(pair.Old)
	if err != nil {
		if os.IsNotExist(err) && missingErrPrefix != "" {
			return fmt.Errorf("%s: %s", missingErrPrefix, filepath.Base(pair.Old))
		}
		return err
	}
	if !srcInfo.Mode().IsRegular() {
		return fmt.Errorf("source path is not a regular file: %s", filepath.Base(pair.Old))
	}
	sameVol, volErr := fs.sameVolume(pair.Old, pair.New)
	if volErr != nil {
		return volErr
	}
	if !sameVol {
		return fmt.Errorf("cannot move file across different filesystem volumes: %s", filepath.Base(pair.Old))
	}
	if dstInfo, dstErr := fs.lstat(pair.New); dstErr == nil {
		if !isCaseOnlySelfMatch(pair.Old, pair.New, srcInfo, dstInfo) {
			if existsErrPrefix != "" {
				return fmt.Errorf("%s: %s", existsErrPrefix, filepath.Base(pair.New))
			}
			return fmt.Errorf("target already exists: %s", filepath.Base(pair.New))
		}
	} else if !os.IsNotExist(dstErr) {
		return dstErr
	}
	return nil
}

func validateUniquePairs(pairs []RenamePair) error {
	plannedSources := make(map[string]bool, len(pairs))
	plannedDestinations := make(map[string]bool, len(pairs))
	for _, pair := range pairs {
		sourceKey := strings.ToLower(filepath.Clean(pair.Old))
		if plannedSources[sourceKey] {
			return errors.New("duplicate source file in rename plan: " + filepath.Base(pair.Old))
		}
		plannedSources[sourceKey] = true
		targetKey := strings.ToLower(filepath.Clean(pair.New))
		if plannedDestinations[targetKey] {
			return errors.New("duplicate target filename: " + filepath.Base(pair.New))
		}
		plannedDestinations[targetKey] = true
	}
	return nil
}

type plannedSidecarTarget struct {
	sidecar   SubtitleSidecar
	directory string
}

func availableConflictDestination(destination string, reserved map[string]bool, kind ...string) (string, error) {
	return availableConflictDestinationWithFS(destination, reserved, defaultDirectRenameFS(), kind...)
}

func availableConflictDestinationWithFS(destination string, reserved map[string]bool, fs directRenameFS, kind ...string) (string, error) {
	extension := filepath.Ext(destination)
	base := strings.TrimSuffix(destination, extension)
	if len(kind) > 0 && strings.EqualFold(strings.TrimSpace(kind[0]), "subtitle") {
		base, extension = libraryorganization.SplitSubtitleDestination(destination)
	}
	for index := 2; index < 10000; index++ {
		candidate := fmt.Sprintf("%s (%d)%s", base, index, extension)
		normalized := strings.ToLower(filepath.Clean(candidate))
		if reserved[normalized] {
			continue
		}
		if _, err := fs.lstat(candidate); os.IsNotExist(err) {
			return candidate, nil
		} else if err != nil {
			return "", err
		}
	}
	return "", errors.New("could not find an available numeric filename suffix")
}

// propagateSubtitleName replaces the leading video stem while keeping exact UTF-8 runes.
func propagateSubtitleName(initialVideoName, finalVideoName, sidecarName string) string {
	initialStem := strings.TrimSuffix(filepath.Base(initialVideoName), filepath.Ext(initialVideoName))
	finalStem := strings.TrimSuffix(filepath.Base(finalVideoName), filepath.Ext(finalVideoName))
	sidecarBase := filepath.Base(sidecarName)
	if initialStem != "" {
		prefix := initialStem + "."
		if strings.HasPrefix(sidecarBase, prefix) && len(sidecarBase) > len(prefix) {
			return finalStem + sidecarBase[len(initialStem):]
		}
		prefixRunes := []rune(prefix)
		sidecarRunes := []rune(sidecarBase)
		if len(sidecarRunes) > len(prefixRunes) {
			matched := true
			for i, want := range prefixRunes {
				if !strings.EqualFold(string(sidecarRunes[i]), string(want)) {
					matched = false
					break
				}
			}
			if matched {
				return finalStem + string(sidecarRunes[len(prefixRunes)-1:])
			}
		}
	}
	_, tail := libraryorganization.SplitSubtitleDestination(sidecarBase)
	return finalStem + tail
}

func availableConflictDestinationWithSidecars(destination, initialVideoName string, sidecars []plannedSidecarTarget, reserved map[string]bool, kind string) (string, error) {
	return availableConflictDestinationWithSidecarsFS(destination, initialVideoName, sidecars, reserved, kind, defaultDirectRenameFS())
}

func availableConflictDestinationWithSidecarsFS(destination, initialVideoName string, sidecars []plannedSidecarTarget, reserved map[string]bool, kind string, fs directRenameFS) (string, error) {
	if strings.EqualFold(strings.TrimSpace(kind), "subtitle") || len(sidecars) == 0 {
		return availableConflictDestinationWithFS(destination, reserved, fs, kind)
	}
	extension := filepath.Ext(destination)
	base := strings.TrimSuffix(destination, extension)
	for index := 2; index < 10000; index++ {
		videoCandidate := fmt.Sprintf("%s (%d)%s", base, index, extension)
		videoKey := strings.ToLower(filepath.Clean(videoCandidate))
		if reserved[videoKey] {
			continue
		}
		if _, err := fs.lstat(videoCandidate); err == nil {
			continue
		} else if !os.IsNotExist(err) {
			return "", err
		}

		finalVideoName := filepath.Base(videoCandidate)
		collision := false
		// Deduplicate candidates within this row so duplicate sibling subtitle tracks
		// do not reject an otherwise available video suffix.
		seenRowKeys := make(map[string]bool, len(sidecars))
		for _, item := range sidecars {
			propagatedName := propagateSubtitleName(initialVideoName, finalVideoName, item.sidecar.NewName)
			sidecarCandidate := filepath.Join(item.directory, propagatedName)
			if sameCleanPath(sidecarCandidate, item.sidecar.FullPath) {
				continue
			}
			sidecarKey := strings.ToLower(filepath.Clean(sidecarCandidate))
			if seenRowKeys[sidecarKey] {
				continue
			}
			seenRowKeys[sidecarKey] = true
			if reserved[sidecarKey] {
				collision = true
				break
			}
			if _, err := fs.lstat(sidecarCandidate); err == nil {
				collision = true
				break
			} else if !os.IsNotExist(err) {
				return "", err
			}
		}
		if !collision {
			return videoCandidate, nil
		}
	}
	return "", errors.New("could not find an available numeric filename suffix")
}

func (a *App) Rename(rows []FileRow, behavior string) (RenameResult, error) {
	return a.renameFiles(rows, behavior, "", 1, "")
}

func (a *App) RenameOrganized(rows []FileRow, behavior, folderTemplate string, season int, title string) (RenameResult, error) {
	return a.renameFiles(rows, behavior, folderTemplate, season, title)
}

func (a *App) renameFiles(rows []FileRow, behavior, folderTemplate string, season int, title string) (RenameResult, error) {
	return a.renameFilesWithFS(rows, behavior, folderTemplate, season, title, defaultDirectRenameFS())
}

func (a *App) renameFilesWithFS(rows []FileRow, behavior, folderTemplate string, season int, title string, fs directRenameFS) (RenameResult, error) {
	a.directRenameMu.Lock()
	defer a.directRenameMu.Unlock()

	result := RenameResult{Renamed: []RenamePair{}, Skipped: []string{}}
	if a.directRecoveryUnresolved {
		return result, errors.New(a.directRecoveryMessage)
	}
	if a.folder == "" {
		return result, errors.New("select a folder first")
	}
	if !validRenameConflictBehavior(behavior) {
		behavior = "stop"
	}
	organized := strings.TrimSpace(folderTemplate) != ""
	originalFolder := filepath.Clean(a.folder)
	originalWatcherActive := a.watcherActiveFor(originalFolder)
	destinationDirectory := originalFolder
	rowDestinations := make([]string, len(rows))
	uniqueDestinations := []string{}
	seenDestinations := map[string]bool{}
	if organized {
		defaultSeason := season
		if defaultSeason < 1 {
			defaultSeason = 1
		}
		fallbackYear := ""
		fallbackProvider := ""
		fallbackType := ""
		fallbackLanguage := ""
		for _, row := range rows {
			if !row.Included {
				continue
			}
			fallbackYear = sanitize(row.TemplateYear)
			fallbackProvider = sanitize(row.TemplateProvider)
			fallbackType = sanitize(row.TemplateType)
			fallbackLanguage = sanitize(row.TemplateLanguage)
			break
		}
		sanitizedTitle := sanitize(title)
		var validatedRoot string
		for index, row := range rows {
			if !row.Included {
				continue
			}
			rowSeason := defaultSeason
			if row.DetectedSeason > 0 {
				rowSeason = row.DetectedSeason
			}
			year := sanitize(row.TemplateYear)
			if year == "" {
				year = fallbackYear
			}
			providerVal := sanitize(row.TemplateProvider)
			if providerVal == "" {
				providerVal = fallbackProvider
			}
			typeVal := sanitize(row.TemplateType)
			if typeVal == "" {
				typeVal = fallbackType
			}
			languageVal := sanitize(row.TemplateLanguage)
			if languageVal == "" {
				languageVal = fallbackLanguage
			}
			values := map[string]string{
				"series_title": sanitizedTitle,
				"year":         year,
				"provider":     providerVal,
				"type":         typeVal,
				"language":     languageVal,
			}
			relative, err := renderFolderTemplate(folderTemplate, values, rowSeason)
			if err != nil {
				return result, err
			}
			rowDest := organizedDestinationDirectory(originalFolder, relative)
			rootPath, validatedDest, validateErr := validateDestinationDirectory(originalFolder, rowDest, fs.lstat)
			if validateErr != nil {
				return result, validateErr
			}
			if validatedRoot == "" {
				validatedRoot = rootPath
			}
			rowDestinations[index] = validatedDest
			destKey := strings.ToLower(filepath.Clean(validatedDest))
			if !seenDestinations[destKey] {
				seenDestinations[destKey] = true
				uniqueDestinations = append(uniqueDestinations, validatedDest)
			}
		}
		if len(uniqueDestinations) == 1 {
			destinationDirectory = uniqueDestinations[0]
		}
		if validatedRoot != "" && fs.validateTarget == nil {
			rootForValidation := validatedRoot
			fs.validateTarget = func(target string) error {
				return libraryscan.ValidateExistingPathComponents(rootForValidation, target)
			}
		}
	}

	reserved := map[string]bool{}
	var todo []RenamePair
	for rowIndex, row := range rows {
		if !row.Included {
			continue
		}
		rowDestinationDirectory := destinationDirectory
		if organized {
			rowDestinationDirectory = rowDestinations[rowIndex]
		}
		plannedSidecars := make([]plannedSidecarTarget, 0, len(row.SubtitleSidecars))
		for _, sidecar := range row.SubtitleSidecars {
			if !sidecar.Matched || strings.TrimSpace(sidecar.NewName) == "" {
				continue
			}
			sidecarDirectory := filepath.Dir(sidecar.FullPath)
			if organized {
				sidecarDirectory = rowDestinationDirectory
			}
			plannedSidecars = append(plannedSidecars, plannedSidecarTarget{
				sidecar:   sidecar,
				directory: sidecarDirectory,
			})
		}
		initialVideoName := row.NewName
		destination := filepath.Join(rowDestinationDirectory, initialVideoName)
		finalVideoName := filepath.Base(destination)
		videoSuffixed := false
		rowKind := "video"
		if row.SubtitleOnly {
			rowKind = "subtitle"
		}
		videoNeedsRename := filepath.Clean(row.FullPath) != filepath.Clean(destination)
		if videoNeedsRename {
			srcInfo, srcErr := fs.lstat(row.FullPath)
			if srcErr != nil {
				return result, srcErr
			}
			if !srcInfo.Mode().IsRegular() {
				return result, fmt.Errorf("source path is not a regular file: %s", filepath.Base(row.FullPath))
			}
			normalized := strings.ToLower(filepath.Clean(destination))
			reservedConflict := reserved[normalized]
			existsConflict := false
			if !reservedConflict {
				if dstInfo, err := fs.lstat(destination); err == nil {
					if !isCaseOnlySelfMatch(row.FullPath, destination, srcInfo, dstInfo) {
						existsConflict = true
					}
				} else if !os.IsNotExist(err) {
					return result, err
				}
			}
			if reservedConflict || existsConflict {
				switch behavior {
				case "skip":
					result.Skipped = append(result.Skipped, row.Original)
					continue
				case "suffix":
					var suffixErr error
					destination, suffixErr = availableConflictDestinationWithSidecarsFS(destination, initialVideoName, plannedSidecars, reserved, rowKind, fs)
					if suffixErr != nil {
						return result, suffixErr
					}
					normalized = strings.ToLower(filepath.Clean(destination))
					finalVideoName = filepath.Base(destination)
					videoSuffixed = !row.SubtitleOnly
					result.ResolvedConflicts++
				default:
					if reservedConflict {
						return result, errors.New("duplicate target filename: " + row.NewName)
					}
					return result, errors.New("target already exists: " + row.NewName)
				}
			}
			if reserved[normalized] {
				return result, errors.New("duplicate target filename: " + filepath.Base(destination))
			}
			reserved[normalized] = true
			todo = append(todo, RenamePair{Old: row.FullPath, New: destination})
		}
		for _, item := range plannedSidecars {
			sidecar := item.sidecar
			targetSidecarName := sidecar.NewName
			if videoSuffixed {
				targetSidecarName = propagateSubtitleName(initialVideoName, finalVideoName, sidecar.NewName)
			}
			sidecarDestination := filepath.Join(item.directory, targetSidecarName)
			if filepath.Clean(sidecar.FullPath) == filepath.Clean(sidecarDestination) {
				continue
			}
			srcInfo, srcErr := fs.lstat(sidecar.FullPath)
			if srcErr != nil {
				return result, srcErr
			}
			if !srcInfo.Mode().IsRegular() {
				return result, fmt.Errorf("source path is not a regular file: %s", filepath.Base(sidecar.FullPath))
			}
			sidecarNormalized := strings.ToLower(filepath.Clean(sidecarDestination))
			sidecarReservedConflict := reserved[sidecarNormalized]
			sidecarExistsConflict := false
			if !sidecarReservedConflict {
				if dstInfo, err := fs.lstat(sidecarDestination); err == nil {
					if !isCaseOnlySelfMatch(sidecar.FullPath, sidecarDestination, srcInfo, dstInfo) {
						sidecarExistsConflict = true
					}
				} else if !os.IsNotExist(err) {
					return result, err
				}
			}
			if sidecarReservedConflict || sidecarExistsConflict {
				switch behavior {
				case "skip":
					result.Skipped = append(result.Skipped, sidecar.Original)
					continue
				case "suffix":
					var suffixErr error
					sidecarDestination, suffixErr = availableConflictDestinationWithFS(sidecarDestination, reserved, fs, "subtitle")
					if suffixErr != nil {
						return result, suffixErr
					}
					sidecarNormalized = strings.ToLower(filepath.Clean(sidecarDestination))
					result.ResolvedConflicts++
				default:
					if sidecarReservedConflict {
						return result, errors.New("duplicate target filename: " + targetSidecarName)
					}
					return result, errors.New("target already exists: " + targetSidecarName)
				}
			}
			if reserved[sidecarNormalized] {
				return result, errors.New("duplicate target filename: " + filepath.Base(sidecarDestination))
			}
			reserved[sidecarNormalized] = true
			todo = append(todo, RenamePair{Old: sidecar.FullPath, New: sidecarDestination})
		}
	}
	if err := validateUniquePairs(todo); err != nil {
		return result, err
	}
	if len(todo) == 0 {
		return result, nil
	}
	for _, pair := range todo {
		if err := validatePairPreconditions(pair, fs, "", "target already exists"); err != nil {
			return result, err
		}
	}

	createdDirectoryRecords := []createdDirectoryRecord{}
	if organized {
		seenCreated := map[string]bool{}
		for _, dest := range uniqueDestinations {
			created, createErr := ensureDestinationDirectoryWithFS(originalFolder, dest, fs)
			for _, rec := range created {
				key := strings.ToLower(filepath.Clean(rec.path))
				if !seenCreated[key] {
					seenCreated[key] = true
					createdDirectoryRecords = append(createdDirectoryRecords, rec)
				}
			}
			if createErr != nil {
				cleanupWarnings := cleanupCreatedDirectories(originalFolder, createdDirectoryRecords, fs, true)
				return result, appendDirectoryCleanupWarnings(createErr, cleanupWarnings)
			}
		}
	}

	a.suppressFolderWatcher()
	entries, execErr, rollbackFailures, artifacts := executeDirectPairs(todo, fs)
	if execErr != nil {
		cleanupWarnings := cleanupCreatedDirectories(originalFolder, createdDirectoryRecords, fs, true)
		cause := appendDirectoryCleanupWarnings(execErr, cleanupWarnings)
		if len(rollbackFailures) > 0 || len(artifacts) > 0 {
			return RenameResult{}, a.recordIncompleteDirectRecovery("rename", cause, rollbackFailures, artifacts)
		}
		return RenameResult{}, cause
	}
	if organized && len(uniqueDestinations) == 1 && !sameCleanPath(originalFolder, destinationDirectory) {
		if originalWatcherActive {
			startWatcher := fs.startWatcher
			if startWatcher == nil {
				startWatcher = a.startFolderWatcher
			}
			if err := startWatcher(destinationDirectory); err != nil {
				rollbackFailures, artifacts := rollbackDirectEntries(entries, fs)
				cleanupWarnings := cleanupCreatedDirectories(originalFolder, createdDirectoryRecords, fs, true)
				watchRestoreErr := startWatcher(originalFolder)
				if watchRestoreErr != nil {
					a.stopFolderWatcher()
				}
				cause := appendDirectoryCleanupWarnings(fmt.Errorf("watch organized destination: %w", err), cleanupWarnings)
				if len(rollbackFailures) > 0 || len(artifacts) > 0 {
					if watchRestoreErr != nil {
						cause = fmt.Errorf("%w (and failed to restore original folder watcher: %v)", cause, watchRestoreErr)
					}
					return RenameResult{}, a.recordIncompleteDirectRecovery("rename", cause, rollbackFailures, artifacts)
				}
				if watchRestoreErr != nil {
					return RenameResult{}, fmt.Errorf("%w (and failed to restore original folder watcher: %v)", cause, watchRestoreErr)
				}
				return RenameResult{}, cause
			}
		}
		a.folder = destinationDirectory
	} else if organized && len(uniqueDestinations) > 1 && originalWatcherActive {
		// Multi-season direct organization moves files into multiple subfolders; pause the
		// non-recursive watcher on originalFolder so it cannot clear rows or Undo.
		// Undo restarts the watcher on originalFolder via a.undoWatcherActive.
		a.stopFolderWatcher()
	}
	a.undo = todo
	a.undoCreatedDirectories = createdDirectoryPaths(createdDirectoryRecords)
	a.undoCreatedDirectoryRecords = createdDirectoryRecords
	a.undoOriginalFolder = originalFolder
	a.undoDestinationFolder = destinationDirectory
	a.undoWatcherActive = originalWatcherActive
	result.Renamed = todo
	return result, nil
}

func (a *App) Undo() error {
	return a.undoWithFS(defaultDirectRenameFS())
}

func (a *App) undoWithFS(fs directRenameFS) error {
	a.directRenameMu.Lock()
	defer a.directRenameMu.Unlock()

	if a.directRecoveryUnresolved {
		return errors.New(a.directRecoveryMessage)
	}
	if len(a.undo) == 0 {
		return errors.New("there is no rename to undo")
	}

	reversePairs := make([]RenamePair, 0, len(a.undo))
	for index := len(a.undo) - 1; index >= 0; index-- {
		pair := a.undo[index]
		reversePairs = append(reversePairs, RenamePair{Old: pair.New, New: pair.Old})
	}
	if err := validateUniquePairs(reversePairs); err != nil {
		return err
	}
	for _, pair := range reversePairs {
		if err := validatePairPreconditions(pair, fs, "renamed file no longer exists", "original filename already exists"); err != nil {
			return err
		}
	}

	a.suppressFolderWatcher()
	_, execErr, recoveryFailures, artifacts := executeDirectPairs(reversePairs, fs)
	if execErr != nil {
		if len(recoveryFailures) > 0 || len(artifacts) > 0 {
			return a.recordIncompleteDirectRecovery("undo", execErr, recoveryFailures, artifacts)
		}
		return execErr
	}

	createdRecords := append([]createdDirectoryRecord(nil), a.undoCreatedDirectoryRecords...)
	restoreFolder := strings.TrimSpace(a.undoOriginalFolder)
	undoDestFolder := strings.TrimSpace(a.undoDestinationFolder)
	restoreWatcher := a.undoWatcherActive && restoreFolder != ""
	if restoreFolder != "" {
		a.folder = filepath.Clean(restoreFolder)
	}
	// All files have been restored; clear completed Undo metadata even if watcher restart fails.
	a.undo = nil
	a.undoCreatedDirectories = nil
	a.undoCreatedDirectoryRecords = nil
	a.undoOriginalFolder = ""
	a.undoDestinationFolder = ""
	a.undoWatcherActive = false

	stopStaleUndoWatcher := func() {
		if undoDestFolder != "" && a.watcherActiveFor(undoDestFolder) {
			a.stopFolderWatcher()
		} else if restoreFolder != "" && a.watcherActiveFor(restoreFolder) {
			a.stopFolderWatcher()
		}
	}

	var watcherErr error
	if restoreWatcher {
		startWatcher := fs.startWatcher
		if startWatcher == nil {
			startWatcher = a.startFolderWatcher
		}
		if err := startWatcher(a.folder); err != nil {
			stopStaleUndoWatcher()
			watcherErr = fmt.Errorf("all files were restored, but failed to restore original folder watcher: %w", err)
		}
	} else if undoDestFolder != "" && (restoreFolder == "" || !sameCleanPath(undoDestFolder, restoreFolder)) && a.watcherActiveFor(undoDestFolder) {
		a.stopFolderWatcher()
	}

	cleanupRoot := restoreFolder
	if cleanupRoot == "" {
		cleanupRoot = filepath.Clean(a.folder)
	}
	_ = cleanupCreatedDirectories(cleanupRoot, createdRecords, fs, true)
	return watcherErr
}

func (a *App) CheckSources(
	settings Settings,
) []SourceStatus {
	type sourceCheck struct {
		name        string
		description string
		request     *http.Request
		requestErr  error
		credential  string
		key         string
	}

	makeRequest := func(
		method string,
		endpoint string,
		body io.Reader,
	) (*http.Request, error) {
		request, err := http.NewRequest(
			method,
			endpoint,
			body,
		)

		if err != nil {
			return nil, err
		}

		request.Header.Set(
			"User-Agent",
			"Rensaku-Wails/1.0",
		)

		return request, nil
	}

	tvmazeRequest, tvmazeErr := makeRequest(
		http.MethodGet,
		"https://api.tvmaze.com/shows/1",
		nil,
	)

	anilistRequest, anilistErr := makeRequest(
		http.MethodPost,
		"https://graphql.anilist.co",
		strings.NewReader(
			`{"query":"query { Page(page: 1, perPage: 1) { media { id } } }"}`,
		),
	)

	if anilistRequest != nil {
		anilistRequest.Header.Set(
			"Content-Type",
			"application/json",
		)
	}

	kitsuRequest, kitsuErr := makeRequest(
		http.MethodGet,
		"https://kitsu.app/api/edge/anime?page[limit]=1",
		nil,
	)

	if kitsuRequest != nil {
		kitsuRequest.Header.Set(
			"Accept",
			"application/vnd.api+json",
		)
	}

	checks := []sourceCheck{
		{
			name:        "TVmaze",
			description: "Public metadata provider",
			request:     tvmazeRequest,
			requestErr:  tvmazeErr,
		},
		{
			name:        "MyAnimeList",
			description: "Official anime metadata provider",
			credential:  "mal",
			key:         settings.MAL,
		},
		{
			name:        "AniList",
			description: "Public anime metadata provider",
			request:     anilistRequest,
			requestErr:  anilistErr,
		},
		{
			name:        "Kitsu",
			description: "Public anime metadata provider",
			request:     kitsuRequest,
			requestErr:  kitsuErr,
		},
		{
			name:        "TheMovieDB",
			description: "Credential-based metadata provider",
			credential:  "tmdb",
			key:         settings.TMDB,
		},
		{
			name:        "TheTVDB",
			description: "Credential-based metadata provider",
			credential:  "tvdb",
			key:         settings.TVDB,
		},
		{
			name:        "OMDb",
			description: "Credential-based metadata provider",
			credential:  "omdb",
			key:         settings.OMDB,
		},
		{
			name:        "AniDB",
			description: "Credential-based anime provider",
			credential:  "anidb",
			key:         settings.AniDB,
		},
	}

	results := make(
		[]SourceStatus,
		len(checks),
	)

	var waitGroup sync.WaitGroup

	for index := range checks {
		index := index
		check := checks[index]

		waitGroup.Add(1)

		go func() {
			defer waitGroup.Done()

			started := time.Now()

			result := SourceStatus{
				Name:        check.name,
				Description: check.description,
				Status:      "error",
				Message:     "Status check failed",
				LatencyMS:   0,
			}

			if check.credential != "" {
				key := strings.TrimSpace(check.key)

				if key == "" {
					result.Status = "not-configured"
					result.Message = "Provider key is not configured"
					results[index] = result
					return
				}

				validation := a.ValidateProvider(
					check.credential,
					key,
				)

				result.LatencyMS =
					time.Since(started).Milliseconds()

				if validation.OK {
					result.Status = "configured"
					result.Message = "Credential is valid"
					if check.name == "AniDB" {
						result.Message = "HTTP metadata credential is valid"
					}
				} else {
					result.Status = "credentials"
					result.Message = validation.Message
				}

				results[index] = result
				return
			}

			if check.requestErr != nil {
				result.Status = "error"
				result.Message = check.requestErr.Error()
				results[index] = result
				return
			}

			if check.request == nil {
				result.Status = "error"
				result.Message = "Could not create status request"
				results[index] = result
				return
			}

			requestContext, cancelRequest :=
				context.WithTimeout(
					context.Background(),
					10*time.Second,
				)

			defer cancelRequest()

			request := check.request.Clone(
				requestContext,
			)

			response, err := a.client.Do(request)

			result.LatencyMS =
				time.Since(started).Milliseconds()

			if err != nil {
				result.Status = "offline"

				if errors.Is(
					requestContext.Err(),
					context.DeadlineExceeded,
				) || errors.Is(
					err,
					context.DeadlineExceeded,
				) {
					result.Message =
						"Status check timed out"
				} else {
					result.Message =
						"Connection failed"
				}

				results[index] = result
				return
			}

			defer response.Body.Close()

			_, _ = io.Copy(
				io.Discard,
				io.LimitReader(
					response.Body,
					4096,
				),
			)

			if response.StatusCode >= http.StatusOK &&
				response.StatusCode <
					http.StatusMultipleChoices {
				result.Status = "online"
				result.Message = "Service is online"
			} else {
				result.Status = "offline"
				result.Message = fmt.Sprintf(
					"Service returned HTTP %d",
					response.StatusCode,
				)
			}

			results[index] = result
		}()
	}

	waitGroup.Wait()

	udpStatus, udpMessage := a.aniDBUDPSourceStatus()
	for index := range results {
		if results[index].Name == "AniDB" {
			results[index].UDPStatus = udpStatus
			results[index].UDPMessage = udpMessage
			break
		}
	}

	return results
}

func (a *App) ValidateProvider(
	provider string,
	key string,
) ValidationResult {
	key = strings.TrimSpace(key)

	if key == "" {
		return ValidationResult{
			OK:      true,
			Message: "Not configured",
		}
	}

	switch provider {
	case "tmdb":
		meta := a.metadata
		if meta == nil {
			meta = metadata.NewService(a.client)
		}
		if valErr := meta.Validate(a.metadataContext(), "TheMovieDB", key); valErr != nil {
			var pe *metadata.ProviderError
			if errors.As(valErr, &pe) && pe.Status > 0 {
				return ValidationResult{
					OK: false,
					Message: fmt.Sprintf(
						"Rejected (HTTP %d)",
						pe.Status,
					),
				}
			}
			return ValidationResult{
				OK: false,
				Message: "Connection failed: " +
					valErr.Error(),
			}
		}
		return ValidationResult{
			OK:      true,
			Message: "Credential is valid",
		}
	case "tvdb":
		meta := a.metadata
		if meta == nil {
			meta = metadata.NewService(a.client)
		}
		if valErr := meta.Validate(a.metadataContext(), "TheTVDB", key); valErr != nil {
			var pe *metadata.ProviderError
			if errors.As(valErr, &pe) {
				if pe.Status > 0 {
					return ValidationResult{
						OK: false,
						Message: fmt.Sprintf(
							"Rejected (HTTP %d)",
							pe.Status,
						),
					}
				}
				switch pe.Code {
				case metadata.ErrorInvalidCredentials:
					return ValidationResult{
						OK:      false,
						Message: "TheTVDB rejected this key",
					}
				case metadata.ErrorRateLimited:
					return ValidationResult{
						OK:      false,
						Message: redactValidationSecret(validationErrorDetail(pe, "TheTVDB rate limit reached"), key),
					}
				case metadata.ErrorBadResponse, metadata.ErrorNoResults:
					return ValidationResult{
						OK:      false,
						Message: redactValidationSecret(validationErrorDetail(pe, "TheTVDB returned an invalid login response"), key),
					}
				}
			}
			return ValidationResult{
				OK:      false,
				Message: "Connection failed: " + redactValidationSecret(valErr.Error(), key),
			}
		}
		return ValidationResult{
			OK:      true,
			Message: "Credential is valid",
		}

	case "omdb":
		meta := a.metadata
		if meta == nil {
			meta = metadata.NewService(a.client)
		}
		if valErr := meta.Validate(a.metadataContext(), "OMDb", key); valErr != nil {
			var pe *metadata.ProviderError
			if errors.As(valErr, &pe) {
				if pe.Status > 0 {
					return ValidationResult{
						OK: false,
						Message: fmt.Sprintf(
							"Rejected (HTTP %d)",
							pe.Status,
						),
					}
				}
				switch pe.Code {
				case metadata.ErrorInvalidCredentials:
					return ValidationResult{
						OK:      false,
						Message: "OMDb rejected this key",
					}
				case metadata.ErrorRateLimited:
					return ValidationResult{
						OK:      false,
						Message: validationErrorDetail(pe, "OMDb rate limit reached"),
					}
				case metadata.ErrorBadResponse, metadata.ErrorNoResults:
					return ValidationResult{
						OK:      false,
						Message: validationErrorDetail(pe, "OMDb rejected this key"),
					}
				}
			}
			return ValidationResult{
				OK: false,
				Message: "Connection failed: " +
					valErr.Error(),
			}
		}
		return ValidationResult{
			OK:      true,
			Message: "Credential is valid",
		}

	case "mal":
		meta := a.metadata
		if meta == nil {
			meta = metadata.NewService(a.client)
		}
		if valErr := meta.Validate(a.metadataContext(), "MyAnimeList", key); valErr != nil {
			var pe *metadata.ProviderError
			if errors.As(valErr, &pe) {
				if pe.Status > 0 {
					return ValidationResult{
						OK: false,
						Message: fmt.Sprintf(
							"Rejected (HTTP %d)",
							pe.Status,
						),
					}
				}
				switch pe.Code {
				case metadata.ErrorInvalidCredentials:
					return ValidationResult{
						OK:      false,
						Message: "MyAnimeList rejected this client ID",
					}
				case metadata.ErrorRateLimited:
					return ValidationResult{
						OK:      false,
						Message: redactValidationSecret(validationErrorDetail(pe, "MyAnimeList rate limit reached"), key),
					}
				case metadata.ErrorBadResponse, metadata.ErrorNoResults:
					return ValidationResult{
						OK:      false,
						Message: redactValidationSecret(validationErrorDetail(pe, "MyAnimeList returned an invalid response"), key),
					}
				}
			}
			return ValidationResult{
				OK:      false,
				Message: "Connection failed: " + redactValidationSecret(valErr.Error(), key),
			}
		}
		return ValidationResult{
			OK:      true,
			Message: "Credential is valid",
		}

	case "anidb":
		meta := a.metadata
		if meta == nil {
			meta = metadata.NewService(a.client)
		}
		if valErr := meta.Validate(a.metadataContext(), "AniDB", key); valErr != nil {
			var pe *metadata.ProviderError
			if errors.As(valErr, &pe) {
				if pe.Status > 0 {
					return ValidationResult{
						OK: false,
						Message: fmt.Sprintf(
							"Rejected (HTTP %d)",
							pe.Status,
						),
					}
				}
				switch pe.Code {
				case metadata.ErrorRateLimited:
					return ValidationResult{
						OK:      false,
						Message: validationErrorDetail(pe, "AniDB temporarily blocked further requests"),
					}
				case metadata.ErrorInvalidCredentials:
					return ValidationResult{
						OK:      false,
						Message: validationErrorDetail(pe, "AniDB rejected this client identifier"),
					}
				case metadata.ErrorBadResponse, metadata.ErrorNoResults:
					return ValidationResult{
						OK:      false,
						Message: validationErrorDetail(pe, valErr.Error()),
					}
				}
			}
			return ValidationResult{
				OK: false,
				Message: "Connection failed: " +
					valErr.Error(),
			}
		}
		return ValidationResult{
			OK:      true,
			Message: "Credential is valid",
		}

	default:
		return ValidationResult{
			OK:      false,
			Message: "Unknown provider",
		}
	}
}

func validationErrorDetail(pe *metadata.ProviderError, fallback string) string {
	if pe != nil && pe.Err != nil {
		if msg := strings.TrimSpace(pe.Err.Error()); msg != "" {
			return msg
		}
	}
	return fallback
}

func redactValidationSecret(message, secret string) string {
	if message == "" {
		return message
	}
	trimmed := strings.TrimSpace(secret)
	if len(trimmed) < 4 {
		return message
	}
	cleaned := strings.ReplaceAll(message, trimmed, "REDACTED")
	if escaped := url.QueryEscape(trimmed); escaped != trimmed {
		cleaned = strings.ReplaceAll(cleaned, escaped, "REDACTED")
	}
	if pathEscaped := url.PathEscape(trimmed); pathEscaped != trimmed {
		cleaned = strings.ReplaceAll(cleaned, pathEscaped, "REDACTED")
	}
	return cleaned
}

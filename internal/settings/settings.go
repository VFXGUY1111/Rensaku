package settings

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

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

type Backup struct {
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

func AppDir() string             { d, _ := os.UserConfigDir(); return filepath.Join(d, "Rensaku") }
func LegacyAppDir() string       { d, _ := os.UserConfigDir(); return filepath.Join(d, "AniLoom") }
func SettingsPath() string       { return filepath.Join(AppDir(), "settings.json") }
func LegacySettingsPath() string { return filepath.Join(LegacyAppDir(), "settings.json") }

func WriteFileAtomic(path string, data []byte, perm os.FileMode) error {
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

func MigrateLegacy(destination, legacy string) ([]byte, error) {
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
	if err := WriteFileAtomic(destination, data, 0600); err != nil {
		return nil, fmt.Errorf("finish settings migration: %w", err)
	}
	return data, nil
}

func LoadData() ([]byte, error) {
	data, err := os.ReadFile(SettingsPath())
	if err == nil || !os.IsNotExist(err) {
		return data, err
	}
	return MigrateLegacy(SettingsPath(), LegacySettingsPath())
}

func Defaults() Settings {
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

func Normalize(s Settings) Settings {
	if s.Theme == "" {
		s.Theme = "system"
	}
	if !ValidBaseColor(s.BaseColor) {
		s.BaseColor = "neutral"
	}
	if !ValidMetadataProvider(s.DefaultMetadataProvider) {
		s.DefaultMetadataProvider = "TVmaze"
	}
	if s.Accent == "" {
		s.Accent = "sky"
	}
	if s.Font == "" {
		s.Font = "Google Sans"
	}
	if !ValidRenameConflictBehavior(s.RenameConflictBehavior) {
		s.RenameConflictBehavior = "stop"
	}
	if strings.TrimSpace(s.FolderOrganizationTemplate) == "" {
		s.FolderOrganizationTemplate = "{series_title}/Season {season:02}"
	}
	s.AniDB = "aniloom"
	return s
}

func Decode(data []byte) Settings {
	s := Defaults()
	if json.Unmarshal(data, &s) != nil {
		return Defaults()
	}
	return Normalize(s)
}

func Load() Settings {
	b, e := LoadData()
	if e != nil {
		return Defaults()
	}
	return Decode(b)
}

func ValidMetadataProvider(value string) bool {
	switch value {
	case "TVmaze", "MyAnimeList", "AniList", "Kitsu", "TheMovieDB", "TheTVDB", "OMDb", "AniDB":
		return true
	default:
		return false
	}
}

func ValidRenameConflictBehavior(value string) bool {
	switch value {
	case "stop", "skip", "suffix":
		return true
	default:
		return false
	}
}

func ValidBaseColor(value string) bool {
	switch value {
	case "neutral", "stone", "zinc", "mauve", "olive", "mist", "taupe":
		return true
	default:
		return false
	}
}

func SaveAt(path string, s Settings) error {
	s = Normalize(s)
	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	return WriteFileAtomic(path, data, 0600)
}

func Save(s Settings) error {
	return SaveAt(SettingsPath(), s)
}

func BackupSafe(s Settings) Settings {
	s.TMDB = ""
	s.TVDB = ""
	s.OMDB = ""
	s.MAL = ""
	s.AniDBUsername = ""
	s.RememberAniDBPassword = false
	s.AniDB = "aniloom"
	return s
}

func WriteBackup(path string, backup Backup) error {
	data, err := json.MarshalIndent(backup, "", "  ")
	if err != nil {
		return err
	}
	return WriteFileAtomic(path, data, 0600)
}

func ParseBackup(data []byte) (Backup, error) {
	var backup Backup
	if err := json.Unmarshal(data, &backup); err != nil {
		return Backup{}, errors.New("invalid Rensaku settings backup")
	}
	if backup.Version != 1 {
		return Backup{}, errors.New("unsupported Rensaku settings backup version")
	}
	return backup, nil
}

func ApplyBackupSecrets(restored, current Settings) Settings {
	restored.TMDB = current.TMDB
	restored.TVDB = current.TVDB
	restored.OMDB = current.OMDB
	restored.MAL = current.MAL
	restored.AniDBUsername = current.AniDBUsername
	restored.RememberAniDBPassword = current.RememberAniDBPassword
	return Normalize(restored)
}

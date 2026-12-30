package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestSettingsBackupNamingRoundTrip(t *testing.T) {
	original := SettingsBackup{
		Version:               1,
		Settings:              defaultSettings(),
		AddedFonts:            []string{"Example Font"},
		CustomNaming:          "{series_title} S{season:02}E{episode:02}",
		FilenameFormat:        "custom",
		FilenameQuotes:        true,
		FullMetadataTitle:     true,
		SpecialFilenameFormat: "custom",
		SpecialCustomNaming:   "{series_title} Special {episode:02}",
		MovieFilenameFormat:   "custom",
		MovieCustomNaming:     "{series_title} [{year}]",
	}
	data, err := json.Marshal(original)
	if err != nil {
		t.Fatal(err)
	}
	var restored SettingsBackup
	if err := json.Unmarshal(data, &restored); err != nil {
		t.Fatal(err)
	}
	if restored.SpecialFilenameFormat != original.SpecialFilenameFormat ||
		restored.SpecialCustomNaming != original.SpecialCustomNaming ||
		restored.MovieFilenameFormat != original.MovieFilenameFormat ||
		restored.MovieCustomNaming != original.MovieCustomNaming {
		t.Fatalf("naming settings were not preserved: %#v", restored)
	}
}

func TestBackupSafeSettingsExcludesProviderSecrets(t *testing.T) {
	safe := backupSafeSettings(Settings{
		TMDB: "tmdb-secret", TVDB: "tvdb-secret", OMDB: "omdb-secret",
		MAL: "mal-secret", AniDBUsername: "anidb-user",
		RememberAniDBPassword: true,
	})
	data, err := json.Marshal(safe)
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	for _, secret := range []string{"tmdb-secret", "tvdb-secret", "omdb-secret", "mal-secret", "anidb-user"} {
		if strings.Contains(text, secret) {
			t.Fatalf("backup contains secret %q", secret)
		}
	}
	if safe.RememberAniDBPassword {
		t.Fatal("backup kept remembered-password state")
	}
}

func TestWriteSettingsBackupPlainJSONAtomicAndNoSecrets(t *testing.T) {
	dir := t.TempDir()
	backupPath := filepath.Join(dir, "rensaku-settings-backup.json")
	backup := SettingsBackup{
		Version: 1,
		Settings: backupSafeSettings(normalizeSettings(Settings{
			TMDB:                  "tmdb-secret",
			TVDB:                  "tvdb-secret",
			OMDB:                  "omdb-secret",
			MAL:                   "mal-secret",
			AniDBUsername:         "anidb-user",
			RememberAniDBPassword: true,
		})),
		AddedFonts:   []string{"Fira Code"},
		CustomNaming: "{series_title} S{season:02}E{episode:02}",
	}

	if err := writeSettingsBackup(backupPath, backup); err != nil {
		t.Fatalf("initial writeSettingsBackup failed: %v", err)
	}
	raw, err := os.ReadFile(backupPath)
	if err != nil {
		t.Fatalf("read backup: %v", err)
	}
	text := string(raw)
	if !strings.HasPrefix(text, "{") {
		t.Fatalf("expected plain JSON backup starting with '{', got %q", text[:min(len(text), 40)])
	}
	for _, secret := range []string{"tmdb-secret", "tvdb-secret", "omdb-secret", "mal-secret", "anidb-user"} {
		if strings.Contains(text, secret) {
			t.Fatalf("backup leaked secret %q", secret)
		}
	}

	var restored SettingsBackup
	if err := json.Unmarshal(raw, &restored); err != nil {
		t.Fatalf("unmarshal backup: %v", err)
	}
	if restored.Version != 1 || restored.Settings.Theme != "system" || restored.Settings.Accent != "sky" || restored.Settings.RememberAniDBPassword {
		t.Fatalf("unexpected restored backup: %+v", restored)
	}
	assertSecureFileMode(t, backupPath)
	assertNoTempFiles(t, dir)

	backup.CustomNaming = "{series_title} - {episode:02}"
	if err := writeSettingsBackup(backupPath, backup); err != nil {
		t.Fatalf("overwrite writeSettingsBackup failed: %v", err)
	}
	raw2, err := os.ReadFile(backupPath)
	if err != nil {
		t.Fatalf("read overwritten backup: %v", err)
	}
	if !strings.Contains(string(raw2), "{series_title} - {episode:02}") {
		t.Fatalf("backup overwrite did not persist updated naming: %s", raw2)
	}
	assertNoTempFiles(t, dir)

	blockedDir := filepath.Join(dir, "blocked-backup")
	if err := os.MkdirAll(filepath.Join(blockedDir, "nested"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := writeSettingsBackup(blockedDir, backup); err == nil {
		t.Fatal("expected writeSettingsBackup failure over non-empty directory")
	}
	if runtime.GOOS != "windows" {
		if info, statErr := os.Stat(backupPath); statErr != nil || info.Mode().Perm() != 0600 {
			t.Fatalf("existing backup altered: %v", statErr)
		}
	}
	if after, readErr := os.ReadFile(backupPath); readErr != nil || string(after) != string(raw2) {
		t.Fatalf("existing backup altered after failed write: %v", readErr)
	}
	assertNoTempFiles(t, dir)
}

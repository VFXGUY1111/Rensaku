package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestMigrateLegacySettingsCopiesValidSettings(t *testing.T) {
	root := t.TempDir()
	legacy := filepath.Join(root, "AniLoom", "settings.json")
	destination := filepath.Join(root, "Rensaku", "settings.json")
	if err := os.MkdirAll(filepath.Dir(legacy), 0700); err != nil {
		t.Fatal(err)
	}
	original := []byte(`{"theme":"light","anidb":"aniloom"}`)
	if err := os.WriteFile(legacy, original, 0600); err != nil {
		t.Fatal(err)
	}
	data, err := migrateLegacySettings(destination, legacy)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != string(original) {
		t.Fatalf("migrated data = %q", data)
	}
	copied, err := os.ReadFile(destination)
	if err != nil || string(copied) != string(original) {
		t.Fatalf("copied = %q, %v", copied, err)
	}
	if _, err := os.Stat(legacy); err != nil {
		t.Fatalf("legacy settings must remain: %v", err)
	}
}

func TestMigrateLegacySettingsPrefersExistingDestination(t *testing.T) {
	root := t.TempDir()
	legacy := filepath.Join(root, "AniLoom", "settings.json")
	destination := filepath.Join(root, "Rensaku", "settings.json")
	if err := os.MkdirAll(filepath.Dir(legacy), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(destination), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(legacy, []byte(`{"theme":"dark"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(destination, []byte(`{"theme":"light"}`), 0600); err != nil {
		t.Fatal(err)
	}
	data, err := migrateLegacySettings(destination, legacy)
	if err != nil || string(data) != `{"theme":"light"}` {
		t.Fatalf("data = %q, %v", data, err)
	}
}

func TestMigrateLegacySettingsRejectsMalformedLegacyData(t *testing.T) {
	root := t.TempDir()
	legacy := filepath.Join(root, "AniLoom", "settings.json")
	destination := filepath.Join(root, "Rensaku", "settings.json")
	if err := os.MkdirAll(filepath.Dir(legacy), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(legacy, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := migrateLegacySettings(destination, legacy); err == nil {
		t.Fatal("expected malformed settings error")
	}
	if _, err := os.Stat(destination); !os.IsNotExist(err) {
		t.Fatalf("destination should not exist: %v", err)
	}
}

func TestMigrateLegacySettingsReportsDestinationFailure(t *testing.T) {
	root := t.TempDir()
	legacy := filepath.Join(root, "AniLoom", "settings.json")
	blocked := filepath.Join(root, "blocked")
	destination := filepath.Join(blocked, "settings.json")
	if err := os.MkdirAll(filepath.Dir(legacy), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(legacy, []byte(`{"theme":"dark"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(blocked, []byte("not a directory"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := migrateLegacySettings(destination, legacy); err == nil {
		t.Fatal("expected destination failure")
	}
}

func assertNoTempFiles(t *testing.T, dir string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir(%s) failed: %v", dir, err)
	}
	for _, entry := range entries {
		name := entry.Name()
		if strings.HasSuffix(name, ".tmp") {
			t.Fatalf("stray temp file left behind in %s: %s", dir, name)
		}
	}
}

func assertSecureFileMode(t *testing.T, path string) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("Stat(%s) failed: %v", path, err)
	}
	perm := info.Mode().Perm()
	if runtime.GOOS != "windows" {
		if perm != 0600 {
			t.Fatalf("file mode for %s = %04o, want 0600", path, perm)
		}
		return
	}
	if perm&0600 != 0600 {
		t.Fatalf("Windows file mode for %s = %04o, expected owner rw (0600) bits", path, perm)
	}
}

func TestMigrateLegacySettingsCleansTempFileOnFailure(t *testing.T) {
	root := t.TempDir()
	legacy := filepath.Join(root, "AniLoom", "settings.json")
	if err := os.MkdirAll(filepath.Dir(legacy), 0700); err != nil {
		t.Fatal(err)
	}
	original := []byte(`{"theme":"light","accent":"sky"}`)
	if err := os.WriteFile(legacy, original, 0600); err != nil {
		t.Fatal(err)
	}

	destDir := filepath.Join(root, "Rensaku")
	destination := filepath.Join(destDir, "settings.json")
	if err := os.MkdirAll(filepath.Join(destination, "nested"), 0700); err != nil {
		t.Fatal(err)
	}

	if _, err := migrateLegacySettings(destination, legacy); err == nil {
		t.Fatal("expected migration failure over non-empty directory")
	}
	assertNoTempFiles(t, destDir)

	legacyAfter, err := os.ReadFile(legacy)
	if err != nil || string(legacyAfter) != string(original) {
		t.Fatalf("legacy file altered: %q, %v", legacyAfter, err)
	}
}

func TestSaveSettingsDefaultsAndAtomicOverwrite(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "settings.json")

	if err := saveSettingsAt(path, Settings{}); err != nil {
		t.Fatalf("initial saveSettingsAt failed: %v", err)
	}
	assertSecureFileMode(t, path)
	assertNoTempFiles(t, dir)

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read saved settings: %v", err)
	}
	var saved Settings
	if err := json.Unmarshal(raw, &saved); err != nil {
		t.Fatalf("unmarshal saved settings: %v", err)
	}
	defaults := defaultSettings()
	if saved.Theme != "system" || saved.Theme != defaults.Theme {
		t.Fatalf("empty Theme saved as %q, want %q", saved.Theme, defaults.Theme)
	}
	if saved.Accent != "sky" || saved.Accent != defaults.Accent {
		t.Fatalf("empty Accent saved as %q, want %q", saved.Accent, defaults.Accent)
	}
	if saved.BaseColor != "neutral" || saved.DefaultMetadataProvider != "TVmaze" || saved.Font != "Google Sans" || saved.AniDB != "aniloom" {
		t.Fatalf("unexpected normalized defaults: %+v", saved)
	}

	updated := Settings{
		Theme:                   "light",
		BaseColor:               "neutral",
		DefaultMetadataProvider: "TheTVDB",
		Accent:                  "blue",
		Font:                    "Inter",
		TMDB:                    "tmdb-key",
	}
	if err := saveSettingsAt(path, updated); err != nil {
		t.Fatalf("overwrite saveSettingsAt failed: %v", err)
	}
	assertSecureFileMode(t, path)
	assertNoTempFiles(t, dir)

	raw2, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read overwritten settings: %v", err)
	}
	decoded := decodeSettings(raw2)
	if decoded.Theme != "light" || decoded.Accent != "blue" || decoded.DefaultMetadataProvider != "TheTVDB" || decoded.TMDB != "tmdb-key" {
		t.Fatalf("overwritten settings mismatch: %+v", decoded)
	}

	emptyDecoded := decodeSettings([]byte(`{"theme":"","accent":""}`))
	if emptyDecoded.Theme != "system" || emptyDecoded.Accent != "sky" {
		t.Fatalf("decodeSettings empty fallbacks = (%q, %q), want (system, sky)", emptyDecoded.Theme, emptyDecoded.Accent)
	}
	malformedDecoded := decodeSettings([]byte(`{`))
	if malformedDecoded != defaults {
		t.Fatalf("decodeSettings malformed = %+v, want defaults %+v", malformedDecoded, defaults)
	}
}

func TestSaveSettingsPreservesExistingOnFailureAndCleansTemp(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "settings.json")

	if err := saveSettingsAt(path, Settings{Theme: "light", Accent: "sky"}); err != nil {
		t.Fatalf("seed saveSettingsAt failed: %v", err)
	}
	original, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read seed settings: %v", err)
	}

	if err := saveSettingsAt(filepath.Join(path, "child.json"), Settings{Theme: "dark"}); err == nil {
		t.Fatal("expected failure when parent path is a regular file")
	}
	if after, readErr := os.ReadFile(path); readErr != nil || string(after) != string(original) {
		t.Fatalf("existing settings altered after parent failure: %q, %v", after, readErr)
	}

	blockedDir := filepath.Join(dir, "blocked-settings")
	if err := os.MkdirAll(filepath.Join(blockedDir, "nested"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := saveSettingsAt(blockedDir, Settings{Theme: "dark"}); err == nil {
		t.Fatal("expected failure when destination is a non-empty directory")
	}
	if _, statErr := os.Stat(filepath.Join(blockedDir, "nested")); errors.Is(statErr, os.ErrNotExist) {
		t.Fatal("blocked destination directory contents were lost")
	}
	if after, readErr := os.ReadFile(path); readErr != nil || string(after) != string(original) {
		t.Fatalf("existing settings altered after blocked-dir failure: %q, %v", after, readErr)
	}
	assertNoTempFiles(t, dir)
}

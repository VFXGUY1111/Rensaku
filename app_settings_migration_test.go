package main

import (
	"os"
	"path/filepath"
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

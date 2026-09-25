package main

import (
	"encoding/json"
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

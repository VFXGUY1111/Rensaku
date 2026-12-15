package libraryscan

import (
	"path/filepath"
	"testing"
)

func TestClassifyFolder(t *testing.T) {
	tests := []struct {
		name   string
		kind   string
		season int
	}{
		{"Season 01", "season", 1},
		{"S2", "season", 2},
		{"Jujutsu Kaisen Season 12", "season", 12},
		{"Specials", "special", 0},
		{"OVA", "special", 0},
		{"Movies", "movie", 0},
		{"Extras and Notes", "folder", 0},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := ClassifyFolder(test.name)
			if got.Kind != test.kind || got.Season != test.season {
				t.Fatalf("ClassifyFolder(%q) = %#v", test.name, got)
			}
		})
	}
}

func TestShouldSkipDirectory(t *testing.T) {
	for _, name := range []string{".git", ".hidden", "node_modules", "dist", "build", "coverage", "Backups"} {
		if !ShouldSkipDirectory(name) {
			t.Fatalf("ShouldSkipDirectory(%q) = false", name)
		}
	}
	if ShouldSkipDirectory("Season 01") {
		t.Fatal("season folders must remain scannable")
	}
}

func TestClassifyRelativeDirectoryUsesNearestMeaningfulAncestor(t *testing.T) {
	tests := []struct {
		relative string
		kind     string
		season   int
	}{
		{filepath.Join("Season 02", "Subbed"), "season", 2},
		{filepath.Join("Specials", "English"), "special", 0},
		{filepath.Join("Movies", "Dubbed"), "movie", 0},
		{filepath.Join("Notes", "English"), "folder", 0},
	}
	for _, test := range tests {
		t.Run(test.relative, func(t *testing.T) {
			got := ClassifyRelativeDirectory(test.relative)
			if got.Kind != test.kind || got.Season != test.season {
				t.Fatalf("ClassifyRelativeDirectory(%q) = %#v", test.relative, got)
			}
		})
	}
}
func TestClassifyFolderSupportsYearBasedSeasons(t *testing.T) {
	cases := []struct {
		name   string
		season int
	}{
		{"Season 1999", 1999},
		{"Season 2002", 2002},
		{"S2007", 2007},
		{"One Piece Season 1999", 1999},
	}
	for _, c := range cases {
		got := ClassifyFolder(c.name)
		if got.Kind != "season" || got.Season != c.season {
			t.Fatalf("ClassifyFolder(%q) = %#v, want season %d", c.name, got, c.season)
		}
	}
}

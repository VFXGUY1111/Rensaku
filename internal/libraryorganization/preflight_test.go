package libraryorganization

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrepareRejectsInvalidWindowsTargetNamesBeforeMutation(t *testing.T) {
	root := t.TempDir()
	source := fixture(t, root, "S02E10.mkv", "alpha")
	for _, tc := range []struct {
		name   string
		target string
		want   string
	}{
		{"colon", filepath.Join(root, "Season 02", "My Hero Academia S02 E10 - Shoto Todoroki: Origin.mkv"), "invalid character"},
		{"trailing_dot", filepath.Join(root, "Season 02", "Bad."), "space or period"},
		{"reserved_con", filepath.Join(root, "Season 02", "CON.mkv"), "reserved device name"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Prepare(root, []Candidate{{SourcePath: source, TargetPath: tc.target}})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("Prepare(%q) = %v, want %q", tc.target, err, tc.want)
			}
			if _, statErr := os.Stat(filepath.Dir(tc.target)); !os.IsNotExist(statErr) {
				t.Fatalf("Prepare created target parent directory on rejection: %v", statErr)
			}
		})
	}
}

package libraryscan

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestValidateRootAndContainment(t *testing.T) {
	root := t.TempDir()
	validated, err := ValidateRoot(root)
	if err != nil {
		t.Fatal(err)
	}
	if validated != filepath.Clean(root) {
		t.Fatalf("validated root = %q", validated)
	}
	if !PathInsideRoot(root, filepath.Join(root, "Show", "Season 01")) {
		t.Fatal("nested path should be inside root")
	}
	if PathInsideRoot(root, filepath.Join(filepath.Dir(root), "outside")) {
		t.Fatal("outside path was accepted")
	}
}

func TestValidateExistingPathComponentsRejectsSymlink(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	link := filepath.Join(root, "linked")
	if err := os.Symlink(outside, link); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	err := ValidateExistingPathComponents(root, filepath.Join(link, "Season 01", "file.mkv"))
	if err == nil || !strings.Contains(err.Error(), "symbolic link") {
		t.Fatalf("symlink error = %v", err)
	}
}

func TestValidateExistingPathComponentsAllowsMissingNestedTarget(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "Show", "Season 01", "file.mkv")
	if err := ValidateExistingPathComponents(root, target); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "Show")); !os.IsNotExist(err) {
		t.Fatalf("validation created a directory: %v", err)
	}
}

func TestValidateTargetPathComponentsRejectsInvalidWindowsNamesAndAcceptsValidTargets(t *testing.T) {
	root := t.TempDir()
	valid := filepath.Join(root, "My Hero Academia", "Season 02", "My Hero Academia S02 E10 - Shoto Todoroki Origin.mkv")
	if err := ValidateTargetPathComponents(root, valid); err != nil {
		t.Fatalf("unexpected error for valid target: %v", err)
	}

	invalidCases := []struct {
		name string
		path string
		want string
	}{
		{"colon", filepath.Join(root, "My Hero Academia S02 E10 - Shoto Todoroki: Origin.mkv"), "invalid character"},
		{"question", filepath.Join(root, "Who?.mkv"), "invalid character"},
		{"asterisk", filepath.Join(root, "Star*Ep.mkv"), "invalid character"},
		{"control", filepath.Join(root, "Bad\x07Name.mkv"), "invalid character"},
		{"trailing_dot", filepath.Join(root, "TrailingDot."), "space or period"},
		{"trailing_space", filepath.Join(root, "TrailingSpace "), "space or period"},
		{"reserved_con", filepath.Join(root, "CON.mkv"), "reserved device name"},
		{"reserved_nul_dir", filepath.Join(root, "nul", "Ep01.mkv"), "reserved device name"},
		{"reserved_com1", filepath.Join(root, "com1.txt"), "reserved device name"},
	}
	for _, tc := range invalidCases {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidateTargetPathComponents(root, tc.path)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("ValidateTargetPathComponents(%q) = %v, want %q", tc.path, err, tc.want)
			}
		})
	}
}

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

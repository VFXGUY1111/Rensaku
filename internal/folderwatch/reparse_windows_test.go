//go:build windows

package folderwatch

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func TestWatcherRejectsWindowsJunction(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "target")
	junction := filepath.Join(root, "junction")
	if err := os.MkdirAll(target, 0755); err != nil {
		t.Fatal(err)
	}
	command := exec.Command("cmd.exe", "/c", "mklink", "/J", junction, target)
	if output, err := command.CombinedOutput(); err != nil {
		t.Skipf("junction creation unavailable: %v (%s)", err, output)
	}
	watcher := New(50*time.Millisecond, nil)
	defer watcher.Stop()
	if err := watcher.StartFolders(root, []string{junction}); err == nil {
		t.Fatal("expected junction watch folder to be rejected")
	}
}

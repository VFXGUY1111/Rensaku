//go:build !windows

package folderwatch

import (
	"os"
	"testing"
)

func TestIsReparsePointIsFalseOutsideWindows(t *testing.T) {
	info, err := os.Stat(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if isReparsePoint(info) {
		t.Fatal("non-Windows helper must return false")
	}
}

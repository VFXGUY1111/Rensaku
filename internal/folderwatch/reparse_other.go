//go:build !windows

package folderwatch

import "os"

func isReparsePoint(info os.FileInfo) bool { return false }

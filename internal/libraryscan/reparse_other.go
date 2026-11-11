//go:build !windows

package libraryscan

import "os"

func isReparsePoint(info os.FileInfo) bool {
	return false
}

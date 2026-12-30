package libraryscan

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

func ValidateRoot(root string) (string, error) {
	absolute, err := filepath.Abs(strings.TrimSpace(root))
	if err != nil {
		return "", err
	}
	absolute = filepath.Clean(absolute)
	info, err := os.Lstat(absolute)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		return "", errors.New("library organization root must be a directory")
	}
	if info.Mode()&os.ModeSymlink != 0 || isReparsePoint(info) {
		return "", errors.New("library organization root cannot be a symbolic link, junction, or reparse point")
	}
	return absolute, nil
}

func PathInsideRoot(root, candidate string) bool {
	relative, err := filepath.Rel(filepath.Clean(root), filepath.Clean(candidate))
	return err == nil && relative != ".." && !strings.HasPrefix(relative, ".."+string(os.PathSeparator))
}

func ValidateExistingPathComponents(root, candidate string) error {
	root = filepath.Clean(root)
	candidate = filepath.Clean(candidate)
	if !PathInsideRoot(root, candidate) {
		return errors.New("path must stay inside the selected library root")
	}
	relative, err := filepath.Rel(root, candidate)
	if err != nil {
		return err
	}
	current := root
	for _, part := range strings.Split(relative, string(os.PathSeparator)) {
		if part == "" || part == "." {
			continue
		}
		current = filepath.Join(current, part)
		info, statErr := os.Lstat(current)
		if os.IsNotExist(statErr) {
			return nil
		}
		if statErr != nil {
			return statErr
		}
		if info.Mode()&os.ModeSymlink != 0 || isReparsePoint(info) {
			return errors.New("path cannot traverse a symbolic link, junction, or reparse point")
		}
	}
	return nil
}

func isReservedWindowsDeviceName(segment string) bool {
	stem := segment
	if dot := strings.IndexByte(segment, '.'); dot >= 0 {
		stem = segment[:dot]
	}
	upper := strings.ToUpper(strings.TrimSpace(stem))
	switch upper {
	case "CON", "PRN", "AUX", "NUL":
		return true
	}
	if len(upper) == 4 && (strings.HasPrefix(upper, "COM") || strings.HasPrefix(upper, "LPT")) {
		return upper[3] >= '1' && upper[3] <= '9'
	}
	return false
}

func ValidateTargetPathName(root, candidate string) error {
	root = filepath.Clean(root)
	candidate = filepath.Clean(candidate)
	if !PathInsideRoot(root, candidate) {
		return errors.New("path must stay inside the selected library root")
	}
	relative, err := filepath.Rel(root, candidate)
	if err != nil {
		return err
	}
	for _, part := range strings.Split(relative, string(os.PathSeparator)) {
		if part == "" || part == "." {
			continue
		}
		if part == ".." {
			return errors.New("path must stay inside the selected library root")
		}
		for _, r := range part {
			if r < 0x20 || strings.ContainsRune(`<>:"/\|?*`, r) {
				return fmt.Errorf("target name contains invalid character %q", r)
			}
		}
		if strings.HasSuffix(part, " ") || strings.HasSuffix(part, ".") {
			return fmt.Errorf("target name cannot end with a space or period: %s", part)
		}
		if isReservedWindowsDeviceName(part) {
			return fmt.Errorf("target name uses a reserved device name: %s", part)
		}
	}
	return nil
}

func ValidateTargetPathComponents(root, candidate string) error {
	if err := ValidateTargetPathName(root, candidate); err != nil {
		return err
	}
	return ValidateExistingPathComponents(root, candidate)
}

package libraryscan

import (
	"errors"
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

package libraryscan

import (
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

type FolderClassification struct {
	Kind   string `json:"kind"`
	Season int    `json:"season,omitempty"`
	Label  string `json:"label,omitempty"`
}

var (
	seasonFolderPattern  = regexp.MustCompile(`(?i)(?:^|[ ._-])(?:season|s)[ ._-]*0*(\d{1,3})(?:$|[ ._-])`)
	specialFolderPattern = regexp.MustCompile(`(?i)^(?:specials?|ovas?|onas?|extras?)$`)
	movieFolderPattern   = regexp.MustCompile(`(?i)^(?:movies?|films?)$`)
)

func ClassifyFolder(name string) FolderClassification {
	cleaned := strings.TrimSpace(filepath.Base(name))
	if cleaned == "" || cleaned == "." {
		return FolderClassification{Kind: "root"}
	}
	if specialFolderPattern.MatchString(cleaned) {
		return FolderClassification{Kind: "special", Season: 0, Label: cleaned}
	}
	if movieFolderPattern.MatchString(cleaned) {
		return FolderClassification{Kind: "movie", Label: cleaned}
	}
	if match := seasonFolderPattern.FindStringSubmatch(cleaned); len(match) == 2 {
		season, _ := strconv.Atoi(match[1])
		if season > 0 {
			return FolderClassification{Kind: "season", Season: season, Label: cleaned}
		}
	}
	return FolderClassification{Kind: "folder", Label: cleaned}
}

func ClassifyRelativeDirectory(relative string) FolderClassification {
	cleaned := filepath.Clean(strings.TrimSpace(relative))
	if cleaned == "" || cleaned == "." {
		return FolderClassification{Kind: "root"}
	}
	parts := strings.Split(cleaned, string(filepath.Separator))
	fallback := ClassifyFolder(parts[len(parts)-1])
	for index := len(parts) - 1; index >= 0; index-- {
		classification := ClassifyFolder(parts[index])
		switch classification.Kind {
		case "season", "special", "movie":
			return classification
		}
	}
	return fallback
}

func ShouldSkipDirectory(name string) bool {
	cleaned := strings.ToLower(strings.TrimSpace(name))
	if cleaned == "" {
		return false
	}
	if strings.HasPrefix(cleaned, ".") {
		return true
	}
	switch cleaned {
	case "node_modules", "dist", "build", "coverage", "vendor", "cache", "caches", "tmp", "temp", "backup", "backups", "__pycache__", ".cache", ".vite":
		return true
	default:
		return false
	}
}

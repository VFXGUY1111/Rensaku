package metadata

import (
	"errors"
	"regexp"
	"strings"
)

var (
	htmlTagPattern = regexp.MustCompile(`<[^>]*>`)
	errEnterTitle  = errors.New("enter a title")
)

func stripHTML(value string) string {
	return strings.TrimSpace(htmlTagPattern.ReplaceAllString(value, ""))
}

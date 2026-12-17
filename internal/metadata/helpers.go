package metadata

import (
	"errors"
	"html"
	"regexp"
	"strings"
)

var (
	htmlTagPattern = regexp.MustCompile(`<[^>]*>`)
	errEnterTitle  = errors.New("enter a title")
)

func stripHTML(value string) string {
	return strings.TrimSpace(html.UnescapeString(htmlTagPattern.ReplaceAllString(value, "")))
}

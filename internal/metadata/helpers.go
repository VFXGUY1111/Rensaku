package metadata

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
)

var htmlTagPattern = regexp.MustCompile(`<[^>]*>`)

func decodeJSONResponse(response *http.Response, operation string, target any) error {
	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		return fmt.Errorf("%s returned HTTP %d", operation, response.StatusCode)
	}
	if err := json.NewDecoder(response.Body).Decode(target); err != nil {
		return fmt.Errorf("decode %s response: %w", operation, err)
	}
	return nil
}

func stripHTML(value string) string {
	return strings.TrimSpace(htmlTagPattern.ReplaceAllString(value, ""))
}

package metadata

import (
	"fmt"
	"net/http"
	"strings"
)

// Resolve returns the implementation for a provider name used by the frontend.
func Resolve(name string, client *http.Client) (Provider, error) {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "tvmaze":
		return NewTVmaze(client), nil
	default:
		return nil, fmt.Errorf("metadata provider %q is not migrated yet", name)
	}
}

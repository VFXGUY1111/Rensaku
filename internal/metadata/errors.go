package metadata

import "fmt"

// ErrorCode identifies a provider failure without exposing provider-specific
// response formats to callers.
type ErrorCode string

const (
	ErrorMissingCredentials ErrorCode = "missing_credentials"
	ErrorInvalidCredentials ErrorCode = "invalid_credentials"
	ErrorRateLimited        ErrorCode = "rate_limited"
	ErrorUnavailable        ErrorCode = "provider_unavailable"
	ErrorNoResults          ErrorCode = "no_results"
	ErrorNoSeasons          ErrorCode = "no_seasons"
	ErrorNoEpisodes         ErrorCode = "no_episodes"
	ErrorTitlesUnavailable  ErrorCode = "episode_titles_unavailable"
	ErrorAmbiguousMatch     ErrorCode = "ambiguous_match"
	ErrorBadResponse        ErrorCode = "bad_response"
	ErrorUnsupported        ErrorCode = "unsupported_provider"
)

// ProviderError is the normalized error returned by metadata providers.
type ProviderError struct {
	Code      ErrorCode
	Provider  string
	Operation string
	Status    int
	Err       error
}

func (e *ProviderError) Error() string {
	if e == nil {
		return "metadata provider error"
	}
	message := string(e.Code)
	if e.Code == ErrorUnsupported && e.Provider != "" {
		message = fmt.Sprintf("metadata provider %q is not implemented yet", e.Provider)
	} else if e.Provider != "" && e.Operation != "" {
		message = fmt.Sprintf("%s %s", e.Provider, e.Operation)
	} else if e.Provider != "" {
		message = e.Provider
	}
	if e.Status > 0 {
		message = fmt.Sprintf("%s returned HTTP %d", message, e.Status)
	}
	if e.Err != nil {
		return fmt.Sprintf("%s: %v", message, e.Err)
	}
	return message
}

func (e *ProviderError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Err
}

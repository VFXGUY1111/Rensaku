package metadata

import "strings"

// Credentials keeps provider authentication data structured internally while
// AniLoom continues to support its existing single-string settings fields.
type Credentials struct {
	APIKey      string `json:"apiKey,omitempty"`
	AccessToken string `json:"accessToken,omitempty"`
	PIN         string `json:"pin,omitempty"`
	ClientID    string `json:"clientId,omitempty"`
	ClientVer   int    `json:"clientVersion,omitempty"`
	Username    string `json:"username,omitempty"`
	Password    string `json:"-"`
}

// CredentialsFromLegacy converts the current single-string setting without
// changing the persisted settings schema.
func CredentialsFromLegacy(providerName, value string) Credentials {
	value = strings.TrimSpace(value)
	credentials := Credentials{APIKey: value}

	switch normalizeProviderName(providerName) {
	case "themoviedb":
		if strings.HasPrefix(value, "eyJ") || strings.Count(value, ".") == 2 {
			credentials.APIKey = ""
			credentials.AccessToken = value
		}
	case "myanimelist":
		credentials.APIKey = ""
		credentials.ClientID = value
	case "anidb":
		credentials.APIKey = ""
		credentials.ClientID = value
		credentials.ClientVer = 1
	}

	return credentials
}

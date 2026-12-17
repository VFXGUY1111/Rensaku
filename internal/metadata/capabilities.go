package metadata

// Capabilities describes the operations a provider can perform.
type Capabilities struct {
	Search             bool `json:"search"`
	Seasons            bool `json:"seasons"`
	SeasonDetails      bool `json:"seasonDetails"`
	EpisodeList        bool `json:"episodeList"`
	EpisodeTitles      bool `json:"episodeTitles"`
	ShowDetails        bool `json:"showDetails"`
	ShowPeople         bool `json:"showPeople"`
	ShowEpisodes       bool `json:"showEpisodes"`
	RequiresCredential bool `json:"requiresCredential"`
}

// ProviderDescriptor is a stable frontend-facing description of a provider.
type ProviderDescriptor struct {
	Name         string       `json:"name"`
	Description  string       `json:"description"`
	Credential   string       `json:"credential,omitempty"`
	Capabilities Capabilities `json:"capabilities"`
}

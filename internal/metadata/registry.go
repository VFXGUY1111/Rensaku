package metadata

import "strings"

func normalizeProviderName(name string) string {
	return strings.ToLower(strings.TrimSpace(name))
}

// Resolve returns the implementation for a provider name used by the frontend.
func Resolve(name string, client *Client) (Provider, error) {
	switch normalizeProviderName(name) {
	case "tvmaze":
		return NewTVmaze(client), nil
	case "myanimelist":
		return NewMyAnimeList(client), nil
	case "anilist":
		return NewAniList(client), nil
	case "kitsu":
		return NewKitsu(client), nil
	case "themoviedb":
		return NewTMDB(client), nil
	case "thetvdb":
		return NewTVDB(client), nil
	case "omdb":
		return NewOMDb(client), nil
	case "anidb":
		return NewAniDB(client), nil
	default:
		return nil, &ProviderError{
			Code:     ErrorUnsupported,
			Provider: strings.TrimSpace(name),
			Err:      nil,
		}
	}
}

// Descriptors returns the metadata providers available to the frontend.
func Descriptors() []ProviderDescriptor {
	return []ProviderDescriptor{
		{
			Name:        "TVmaze",
			Description: "Search and episode titles",
			Capabilities: Capabilities{
				Search:        true,
				Seasons:       true,
				SeasonDetails: true,
				EpisodeList:   true,
				EpisodeTitles: true,
				ShowDetails:   true,
				ShowPeople:    true,
				ShowEpisodes:  true,
			},
		},
		{
			Name:        "MyAnimeList",
			Description: "Official anime metadata with verified TVmaze episode-title fallback",
			Credential:  "mal",
			Capabilities: Capabilities{
				Search:             true,
				Seasons:            true,
				SeasonDetails:      true,
				EpisodeList:        true,
				EpisodeTitles:      true,
				ShowDetails:        true,
				RequiresCredential: true,
			},
		},
		{
			Name:        "TheMovieDB",
			Description: "Search and episode titles",
			Credential:  "tmdb",
			Capabilities: Capabilities{
				Search:             true,
				Seasons:            true,
				SeasonDetails:      true,
				EpisodeList:        true,
				EpisodeTitles:      true,
				ShowDetails:        true,
				ShowPeople:         true,
				ShowEpisodes:       true,
				RequiresCredential: true,
			},
		},
		{
			Name:         "TheTVDB",
			Description:  "Search and episode titles",
			Credential:   "tvdb",
			Capabilities: Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, ShowPeople: true, ShowEpisodes: true, RequiresCredential: true},
		},
		{
			Name:         "OMDb",
			Description:  "Search and episode titles",
			Credential:   "omdb",
			Capabilities: Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, ShowPeople: true, ShowEpisodes: true, RequiresCredential: true},
		},
		{
			Name:         "AniDB",
			Description:  "Anime search and release metadata",
			Credential:   "anidb",
			Capabilities: Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, ShowPeople: true, ShowEpisodes: true, RequiresCredential: true},
		},
		{
			Name:         "AniList",
			Description:  "Anime search and metadata",
			Capabilities: Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, ShowPeople: true},
		},
		{
			Name:         "Kitsu",
			Description:  "Anime search and metadata",
			Capabilities: Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, ShowPeople: true, ShowEpisodes: true},
		},
	}
}

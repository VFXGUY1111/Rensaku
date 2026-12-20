package metadata

// SearchHit is a normalized metadata search result returned by any provider.
type SearchHit struct {
	ID           string   `json:"id"`
	Title        string   `json:"title"`
	Year         string   `json:"year"`
	Provider     string   `json:"provider"`
	Poster       string   `json:"poster,omitempty"`
	Summary      string   `json:"summary,omitempty"`
	ContentType  string   `json:"contentType,omitempty"`
	MediaType    string   `json:"mediaType,omitempty"`
	Language     string   `json:"language,omitempty"`
	Genres       []string `json:"genres,omitempty"`
	Status       string   `json:"status,omitempty"`
	Premiered    string   `json:"premiered,omitempty"`
	Ended        string   `json:"ended,omitempty"`
	SeasonCount  int      `json:"seasonCount,omitempty"`
	EpisodeCount int      `json:"episodeCount,omitempty"`
	Runtime      int      `json:"runtime,omitempty"`
}

// EpisodeInfo contains the provider's title and preserved canonical/group identifiers for one episode.
type EpisodeInfo struct {
	ID              string `json:"id,omitempty"`
	Number          int    `json:"number"`
	AbsoluteEpisode int    `json:"absoluteEpisode,omitempty"`
	OriginalSeason  *int   `json:"originalSeason,omitempty"`
	OriginalEpisode *int   `json:"originalEpisode,omitempty"`
	Title           string `json:"title"`
}

// SeasonDetail contains normalized information about one season or episode-group part.
type SeasonDetail struct {
	ID                      string `json:"id,omitempty"`
	Season                  int    `json:"season"`
	Name                    string `json:"name,omitempty"`
	Title                   string `json:"title,omitempty"`
	MediaType               string `json:"mediaType,omitempty"`
	Episodes                int    `json:"episodes"`
	EpisodeCountProvisional bool   `json:"episodeCountProvisional,omitempty"`
	AbsoluteVerified        *bool  `json:"absoluteVerified,omitempty"`
	Year                    string `json:"year,omitempty"`
	Premiered               string `json:"premiered,omitempty"`
	Ended                   string `json:"ended,omitempty"`
	Poster                  string `json:"poster,omitempty"`
	Summary                 string `json:"summary,omitempty"`
}

// EpisodeGroupSummary describes an alternative season structure exposed by TMDB.
type EpisodeGroupSummary struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Description  string `json:"description,omitempty"`
	Type         int    `json:"type"`
	TypeLabel    string `json:"typeLabel"`
	GroupCount   int    `json:"groupCount"`
	EpisodeCount int    `json:"episodeCount"`
	Network      string `json:"network,omitempty"`
}

type EpisodeGroupCatalog struct {
	OriginalSeasons       []SeasonDetail        `json:"originalSeasons"`
	OriginalSpecialsCount int                   `json:"originalSpecialsCount,omitempty"`
	Groups                []EpisodeGroupSummary `json:"groups"`
}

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

// EpisodeInfo contains the provider's title for one episode.
type EpisodeInfo struct {
	Number          int    `json:"number"`
	AbsoluteEpisode int    `json:"absoluteEpisode,omitempty"`
	Title           string `json:"title"`
}

// SeasonDetail contains normalized information about one season.
type SeasonDetail struct {
	Season    int    `json:"season"`
	Name      string `json:"name,omitempty"`
	Title     string `json:"title,omitempty"`
	MediaType string `json:"mediaType,omitempty"`
	Episodes  int    `json:"episodes"`
	Year      string `json:"year,omitempty"`
	Premiered string `json:"premiered,omitempty"`
	Ended     string `json:"ended,omitempty"`
	Poster    string `json:"poster,omitempty"`
	Summary   string `json:"summary,omitempty"`
}

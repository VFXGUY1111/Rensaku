package metadata

import "context"

// Provider defines the metadata operations used by Rensaku.
type Provider interface {
	Name() string
	Capabilities() Capabilities
	Validate(ctx context.Context, credentials Credentials) error
	Search(ctx context.Context, query string, credentials Credentials) ([]SearchHit, error)
	LoadSeasons(ctx context.Context, id string, credentials Credentials) ([]int, error)
	LoadSeasonDetails(ctx context.Context, id string, credentials Credentials) ([]SeasonDetail, error)
	LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error)
}

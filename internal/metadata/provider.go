package metadata

import "context"

// Provider defines the metadata operations used by AniLoom.
type Provider interface {
	Name() string
	Search(ctx context.Context, query, credential string) ([]SearchHit, error)
	LoadSeasons(ctx context.Context, id, credential string) ([]int, error)
	LoadSeasonDetails(ctx context.Context, id, credential string) ([]SeasonDetail, error)
	LoadEpisodes(ctx context.Context, id string, season int, credential string) ([]EpisodeInfo, error)
}

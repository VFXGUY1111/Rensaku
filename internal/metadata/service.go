package metadata

import (
	"context"
	"net/http"
	"strings"
)

// Service resolves providers and keeps orchestration out of the Wails bridge.
type Service struct {
	client *Client
}

func NewService(httpClient *http.Client) *Service {
	return &Service{client: NewClient(httpClient)}
}

func (s *Service) ProviderDescriptors() []ProviderDescriptor {
	return Descriptors()
}

func (s *Service) Search(ctx context.Context, providerName, query, legacyCredential string) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, &ProviderError{Code: ErrorNoResults, Provider: providerName, Operation: "search", Err: errEnterTitle}
	}
	provider, err := Resolve(providerName, s.client)
	if err != nil {
		return nil, err
	}
	return provider.Search(ctx, query, CredentialsFromLegacy(providerName, legacyCredential))
}

func (s *Service) LoadSeasons(ctx context.Context, providerName, id, legacyCredential string) ([]int, error) {
	provider, err := Resolve(providerName, s.client)
	if err != nil {
		return nil, err
	}
	return provider.LoadSeasons(ctx, id, CredentialsFromLegacy(providerName, legacyCredential))
}

func (s *Service) LoadSeasonDetails(ctx context.Context, providerName, id, legacyCredential string) ([]SeasonDetail, error) {
	provider, err := Resolve(providerName, s.client)
	if err != nil {
		return nil, err
	}
	return provider.LoadSeasonDetails(ctx, id, CredentialsFromLegacy(providerName, legacyCredential))
}

func (s *Service) LoadEpisodes(ctx context.Context, providerName, id string, season int, legacyCredential string) ([]EpisodeInfo, error) {
	provider, err := Resolve(providerName, s.client)
	if err != nil {
		return nil, err
	}
	return provider.LoadEpisodes(ctx, id, season, CredentialsFromLegacy(providerName, legacyCredential))
}

func (s *Service) LoadEpisodesWithCredentials(ctx context.Context, providerName, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	provider, err := Resolve(providerName, s.client)
	if err != nil {
		return nil, err
	}
	return provider.LoadEpisodes(ctx, id, season, credentials)
}

package metadata

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Service resolves providers and keeps orchestration out of the Wails bridge.
type Service struct {
	client           *Client
	showMu           sync.Mutex
	showCache        *showSessionCache
	showGates        map[string]*showRateGate
	showFlights      *showFlightGroup
	aniListURL       string
	tvmazeURL        string
	artworkMu        sync.Mutex
	artworkCache     *artworkSessionCache
	artworkSem       chan struct{}
	artworkFlights   *showFlightGroup
	artworkClient    *http.Client
	artworkTransport http.RoundTripper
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
	if normalizeProviderName(providerName) == "tvmaze" {
		canonicalID := canonicalTVmazeShowID(id)
		cache, _, _ := s.ensureShowStateFor("tvmaze")
		scopeKey := "tvmaze:" + canonicalID
		countsKey := "seasoncounts:" + scopeKey
		_, _, scopeGen, keyGen := cache.LookupOrSnapshot(scopeKey, countsKey)

		details, snap, hasSnap, err := s.newTVmazeAdapter().loadSeasonDetailsWithEvidence(ctx, id)
		if err != nil {
			return nil, err
		}
		if hasSnap {
			cache.SetIfGenerations(scopeKey, scopeGen, countsKey, keyGen, snap)
		}
		return details, nil
	}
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

func (s *Service) ensureShowStateFor(providerName string) (*showSessionCache, *showRateGate, *showFlightGroup) {
	key := normalizeProviderName(providerName)
	if key == "" {
		key = "anilist"
	}
	s.showMu.Lock()
	defer s.showMu.Unlock()
	if s.showCache == nil {
		s.showCache = newShowSessionCache()
	}
	if s.showGates == nil {
		s.showGates = make(map[string]*showRateGate)
	}
	gate := s.showGates[key]
	if gate == nil {
		gate = newShowRateGate()
		if key == "tvmaze" {
			gate.defaultCooldown = 10 * time.Second
		}
		s.showGates[key] = gate
	}
	if s.showFlights == nil {
		s.showFlights = newShowFlightGroup()
	}
	return s.showCache, gate, s.showFlights
}

func (s *Service) ensureShowDetailsState() (*showSessionCache, *showRateGate, *showFlightGroup) {
	return s.ensureShowStateFor("anilist")
}

func (s *Service) newAniListAdapter() *AniList {
	if strings.TrimSpace(s.aniListURL) != "" {
		return newAniListWithURL(s.client, s.aniListURL)
	}
	return NewAniList(s.client)
}

func (s *Service) newTVmazeAdapter() *TVmaze {
	if strings.TrimSpace(s.tvmazeURL) != "" {
		return newTVmazeWithBaseURL(s.client, s.tvmazeURL)
	}
	return NewTVmaze(s.client)
}

func (s *Service) ensureArtworkState() (*artworkSessionCache, chan struct{}, *showFlightGroup, *http.Client) {
	s.artworkMu.Lock()
	defer s.artworkMu.Unlock()
	if s.artworkCache == nil {
		s.artworkCache = newArtworkSessionCache(artworkCacheMaxEntries, artworkCacheMaxTotalBytes, artworkCacheTTL)
	}
	if s.artworkSem == nil {
		s.artworkSem = make(chan struct{}, artworkMaxConcurrentFetches)
	}
	if s.artworkFlights == nil {
		s.artworkFlights = newShowFlightGroup()
	}
	if s.artworkClient == nil {
		s.artworkClient = newDedicatedArtworkHTTPClient(s.artworkTransport)
	}
	return s.artworkCache, s.artworkSem, s.artworkFlights, s.artworkClient
}

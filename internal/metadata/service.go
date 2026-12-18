package metadata

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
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
	tmdbURL          string
	tmdbCredDigest   string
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

func (s *Service) Validate(ctx context.Context, providerName, legacyCredential string) error {
	provider, err := Resolve(providerName, s.client)
	if err != nil {
		return err
	}
	return provider.Validate(ctx, CredentialsFromLegacy(providerName, legacyCredential))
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
		if key == "tvmaze" || key == "themoviedb" {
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

func (s *Service) newTMDBAdapter() *TMDB {
	if strings.TrimSpace(s.tmdbURL) != "" {
		return newTMDBWithBaseURL(s.client, s.tmdbURL)
	}
	return NewTMDB(s.client)
}

type tmdbPreparedCall struct {
	creds         Credentials
	cache         *showSessionCache
	gate          *showRateGate
	flights       *showFlightGroup
	cached        any
	hit           bool
	providerEpoch uint64
	scopeGen      uint64
	keyGen        uint64
	hasDetails    bool
	details       ShowDetails
}

func (s *Service) prepareTMDBShowCall(
	legacyCredential string,
	operation string,
	canonicalID string,
	scopeKey string,
	cacheKey string,
	forceRefresh bool,
	invalidateWholeShow bool,
) (tmdbPreparedCall, error) {
	s.showMu.Lock()
	defer s.showMu.Unlock()

	if s.showCache == nil {
		s.showCache = newShowSessionCache()
	}
	if s.showGates == nil {
		s.showGates = make(map[string]*showRateGate)
	}
	gate := s.showGates["themoviedb"]
	if gate == nil {
		gate = newShowRateGate()
		gate.defaultCooldown = 10 * time.Second
		s.showGates["themoviedb"] = gate
	}
	if s.showFlights == nil {
		s.showFlights = newShowFlightGroup()
	}

	trimmed := strings.TrimSpace(legacyCredential)
	creds := CredentialsFromLegacy("TheMovieDB", trimmed)
	if strings.TrimSpace(creds.AccessToken) == "" && strings.TrimSpace(creds.APIKey) == "" {
		if s.tmdbCredDigest != "" {
			s.showCache.InvalidateProvider("themoviedb")
			s.tmdbCredDigest = ""
		}
		return tmdbPreparedCall{}, &ProviderError{
			Code:      ErrorMissingCredentials,
			Provider:  "TheMovieDB",
			Operation: operation,
			Err:       fmt.Errorf("API key or access token is required"),
		}
	}

	sum := sha256.Sum256([]byte(trimmed))
	digest := hex.EncodeToString(sum[:])
	if s.tmdbCredDigest != "" && s.tmdbCredDigest != digest {
		s.showCache.InvalidateProvider("themoviedb")
	}
	s.tmdbCredDigest = digest

	var cached any
	var hit bool
	var providerEpoch, scopeGen, keyGen uint64
	if forceRefresh {
		if invalidateWholeShow {
			scopeGen, keyGen = s.showCache.InvalidateShow("themoviedb", canonicalID)
		} else {
			scopeGen, keyGen = s.showCache.InvalidateKeyAndSnapshot(scopeKey, cacheKey)
		}
		providerEpoch = s.showCache.ProviderEpoch("themoviedb")
	} else {
		cached, hit, providerEpoch, scopeGen, keyGen = s.showCache.LookupOrSnapshotWithProviderEpoch("themoviedb", scopeKey, cacheKey)
	}

	var hasDetails bool
	var details ShowDetails
	if !hit && cacheKey != "details:"+scopeKey {
		if rawDet, detOK, detEpoch, detScopeGen, _ := s.showCache.LookupOrSnapshotWithProviderEpoch("themoviedb", scopeKey, "details:"+scopeKey); detOK && detEpoch == providerEpoch && detScopeGen == scopeGen {
			if det, castOK := rawDet.(ShowDetails); castOK {
				hasDetails = true
				details = det
			}
		}
	}

	return tmdbPreparedCall{
		creds:         creds,
		cache:         s.showCache,
		gate:          gate,
		flights:       s.showFlights,
		cached:        cached,
		hit:           hit,
		providerEpoch: providerEpoch,
		scopeGen:      scopeGen,
		keyGen:        keyGen,
		hasDetails:    hasDetails,
		details:       details,
	}, nil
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

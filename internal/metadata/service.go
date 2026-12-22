package metadata

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"net/http"
	"strconv"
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
	malURL           string
	malCredDigest    string
	malCredEpoch     uint64
	malRefreshNonce  uint64
	kitsuURL         string
	kitsuETagCache   *kitsuConditionalCache
	tvdbURL          string
	tvdbCredBytes    []byte
	tvdbCredGen      uint64
	tvdbTokens       map[uint64]tvdbToken
	omdbURL          string
	omdbCredBytes    []byte
	omdbCredGen      uint64
	anidbURL         string
	anidbCacheDir    string
	anidbCredBytes   []byte
	anidbCredGen     uint64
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

func (s *Service) resolveProvider(providerName string) (Provider, error) {
	switch normalizeProviderName(providerName) {
	case "themoviedb":
		return s.newTMDBAdapter(), nil
	case "omdb":
		return s.newOMDbAdapter(), nil
	case "anidb":
		return s.newAniDBAdapter(), nil
	}
	return Resolve(providerName, s.client)
}

func (s *Service) Validate(ctx context.Context, providerName, legacyCredential string) error {
	provider, err := s.resolveProvider(providerName)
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
	provider, err := s.resolveProvider(providerName)
	if err != nil {
		return nil, err
	}
	return provider.Search(ctx, query, CredentialsFromLegacy(providerName, legacyCredential))
}

func (s *Service) LoadSeasons(ctx context.Context, providerName, id, legacyCredential string) ([]int, error) {
	provider, err := s.resolveProvider(providerName)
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
	provider, err := s.resolveProvider(providerName)
	if err != nil {
		return nil, err
	}
	return provider.LoadSeasonDetails(ctx, id, CredentialsFromLegacy(providerName, legacyCredential))
}

func (s *Service) LoadEpisodes(ctx context.Context, providerName, id string, season int, legacyCredential string) ([]EpisodeInfo, error) {
	provider, err := s.resolveProvider(providerName)
	if err != nil {
		return nil, err
	}
	return provider.LoadEpisodes(ctx, id, season, CredentialsFromLegacy(providerName, legacyCredential))
}

func (s *Service) LoadEpisodesWithCredentials(ctx context.Context, providerName, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	provider, err := s.resolveProvider(providerName)
	if err != nil {
		return nil, err
	}
	return provider.LoadEpisodes(ctx, id, season, credentials)
}

func validateTMDBShowID(id, operation string) (string, error) {
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return "", &ProviderError{Code: ErrorBadResponse, Provider: "TheMovieDB", Operation: operation, Err: fmt.Errorf("invalid TheMovieDB TV series ID")}
	}
	return strconv.Itoa(number), nil
}

func validateTMDBShowAndGroupIDs(id, groupID, operation string) (string, string, error) {
	canonicalID, err := validateTMDBShowID(id, operation)
	if err != nil {
		return "", "", err
	}
	cleanGroup := strings.TrimSpace(groupID)
	if !tmdbEpisodeGroupIDPattern.MatchString(cleanGroup) {
		return "", "", &ProviderError{Code: ErrorBadResponse, Provider: "TheMovieDB", Operation: operation, Err: fmt.Errorf("invalid TheMovieDB episode group ID")}
	}
	return canonicalID, cleanGroup, nil
}

func (s *Service) LoadEpisodeGroupCatalog(ctx context.Context, providerName, id, legacyCredential string) (EpisodeGroupCatalog, error) {
	if normalizeProviderName(providerName) != "themoviedb" {
		return EpisodeGroupCatalog{OriginalSeasons: []SeasonDetail{}, Groups: []EpisodeGroupSummary{}}, nil
	}
	canonicalID, err := validateTMDBShowID(id, "episode groups")
	if err != nil {
		return EpisodeGroupCatalog{}, err
	}
	catalog, err := s.loadTMDBEpisodeGroupCatalog(ctx, canonicalID, legacyCredential, "episode groups", false)
	if err != nil {
		return EpisodeGroupCatalog{}, err
	}
	orig := make([]SeasonDetail, len(catalog.OriginalSeasons))
	copy(orig, catalog.OriginalSeasons)
	groups := make([]EpisodeGroupSummary, len(catalog.Groups))
	copy(groups, catalog.Groups)
	return EpisodeGroupCatalog{OriginalSeasons: orig, OriginalSpecialsCount: catalog.OriginalSpecialsCount, Groups: groups}, nil
}

func (s *Service) LoadEpisodeGroups(ctx context.Context, providerName, id, legacyCredential string) ([]EpisodeGroupSummary, error) {
	cat, err := s.LoadEpisodeGroupCatalog(ctx, providerName, id, legacyCredential)
	if err != nil {
		return nil, err
	}
	return cat.Groups, nil
}

func (s *Service) LoadSeasonDetailsWithEpisodeGroup(ctx context.Context, providerName, id, episodeGroupID, legacyCredential string) ([]SeasonDetail, error) {
	cleanGroup := strings.TrimSpace(episodeGroupID)
	if cleanGroup == "" {
		return s.LoadSeasonDetails(ctx, providerName, id, legacyCredential)
	}
	if normalizeProviderName(providerName) != "themoviedb" {
		return nil, &ProviderError{Code: ErrorUnsupported, Provider: providerName, Operation: "load season details"}
	}
	canonicalID, validGroup, err := validateTMDBShowAndGroupIDs(id, cleanGroup, "load season details")
	if err != nil {
		return nil, err
	}
	resolved, err := s.loadTMDBEpisodeGroupResolved(ctx, canonicalID, validGroup, legacyCredential, "load season details", false)
	if err != nil {
		return nil, err
	}
	if len(resolved.RenamerSeasons) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: "TheMovieDB", Operation: "load season details"}
	}
	out := make([]SeasonDetail, len(resolved.RenamerSeasons))
	copy(out, resolved.RenamerSeasons)
	return out, nil
}

func (s *Service) LoadEpisodesWithEpisodeGroup(ctx context.Context, providerName, id string, season int, episodeGroupID, legacyCredential string) ([]EpisodeInfo, error) {
	cleanGroup := strings.TrimSpace(episodeGroupID)
	if cleanGroup == "" {
		return s.LoadEpisodes(ctx, providerName, id, season, legacyCredential)
	}
	if normalizeProviderName(providerName) != "themoviedb" {
		return nil, &ProviderError{Code: ErrorUnsupported, Provider: providerName, Operation: "load episodes"}
	}
	canonicalID, validGroup, err := validateTMDBShowAndGroupIDs(id, cleanGroup, "load episodes")
	if err != nil {
		return nil, err
	}
	if season <= 0 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: "TheMovieDB", Operation: "load episodes"}
	}
	resolved, err := s.loadTMDBEpisodeGroupResolved(ctx, canonicalID, validGroup, legacyCredential, "load episodes", false)
	if err != nil {
		return nil, err
	}
	eps := resolved.RenamerEpisodes[season]
	if len(eps) == 0 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: "TheMovieDB", Operation: "load episodes"}
	}
	out := make([]EpisodeInfo, len(eps))
	copy(out, eps)
	return out, nil
}

func (s *Service) loadTMDBEpisodeGroupCatalog(ctx context.Context, canonicalID, legacyCredential, operation string, forceRefresh bool) (tmdbEpisodeGroupCatalog, error) {
	if err := ctx.Err(); err != nil {
		return tmdbEpisodeGroupCatalog{}, err
	}
	scopeKey := "themoviedb:" + canonicalID
	cacheKey := "epgroups:" + scopeKey
	prep, err := s.prepareTMDBShowCall(legacyCredential, operation, canonicalID, scopeKey, cacheKey, forceRefresh, false)
	if err != nil {
		return tmdbEpisodeGroupCatalog{}, err
	}
	if prep.hit {
		return prep.cached.(tmdbEpisodeGroupCatalog), nil
	}
	flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", cacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
	raw, err := prep.flights.DoFor(ctx, flightKey, "TheMovieDB", operation, func(callCtx context.Context) (any, error) {
		cat, err := s.newTMDBAdapter().loadEpisodeGroupCatalogWithGate(callCtx, canonicalID, prep.creds, prep.gate)
		if err != nil {
			return tmdbEpisodeGroupCatalog{}, err
		}
		prep.cache.SetIfGenerationsAndEpoch("themoviedb", prep.providerEpoch, scopeKey, prep.scopeGen, cacheKey, prep.keyGen, cat)
		return cat, nil
	})
	if err != nil {
		return tmdbEpisodeGroupCatalog{}, err
	}
	return raw.(tmdbEpisodeGroupCatalog), nil
}

func (s *Service) loadTMDBEpisodeGroupResolved(ctx context.Context, canonicalID, cleanGroupID, legacyCredential, operation string, forceRefresh bool) (tmdbResolvedEpisodeGroup, error) {
	if err := ctx.Err(); err != nil {
		return tmdbResolvedEpisodeGroup{}, err
	}
	catalog, err := s.loadTMDBEpisodeGroupCatalog(ctx, canonicalID, legacyCredential, operation, forceRefresh)
	if err != nil {
		return tmdbResolvedEpisodeGroup{}, err
	}
	if !catalog.HasGroup(cleanGroupID) {
		return tmdbResolvedEpisodeGroup{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "TheMovieDB",
			Operation: operation,
			Err:       fmt.Errorf("episode group %q does not belong to TheMovieDB series %s", cleanGroupID, canonicalID),
		}
	}

	scopeKey := "themoviedb:" + canonicalID
	cacheKey := fmt.Sprintf("epgroup:%s:%s", scopeKey, cleanGroupID)
	prep, err := s.prepareTMDBShowCall(legacyCredential, operation, canonicalID, scopeKey, cacheKey, forceRefresh, false)
	if err != nil {
		return tmdbResolvedEpisodeGroup{}, err
	}
	if prep.hit {
		return prep.cached.(tmdbResolvedEpisodeGroup), nil
	}
	flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", cacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
	raw, err := prep.flights.DoFor(ctx, flightKey, "TheMovieDB", operation, func(callCtx context.Context) (any, error) {
		resolved, err := s.newTMDBAdapter().loadEpisodeGroupWithGate(callCtx, canonicalID, cleanGroupID, catalog, prep.creds, prep.gate)
		if err != nil {
			return tmdbResolvedEpisodeGroup{}, err
		}
		prep.cache.SetIfGenerationsAndEpoch("themoviedb", prep.providerEpoch, scopeKey, prep.scopeGen, cacheKey, prep.keyGen, resolved)
		return resolved, nil
	})
	if err != nil {
		return tmdbResolvedEpisodeGroup{}, err
	}
	return raw.(tmdbResolvedEpisodeGroup), nil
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
		if key == "tvmaze" || key == "themoviedb" || key == "kitsu" || key == "thetvdb" || key == "omdb" || key == "anidb" {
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

func (s *Service) newMyAnimeListAdapter() *MyAnimeList {
	if strings.TrimSpace(s.malURL) != "" {
		return newMyAnimeListWithBaseURL(s.client, s.malURL)
	}
	return NewMyAnimeList(s.client)
}

func (s *Service) newKitsuAdapter() *Kitsu {
	if strings.TrimSpace(s.kitsuURL) != "" {
		return newKitsuWithBaseURL(s.client, s.kitsuURL)
	}
	return NewKitsu(s.client)
}

func (s *Service) newTVDBAdapter(credGen uint64) *TVDB {
	var p *TVDB
	if strings.TrimSpace(s.tvdbURL) != "" {
		p = newTVDBWithBaseURL(s.client, s.tvdbURL)
	} else {
		p = NewTVDB(s.client)
	}
	p.tokenStore = &tvdbTokenStore{
		get: func() (string, bool) {
			s.showMu.Lock()
			defer s.showMu.Unlock()
			if credGen == 0 || s.tvdbCredGen != credGen || s.tvdbTokens == nil {
				return "", false
			}
			tok, ok := s.tvdbTokens[credGen]
			if !ok || !time.Now().Before(tok.expiresAt) {
				return "", false
			}
			return tok.value, true
		},
		set: func(token string, expiresAt time.Time) {
			s.showMu.Lock()
			defer s.showMu.Unlock()
			if credGen == 0 || s.tvdbCredGen != credGen || len(s.tvdbCredBytes) == 0 {
				return
			}
			if s.tvdbTokens == nil {
				s.tvdbTokens = make(map[uint64]tvdbToken)
			}
			s.tvdbTokens[credGen] = tvdbToken{value: token, expiresAt: expiresAt}
		},
		del: func() {
			s.showMu.Lock()
			defer s.showMu.Unlock()
			if credGen == 0 || s.tvdbCredGen != credGen {
				return
			}
			delete(s.tvdbTokens, credGen)
		},
	}
	return p
}

func (s *Service) prepareTVDBShowCall(
	legacyCredential string,
	operation string,
	canonicalID string,
	scopeKey string,
	cacheKey string,
	forceRefresh bool,
	invalidateWholeShow bool,
) (tmdbPreparedCall, error) {
	return s.prepareTVDBShowCallWithCredentials(
		CredentialsFromLegacy("TheTVDB", strings.TrimSpace(legacyCredential)),
		operation, canonicalID, scopeKey, cacheKey, forceRefresh, invalidateWholeShow,
	)
}

func (s *Service) prepareTVDBShowCallWithCredentials(
	creds Credentials,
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
	gate := s.showGates["thetvdb"]
	if gate == nil {
		gate = newShowRateGate()
		gate.defaultCooldown = 10 * time.Second
		s.showGates["thetvdb"] = gate
	}
	if s.showFlights == nil {
		s.showFlights = newShowFlightGroup()
	}

	if strings.TrimSpace(creds.APIKey) == "" {
		if len(s.tvdbCredBytes) > 0 {
			s.showCache.InvalidateProvider("thetvdb")
			s.tvdbTokens = nil
			zeroBytes(s.tvdbCredBytes)
			s.tvdbCredBytes = nil
			s.tvdbCredGen++
		}
		return tmdbPreparedCall{}, &ProviderError{
			Code:      ErrorMissingCredentials,
			Provider:  "TheTVDB",
			Operation: operation,
			Err:       fmt.Errorf("API key is required"),
		}
	}

	credBytes := tvdbCredentialBytes(creds)
	if len(s.tvdbCredBytes) == 0 {
		s.tvdbCredGen++
		s.tvdbCredBytes = credBytes
	} else if subtle.ConstantTimeCompare(s.tvdbCredBytes, credBytes) != 1 {
		s.showCache.InvalidateProvider("thetvdb")
		s.tvdbTokens = nil
		zeroBytes(s.tvdbCredBytes)
		s.tvdbCredGen++
		s.tvdbCredBytes = credBytes
	} else {
		zeroBytes(credBytes)
	}

	var cached any
	var hit bool
	var providerEpoch, scopeGen, keyGen uint64
	if forceRefresh {
		if invalidateWholeShow {
			scopeGen, keyGen = s.showCache.InvalidateShow("thetvdb", canonicalID)
		} else {
			scopeGen, keyGen = s.showCache.InvalidateKeyAndSnapshot(scopeKey, cacheKey)
		}
		providerEpoch = s.showCache.ProviderEpoch("thetvdb")
	} else {
		cached, hit, providerEpoch, scopeGen, keyGen = s.showCache.LookupOrSnapshotWithProviderEpoch("thetvdb", scopeKey, cacheKey)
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
		credGen:       s.tvdbCredGen,
	}, nil
}

func (s *Service) newOMDbAdapter() *OMDb {
	if strings.TrimSpace(s.omdbURL) != "" {
		return newOMDbWithBaseURL(s.client, s.omdbURL)
	}
	return NewOMDb(s.client)
}

func (s *Service) prepareOMDbShowCall(
	legacyCredential string,
	operation string,
	canonicalID string,
	scopeKey string,
	cacheKey string,
	forceRefresh bool,
	invalidateWholeShow bool,
) (tmdbPreparedCall, error) {
	return s.prepareOMDbShowCallWithCredentials(
		CredentialsFromLegacy("OMDb", strings.TrimSpace(legacyCredential)),
		operation, canonicalID, scopeKey, cacheKey, forceRefresh, invalidateWholeShow,
	)
}

func (s *Service) prepareOMDbShowCallWithCredentials(
	creds Credentials,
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
	gate := s.showGates["omdb"]
	if gate == nil {
		gate = newShowRateGate()
		gate.defaultCooldown = 10 * time.Second
		s.showGates["omdb"] = gate
	}
	if s.showFlights == nil {
		s.showFlights = newShowFlightGroup()
	}

	credBytes := omdbCredentialBytes(creds)
	if len(credBytes) == 0 {
		if len(s.omdbCredBytes) > 0 {
			s.showCache.InvalidateProvider("omdb")
			zeroBytes(s.omdbCredBytes)
			s.omdbCredBytes = nil
			s.omdbCredGen++
		}
		return tmdbPreparedCall{}, &ProviderError{
			Code:      ErrorMissingCredentials,
			Provider:  "OMDb",
			Operation: operation,
			Err:       fmt.Errorf("API key is required"),
		}
	}

	if len(s.omdbCredBytes) == 0 {
		s.omdbCredGen++
		s.omdbCredBytes = credBytes
	} else if subtle.ConstantTimeCompare(s.omdbCredBytes, credBytes) != 1 {
		s.showCache.InvalidateProvider("omdb")
		zeroBytes(s.omdbCredBytes)
		s.omdbCredGen++
		s.omdbCredBytes = credBytes
	} else {
		zeroBytes(credBytes)
	}

	var cached any
	var hit bool
	var providerEpoch, scopeGen, keyGen uint64
	if forceRefresh {
		if invalidateWholeShow {
			scopeGen, keyGen = s.showCache.InvalidateShow("omdb", canonicalID)
		} else {
			scopeGen, keyGen = s.showCache.InvalidateKeyAndSnapshot(scopeKey, cacheKey)
		}
		providerEpoch = s.showCache.ProviderEpoch("omdb")
	} else {
		cached, hit, providerEpoch, scopeGen, keyGen = s.showCache.LookupOrSnapshotWithProviderEpoch("omdb", scopeKey, cacheKey)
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
		credGen:       s.omdbCredGen,
	}, nil
}

func (s *Service) newAniDBAdapter() *AniDB {
	if strings.TrimSpace(s.anidbURL) != "" || strings.TrimSpace(s.anidbCacheDir) != "" {
		p := newAniDBForTest(s.client, s.anidbURL, s.anidbURL, s.anidbCacheDir)
		if strings.TrimSpace(s.anidbURL) == "" {
			p.apiURL = aniDBHTTPAPIBaseURL
			p.titleURL = aniDBTitleDumpURL
		}
		return p
	}
	return NewAniDB(s.client)
}

func (s *Service) prepareAniDBShowCall(
	legacyCredential string,
	operation string,
	canonicalID string,
	scopeKey string,
	cacheKey string,
	forceRefresh bool,
	invalidateWholeShow bool,
) (tmdbPreparedCall, error) {
	creds := CredentialsFromLegacy("AniDB", strings.TrimSpace(legacyCredential))
	s.showMu.Lock()
	defer s.showMu.Unlock()

	if s.showCache == nil {
		s.showCache = newShowSessionCache()
	}
	if s.showGates == nil {
		s.showGates = make(map[string]*showRateGate)
	}
	gate := s.showGates["anidb"]
	if gate == nil {
		gate = newShowRateGate()
		gate.defaultCooldown = 10 * time.Second
		s.showGates["anidb"] = gate
	}
	if s.showFlights == nil {
		s.showFlights = newShowFlightGroup()
	}

	credBytes := aniDBCredentialBytes(creds)
	if len(credBytes) == 0 {
		if len(s.anidbCredBytes) > 0 {
			s.showCache.InvalidateProvider("anidb")
			zeroBytes(s.anidbCredBytes)
			s.anidbCredBytes = nil
			s.anidbCredGen++
		}
		return tmdbPreparedCall{}, &ProviderError{
			Code:      ErrorMissingCredentials,
			Provider:  "AniDB",
			Operation: operation,
			Err:       fmt.Errorf("Client ID is required"),
		}
	}
	if creds.ClientVer <= 0 {
		zeroBytes(credBytes)
		return tmdbPreparedCall{}, &ProviderError{
			Code:      ErrorInvalidCredentials,
			Provider:  "AniDB",
			Operation: operation,
			Err:       fmt.Errorf("client version is invalid"),
		}
	}

	if len(s.anidbCredBytes) == 0 {
		s.anidbCredGen++
		s.anidbCredBytes = credBytes
	} else if subtle.ConstantTimeCompare(s.anidbCredBytes, credBytes) != 1 {
		s.showCache.InvalidateProvider("anidb")
		zeroBytes(s.anidbCredBytes)
		s.anidbCredGen++
		s.anidbCredBytes = credBytes
	} else {
		zeroBytes(credBytes)
	}

	var cached any
	var hit bool
	var providerEpoch, scopeGen, keyGen uint64
	if forceRefresh {
		if invalidateWholeShow {
			scopeGen, keyGen = s.showCache.InvalidateShow("anidb", canonicalID)
		} else {
			scopeGen, keyGen = s.showCache.InvalidateKeyAndSnapshot(scopeKey, cacheKey)
		}
		providerEpoch = s.showCache.ProviderEpoch("anidb")
	} else {
		cached, hit, providerEpoch, scopeGen, keyGen = s.showCache.LookupOrSnapshotWithProviderEpoch("anidb", scopeKey, cacheKey)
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
		credGen:       s.anidbCredGen,
	}, nil
}

type kitsuPreparedCall struct {
	gate      *showRateGate
	flights   *showFlightGroup
	etagCache *kitsuConditionalCache
	keyGen    uint64
}

func (s *Service) prepareKitsuShowCall(canonicalID, cacheKey string, forceRefresh, invalidateWholeShow bool) kitsuPreparedCall {
	s.showMu.Lock()
	defer s.showMu.Unlock()

	if s.showGates == nil {
		s.showGates = make(map[string]*showRateGate)
	}
	gate := s.showGates["kitsu"]
	if gate == nil {
		gate = newShowRateGate()
		gate.defaultCooldown = 10 * time.Second
		s.showGates["kitsu"] = gate
	}
	if s.showFlights == nil {
		s.showFlights = newShowFlightGroup()
	}
	if s.kitsuETagCache == nil {
		s.kitsuETagCache = newKitsuConditionalCache(kitsuETagMaxEntries)
	}

	var keyGen uint64
	if forceRefresh {
		if invalidateWholeShow {
			keyGen = s.kitsuETagCache.InvalidateShow(canonicalID, cacheKey)
		} else {
			keyGen = s.kitsuETagCache.InvalidateKey(cacheKey)
		}
	} else {
		_, _, _, keyGen = s.kitsuETagCache.Snapshot(cacheKey)
	}

	return kitsuPreparedCall{
		gate:      gate,
		flights:   s.showFlights,
		etagCache: s.kitsuETagCache,
		keyGen:    keyGen,
	}
}

type malPreparedCall struct {
	creds        Credentials
	gate         *showRateGate
	flights      *showFlightGroup
	credEpoch    uint64
	refreshNonce uint64
}

func (s *Service) prepareMALShowCall(legacyCredential, operation string, forceRefresh bool) (malPreparedCall, error) {
	s.showMu.Lock()
	defer s.showMu.Unlock()

	if s.showGates == nil {
		s.showGates = make(map[string]*showRateGate)
	}
	gate := s.showGates["myanimelist"]
	if gate == nil {
		gate = newShowRateGate()
		s.showGates["myanimelist"] = gate
	}
	if s.showFlights == nil {
		s.showFlights = newShowFlightGroup()
	}

	trimmed := strings.TrimSpace(legacyCredential)
	creds := CredentialsFromLegacy("MyAnimeList", trimmed)
	if strings.TrimSpace(creds.ClientID) == "" {
		if s.malCredDigest != "" {
			s.malCredDigest = ""
			s.malCredEpoch++
		}
		return malPreparedCall{}, &ProviderError{
			Code:      ErrorMissingCredentials,
			Provider:  "MyAnimeList",
			Operation: operation,
			Err:       fmt.Errorf("Client ID is required"),
		}
	}

	sum := sha256.Sum256([]byte(trimmed))
	digest := hex.EncodeToString(sum[:])
	if s.malCredDigest != "" && s.malCredDigest != digest {
		s.malCredEpoch++
	}
	s.malCredDigest = digest
	if forceRefresh {
		s.malRefreshNonce++
	}

	return malPreparedCall{
		creds:        creds,
		gate:         gate,
		flights:      s.showFlights,
		credEpoch:    s.malCredEpoch,
		refreshNonce: s.malRefreshNonce,
	}, nil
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
	credGen       uint64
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

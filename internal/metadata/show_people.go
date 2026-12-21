package metadata

import (
	"context"
	"fmt"
	"strconv"
	"strings"
)

// ShowPerson is provider-attributed and contains only public profile fields.
type ShowPerson struct {
	ID             string       `json:"id"`
	Name           string       `json:"name"`
	NativeName     string       `json:"nativeName,omitempty"`
	Image          string       `json:"image,omitempty"`
	Role           string       `json:"role,omitempty"`
	PerformerLabel string       `json:"performerLabel,omitempty"`
	VoiceActors    []ShowPerson `json:"voiceActors"`
}

type ShowPeople struct {
	Provider    string       `json:"provider"`
	ID          string       `json:"id"`
	Kind        string       `json:"kind"`
	People      []ShowPerson `json:"people"`
	HasNextPage bool         `json:"hasNextPage"`
	Total       int          `json:"total,omitempty"`
}

// LoadShowPeople fetches one bounded page on demand, never during overview loading.
func (p *AniList) LoadShowPeople(ctx context.Context, id, kind string, page int) (ShowPeople, error) {
	return p.loadShowPeopleWithGate(ctx, id, kind, page, nil)
}

func (p *AniList) loadShowPeopleWithGate(ctx context.Context, id, kind string, page int, gate *showRateGate) (ShowPeople, error) {
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 || page < 1 || page > 100 || (kind != "characters" && kind != "staff") {
		return ShowPeople{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show people", Err: fmt.Errorf("invalid Show Details people request")}
	}
	if err := ctx.Err(); err != nil {
		return ShowPeople{}, err
	}
	const charQuery = `query ($id: Int!, $page: Int!) {
 Media(id: $id, type: ANIME) {
  id
  characters(page: $page, perPage: 24, sort: [ROLE, RELEVANCE, ID]) {
   pageInfo { total hasNextPage }
   edges {
    role
    node { id name { full native } image { large medium } }
    voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { id name { full native } image { large medium } }
   }
  }
 }
}`
	const staffQuery = `query ($id: Int!, $page: Int!) {
 Media(id: $id, type: ANIME) {
  id
  staff(page: $page, perPage: 24, sort: [RELEVANCE, ID]) {
   pageInfo { total hasNextPage }
   edges {
    role
    node { id name { full native } image { large medium } }
   }
  }
 }
}`
	selected := charQuery
	if kind == "staff" {
		selected = staffQuery
	}
	type person struct {
		ID   int `json:"id"`
		Name struct {
			Full   string `json:"full"`
			Native string `json:"native"`
		} `json:"name"`
		Image struct {
			Large  string `json:"large"`
			Medium string `json:"medium"`
		} `json:"image"`
	}
	type edge struct {
		Role        string   `json:"role"`
		Node        person   `json:"node"`
		VoiceActors []person `json:"voiceActors"`
	}
	type connection struct {
		PageInfo struct {
			Total       int  `json:"total"`
			HasNextPage bool `json:"hasNextPage"`
		} `json:"pageInfo"`
		Edges []edge `json:"edges"`
	}
	var response struct {
		Data struct {
			Media *struct {
				ID         int        `json:"id"`
				Characters connection `json:"characters"`
				Staff      connection `json:"staff"`
			} `json:"Media"`
		} `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := doShowGraphQL(ctx, p.client, p.url, p.Name(), "show people", selected, map[string]any{"id": number, "page": page}, gate, &response); err != nil {
		return ShowPeople{}, err
	}
	if len(response.Errors) > 0 {
		return ShowPeople{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show people", Err: fmt.Errorf("GraphQL: %s", response.Errors[0].Message)}
	}
	if response.Data.Media == nil || response.Data.Media.ID != number {
		return ShowPeople{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show people", Err: fmt.Errorf("AniList returned no matching media ID")}
	}
	c := response.Data.Media.Characters
	if kind == "staff" {
		c = response.Data.Media.Staff
	}
	pickImg := func(large, medium string) string {
		if s := safeShowImageURL(large); s != "" {
			return s
		}
		return safeShowImageURL(medium)
	}
	out := ShowPeople{
		Provider:    "AniList",
		ID:          strconv.Itoa(number),
		Kind:        kind,
		People:      make([]ShowPerson, 0, len(c.Edges)),
		HasNextPage: c.PageInfo.HasNextPage && page < 100,
		Total:       c.PageInfo.Total,
	}
	for _, e := range c.Edges {
		if e.Node.ID <= 0 {
			continue
		}
		item := ShowPerson{
			ID:          strconv.Itoa(e.Node.ID),
			Name:        strings.TrimSpace(e.Node.Name.Full),
			NativeName:  strings.TrimSpace(e.Node.Name.Native),
			Image:       pickImg(e.Node.Image.Large, e.Node.Image.Medium),
			Role:        strings.TrimSpace(e.Role),
			VoiceActors: make([]ShowPerson, 0, len(e.VoiceActors)),
		}
		for _, v := range e.VoiceActors {
			if v.ID > 0 {
				item.VoiceActors = append(item.VoiceActors, ShowPerson{
					ID:         strconv.Itoa(v.ID),
					Name:       strings.TrimSpace(v.Name.Full),
					NativeName: strings.TrimSpace(v.Name.Native),
					Image:      pickImg(v.Image.Large, v.Image.Medium),
				})
			}
		}
		out.People = append(out.People, item)
	}
	return out, nil
}

func (s *Service) LoadShowPeople(ctx context.Context, providerName, id, kind string, page int, forceRefresh bool) (ShowPeople, error) {
	return s.LoadShowPeopleWithCredential(ctx, providerName, id, kind, page, "", forceRefresh)
}

func (s *Service) LoadShowPeopleWithCredential(ctx context.Context, providerName, id, kind string, page int, legacyCredential string, forceRefresh bool) (ShowPeople, error) {
	providerKey := normalizeProviderName(providerName)
	if providerKey != "anilist" && providerKey != "tvmaze" && providerKey != "themoviedb" && providerKey != "kitsu" && providerKey != "thetvdb" && providerKey != "omdb" && providerKey != "anidb" {
		return ShowPeople{}, &ProviderError{Code: ErrorUnsupported, Provider: providerName, Operation: "show people"}
	}
	displayProvider := "AniList"
	switch providerKey {
	case "tvmaze":
		displayProvider = "TVmaze"
	case "themoviedb":
		displayProvider = "TheMovieDB"
	case "kitsu":
		displayProvider = "Kitsu"
	case "thetvdb":
		displayProvider = "TheTVDB"
	case "omdb":
		displayProvider = "OMDb"
	case "anidb":
		displayProvider = "AniDB"
	}
	if page < 1 || page > 100 || (kind != "characters" && kind != "staff") {
		return ShowPeople{}, &ProviderError{Code: ErrorBadResponse, Provider: displayProvider, Operation: "show people", Err: fmt.Errorf("invalid Show Details people request")}
	}
	var canonicalID string
	if providerKey == "omdb" {
		validID, err := validateOMDbID(id, "show people")
		if err != nil {
			return ShowPeople{}, err
		}
		canonicalID = validID
	} else {
		number, err := strconv.Atoi(strings.TrimSpace(id))
		if err != nil || number <= 0 {
			return ShowPeople{}, &ProviderError{Code: ErrorBadResponse, Provider: displayProvider, Operation: "show people", Err: fmt.Errorf("invalid Show Details people request")}
		}
		canonicalID = strconv.Itoa(number)
	}
	scopeKey := providerKey + ":" + canonicalID

	if providerKey == "anidb" {
		rawCacheKey := fmt.Sprintf("people_all:%s:%s", scopeKey, kind)
		prep, prepErr := s.prepareAniDBShowCall(legacyCredential, "show people", canonicalID, scopeKey, rawCacheKey, forceRefresh, false)
		if prepErr != nil {
			return ShowPeople{}, prepErr
		}
		var allPeople []ShowPerson
		if prep.hit {
			allPeople = prep.cached.([]ShowPerson)
		} else {
			flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", rawCacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
			raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show people", func(callCtx context.Context) (any, error) {
				bundle, err := s.newAniDBAdapter().loadShowBundleWithGate(callCtx, canonicalID, prep.creds, prep.gate)
				if err != nil {
					return nil, err
				}
				selected := bundle.Cast
				if kind == "staff" {
					selected = bundle.Crew
				}
				if !bundle.Stale {
					detKey := "details:" + scopeKey
					_, _, dEpoch, dScopeGen, dKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("anidb", scopeKey, detKey)
					if dEpoch == prep.providerEpoch && dScopeGen == prep.scopeGen {
						prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, detKey, dKeyGen, bundle.Details)
					}
					epsKey := fmt.Sprintf("episodes:%s:all", scopeKey)
					_, _, eEpoch, eScopeGen, eKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("anidb", scopeKey, epsKey)
					if eEpoch == prep.providerEpoch && eScopeGen == prep.scopeGen {
						prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, epsKey, eKeyGen, bundle.Episodes)
					}
					prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, rawCacheKey, prep.keyGen, selected)
				}
				return selected, nil
			})
			if err != nil {
				return ShowPeople{}, err
			}
			allPeople = raw.([]ShowPerson)
		}
		return sliceShowPeoplePage(displayProvider, canonicalID, kind, page, aniDBPeoplePageSize, allPeople), nil
	}

	if providerKey == "omdb" {
		rawCacheKey := fmt.Sprintf("people_all:%s:%s", scopeKey, kind)
		prep, prepErr := s.prepareOMDbShowCall(legacyCredential, "show people", canonicalID, scopeKey, rawCacheKey, forceRefresh, false)
		if prepErr != nil {
			return ShowPeople{}, prepErr
		}
		var allPeople []ShowPerson
		if prep.hit {
			allPeople = prep.cached.([]ShowPerson)
		} else {
			flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", rawCacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
			raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show people", func(callCtx context.Context) (any, error) {
				det, cast, crew, err := s.newOMDbAdapter().loadShowDetailsAndPeopleWithGate(callCtx, canonicalID, prep.creds, prep.gate)
				if err != nil {
					return nil, err
				}
				detKey := "details:" + scopeKey
				_, _, dEpoch, dScopeGen, dKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("omdb", scopeKey, detKey)
				if dEpoch == prep.providerEpoch && dScopeGen == prep.scopeGen {
					prep.cache.SetIfGenerationsAndEpoch("omdb", prep.providerEpoch, scopeKey, prep.scopeGen, detKey, dKeyGen, det)
				}
				selected := cast
				if kind == "staff" {
					selected = crew
				}
				prep.cache.SetIfGenerationsAndEpoch("omdb", prep.providerEpoch, scopeKey, prep.scopeGen, rawCacheKey, prep.keyGen, selected)
				return selected, nil
			})
			if err != nil {
				return ShowPeople{}, err
			}
			allPeople = raw.([]ShowPerson)
		}
		return sliceShowPeoplePage(displayProvider, canonicalID, kind, page, omdbPeoplePageSize, allPeople), nil
	}

	if providerKey == "thetvdb" {
		rawCacheKey := fmt.Sprintf("people_all:%s:%s", scopeKey, kind)
		prep, prepErr := s.prepareTVDBShowCall(legacyCredential, "show people", canonicalID, scopeKey, rawCacheKey, forceRefresh, false)
		if prepErr != nil {
			return ShowPeople{}, prepErr
		}
		var allPeople []ShowPerson
		if prep.hit {
			allPeople = prep.cached.([]ShowPerson)
		} else {
			flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", rawCacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
			raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show people", func(callCtx context.Context) (any, error) {
				det, cast, crew, err := s.newTVDBAdapter(prep.credGen).loadShowDetailsAndPeopleWithGate(callCtx, canonicalID, prep.creds, prep.gate)
				if err != nil {
					return nil, err
				}
				detKey := "details:" + scopeKey
				_, _, dEpoch, dScopeGen, dKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("thetvdb", scopeKey, detKey)
				if dEpoch == prep.providerEpoch && dScopeGen == prep.scopeGen {
					prep.cache.SetIfGenerationsAndEpoch("thetvdb", prep.providerEpoch, scopeKey, prep.scopeGen, detKey, dKeyGen, det)
				}
				selected := cast
				if kind == "staff" {
					selected = crew
				}
				prep.cache.SetIfGenerationsAndEpoch("thetvdb", prep.providerEpoch, scopeKey, prep.scopeGen, rawCacheKey, prep.keyGen, selected)
				return selected, nil
			})
			if err != nil {
				return ShowPeople{}, err
			}
			allPeople = raw.([]ShowPerson)
		}
		return sliceShowPeoplePage(displayProvider, canonicalID, kind, page, tvdbPeoplePageSize, allPeople), nil
	}

	if providerKey == "themoviedb" {
		rawCacheKey := fmt.Sprintf("people_all:%s:%s", scopeKey, kind)
		prep, prepErr := s.prepareTMDBShowCall(legacyCredential, "show people", canonicalID, scopeKey, rawCacheKey, forceRefresh, false)
		if prepErr != nil {
			return ShowPeople{}, prepErr
		}
		var allPeople []ShowPerson
		if prep.hit {
			allPeople = prep.cached.([]ShowPerson)
		} else {
			isAnimation := false
			hasKnownAnimation := prep.hasDetails
			if prep.hasDetails {
				isAnimation = isTMDBShowDetailsAnimation(prep.details)
			}
			flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", rawCacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
			raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show people", func(callCtx context.Context) (any, error) {
				items, err := s.newTMDBAdapter().loadShowPeopleWithGate(callCtx, canonicalID, kind, isAnimation, hasKnownAnimation, prep.creds, prep.gate)
				if err != nil {
					return nil, err
				}
				prep.cache.SetIfGenerationsAndEpoch("themoviedb", prep.providerEpoch, scopeKey, prep.scopeGen, rawCacheKey, prep.keyGen, items)
				return items, nil
			})
			if err != nil {
				return ShowPeople{}, err
			}
			allPeople = raw.([]ShowPerson)
		}
		return sliceShowPeoplePage(displayProvider, canonicalID, kind, page, 24, allPeople), nil
	}

	if providerKey == "kitsu" {
		key := fmt.Sprintf("people:kitsu:%s:%s:p%d", canonicalID, kind, page)
		prep := s.prepareKitsuShowCall(canonicalID, key, forceRefresh, false)
		flightKey := fmt.Sprintf("%s@r%d", key, prep.keyGen)
		raw, err := prep.flights.DoFor(ctx, flightKey, "Kitsu", "show people", func(callCtx context.Context) (any, error) {
			var cachedETag string
			var cachedVal any
			var hasETag bool
			if !forceRefresh {
				cachedETag, cachedVal, hasETag, _ = prep.etagCache.Snapshot(key)
			}
			if !hasETag {
				cachedETag = ""
			}
			res, newETag, notModified, err := s.newKitsuAdapter().loadShowPeopleWithGate(callCtx, canonicalID, kind, page, prep.gate, cachedETag)
			if err != nil {
				return ShowPeople{}, err
			}
			if notModified {
				if prev, ok := cachedVal.(ShowPeople); ok {
					if newETag != "" {
						prep.etagCache.SetIfGen(key, prep.keyGen, newETag, prev)
					}
					return prev, nil
				}
				res, newETag, _, err = s.newKitsuAdapter().loadShowPeopleWithGate(callCtx, canonicalID, kind, page, prep.gate, "")
				if err != nil {
					return ShowPeople{}, err
				}
			}
			if newETag != "" {
				prep.etagCache.SetIfGen(key, prep.keyGen, newETag, res)
			}
			return res, nil
		})
		if err != nil {
			return ShowPeople{}, err
		}
		return raw.(ShowPeople), nil
	}

	cache, gate, flights := s.ensureShowStateFor(providerKey)
	if providerKey == "tvmaze" {
		rawCacheKey := fmt.Sprintf("people_all:%s:%s", scopeKey, kind)
		var scopeGen, keyGen uint64
		var allPeople []ShowPerson
		var haveAll bool
		if forceRefresh {
			scopeGen, keyGen = cache.InvalidateKeyAndSnapshot(scopeKey, rawCacheKey)
		} else {
			var cached any
			cached, haveAll, scopeGen, keyGen = cache.LookupOrSnapshot(scopeKey, rawCacheKey)
			if haveAll {
				allPeople = cached.([]ShowPerson)
			}
		}
		if !haveAll {
			flightKey := fmt.Sprintf("%s@a%d.k%d", rawCacheKey, scopeGen, keyGen)
			raw, err := flights.DoFor(ctx, flightKey, "TVmaze", "show people", func(callCtx context.Context) (any, error) {
				items, err := s.newTVmazeAdapter().loadShowPeopleWithGate(callCtx, canonicalID, kind, gate)
				if err != nil {
					return nil, err
				}
				cache.SetIfGenerations(scopeKey, scopeGen, rawCacheKey, keyGen, items)
				return items, nil
			})
			if err != nil {
				return ShowPeople{}, err
			}
			allPeople = raw.([]ShowPerson)
		}
		return sliceShowPeoplePage("TVmaze", canonicalID, kind, page, 24, allPeople), nil
	}

	cacheKey := fmt.Sprintf("people:%s:%s:%d", scopeKey, kind, page)
	var scopeGen, keyGen uint64
	if forceRefresh {
		scopeGen, keyGen = cache.InvalidateKeyAndSnapshot(scopeKey, cacheKey)
	} else {
		var cached any
		var ok bool
		cached, ok, scopeGen, keyGen = cache.LookupOrSnapshot(scopeKey, cacheKey)
		if ok {
			return cached.(ShowPeople), nil
		}
	}
	flightKey := fmt.Sprintf("%s@a%d.k%d", cacheKey, scopeGen, keyGen)

	raw, err := flights.DoFor(ctx, flightKey, "AniList", "show people", func(callCtx context.Context) (any, error) {
		res, err := s.newAniListAdapter().loadShowPeopleWithGate(callCtx, canonicalID, kind, page, gate)
		if err != nil {
			return ShowPeople{}, err
		}
		cache.SetIfGenerations(scopeKey, scopeGen, cacheKey, keyGen, res)
		return res, nil
	})
	if err != nil {
		return ShowPeople{}, err
	}
	return raw.(ShowPeople), nil
}

func sliceShowPeoplePage(provider, id, kind string, page, pageSize int, all []ShowPerson) ShowPeople {
	total := len(all)
	if pageSize <= 0 {
		pageSize = 24
	}
	if page < 1 {
		return ShowPeople{
			Provider:    provider,
			ID:          id,
			Kind:        kind,
			People:      []ShowPerson{},
			HasNextPage: false,
			Total:       total,
		}
	}
	start := (page - 1) * pageSize
	if start >= total || total == 0 {
		return ShowPeople{
			Provider:    provider,
			ID:          id,
			Kind:        kind,
			People:      []ShowPerson{},
			HasNextPage: false,
			Total:       total,
		}
	}
	end := start + pageSize
	hasNext := end < total && page < 100
	if end > total {
		end = total
	}
	items := make([]ShowPerson, end-start)
	copy(items, all[start:end])
	return ShowPeople{
		Provider:    provider,
		ID:          id,
		Kind:        kind,
		People:      items,
		HasNextPage: hasNext,
		Total:       total,
	}
}

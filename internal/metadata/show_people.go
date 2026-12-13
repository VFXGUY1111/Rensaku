package metadata

import (
	"context"
	"fmt"
	"strconv"
	"strings"
)

// ShowPerson is provider-attributed and contains only public profile fields.
type ShowPerson struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	NativeName  string       `json:"nativeName,omitempty"`
	Image       string       `json:"image,omitempty"`
	Role        string       `json:"role,omitempty"`
	VoiceActors []ShowPerson `json:"voiceActors"`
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
		HasNextPage: c.PageInfo.HasNextPage,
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
	if !strings.EqualFold(strings.TrimSpace(providerName), "AniList") {
		return ShowPeople{}, &ProviderError{Code: ErrorUnsupported, Provider: providerName, Operation: "show people"}
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 || page < 1 || page > 100 || (kind != "characters" && kind != "staff") {
		return ShowPeople{}, &ProviderError{Code: ErrorBadResponse, Provider: "AniList", Operation: "show people", Err: fmt.Errorf("invalid Show Details people request")}
	}
	canonicalID := strconv.Itoa(number)
	cache, gate, flights := s.ensureShowDetailsState()
	scopeKey := "anilist:" + canonicalID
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

	raw, err := flights.Do(ctx, flightKey, func(callCtx context.Context) (any, error) {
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

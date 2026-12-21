package metadata

import (
	"context"
	"fmt"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

var (
	multiNewlinePattern = regexp.MustCompile(`\n{3,}`)
	trailerIDPattern    = regexp.MustCompile(`^[A-Za-z0-9_-]{4,64}$`)
)

// ShowDetails is a unified, read-only AniList anime profile fetched in a single
// GraphQL request (keeping full Characters and Staff pagination lazy-loaded).
type ShowDetails struct {
	Provider           string                 `json:"provider"`
	ID                 string                 `json:"id"`
	IDMal              int                    `json:"idMal,omitempty"`
	Title              string                 `json:"title"`
	EnglishTitle       string                 `json:"englishTitle,omitempty"`
	RomajiTitle        string                 `json:"romajiTitle,omitempty"`
	NativeTitle        string                 `json:"nativeTitle,omitempty"`
	Synonyms           []string               `json:"synonyms"`
	Description        string                 `json:"description,omitempty"`
	Background         string                 `json:"background,omitempty"`
	Poster             string                 `json:"poster,omitempty"`
	Banner             string                 `json:"banner,omitempty"`
	Format             string                 `json:"format,omitempty"`
	Status             string                 `json:"status,omitempty"`
	Season             string                 `json:"season,omitempty"`
	SeasonYear         int                    `json:"seasonYear,omitempty"`
	StartDate          string                 `json:"startDate,omitempty"`
	EndDate            string                 `json:"endDate,omitempty"`
	Episodes           int                    `json:"episodes,omitempty"`
	Duration           int                    `json:"duration,omitempty"`
	Source             string                 `json:"source,omitempty"`
	CountryOfOrigin    string                 `json:"countryOfOrigin,omitempty"`
	IsAdult            bool                   `json:"isAdult,omitempty"`
	Rating             string                 `json:"rating,omitempty"`
	Score              float64                `json:"score,omitempty"`
	MeanScore          float64                `json:"meanScore,omitempty"`
	Popularity         int                    `json:"popularity,omitempty"`
	ScoringUsers       int                    `json:"scoringUsers,omitempty"`
	Favourites         int                    `json:"favourites,omitempty"`
	Genres             []string               `json:"genres"`
	Studios            []string               `json:"studios"`
	Producers          []string               `json:"producers"`
	Tags               []ShowTag              `json:"tags"`
	Rankings           []ShowRanking          `json:"rankings"`
	Links              []ShowExternalLink     `json:"links"`
	TrailerURL         string                 `json:"trailerUrl,omitempty"`
	TrailerThumbnail   string                 `json:"trailerThumbnail,omitempty"`
	ScoreDistribution  []ShowScoreBucket      `json:"scoreDistribution"`
	StatusDistribution []ShowStatusBucket     `json:"statusDistribution"`
	NextAiring         *ShowNextAiring        `json:"nextAiring,omitempty"`
	StreamingEpisodes  []ShowStreamingEpisode `json:"streamingEpisodes"`
	AiringSchedule     []ShowNextAiring       `json:"airingSchedule"`
	FeaturedCharacters []ShowPerson           `json:"featuredCharacters"`
	Related            []ShowRelated          `json:"related"`
	Recommendations    []ShowRecommendation   `json:"recommendations"`

	ScoreScale    int                   `json:"scoreScale,omitempty"`
	Networks      []string              `json:"networks"`
	Schedule      string                `json:"schedule,omitempty"`
	ExternalIDs   map[string]string     `json:"externalIds,omitempty"`
	Seasons       []ShowSeasonSummary   `json:"seasons"`
	SpecialsCount int                   `json:"specialsCount,omitempty"`
	EpisodeGroups []EpisodeGroupSummary `json:"episodeGroups,omitempty"`
	Attribution   *ShowAttribution      `json:"attribution,omitempty"`
	URL           string                `json:"url"`
}

type ShowProviderSection struct {
	Supported bool   `json:"supported"`
	Provider  string `json:"provider,omitempty"`
	Note      string `json:"note,omitempty"`
}

type ShowAttribution struct {
	PrimaryProvider string                         `json:"primaryProvider"`
	PrimaryID       string                         `json:"primaryId"`
	PrimaryURL      string                         `json:"primaryUrl,omitempty"`
	SeriesModel     string                         `json:"seriesModel"`
	LicenseNote     string                         `json:"licenseNote,omitempty"`
	Sections        map[string]ShowProviderSection `json:"sections"`
}

type ShowSeasonSummary struct {
	ID                      string `json:"id,omitempty"`
	Season                  int    `json:"season"`
	Name                    string `json:"name,omitempty"`
	EpisodeCount            int    `json:"episodeCount,omitempty"`
	EpisodeCountProvisional bool   `json:"episodeCountProvisional,omitempty"`
	PremiereDate            string `json:"premiereDate,omitempty"`
	EndDate                 string `json:"endDate,omitempty"`
	Poster                  string `json:"poster,omitempty"`
	Summary                 string `json:"summary,omitempty"`
	Network                 string `json:"network,omitempty"`
}

type ShowEpisode struct {
	ID              string  `json:"id,omitempty"`
	Season          int     `json:"season"`
	Number          int     `json:"number"`
	OriginalSeason  *int    `json:"originalSeason,omitempty"`
	OriginalEpisode *int    `json:"originalEpisode,omitempty"`
	Type            string  `json:"type,omitempty"`
	Title           string  `json:"title"`
	Summary         string  `json:"summary,omitempty"`
	Thumbnail       string  `json:"thumbnail,omitempty"`
	AirDate         string  `json:"airDate,omitempty"`
	AiringAt        int64   `json:"airingAt,omitempty"`
	Duration        int     `json:"duration,omitempty"`
	Score           float64 `json:"score,omitempty"`
	URL             string  `json:"url,omitempty"`
	Provider        string  `json:"provider"`
}

type ShowEpisodes struct {
	Provider    string        `json:"provider"`
	ID          string        `json:"id"`
	Season      int           `json:"season"`
	Episodes    []ShowEpisode `json:"episodes"`
	Page        int           `json:"page,omitempty"`
	HasNextPage bool          `json:"hasNextPage,omitempty"`
	Total       int           `json:"total,omitempty"`
}

type ShowEpisodeGroupSeason struct {
	Summary  ShowSeasonSummary `json:"summary"`
	Episodes []ShowEpisode     `json:"episodes"`
}

type ShowEpisodeGroupDetails struct {
	Provider  string                   `json:"provider"`
	ID        string                   `json:"id"`
	GroupID   string                   `json:"groupId"`
	Name      string                   `json:"name"`
	Type      int                      `json:"type"`
	TypeLabel string                   `json:"typeLabel"`
	Seasons   []ShowEpisodeGroupSeason `json:"seasons"`
	Specials  []ShowEpisode            `json:"specials,omitempty"`
}

type ShowRelated struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	Relation   string `json:"relation"`
	MediaType  string `json:"mediaType,omitempty"`
	Poster     string `json:"poster,omitempty"`
	Format     string `json:"format,omitempty"`
	Status     string `json:"status,omitempty"`
	Episodes   int    `json:"episodes,omitempty"`
	SeasonYear int    `json:"seasonYear,omitempty"`
	URL        string `json:"url,omitempty"`
}

type ShowScoreBucket struct {
	Score  int `json:"score"`
	Amount int `json:"amount"`
}

type ShowStatusBucket struct {
	Status string `json:"status"`
	Amount int    `json:"amount"`
}

type ShowNextAiring struct {
	Episode  int   `json:"episode"`
	AiringAt int64 `json:"airingAt"`
}

// ShowStreamingEpisode carries only verified AniList streaming episode metadata
// (not a guaranteed complete episode directory and without fabricated fields).
type ShowStreamingEpisode struct {
	Title     string `json:"title"`
	Thumbnail string `json:"thumbnail,omitempty"`
	URL       string `json:"url,omitempty"`
	Site      string `json:"site,omitempty"`
}

type ShowTag struct {
	Name      string `json:"name"`
	Rank      int    `json:"rank"`
	Category  string `json:"category,omitempty"`
	IsSpoiler bool   `json:"isSpoiler"`
}

type ShowRanking struct {
	Rank    int    `json:"rank"`
	Type    string `json:"type"`
	Format  string `json:"format,omitempty"`
	Year    int    `json:"year,omitempty"`
	Season  string `json:"season,omitempty"`
	AllTime bool   `json:"allTime"`
	Context string `json:"context,omitempty"`
}

type ShowExternalLink struct {
	Site     string `json:"site"`
	Type     string `json:"type,omitempty"`
	Language string `json:"language,omitempty"`
	URL      string `json:"url"`
}

type ShowRecommendation struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	Poster       string `json:"poster,omitempty"`
	Format       string `json:"format,omitempty"`
	SeasonYear   int    `json:"seasonYear,omitempty"`
	AverageScore int    `json:"averageScore,omitempty"`
	Rating       int    `json:"rating"`
}

func safeShowExternalURL(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.Hostname() == "" || parsed.User != nil {
		return ""
	}
	return parsed.String()
}
func safeShowImageURL(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.Hostname() == "" || parsed.User != nil {
		return ""
	}
	return parsed.String()
}

func safeShowTrailerURL(site, id string) string {
	site = strings.ToLower(strings.TrimSpace(site))
	id = strings.TrimSpace(id)
	if !trailerIDPattern.MatchString(id) {
		return ""
	}
	switch site {
	case "youtube":
		return "https://www.youtube.com/watch?v=" + id
	case "dailymotion":
		return "https://www.dailymotion.com/video/" + id
	default:
		return ""
	}
}

func (p *AniList) LoadShowDetails(ctx context.Context, id string) (ShowDetails, error) {
	return p.loadShowDetailsWithGate(ctx, id, nil)
}

func (p *AniList) loadShowDetailsWithGate(ctx context.Context, id string, gate *showRateGate) (ShowDetails, error) {
	if err := ctx.Err(); err != nil {
		return ShowDetails{}, err
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("invalid AniList ID")}
	}
	const query = `query ($id: Int!) {
 Media(id: $id, type: ANIME) {
  id idMal
  title { romaji english native }
  synonyms
  description(asHtml: false)
  coverImage { extraLarge large medium }
  bannerImage
  format status season seasonYear episodes duration source countryOfOrigin isAdult
  startDate { year month day }
  endDate { year month day }
  nextAiringEpisode { episode airingAt }
  averageScore meanScore popularity favourites genres
  studios {
   edges {
    isMain
    node { name isAnimationStudio }
   }
  }
  tags { name rank category isMediaSpoiler isGeneralSpoiler }
  rankings { rank type format year season allTime context }
  externalLinks { site type language url }
  trailer { id site thumbnail }
  stats {
   scoreDistribution { score amount }
   statusDistribution { status amount }
  }
  streamingEpisodes { title thumbnail url site }
  airingSchedule(page: 1, perPage: 50) { nodes { episode airingAt } }
  characters(page: 1, perPage: 6, sort: [ROLE, RELEVANCE, ID]) {
   edges {
    role
    node { id name { full native } image { large medium } }
    voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { id name { full native } image { large medium } }
   }
  }
  relations {
   edges {
    relationType
    node {
     id type status episodes seasonYear
     title { romaji english native }
     coverImage { large medium }
     format
    }
   }
  }
  recommendations(page: 1, perPage: 12, sort: [RATING_DESC, ID]) {
   nodes {
    rating
    mediaRecommendation {
     id type format seasonYear averageScore
     title { romaji english native }
     coverImage { large medium }
    }
   }
  }
 }
}`
	type personPayload struct {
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
	var response struct {
		Data struct {
			Media *struct {
				ID    int `json:"id"`
				IDMal int `json:"idMal"`
				Title struct {
					Romaji  string `json:"romaji"`
					English string `json:"english"`
					Native  string `json:"native"`
				} `json:"title"`
				Synonyms        []string          `json:"synonyms"`
				Description     string            `json:"description"`
				Cover           anilistCoverImage `json:"coverImage"`
				Banner          string            `json:"bannerImage"`
				Format          string            `json:"format"`
				Status          string            `json:"status"`
				Season          string            `json:"season"`
				SeasonYear      int               `json:"seasonYear"`
				StartDate       anilistDate       `json:"startDate"`
				EndDate         anilistDate       `json:"endDate"`
				Episodes        int               `json:"episodes"`
				Duration        int               `json:"duration"`
				Source          string            `json:"source"`
				CountryOfOrigin string            `json:"countryOfOrigin"`
				IsAdult         bool              `json:"isAdult"`
				NextAiring      *struct {
					Episode  int   `json:"episode"`
					AiringAt int64 `json:"airingAt"`
				} `json:"nextAiringEpisode"`
				Score      float64  `json:"averageScore"`
				MeanScore  float64  `json:"meanScore"`
				Popularity int      `json:"popularity"`
				Favourites int      `json:"favourites"`
				Genres     []string `json:"genres"`
				Studios    struct {
					Edges []struct {
						IsMain bool `json:"isMain"`
						Node   struct {
							Name              string `json:"name"`
							IsAnimationStudio bool   `json:"isAnimationStudio"`
						} `json:"node"`
					} `json:"edges"`
					Nodes []struct {
						Name string `json:"name"`
					} `json:"nodes"`
				} `json:"studios"`
				Tags []struct {
					Name             string `json:"name"`
					Rank             int    `json:"rank"`
					Category         string `json:"category"`
					IsMediaSpoiler   bool   `json:"isMediaSpoiler"`
					IsGeneralSpoiler bool   `json:"isGeneralSpoiler"`
				} `json:"tags"`
				Rankings      []ShowRanking      `json:"rankings"`
				ExternalLinks []ShowExternalLink `json:"externalLinks"`
				Trailer       *struct {
					ID        string `json:"id"`
					Site      string `json:"site"`
					Thumbnail string `json:"thumbnail"`
				} `json:"trailer"`
				Stats struct {
					ScoreDistribution  []ShowScoreBucket  `json:"scoreDistribution"`
					StatusDistribution []ShowStatusBucket `json:"statusDistribution"`
				} `json:"stats"`
				StreamingEpisodes []struct {
					Title     string `json:"title"`
					Thumbnail string `json:"thumbnail"`
					URL       string `json:"url"`
					Site      string `json:"site"`
				} `json:"streamingEpisodes"`
				AiringSchedule struct {
					Nodes []ShowNextAiring `json:"nodes"`
				} `json:"airingSchedule"`
				Characters struct {
					PageInfo struct {
						Total int `json:"total"`
					} `json:"pageInfo"`
					Edges []struct {
						Role        string          `json:"role"`
						Node        personPayload   `json:"node"`
						VoiceActors []personPayload `json:"voiceActors"`
					} `json:"edges"`
				} `json:"characters"`
				Relations struct {
					Edges []struct {
						Relation string `json:"relationType"`
						Node     struct {
							ID         int    `json:"id"`
							Type       string `json:"type"`
							Status     string `json:"status"`
							Episodes   int    `json:"episodes"`
							SeasonYear int    `json:"seasonYear"`
							Title      struct {
								Romaji  string `json:"romaji"`
								English string `json:"english"`
								Native  string `json:"native"`
							} `json:"title"`
							Cover  anilistCoverImage `json:"coverImage"`
							Format string            `json:"format"`
						} `json:"node"`
					} `json:"edges"`
				} `json:"relations"`
				Recommendations struct {
					Nodes []struct {
						Rating int `json:"rating"`
						Media  *struct {
							ID           int    `json:"id"`
							Type         string `json:"type"`
							Format       string `json:"format"`
							SeasonYear   int    `json:"seasonYear"`
							AverageScore int    `json:"averageScore"`
							Title        struct {
								Romaji  string `json:"romaji"`
								English string `json:"english"`
								Native  string `json:"native"`
							} `json:"title"`
							Cover anilistCoverImage `json:"coverImage"`
						} `json:"mediaRecommendation"`
					} `json:"nodes"`
				} `json:"recommendations"`
			} `json:"Media"`
		} `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := doShowGraphQL(ctx, p.client, p.url, p.Name(), "show details", query, map[string]any{"id": number}, gate, &response); err != nil {
		return ShowDetails{}, err
	}
	if len(response.Errors) > 0 {
		return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("GraphQL: %s", response.Errors[0].Message)}
	}
	m := response.Data.Media
	if m == nil || m.ID != number {
		return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("AniList returned no matching anime ID")}
	}

	seasonYear := m.SeasonYear
	if seasonYear <= 0 && m.StartDate.Year > 0 {
		seasonYear = m.StartDate.Year
	}

	synonyms := make([]string, 0, len(m.Synonyms))
	for _, s := range m.Synonyms {
		if trimmed := strings.TrimSpace(s); trimmed != "" {
			synonyms = append(synonyms, trimmed)
		}
	}

	studios := []string{}
	producers := []string{}
	seenStudios := make(map[string]bool)
	seenProducers := make(map[string]bool)
	for _, edge := range m.Studios.Edges {
		name := strings.TrimSpace(edge.Node.Name)
		if name == "" {
			continue
		}
		lower := strings.ToLower(name)
		if edge.IsMain {
			if !seenStudios[lower] {
				seenStudios[lower] = true
				studios = append(studios, name)
			}
		} else {
			if !seenProducers[lower] && !seenStudios[lower] {
				seenProducers[lower] = true
				producers = append(producers, name)
			}
		}
	}
	if len(studios) == 0 {
		for _, edge := range m.Studios.Edges {
			name := strings.TrimSpace(edge.Node.Name)
			if name == "" || !edge.Node.IsAnimationStudio {
				continue
			}
			lower := strings.ToLower(name)
			if !seenStudios[lower] {
				seenStudios[lower] = true
				studios = append(studios, name)
			}
		}
		if len(studios) > 0 {
			filteredProducers := make([]string, 0, len(producers))
			for _, prod := range producers {
				if !seenStudios[strings.ToLower(prod)] {
					filteredProducers = append(filteredProducers, prod)
				}
			}
			producers = filteredProducers
		}
	}
	for _, node := range m.Studios.Nodes {
		name := strings.TrimSpace(node.Name)
		if name == "" {
			continue
		}
		lower := strings.ToLower(name)
		if !seenStudios[lower] {
			seenStudios[lower] = true
			studios = append(studios, name)
		}
	}

	tags := make([]ShowTag, 0, len(m.Tags))
	for _, t := range m.Tags {
		name := strings.TrimSpace(t.Name)
		if name == "" {
			continue
		}
		tags = append(tags, ShowTag{
			Name:      name,
			Rank:      t.Rank,
			Category:  strings.TrimSpace(t.Category),
			IsSpoiler: t.IsMediaSpoiler || t.IsGeneralSpoiler,
		})
	}

	rankings := make([]ShowRanking, 0, len(m.Rankings))
	for _, rk := range m.Rankings {
		if rk.Rank <= 0 {
			continue
		}
		rankings = append(rankings, ShowRanking{
			Rank:    rk.Rank,
			Type:    strings.TrimSpace(rk.Type),
			Format:  strings.TrimSpace(rk.Format),
			Year:    rk.Year,
			Season:  strings.TrimSpace(rk.Season),
			AllTime: rk.AllTime,
			Context: strings.TrimSpace(rk.Context),
		})
	}

	links := make([]ShowExternalLink, 0, len(m.ExternalLinks))
	seenLinks := make(map[string]bool)
	for _, l := range m.ExternalLinks {
		safe := safeShowExternalURL(l.URL)
		if safe == "" {
			continue
		}
		site := strings.TrimSpace(l.Site)
		if site == "" {
			site = "External Link"
		}
		dedupeKey := strings.ToLower(site) + "|" + safe
		if seenLinks[dedupeKey] {
			continue
		}
		seenLinks[dedupeKey] = true
		links = append(links, ShowExternalLink{
			Site:     site,
			Type:     strings.TrimSpace(l.Type),
			Language: strings.TrimSpace(l.Language),
			URL:      safe,
		})
	}

	var trailerURL, trailerThumb string
	if m.Trailer != nil {
		trailerURL = safeShowTrailerURL(m.Trailer.Site, m.Trailer.ID)
		if trailerURL != "" {
			trailerThumb = safeShowImageURL(m.Trailer.Thumbnail)
		}
	}

	scoreDist := make([]ShowScoreBucket, 0, len(m.Stats.ScoreDistribution))
	for _, b := range m.Stats.ScoreDistribution {
		if b.Score > 0 && b.Amount >= 0 {
			scoreDist = append(scoreDist, b)
		}
	}
	sort.Slice(scoreDist, func(i, j int) bool { return scoreDist[i].Score < scoreDist[j].Score })

	statusDist := make([]ShowStatusBucket, 0, len(m.Stats.StatusDistribution))
	for _, b := range m.Stats.StatusDistribution {
		status := strings.TrimSpace(b.Status)
		if status != "" && b.Amount >= 0 {
			statusDist = append(statusDist, ShowStatusBucket{Status: status, Amount: b.Amount})
		}
	}

	var nextAiring *ShowNextAiring
	if m.NextAiring != nil && m.NextAiring.Episode > 0 && m.NextAiring.AiringAt > 0 {
		nextAiring = &ShowNextAiring{
			Episode:  m.NextAiring.Episode,
			AiringAt: m.NextAiring.AiringAt,
		}
	}

	airingSchedule := make([]ShowNextAiring, 0, len(m.AiringSchedule.Nodes))
	seenAiringEp := make(map[int]bool)
	for _, node := range m.AiringSchedule.Nodes {
		if node.Episode > 0 && node.AiringAt > 0 && !seenAiringEp[node.Episode] {
			seenAiringEp[node.Episode] = true
			airingSchedule = append(airingSchedule, node)
		}
	}
	sort.Slice(airingSchedule, func(i, j int) bool { return airingSchedule[i].Episode < airingSchedule[j].Episode })

	streamingEps := make([]ShowStreamingEpisode, 0, len(m.StreamingEpisodes))
	for _, ep := range m.StreamingEpisodes {
		title := strings.TrimSpace(ep.Title)
		if title == "" {
			continue
		}
		streamingEps = append(streamingEps, ShowStreamingEpisode{
			Title:     title,
			Thumbnail: safeShowImageURL(ep.Thumbnail),
			URL:       safeShowExternalURL(ep.URL),
			Site:      strings.TrimSpace(ep.Site),
		})
	}

	pickImg := func(large, medium string) string {
		if s := safeShowImageURL(large); s != "" {
			return s
		}
		return safeShowImageURL(medium)
	}
	featuredChars := make([]ShowPerson, 0, len(m.Characters.Edges))
	for _, edge := range m.Characters.Edges {
		if edge.Node.ID <= 0 {
			continue
		}
		item := ShowPerson{
			ID:          strconv.Itoa(edge.Node.ID),
			Name:        strings.TrimSpace(edge.Node.Name.Full),
			NativeName:  strings.TrimSpace(edge.Node.Name.Native),
			Image:       pickImg(edge.Node.Image.Large, edge.Node.Image.Medium),
			Role:        strings.TrimSpace(edge.Role),
			VoiceActors: make([]ShowPerson, 0, len(edge.VoiceActors)),
		}
		for _, va := range edge.VoiceActors {
			if va.ID > 0 {
				item.VoiceActors = append(item.VoiceActors, ShowPerson{
					ID:         strconv.Itoa(va.ID),
					Name:       strings.TrimSpace(va.Name.Full),
					NativeName: strings.TrimSpace(va.Name.Native),
					Image:      pickImg(va.Image.Large, va.Image.Medium),
				})
			}
		}
		featuredChars = append(featuredChars, item)
	}

	related := make([]ShowRelated, 0, len(m.Relations.Edges))
	for _, edge := range m.Relations.Edges {
		if edge.Node.ID <= 0 {
			continue
		}
		mediaType := strings.ToUpper(strings.TrimSpace(edge.Node.Type))
		var relURL string
		switch mediaType {
		case "ANIME":
			relURL = fmt.Sprintf("https://anilist.co/anime/%d", edge.Node.ID)
		case "MANGA":
			relURL = fmt.Sprintf("https://anilist.co/manga/%d", edge.Node.ID)
		default:
			continue
		}
		related = append(related, ShowRelated{
			ID:         strconv.Itoa(edge.Node.ID),
			Title:      preferredAniListTitle(edge.Node.Title),
			Relation:   strings.TrimSpace(edge.Relation),
			MediaType:  mediaType,
			Poster:     safeShowImageURL(edge.Node.Cover.best()),
			Format:     strings.TrimSpace(edge.Node.Format),
			Status:     strings.TrimSpace(edge.Node.Status),
			Episodes:   edge.Node.Episodes,
			SeasonYear: edge.Node.SeasonYear,
			URL:        relURL,
		})
	}

	recs := make([]ShowRecommendation, 0, len(m.Recommendations.Nodes))
	for _, n := range m.Recommendations.Nodes {
		if n.Media == nil || n.Media.ID <= 0 || n.Media.Type != "ANIME" {
			continue
		}
		recs = append(recs, ShowRecommendation{
			ID:           strconv.Itoa(n.Media.ID),
			Title:        preferredAniListTitle(n.Media.Title),
			Poster:       safeShowImageURL(n.Media.Cover.best()),
			Format:       strings.TrimSpace(n.Media.Format),
			SeasonYear:   n.Media.SeasonYear,
			AverageScore: n.Media.AverageScore,
			Rating:       n.Rating,
		})
	}

	result := ShowDetails{
		Provider:           p.Name(),
		ID:                 strconv.Itoa(number),
		IDMal:              m.IDMal,
		Title:              preferredAniListTitle(m.Title),
		EnglishTitle:       strings.TrimSpace(m.Title.English),
		RomajiTitle:        strings.TrimSpace(m.Title.Romaji),
		NativeTitle:        strings.TrimSpace(m.Title.Native),
		Synonyms:           synonyms,
		Description:        cleanShowDetailsDescription(m.Description),
		Poster:             safeShowImageURL(m.Cover.best()),
		Banner:             safeShowImageURL(m.Banner),
		Format:             strings.TrimSpace(m.Format),
		Status:             strings.TrimSpace(m.Status),
		Season:             strings.TrimSpace(m.Season),
		SeasonYear:         seasonYear,
		StartDate:          m.StartDate.String(),
		EndDate:            m.EndDate.String(),
		Episodes:           m.Episodes,
		Duration:           m.Duration,
		Source:             strings.TrimSpace(m.Source),
		CountryOfOrigin:    strings.TrimSpace(m.CountryOfOrigin),
		IsAdult:            m.IsAdult,
		Score:              m.Score,
		MeanScore:          m.MeanScore,
		Popularity:         m.Popularity,
		Favourites:         m.Favourites,
		Genres:             append(make([]string, 0, len(m.Genres)), m.Genres...),
		Studios:            studios,
		Producers:          producers,
		Tags:               tags,
		Rankings:           rankings,
		Links:              links,
		TrailerURL:         trailerURL,
		TrailerThumbnail:   trailerThumb,
		ScoreDistribution:  scoreDist,
		StatusDistribution: statusDist,
		NextAiring:         nextAiring,
		StreamingEpisodes:  streamingEps,
		AiringSchedule:     airingSchedule,
		FeaturedCharacters: featuredChars,
		Related:            related,
		Recommendations:    recs,
		ScoreScale:         100,
		Networks:           []string{},
		Seasons:            []ShowSeasonSummary{},
		URL:                fmt.Sprintf("https://anilist.co/anime/%d", number),
		Attribution: &ShowAttribution{
			PrimaryProvider: p.Name(),
			PrimaryID:       strconv.Itoa(number),
			PrimaryURL:      fmt.Sprintf("https://anilist.co/anime/%d", number),
			SeriesModel:     "release",
			Sections: map[string]ShowProviderSection{
				"overview":   {Supported: true, Provider: p.Name()},
				"episodes":   {Supported: true, Provider: p.Name()},
				"characters": {Supported: true, Provider: p.Name()},
				"staff":      {Supported: true, Provider: p.Name()},
				"related":    {Supported: true, Provider: p.Name()},
				"statistics": {Supported: true, Provider: p.Name()},
			},
		},
	}
	return result, nil
}

// LoadShowDetails intentionally accepts only a verified AniList ID.
// When forceRefresh is true, only this anime's cached details and people pages
// are invalidated before fetching fresh data.
func (s *Service) LoadShowDetails(ctx context.Context, providerName, id string, forceRefresh bool) (ShowDetails, error) {
	return s.LoadShowDetailsWithCredential(ctx, providerName, id, "", forceRefresh)
}

func (s *Service) LoadShowDetailsWithCredential(ctx context.Context, providerName, id, legacyCredential string, forceRefresh bool) (ShowDetails, error) {
	providerKey := normalizeProviderName(providerName)
	var canonicalID string
	var displayProvider string

	switch providerKey {
	case "anilist":
		number, err := strconv.Atoi(strings.TrimSpace(id))
		if err != nil || number <= 0 {
			return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: "AniList", Operation: "show details", Err: fmt.Errorf("invalid AniList ID")}
		}
		canonicalID = strconv.Itoa(number)
		displayProvider = "AniList"
	case "tvmaze":
		number, err := strconv.Atoi(strings.TrimSpace(id))
		if err != nil || number <= 0 {
			return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: "TVmaze", Operation: "show details", Err: fmt.Errorf("invalid TVmaze show ID")}
		}
		canonicalID = strconv.Itoa(number)
		displayProvider = "TVmaze"
	case "themoviedb":
		number, err := strconv.Atoi(strings.TrimSpace(id))
		if err != nil || number <= 0 {
			return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: "TheMovieDB", Operation: "show details", Err: fmt.Errorf("invalid TheMovieDB TV series ID")}
		}
		canonicalID = strconv.Itoa(number)
		displayProvider = "TheMovieDB"
	case "myanimelist":
		number, err := strconv.Atoi(strings.TrimSpace(id))
		if err != nil || number <= 0 {
			return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: "MyAnimeList", Operation: "show details", Err: fmt.Errorf("invalid MyAnimeList ID")}
		}
		canonicalID = strconv.Itoa(number)
		displayProvider = "MyAnimeList"
	case "kitsu":
		number, err := strconv.Atoi(strings.TrimSpace(id))
		if err != nil || number <= 0 {
			return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: "Kitsu", Operation: "show details", Err: fmt.Errorf("invalid Kitsu ID")}
		}
		canonicalID = strconv.Itoa(number)
		displayProvider = "Kitsu"
	case "thetvdb":
		number, err := strconv.Atoi(strings.TrimSpace(id))
		if err != nil || number <= 0 {
			return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: "TheTVDB", Operation: "show details", Err: fmt.Errorf("invalid TheTVDB series ID")}
		}
		canonicalID = strconv.Itoa(number)
		displayProvider = "TheTVDB"
	case "omdb":
		validID, err := validateOMDbID(id, "show details")
		if err != nil {
			return ShowDetails{}, err
		}
		canonicalID = validID
		displayProvider = "OMDb"
	case "anidb":
		_, validID, err := validateAniDBShowID(id, "show details")
		if err != nil {
			return ShowDetails{}, err
		}
		canonicalID = validID
		displayProvider = "AniDB"
	default:
		return ShowDetails{}, &ProviderError{Code: ErrorUnsupported, Provider: providerName, Operation: "show details"}
	}

	if providerKey == "myanimelist" {
		prep, prepErr := s.prepareMALShowCall(legacyCredential, "show details", forceRefresh)
		if prepErr != nil {
			return ShowDetails{}, prepErr
		}
		// Strict no-store: MyAnimeList Show Details never reads from or writes to showSessionCache.
		flightKey := fmt.Sprintf("details:myanimelist:%s@c%d.r%d", canonicalID, prep.credEpoch, prep.refreshNonce)
		raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show details", func(callCtx context.Context) (any, error) {
			return s.newMyAnimeListAdapter().loadShowDetailsWithGate(callCtx, canonicalID, prep.creds, prep.gate)
		})
		if err != nil {
			if pe, ok := err.(*ProviderError); ok && pe.Provider == "" {
				pe.Provider = displayProvider
			}
			return ShowDetails{}, err
		}
		return raw.(ShowDetails), nil
	}

	if providerKey == "kitsu" {
		key := "details:kitsu:" + canonicalID
		prep := s.prepareKitsuShowCall(canonicalID, key, forceRefresh, true)
		flightKey := fmt.Sprintf("%s@r%d", key, prep.keyGen)
		raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show details", func(callCtx context.Context) (any, error) {
			var cachedETag string
			var cachedVal any
			var hasETag bool
			if !forceRefresh {
				cachedETag, cachedVal, hasETag, _ = prep.etagCache.Snapshot(key)
			}
			if !hasETag {
				cachedETag = ""
			}
			res, newETag, notModified, err := s.newKitsuAdapter().loadShowDetailsWithGate(callCtx, canonicalID, prep.gate, cachedETag)
			if err != nil {
				return ShowDetails{}, err
			}
			if notModified {
				if prev, ok := cachedVal.(ShowDetails); ok {
					if newETag != "" {
						prep.etagCache.SetIfGen(key, prep.keyGen, newETag, prev)
					}
					return prev, nil
				}
				res, newETag, _, err = s.newKitsuAdapter().loadShowDetailsWithGate(callCtx, canonicalID, prep.gate, "")
				if err != nil {
					return ShowDetails{}, err
				}
			}
			if newETag != "" {
				prep.etagCache.SetIfGen(key, prep.keyGen, newETag, res)
			}
			return res, nil
		})
		if err != nil {
			if pe, ok := err.(*ProviderError); ok && pe.Provider == "" {
				pe.Provider = displayProvider
			}
			return ShowDetails{}, err
		}
		return raw.(ShowDetails), nil
	}

	scopeKey := providerKey + ":" + canonicalID
	cacheKey := "details:" + scopeKey
	countsKey := "seasoncounts:" + scopeKey

	if providerKey == "anidb" {
		prep, prepErr := s.prepareAniDBShowCall(legacyCredential, "show details", canonicalID, scopeKey, cacheKey, forceRefresh, true)
		if prepErr != nil {
			return ShowDetails{}, prepErr
		}
		if prep.hit {
			return prep.cached.(ShowDetails), nil
		}
		flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", cacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
		raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show details", func(callCtx context.Context) (any, error) {
			bundle, err := s.newAniDBAdapter().loadShowBundleWithGate(callCtx, canonicalID, prep.creds, prep.gate)
			if err != nil {
				return ShowDetails{}, err
			}
			if !bundle.Stale {
				prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, cacheKey, prep.keyGen, bundle.Details)
				castKey := fmt.Sprintf("people_all:%s:characters", scopeKey)
				crewKey := fmt.Sprintf("people_all:%s:staff", scopeKey)
				epsKey := fmt.Sprintf("episodes:%s:all", scopeKey)
				_, _, cEpoch, cScopeGen, cKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("anidb", scopeKey, castKey)
				if cEpoch == prep.providerEpoch && cScopeGen == prep.scopeGen {
					prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, castKey, cKeyGen, bundle.Cast)
				}
				_, _, sEpoch, sScopeGen, sKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("anidb", scopeKey, crewKey)
				if sEpoch == prep.providerEpoch && sScopeGen == prep.scopeGen {
					prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, crewKey, sKeyGen, bundle.Crew)
				}
				_, _, eEpoch, eScopeGen, eKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("anidb", scopeKey, epsKey)
				if eEpoch == prep.providerEpoch && eScopeGen == prep.scopeGen {
					prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, epsKey, eKeyGen, bundle.Episodes)
				}
			}
			return bundle.Details, nil
		})
		if err != nil {
			if pe, ok := err.(*ProviderError); ok && pe.Provider == "" {
				pe.Provider = displayProvider
			}
			return ShowDetails{}, err
		}
		return raw.(ShowDetails), nil
	}

	if providerKey == "omdb" {
		prep, prepErr := s.prepareOMDbShowCall(legacyCredential, "show details", canonicalID, scopeKey, cacheKey, forceRefresh, true)
		if prepErr != nil {
			return ShowDetails{}, prepErr
		}
		if prep.hit {
			return prep.cached.(ShowDetails), nil
		}
		flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", cacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
		raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show details", func(callCtx context.Context) (any, error) {
			res, cast, crew, err := s.newOMDbAdapter().loadShowDetailsAndPeopleWithGate(callCtx, canonicalID, prep.creds, prep.gate)
			if err != nil {
				return ShowDetails{}, err
			}
			prep.cache.SetIfGenerationsAndEpoch("omdb", prep.providerEpoch, scopeKey, prep.scopeGen, cacheKey, prep.keyGen, res)
			castKey := fmt.Sprintf("people_all:%s:characters", scopeKey)
			crewKey := fmt.Sprintf("people_all:%s:staff", scopeKey)
			_, _, cEpoch, cScopeGen, cKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("omdb", scopeKey, castKey)
			if cEpoch == prep.providerEpoch && cScopeGen == prep.scopeGen {
				prep.cache.SetIfGenerationsAndEpoch("omdb", prep.providerEpoch, scopeKey, prep.scopeGen, castKey, cKeyGen, cast)
			}
			_, _, sEpoch, sScopeGen, sKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("omdb", scopeKey, crewKey)
			if sEpoch == prep.providerEpoch && sScopeGen == prep.scopeGen {
				prep.cache.SetIfGenerationsAndEpoch("omdb", prep.providerEpoch, scopeKey, prep.scopeGen, crewKey, sKeyGen, crew)
			}
			return res, nil
		})
		if err != nil {
			if pe, ok := err.(*ProviderError); ok && pe.Provider == "" {
				pe.Provider = displayProvider
			}
			return ShowDetails{}, err
		}
		return raw.(ShowDetails), nil
	}

	if providerKey == "thetvdb" {
		prep, prepErr := s.prepareTVDBShowCall(legacyCredential, "show details", canonicalID, scopeKey, cacheKey, forceRefresh, true)
		if prepErr != nil {
			return ShowDetails{}, prepErr
		}
		if prep.hit {
			return prep.cached.(ShowDetails), nil
		}
		flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", cacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
		raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show details", func(callCtx context.Context) (any, error) {
			res, cast, crew, err := s.newTVDBAdapter(prep.credGen).loadShowDetailsAndPeopleWithGate(callCtx, canonicalID, prep.creds, prep.gate)
			if err != nil {
				return ShowDetails{}, err
			}
			prep.cache.SetIfGenerationsAndEpoch("thetvdb", prep.providerEpoch, scopeKey, prep.scopeGen, cacheKey, prep.keyGen, res)
			castKey := fmt.Sprintf("people_all:%s:characters", scopeKey)
			crewKey := fmt.Sprintf("people_all:%s:staff", scopeKey)
			_, _, cEpoch, cScopeGen, cKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("thetvdb", scopeKey, castKey)
			if cEpoch == prep.providerEpoch && cScopeGen == prep.scopeGen {
				prep.cache.SetIfGenerationsAndEpoch("thetvdb", prep.providerEpoch, scopeKey, prep.scopeGen, castKey, cKeyGen, cast)
			}
			_, _, sEpoch, sScopeGen, sKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("thetvdb", scopeKey, crewKey)
			if sEpoch == prep.providerEpoch && sScopeGen == prep.scopeGen {
				prep.cache.SetIfGenerationsAndEpoch("thetvdb", prep.providerEpoch, scopeKey, prep.scopeGen, crewKey, sKeyGen, crew)
			}
			return res, nil
		})
		if err != nil {
			if pe, ok := err.(*ProviderError); ok && pe.Provider == "" {
				pe.Provider = displayProvider
			}
			return ShowDetails{}, err
		}
		return raw.(ShowDetails), nil
	}

	if providerKey == "themoviedb" {
		prep, prepErr := s.prepareTMDBShowCall(legacyCredential, "show details", canonicalID, scopeKey, cacheKey, forceRefresh, true)
		if prepErr != nil {
			return ShowDetails{}, prepErr
		}
		if prep.hit {
			return prep.cached.(ShowDetails), nil
		}
		flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", cacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
		raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show details", func(callCtx context.Context) (any, error) {
			res, err := s.newTMDBAdapter().loadShowDetailsWithGate(callCtx, canonicalID, prep.creds, prep.gate)
			if err != nil {
				return ShowDetails{}, err
			}
			prep.cache.SetIfGenerationsAndEpoch("themoviedb", prep.providerEpoch, scopeKey, prep.scopeGen, cacheKey, prep.keyGen, res)
			return res, nil
		})
		if err != nil {
			if pe, ok := err.(*ProviderError); ok && pe.Provider == "" {
				pe.Provider = displayProvider
			}
			return ShowDetails{}, err
		}
		return raw.(ShowDetails), nil
	}

	cache, gate, flights := s.ensureShowStateFor(providerKey)
	var scopeGen, keyGen uint64
	if forceRefresh {
		scopeGen, keyGen = cache.InvalidateShow(providerKey, canonicalID)
	} else {
		var cached any
		var ok bool
		cached, ok, scopeGen, keyGen = cache.LookupOrSnapshot(scopeKey, cacheKey)
		if ok {
			return cached.(ShowDetails), nil
		}
	}
	flightKey := fmt.Sprintf("%s@a%d.k%d", cacheKey, scopeGen, keyGen)

	raw, err := flights.DoFor(ctx, flightKey, displayProvider, "show details", func(callCtx context.Context) (any, error) {
		var res ShowDetails
		var err error
		if providerKey == "tvmaze" {
			var cachedCounts *tvmazeSeasonCountSnapshot
			if !forceRefresh {
				if rawCounts, ok, cScopeGen, _ := cache.LookupOrSnapshot(scopeKey, countsKey); ok && cScopeGen == scopeGen {
					if snap, castOK := rawCounts.(tvmazeSeasonCountSnapshot); castOK {
						cachedCounts = &snap
					}
				}
			}
			var updatedCounts *tvmazeSeasonCountSnapshot
			var backfilledEpisodes []tvmazeBackfilledSeasonEpisodes
			res, updatedCounts, backfilledEpisodes, err = s.newTVmazeAdapter().loadShowDetailsWithCounts(callCtx, canonicalID, gate, cachedCounts)
			if err != nil {
				return ShowDetails{}, err
			}
			if updatedCounts != nil {
				cache.UpdateKeyIfScopeMatches(scopeKey, scopeGen, countsKey, *updatedCounts)
			}
			for _, epBatch := range backfilledEpisodes {
				epCacheKey := fmt.Sprintf("episodes:%s:s%d:%s", scopeKey, epBatch.Season, epBatch.SeasonID)
				cache.UpdateKeyIfScopeMatches(scopeKey, scopeGen, epCacheKey, epBatch.Episodes)
			}
		} else {
			res, err = s.newAniListAdapter().loadShowDetailsWithGate(callCtx, canonicalID, gate)
			if err != nil {
				return ShowDetails{}, err
			}
		}
		cache.SetIfGenerations(scopeKey, scopeGen, cacheKey, keyGen, res)
		return res, nil
	})
	if err != nil {
		if pe, ok := err.(*ProviderError); ok && pe.Provider == "" {
			pe.Provider = displayProvider
		}
		return ShowDetails{}, err
	}
	return raw.(ShowDetails), nil
}

func (s *Service) LoadShowEpisodes(ctx context.Context, providerName, id, seasonID string, season int, forceRefresh bool) (ShowEpisodes, error) {
	return s.LoadShowEpisodesWithCredential(ctx, providerName, id, seasonID, season, "", forceRefresh)
}

func (s *Service) LoadShowEpisodesPage(ctx context.Context, providerName, id, seasonID string, season, page int, forceRefresh bool) (ShowEpisodes, error) {
	return s.LoadShowEpisodesPageWithCredential(ctx, providerName, id, seasonID, season, page, "", forceRefresh)
}

func (s *Service) LoadShowEpisodesPageWithCredential(ctx context.Context, providerName, id, seasonID string, season, page int, legacyCredential string, forceRefresh bool) (ShowEpisodes, error) {
	providerKey := normalizeProviderName(providerName)
	if providerKey == "thetvdb" {
		number, err := strconv.Atoi(strings.TrimSpace(id))
		if err != nil || number <= 0 || season < 0 || page < 1 || page > 100 {
			return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: "TheTVDB", Operation: "show episodes", Err: fmt.Errorf("invalid TheTVDB episodes request")}
		}
		canonicalID := strconv.Itoa(number)
		scopeKey := "thetvdb:" + canonicalID
		orderCacheKey := fmt.Sprintf("episodes:%s:order:official", scopeKey)
		prep, prepErr := s.prepareTVDBShowCall(legacyCredential, "show episodes", canonicalID, scopeKey, orderCacheKey, forceRefresh, false)
		if prepErr != nil {
			return ShowEpisodes{}, prepErr
		}
		var orderData tvdbShowOrderEpisodes
		if prep.hit {
			orderData = prep.cached.(tvdbShowOrderEpisodes)
		} else {
			flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", orderCacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
			raw, err := prep.flights.DoFor(ctx, flightKey, "TheTVDB", "show episodes", func(callCtx context.Context) (any, error) {
				res, err := s.newTVDBAdapter(prep.credGen).loadOfficialEpisodesOrderWithGate(callCtx, canonicalID, prep.creds, prep.gate)
				if err != nil {
					return tvdbShowOrderEpisodes{}, err
				}
				prep.cache.SetIfGenerationsAndEpoch("thetvdb", prep.providerEpoch, scopeKey, prep.scopeGen, orderCacheKey, prep.keyGen, res)
				return res, nil
			})
			if err != nil {
				return ShowEpisodes{}, err
			}
			orderData = raw.(tvdbShowOrderEpisodes)
		}
		return sliceTVDBShowEpisodesPage(canonicalID, season, page, orderData), nil
	}
	if providerKey == "anidb" {
		_, canonicalID, err := validateAniDBShowID(id, "show episodes")
		if err != nil || (season != 0 && season != 1) || page < 1 || page > 100 {
			return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: "AniDB", Operation: "show episodes", Err: fmt.Errorf("invalid AniDB episodes request")}
		}
		scopeKey := "anidb:" + canonicalID
		epsCacheKey := fmt.Sprintf("episodes:%s:all", scopeKey)
		prep, prepErr := s.prepareAniDBShowCall(legacyCredential, "show episodes", canonicalID, scopeKey, epsCacheKey, forceRefresh, false)
		if prepErr != nil {
			return ShowEpisodes{}, prepErr
		}
		var bundleEps aniDBShowEpisodesBundle
		if prep.hit {
			bundleEps = prep.cached.(aniDBShowEpisodesBundle)
		} else {
			flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", epsCacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
			raw, err := prep.flights.DoFor(ctx, flightKey, "AniDB", "show episodes", func(callCtx context.Context) (any, error) {
				bundle, err := s.newAniDBAdapter().loadShowBundleWithGate(callCtx, canonicalID, prep.creds, prep.gate)
				if err != nil {
					return aniDBShowEpisodesBundle{}, err
				}
				if !bundle.Stale {
					prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, epsCacheKey, prep.keyGen, bundle.Episodes)
					detKey := "details:" + scopeKey
					_, _, dEpoch, dScopeGen, dKeyGen := prep.cache.LookupOrSnapshotWithProviderEpoch("anidb", scopeKey, detKey)
					if dEpoch == prep.providerEpoch && dScopeGen == prep.scopeGen {
						prep.cache.SetIfGenerationsAndEpoch("anidb", prep.providerEpoch, scopeKey, prep.scopeGen, detKey, dKeyGen, bundle.Details)
					}
				}
				return bundle.Episodes, nil
			})
			if err != nil {
				return ShowEpisodes{}, err
			}
			bundleEps = raw.(aniDBShowEpisodesBundle)
		}
		return sliceAniDBShowEpisodesPage(canonicalID, season, page, bundleEps), nil
	}
	if providerKey != "kitsu" {
		if providerKey == "tvmaze" || providerKey == "themoviedb" || providerKey == "omdb" {
			if page < 1 {
				return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: providerName, Operation: "show episodes", Err: fmt.Errorf("invalid episode page")}
			}
			if page > 1 {
				return ShowEpisodes{}, &ProviderError{Code: ErrorUnsupported, Provider: providerName, Operation: "show episodes", Err: fmt.Errorf("paginated episode requests are not used for %s", providerName)}
			}
		}
		return s.LoadShowEpisodesWithCredential(ctx, providerName, id, seasonID, season, legacyCredential, forceRefresh)
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 || season < 0 || page < 1 || page > kitsuMaxPage {
		return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: "Kitsu", Operation: "show episodes", Err: fmt.Errorf("invalid Kitsu episodes request")}
	}
	canonicalID := strconv.Itoa(number)
	key := fmt.Sprintf("episodes:kitsu:%s:p%d", canonicalID, page)
	prep := s.prepareKitsuShowCall(canonicalID, key, forceRefresh, false)
	flightKey := fmt.Sprintf("%s@r%d", key, prep.keyGen)
	raw, err := prep.flights.DoFor(ctx, flightKey, "Kitsu", "show episodes", func(callCtx context.Context) (any, error) {
		var cachedETag string
		var cachedVal any
		var hasETag bool
		if !forceRefresh {
			cachedETag, cachedVal, hasETag, _ = prep.etagCache.Snapshot(key)
		}
		if !hasETag {
			cachedETag = ""
		}
		res, newETag, notModified, err := s.newKitsuAdapter().loadShowEpisodesPageWithGate(callCtx, canonicalID, page, prep.gate, cachedETag)
		if err != nil {
			return ShowEpisodes{}, err
		}
		if notModified {
			if prev, ok := cachedVal.(ShowEpisodes); ok {
				if newETag != "" {
					prep.etagCache.SetIfGen(key, prep.keyGen, newETag, prev)
				}
				return prev, nil
			}
			res, newETag, _, err = s.newKitsuAdapter().loadShowEpisodesPageWithGate(callCtx, canonicalID, page, prep.gate, "")
			if err != nil {
				return ShowEpisodes{}, err
			}
		}
		if newETag != "" {
			prep.etagCache.SetIfGen(key, prep.keyGen, newETag, res)
		}
		return res, nil
	})
	if err != nil {
		return ShowEpisodes{}, err
	}
	return raw.(ShowEpisodes), nil
}

func (s *Service) LoadShowEpisodesWithCredential(ctx context.Context, providerName, id, seasonID string, season int, legacyCredential string, forceRefresh bool) (ShowEpisodes, error) {
	providerKey := normalizeProviderName(providerName)
	if providerKey == "kitsu" || providerKey == "thetvdb" || providerKey == "anidb" {
		return s.LoadShowEpisodesPageWithCredential(ctx, providerName, id, seasonID, season, 1, legacyCredential, forceRefresh)
	}
	if providerKey == "omdb" {
		canonicalID, err := validateOMDbID(id, "show episodes")
		if err != nil {
			return ShowEpisodes{}, err
		}
		if season <= 0 {
			return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: "OMDb", Operation: "show episodes", Err: fmt.Errorf("invalid OMDb season number")}
		}
		scopeKey := "omdb:" + canonicalID
		cacheKey := fmt.Sprintf("episodes:%s:s%d", scopeKey, season)
		prep, prepErr := s.prepareOMDbShowCall(legacyCredential, "show episodes", canonicalID, scopeKey, cacheKey, forceRefresh, false)
		if prepErr != nil {
			return ShowEpisodes{}, prepErr
		}
		if prep.hit {
			return prep.cached.(ShowEpisodes), nil
		}
		flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", cacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
		raw, err := prep.flights.DoFor(ctx, flightKey, "OMDb", "show episodes", func(callCtx context.Context) (any, error) {
			res, err := s.newOMDbAdapter().loadSeasonEpisodesWithGate(callCtx, canonicalID, season, prep.creds, prep.gate)
			if err != nil {
				return ShowEpisodes{}, err
			}
			prep.cache.SetIfGenerationsAndEpoch("omdb", prep.providerEpoch, scopeKey, prep.scopeGen, cacheKey, prep.keyGen, res)
			return res, nil
		})
		if err != nil {
			return ShowEpisodes{}, err
		}
		return raw.(ShowEpisodes), nil
	}
	if providerKey != "tvmaze" && providerKey != "themoviedb" {
		return ShowEpisodes{}, &ProviderError{Code: ErrorUnsupported, Provider: providerName, Operation: "show episodes"}
	}
	displayProvider := "TVmaze"
	if providerKey == "themoviedb" {
		displayProvider = "TheMovieDB"
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: displayProvider, Operation: "show episodes", Err: fmt.Errorf("invalid %s show ID", displayProvider)}
	}
	canonicalID := strconv.Itoa(number)

	cleanSeasonID := strings.TrimSpace(seasonID)
	if providerKey == "tvmaze" {
		if cleanSeasonID != "" {
			sNum, sErr := strconv.Atoi(cleanSeasonID)
			if sErr != nil || sNum <= 0 {
				return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: "TVmaze", Operation: "show episodes", Err: fmt.Errorf("invalid TVmaze season ID")}
			}
			cleanSeasonID = strconv.Itoa(sNum)
		} else if season < 0 {
			return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: "TVmaze", Operation: "show episodes", Err: fmt.Errorf("invalid season number")}
		}
	} else if season < 0 {
		return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: "TheMovieDB", Operation: "show episodes", Err: fmt.Errorf("invalid season number")}
	}

	scopeKey := providerKey + ":" + canonicalID
	if providerKey == "themoviedb" {
		cacheKey := fmt.Sprintf("episodes:%s:s%d", scopeKey, season)
		prep, prepErr := s.prepareTMDBShowCall(legacyCredential, "show episodes", canonicalID, scopeKey, cacheKey, forceRefresh, false)
		if prepErr != nil {
			return ShowEpisodes{}, prepErr
		}
		if prep.hit {
			return prep.cached.(ShowEpisodes), nil
		}
		flightKey := fmt.Sprintf("%s@p%d.a%d.k%d", cacheKey, prep.providerEpoch, prep.scopeGen, prep.keyGen)
		raw, err := prep.flights.DoFor(ctx, flightKey, displayProvider, "show episodes", func(callCtx context.Context) (any, error) {
			res, err := s.newTMDBAdapter().loadSeasonEpisodesWithGate(callCtx, canonicalID, season, prep.creds, prep.gate)
			if err != nil {
				return ShowEpisodes{}, err
			}
			prep.cache.SetIfGenerationsAndEpoch("themoviedb", prep.providerEpoch, scopeKey, prep.scopeGen, cacheKey, prep.keyGen, res)
			return res, nil
		})
		if err != nil {
			return ShowEpisodes{}, err
		}
		return raw.(ShowEpisodes), nil
	}

	cache, gate, flights := s.ensureShowStateFor(providerKey)
	cacheKey := fmt.Sprintf("episodes:%s:s%d:%s", scopeKey, season, cleanSeasonID)

	var scopeGen, keyGen uint64
	if forceRefresh {
		scopeGen, keyGen = cache.InvalidateKeyAndSnapshot(scopeKey, cacheKey)
	} else {
		var cached any
		var ok bool
		cached, ok, scopeGen, keyGen = cache.LookupOrSnapshot(scopeKey, cacheKey)
		if ok {
			return cached.(ShowEpisodes), nil
		}
	}
	flightKey := fmt.Sprintf("%s@a%d.k%d", cacheKey, scopeGen, keyGen)

	raw, err := flights.DoFor(ctx, flightKey, "TVmaze", "show episodes", func(callCtx context.Context) (any, error) {
		res, err := s.newTVmazeAdapter().loadSeasonEpisodesWithGate(callCtx, canonicalID, cleanSeasonID, season, gate)
		if err != nil {
			return ShowEpisodes{}, err
		}
		cache.SetIfGenerations(scopeKey, scopeGen, cacheKey, keyGen, res)
		return res, nil
	})
	if err != nil {
		return ShowEpisodes{}, err
	}
	return raw.(ShowEpisodes), nil
}

func (s *Service) LoadShowEpisodeGroup(ctx context.Context, providerName, id, groupID string, forceRefresh bool) (ShowEpisodeGroupDetails, error) {
	return s.LoadShowEpisodeGroupWithCredential(ctx, providerName, id, groupID, "", forceRefresh)
}

func (s *Service) LoadShowEpisodeGroupWithCredential(ctx context.Context, providerName, id, groupID, legacyCredential string, forceRefresh bool) (ShowEpisodeGroupDetails, error) {
	providerKey := normalizeProviderName(providerName)
	if providerKey != "themoviedb" {
		return ShowEpisodeGroupDetails{}, &ProviderError{Code: ErrorUnsupported, Provider: providerName, Operation: "show episode group"}
	}
	canonicalID, cleanGroupID, err := validateTMDBShowAndGroupIDs(id, groupID, "show episode group")
	if err != nil {
		return ShowEpisodeGroupDetails{}, err
	}
	resolved, err := s.loadTMDBEpisodeGroupResolved(ctx, canonicalID, cleanGroupID, legacyCredential, "show episode group", forceRefresh)
	if err != nil {
		return ShowEpisodeGroupDetails{}, err
	}
	return resolved.ShowGroup, nil
}

// cleanShowDetailsDescription preserves readable paragraphs without multi-blank-line gaps.
func cleanShowDetailsDescription(value string) string {
	value = strings.ReplaceAll(value, "\r\n", "\n")
	value = anilistBreakPattern.ReplaceAllString(value, "\n")
	value = strings.ReplaceAll(value, "<p>", "\n")
	value = strings.ReplaceAll(value, "<P>", "\n")
	value = strings.ReplaceAll(value, "</p>", "\n\n")
	value = strings.ReplaceAll(value, "</P>", "\n\n")
	parts := strings.Split(value, "\n")
	cleaned := make([]string, 0, len(parts))
	for _, part := range parts {
		text := strings.TrimSpace(cleanAniListDescription(part))
		cleaned = append(cleaned, text)
	}
	joined := strings.TrimSpace(strings.Join(cleaned, "\n"))
	return multiNewlinePattern.ReplaceAllString(joined, "\n\n")
}

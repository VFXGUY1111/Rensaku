package metadata

import (
	"context"
	"fmt"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
)

const tvmazeBaseURL = "https://api.tvmaze.com"

type TVmaze struct {
	client  *Client
	baseURL string
}

func NewTVmaze(client *Client) *TVmaze {
	if client == nil {
		client = NewClient(nil)
	}
	return &TVmaze{client: client, baseURL: tvmazeBaseURL}
}

func newTVmazeWithBaseURL(client *Client, baseURL string) *TVmaze {
	provider := NewTVmaze(client)
	provider.baseURL = strings.TrimRight(baseURL, "/")
	return provider
}

func (p *TVmaze) Name() string { return "TVmaze" }

func (p *TVmaze) Capabilities() Capabilities {
	return Capabilities{
		Search:        true,
		Seasons:       true,
		SeasonDetails: true,
		EpisodeList:   true,
		EpisodeTitles: true,
	}
}

func (p *TVmaze) Validate(context.Context, Credentials) error { return nil }

func (p *TVmaze) Search(ctx context.Context, query string, _ Credentials) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}

	var raw []struct {
		Show struct {
			ID             int      `json:"id"`
			Name           string   `json:"name"`
			Premiered      string   `json:"premiered"`
			Ended          string   `json:"ended"`
			Status         string   `json:"status"`
			Summary        string   `json:"summary"`
			Type           string   `json:"type"`
			Language       string   `json:"language"`
			Genres         []string `json:"genres"`
			Runtime        *int     `json:"runtime"`
			AverageRuntime *int     `json:"averageRuntime"`
			Image          struct {
				Medium   string `json:"medium"`
				Original string `json:"original"`
			} `json:"image"`
		} `json:"show"`
	}
	if err := p.getJSON(ctx, "/search/shows?q="+url.QueryEscape(query), "TVmaze search", &raw); err != nil {
		return nil, err
	}

	hits := make([]SearchHit, 0, len(raw))
	for _, item := range raw {
		year := ""
		if len(item.Show.Premiered) >= 4 {
			year = item.Show.Premiered[:4]
		}
		poster := item.Show.Image.Medium
		if poster == "" {
			poster = item.Show.Image.Original
		}
		contentType := "TV series"
		if strings.Contains(strings.ToLower(item.Show.Type), "movie") {
			contentType = "Movie"
		}
		runtimeMinutes := 0
		if item.Show.AverageRuntime != nil {
			runtimeMinutes = *item.Show.AverageRuntime
		}
		if runtimeMinutes <= 0 && item.Show.Runtime != nil {
			runtimeMinutes = *item.Show.Runtime
		}
		hits = append(hits, SearchHit{
			ID:          strconv.Itoa(item.Show.ID),
			Title:       item.Show.Name,
			Year:        year,
			Provider:    p.Name(),
			Poster:      poster,
			Summary:     stripHTML(item.Show.Summary),
			ContentType: contentType,
			MediaType:   item.Show.Type,
			Language:    item.Show.Language,
			Genres:      item.Show.Genres,
			Status:      item.Show.Status,
			Premiered:   item.Show.Premiered,
			Ended:       item.Show.Ended,
			Runtime:     runtimeMinutes,
		})
	}

	var waitGroup sync.WaitGroup
	requestLimit := make(chan struct{}, 4)
	for index := range hits {
		showID, err := strconv.Atoi(hits[index].ID)
		if err != nil {
			continue
		}
		waitGroup.Add(1)
		go func(index, showID int) {
			defer waitGroup.Done()
			requestLimit <- struct{}{}
			defer func() { <-requestLimit }()
			hits[index].SeasonCount, hits[index].EpisodeCount = p.showCounts(ctx, showID)
		}(index, showID)
	}
	waitGroup.Wait()
	return hits, nil
}

func (p *TVmaze) LoadEpisodes(ctx context.Context, id string, season int, _ Credentials) ([]EpisodeInfo, error) {
	var episodes []struct {
		Number int    `json:"number"`
		Season int    `json:"season"`
		Name   string `json:"name"`
	}
	if err := p.getJSON(ctx, "/shows/"+url.PathEscape(id)+"/episodes", "TVmaze episodes", &episodes); err != nil {
		return nil, err
	}
	result := make([]EpisodeInfo, 0)
	for _, episode := range episodes {
		if episode.Season == season {
			result = append(result, EpisodeInfo{Number: episode.Number, Title: episode.Name})
		}
	}
	return result, nil
}

func (p *TVmaze) LoadSeasons(ctx context.Context, id string, _ Credentials) ([]int, error) {
	var episodes []struct {
		Season int `json:"season"`
	}
	if err := p.getJSON(ctx, "/shows/"+url.PathEscape(id)+"/episodes", "TVmaze seasons", &episodes); err != nil {
		return nil, err
	}
	seen := make(map[int]bool)
	for _, episode := range episodes {
		if episode.Season > 0 {
			seen[episode.Season] = true
		}
	}
	seasons := make([]int, 0, len(seen))
	for season := range seen {
		seasons = append(seasons, season)
	}
	sort.Ints(seasons)
	return seasons, nil
}

func (p *TVmaze) LoadSeasonDetails(ctx context.Context, id string, _ Credentials) ([]SeasonDetail, error) {
	showPath := "/shows/" + url.PathEscape(id)
	var episodes []struct {
		Season  int    `json:"season"`
		Number  int    `json:"number"`
		Airdate string `json:"airdate"`
	}
	if err := p.getJSON(ctx, showPath+"/episodes", "TVmaze season details", &episodes); err != nil {
		return nil, err
	}

	counts := make(map[int]int)
	firstAirdate := make(map[int]string)
	lastAirdate := make(map[int]string)
	for _, episode := range episodes {
		if episode.Season <= 0 || episode.Number <= 0 {
			continue
		}
		counts[episode.Season]++
		if episode.Airdate == "" {
			continue
		}
		if firstAirdate[episode.Season] == "" || episode.Airdate < firstAirdate[episode.Season] {
			firstAirdate[episode.Season] = episode.Airdate
		}
		if lastAirdate[episode.Season] == "" || episode.Airdate > lastAirdate[episode.Season] {
			lastAirdate[episode.Season] = episode.Airdate
		}
	}

	seasonMetadata := make(map[int]SeasonDetail)
	var rawSeasons []struct {
		Number       int    `json:"number"`
		Name         string `json:"name"`
		PremiereDate string `json:"premiereDate"`
		EndDate      string `json:"endDate"`
		Summary      string `json:"summary"`
		Image        struct {
			Medium   string `json:"medium"`
			Original string `json:"original"`
		} `json:"image"`
	}
	// Preserve the previous behavior: episode data is required, but optional
	// season artwork and descriptions may fail without blocking the result.
	if err := p.getJSON(ctx, showPath+"/seasons", "TVmaze seasons", &rawSeasons); err == nil {
		for _, item := range rawSeasons {
			poster := item.Image.Medium
			if poster == "" {
				poster = item.Image.Original
			}
			seasonMetadata[item.Number] = SeasonDetail{
				Season: item.Number, Name: strings.TrimSpace(item.Name),
				Premiered: item.PremiereDate, Ended: item.EndDate,
				Poster: poster, Summary: stripHTML(item.Summary),
			}
		}
	}

	seasonNumbers := make([]int, 0, len(counts))
	for season := range counts {
		seasonNumbers = append(seasonNumbers, season)
	}
	sort.Ints(seasonNumbers)
	result := make([]SeasonDetail, 0, len(seasonNumbers))
	for _, season := range seasonNumbers {
		detail := seasonMetadata[season]
		detail.Season = season
		detail.Episodes = counts[season]
		if detail.Premiered == "" {
			detail.Premiered = firstAirdate[season]
		}
		if detail.Ended == "" {
			detail.Ended = lastAirdate[season]
		}
		if len(detail.Premiered) >= 4 {
			detail.Year = detail.Premiered[:4]
		}
		result = append(result, detail)
	}
	return result, nil
}

func (p *TVmaze) showCounts(ctx context.Context, showID int) (int, int) {
	var episodes []struct {
		Season int `json:"season"`
		Number int `json:"number"`
	}
	if err := p.getJSON(ctx, fmt.Sprintf("/shows/%d/episodes", showID), "TVmaze episodes", &episodes); err != nil {
		return 0, 0
	}
	seasons := make(map[int]struct{})
	episodeCount := 0
	for _, episode := range episodes {
		if episode.Season > 0 {
			seasons[episode.Season] = struct{}{}
		}
		if episode.Number > 0 {
			episodeCount++
		}
	}
	return len(seasons), episodeCount
}

func (p *TVmaze) getJSON(ctx context.Context, path, operation string, target any) error {
	err := p.client.DoJSON(ctx, "GET", p.baseURL+path, operation, nil, target)
	if providerError, ok := err.(*ProviderError); ok && providerError.Provider == "" {
		providerError.Provider = p.Name()
	}
	return err
}

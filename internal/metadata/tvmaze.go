package metadata

import (
	"context"
	"fmt"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	tvmazeBaseURL                     = "https://api.tvmaze.com"
	maxTargetedMissingSeasonsBackfill = 2
)

type TVmaze struct {
	client  *Client
	baseURL string
	now     func() time.Time
}

func NewTVmaze(client *Client) *TVmaze {
	if client == nil {
		client = NewClient(nil)
	}
	return &TVmaze{client: client, baseURL: tvmazeBaseURL, now: time.Now}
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
		ShowDetails:   true,
		ShowPeople:    true,
		ShowEpisodes:  true,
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
		poster := safeTVmazeHTTPSURL(item.Show.Image.Medium)
		if poster == "" {
			poster = safeTVmazeHTTPSURL(item.Show.Image.Original)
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
	details, _, _, err := p.loadSeasonDetailsWithEvidence(ctx, id)
	return details, err
}

func (p *TVmaze) loadSeasonDetailsWithEvidence(ctx context.Context, id string) ([]SeasonDetail, tvmazeSeasonCountSnapshot, bool, error) {
	showPath := "/shows/" + url.PathEscape(id)
	var episodes []struct {
		Season  int    `json:"season"`
		Number  int    `json:"number"`
		Type    string `json:"type"`
		Airdate string `json:"airdate"`
	}
	if err := p.getJSON(ctx, showPath+"/episodes", "TVmaze season details", &episodes); err != nil {
		return nil, tvmazeSeasonCountSnapshot{}, false, err
	}

	counts := make(map[int]int)
	undated := make(map[int]bool)
	firstAirdate := make(map[int]string)
	lastAirdate := make(map[int]string)
	for _, episode := range episodes {
		epType := strings.TrimSpace(episode.Type)
		if episode.Season <= 0 || episode.Number <= 0 || (epType != "" && !strings.EqualFold(epType, "regular")) {
			continue
		}
		counts[episode.Season]++
		if strings.TrimSpace(episode.Airdate) == "" {
			undated[episode.Season] = true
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
	if err := p.getJSON(ctx, showPath+"/seasons", "TVmaze seasons", &rawSeasons); err == nil {
		for _, item := range rawSeasons {
			poster := safeTVmazeHTTPSURL(item.Image.Medium)
			if poster == "" {
				poster = safeTVmazeHTTPSURL(item.Image.Original)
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
	evidenceMap := make(map[int]tvmazeSeasonCountEvidence, len(seasonNumbers))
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
		evidenceMap[season] = tvmazeSeasonCountEvidence{
			RegularCount:      detail.Episodes,
			EndDate:           strings.TrimSpace(detail.Ended),
			HasUndatedRegular: undated[season],
			Source:            "shows_episodes_via_season_details",
		}
	}
	snap := tvmazeSeasonCountSnapshot{
		ShowID:  canonicalTVmazeShowID(id),
		Source:  "shows_episodes_via_season_details",
		Seasons: evidenceMap,
	}
	return result, snap, len(evidenceMap) > 0, nil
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

type tvmazeImage struct {
	Medium   string `json:"medium"`
	Original string `json:"original"`
}

type tvmazeChannel struct {
	Name    string `json:"name"`
	Country *struct {
		Name string `json:"name"`
		Code string `json:"code"`
	} `json:"country"`
}

type tvmazeSeasonPayload struct {
	ID           int            `json:"id"`
	Number       int            `json:"number"`
	Name         string         `json:"name"`
	EpisodeOrder int            `json:"episodeOrder"`
	PremiereDate string         `json:"premiereDate"`
	EndDate      string         `json:"endDate"`
	Network      *tvmazeChannel `json:"network"`
	WebChannel   *tvmazeChannel `json:"webChannel"`
	Image        tvmazeImage    `json:"image"`
	Summary      string         `json:"summary"`
}

type tvmazeEpisodePayload struct {
	ID       int         `json:"id"`
	URL      string      `json:"url"`
	Name     string      `json:"name"`
	Season   int         `json:"season"`
	Number   int         `json:"number"`
	Type     string      `json:"type"`
	Airdate  string      `json:"airdate"`
	Airstamp string      `json:"airstamp"`
	Runtime  int         `json:"runtime"`
	Image    tvmazeImage `json:"image"`
	Summary  string      `json:"summary"`
	Rating   struct {
		Average *float64 `json:"average"`
	} `json:"rating"`
}

func safeTVmazeHTTPSURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.User != nil {
		return ""
	}
	scheme := strings.ToLower(parsed.Scheme)
	host := strings.ToLower(parsed.Hostname())
	switch host {
	case "api.tvmaze.com", "www.tvmaze.com", "tvmaze.com", "static.tvmaze.com":
		if scheme == "http" || scheme == "https" {
			parsed.Scheme = "https"
			return parsed.String()
		}
	}
	if scheme == "https" && host != "" {
		return parsed.String()
	}
	return ""
}

func tvmazeBestImage(img tvmazeImage, preferOriginal bool) string {
	first, second := img.Medium, img.Original
	if preferOriginal {
		first, second = img.Original, img.Medium
	}
	if s := safeShowImageURL(safeTVmazeHTTPSURL(first)); s != "" {
		return s
	}
	return safeShowImageURL(safeTVmazeHTTPSURL(second))
}

func tvmazeChannelSummary(network, web *tvmazeChannel) (string, string) {
	if network != nil && strings.TrimSpace(network.Name) != "" {
		code := ""
		if network.Country != nil {
			code = strings.TrimSpace(network.Country.Code)
		}
		return strings.TrimSpace(network.Name), code
	}
	if web != nil && strings.TrimSpace(web.Name) != "" {
		code := ""
		if web.Country != nil {
			code = strings.TrimSpace(web.Country.Code)
		}
		return strings.TrimSpace(web.Name), code
	}
	return "", ""
}

func parseTVmazeAirstamp(airstamp string) int64 {
	trimmed := strings.TrimSpace(airstamp)
	if trimmed == "" {
		return 0
	}
	parsed, err := time.Parse(time.RFC3339, trimmed)
	if err != nil || parsed.Unix() <= 0 {
		return 0
	}
	return parsed.Unix()
}

type tvmazeSeasonCountEvidence struct {
	RegularCount      int
	EndDate           string
	HasUndatedRegular bool
	Source            string
}

type tvmazeSeasonCountSnapshot struct {
	ShowID  string
	Source  string
	Seasons map[int]tvmazeSeasonCountEvidence
}

type tvmazeBackfilledSeasonEpisodes struct {
	Season   int
	SeasonID string
	Episodes ShowEpisodes
}

func canonicalTVmazeShowID(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if n, err := strconv.Atoi(trimmed); err == nil && n > 0 {
		return strconv.Itoa(n)
	}
	return trimmed
}

func parseTVmazeDate(iso string) (time.Time, bool) {
	trimmed := strings.TrimSpace(iso)
	if len(trimmed) < 10 {
		return time.Time{}, false
	}
	parsed, err := time.Parse("2006-01-02", trimmed[:10])
	if err != nil {
		return time.Time{}, false
	}
	return parsed, true
}

func isTVmazeSeasonPastEnded(showStatus string, seasonNum, seasonIndex, totalSeasons int, endDate string, nextEpisodeSeason int, now time.Time) bool {
	if nextEpisodeSeason > 0 && nextEpisodeSeason == seasonNum {
		return false
	}
	status := strings.TrimSpace(showStatus)
	if strings.EqualFold(status, "Ended") {
		return true
	}
	parsedEnd, ok := parseTVmazeDate(endDate)
	if !ok {
		return false
	}
	utcToday := time.Date(now.UTC().Year(), now.UTC().Month(), now.UTC().Day(), 0, 0, 0, 0, time.UTC)
	if !parsedEnd.Before(utcToday.AddDate(0, 0, -1)) {
		return false
	}
	if strings.EqualFold(status, "Running") && seasonIndex == totalSeasons-1 {
		return false
	}
	return true
}

func summarizeTVmazeSeasonEpisodes(episodes []ShowEpisode) (regularCount int, hasUndatedRegular bool) {
	for _, ep := range episodes {
		epType := strings.TrimSpace(ep.Type)
		if ep.Number > 0 && (epType == "" || strings.EqualFold(epType, "regular")) {
			regularCount++
			if strings.TrimSpace(ep.AirDate) == "" {
				hasUndatedRegular = true
			}
		}
	}
	return regularCount, hasUndatedRegular
}

func (p *TVmaze) loadShowDetailsWithGate(ctx context.Context, id string, gate *showRateGate) (ShowDetails, error) {
	res, _, _, err := p.loadShowDetailsWithCounts(ctx, id, gate, nil)
	return res, err
}

func (p *TVmaze) loadShowDetailsWithCounts(
	ctx context.Context,
	id string,
	gate *showRateGate,
	cachedCounts *tvmazeSeasonCountSnapshot,
) (ShowDetails, *tvmazeSeasonCountSnapshot, []tvmazeBackfilledSeasonEpisodes, error) {
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return ShowDetails{}, nil, nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("invalid TVmaze show ID")}
	}
	var raw struct {
		ID             int      `json:"id"`
		URL            string   `json:"url"`
		Name           string   `json:"name"`
		Type           string   `json:"type"`
		Language       string   `json:"language"`
		Genres         []string `json:"genres"`
		Status         string   `json:"status"`
		Runtime        *int     `json:"runtime"`
		AverageRuntime *int     `json:"averageRuntime"`
		Premiered      string   `json:"premiered"`
		Ended          string   `json:"ended"`
		OfficialSite   string   `json:"officialSite"`
		Schedule       struct {
			Time string   `json:"time"`
			Days []string `json:"days"`
		} `json:"schedule"`
		Rating struct {
			Average *float64 `json:"average"`
		} `json:"rating"`
		Network    *tvmazeChannel `json:"network"`
		WebChannel *tvmazeChannel `json:"webChannel"`
		Externals  struct {
			TheTVDB *int   `json:"thetvdb"`
			IMDb    string `json:"imdb"`
		} `json:"externals"`
		Image    tvmazeImage `json:"image"`
		Summary  string      `json:"summary"`
		Embedded struct {
			Seasons     []tvmazeSeasonPayload `json:"seasons"`
			NextEpisode *tvmazeEpisodePayload `json:"nextepisode"`
		} `json:"_embedded"`
	}
	endpoint := fmt.Sprintf("%s/shows/%d?embed[]=seasons&embed[]=nextepisode", p.baseURL, number)
	if err := doShowJSONGet(ctx, p.client, endpoint, p.Name(), "show details", gate, &raw); err != nil {
		return ShowDetails{}, nil, nil, err
	}
	if raw.ID <= 0 {
		return ShowDetails{}, nil, nil, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}
	if raw.ID != number {
		return ShowDetails{}, nil, nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: "show details",
			Err:       fmt.Errorf("TVmaze show ID mismatch: requested %d, got %d", number, raw.ID),
		}
	}

	nowFn := p.now
	if nowFn == nil {
		nowFn = time.Now
	}
	now := nowFn()

	seasonYear := 0
	if len(raw.Premiered) >= 4 {
		if y, yErr := strconv.Atoi(raw.Premiered[:4]); yErr == nil && y > 0 {
			seasonYear = y
		}
	}
	duration := 0
	if raw.AverageRuntime != nil && *raw.AverageRuntime > 0 {
		duration = *raw.AverageRuntime
	} else if raw.Runtime != nil && *raw.Runtime > 0 {
		duration = *raw.Runtime
	}
	score := 0.0
	scoreScale := 0
	if raw.Rating.Average != nil && *raw.Rating.Average > 0 {
		score = *raw.Rating.Average
		scoreScale = 10
	}

	networks := []string{}
	country := ""
	if netName, netCountry := tvmazeChannelSummary(raw.Network, raw.WebChannel); netName != "" {
		networks = append(networks, netName)
		country = netCountry
	} else if raw.WebChannel != nil && raw.WebChannel.Country != nil {
		country = strings.TrimSpace(raw.WebChannel.Country.Code)
	}

	schedule := ""
	if len(raw.Schedule.Days) > 0 {
		days := strings.Join(raw.Schedule.Days, ", ")
		if strings.TrimSpace(raw.Schedule.Time) != "" {
			schedule = fmt.Sprintf("%s at %s", days, strings.TrimSpace(raw.Schedule.Time))
		} else {
			schedule = days
		}
	} else if strings.TrimSpace(raw.Schedule.Time) != "" {
		schedule = strings.TrimSpace(raw.Schedule.Time)
	}

	links := []ShowExternalLink{}
	seenLinks := map[string]bool{}
	addLink := func(site, kind, safe string) {
		if safe == "" {
			return
		}
		k := strings.ToLower(site) + "|" + safe
		if seenLinks[k] {
			return
		}
		seenLinks[k] = true
		links = append(links, ShowExternalLink{Site: site, Type: kind, URL: safe})
	}
	showURL := safeShowExternalURL(safeTVmazeHTTPSURL(raw.URL))
	if showURL == "" {
		showURL = fmt.Sprintf("https://www.tvmaze.com/shows/%d", number)
	}
	addLink("Official Site", "INFO", safeShowExternalURL(raw.OfficialSite))
	externalIDs := map[string]string{}
	imdb := strings.TrimSpace(raw.Externals.IMDb)
	if regexp.MustCompile(`^tt\d+$`).MatchString(imdb) {
		externalIDs["imdb"] = imdb
		addLink("IMDb", "INFO", "https://www.imdb.com/title/"+imdb)
	}
	if raw.Externals.TheTVDB != nil && *raw.Externals.TheTVDB > 0 {
		externalIDs["thetvdb"] = strconv.Itoa(*raw.Externals.TheTVDB)
	}
	if len(externalIDs) == 0 {
		externalIDs = nil
	}

	var nextAiring *ShowNextAiring
	nextEpisodeSeason := 0
	if raw.Embedded.NextEpisode != nil && raw.Embedded.NextEpisode.Season > 0 {
		nextEpisodeSeason = raw.Embedded.NextEpisode.Season
	}
	if raw.Embedded.NextEpisode != nil && raw.Embedded.NextEpisode.Number > 0 {
		if ts := parseTVmazeAirstamp(raw.Embedded.NextEpisode.Airstamp); ts > 0 {
			nextAiring = &ShowNextAiring{
				Episode:  raw.Embedded.NextEpisode.Number,
				AiringAt: ts,
			}
		}
	}

	seasons := make([]ShowSeasonSummary, 0, len(raw.Embedded.Seasons))
	explicitOrder := make(map[int]bool, len(raw.Embedded.Seasons))
	allHadExplicitOrder := len(raw.Embedded.Seasons) > 0
	for _, s := range raw.Embedded.Seasons {
		if s.Number <= 0 {
			continue
		}
		netName, _ := tvmazeChannelSummary(s.Network, s.WebChannel)
		if s.EpisodeOrder > 0 {
			explicitOrder[s.Number] = true
		} else {
			allHadExplicitOrder = false
		}
		seasonID := ""
		if s.ID > 0 {
			seasonID = strconv.Itoa(s.ID)
		}
		seasons = append(seasons, ShowSeasonSummary{
			ID:           seasonID,
			Season:       s.Number,
			Name:         strings.TrimSpace(s.Name),
			EpisodeCount: s.EpisodeOrder,
			PremiereDate: strings.TrimSpace(s.PremiereDate),
			EndDate:      strings.TrimSpace(s.EndDate),
			Poster:       tvmazeBestImage(s.Image, false),
			Summary:      cleanShowDetailsDescription(s.Summary),
			Network:      netName,
		})
	}
	sort.Slice(seasons, func(i, j int) bool { return seasons[i].Season < seasons[j].Season })

	totalSeasons := len(seasons)
	isShowEnded := strings.EqualFold(strings.TrimSpace(raw.Status), "Ended")
	var updatedSnapshot *tvmazeSeasonCountSnapshot
	snapshotMap := make(map[int]tvmazeSeasonCountEvidence)
	if cachedCounts != nil && len(cachedCounts.Seasons) > 0 {
		for k, v := range cachedCounts.Seasons {
			snapshotMap[k] = v
		}
		for i := range seasons {
			if seasons[i].EpisodeCount > 0 {
				continue
			}
			ev, ok := cachedCounts.Seasons[seasons[i].Season]
			if !ok || ev.RegularCount <= 0 {
				continue
			}
			endDate := seasons[i].EndDate
			if endDate == "" {
				endDate = ev.EndDate
			}
			finished := !ev.HasUndatedRegular && isTVmazeSeasonPastEnded(raw.Status, seasons[i].Season, i, totalSeasons, endDate, nextEpisodeSeason, now)
			seasons[i].EpisodeCount = ev.RegularCount
			seasons[i].EpisodeCountProvisional = !finished
		}
	}

	var backfilledEpisodes []tvmazeBackfilledSeasonEpisodes
	hasMissingSeason := false
	for _, s := range seasons {
		if s.EpisodeCount <= 0 {
			hasMissingSeason = true
			break
		}
	}
	if totalSeasons > 0 && hasMissingSeason && isShowEnded {
		var rawEpisodeCounts []struct {
			Season  int    `json:"season"`
			Number  int    `json:"number"`
			Type    string `json:"type"`
			Airdate string `json:"airdate"`
		}
		epEndpoint := fmt.Sprintf("%s/shows/%d/episodes", p.baseURL, number)
		if epErr := doShowJSONGet(ctx, p.client, epEndpoint, p.Name(), "show episode counts", gate, &rawEpisodeCounts); epErr == nil {
			seasonCounts := make(map[int]int)
			undatedMap := make(map[int]bool)
			for _, ep := range rawEpisodeCounts {
				epType := strings.TrimSpace(ep.Type)
				if ep.Season > 0 && ep.Number > 0 && (epType == "" || strings.EqualFold(epType, "regular")) {
					seasonCounts[ep.Season]++
					if strings.TrimSpace(ep.Airdate) == "" {
						undatedMap[ep.Season] = true
					}
				}
			}
			for i := range seasons {
				if seasons[i].EpisodeCount <= 0 && seasonCounts[seasons[i].Season] > 0 {
					seasons[i].EpisodeCount = seasonCounts[seasons[i].Season]
					seasons[i].EpisodeCountProvisional = false
					snapshotMap[seasons[i].Season] = tvmazeSeasonCountEvidence{
						RegularCount:      seasons[i].EpisodeCount,
						EndDate:           seasons[i].EndDate,
						HasUndatedRegular: undatedMap[seasons[i].Season],
						Source:            "shows_episodes_ended",
					}
				}
			}
			if len(snapshotMap) > 0 {
				updatedSnapshot = &tvmazeSeasonCountSnapshot{
					ShowID:  strconv.Itoa(raw.ID),
					Source:  "shows_episodes_ended",
					Seasons: snapshotMap,
				}
			}
		}
	} else if totalSeasons > 0 && !isShowEnded {
		eligibleIndices := make([]int, 0)
		for i, s := range seasons {
			if s.EpisodeCount > 0 || strings.TrimSpace(s.ID) == "" {
				continue
			}
			if isTVmazeSeasonPastEnded(raw.Status, s.Season, i, totalSeasons, s.EndDate, nextEpisodeSeason, now) {
				eligibleIndices = append(eligibleIndices, i)
			}
		}
		if len(eligibleIndices) > 0 && len(eligibleIndices) <= maxTargetedMissingSeasonsBackfill {
			for _, idx := range eligibleIndices {
				s := seasons[idx]
				epRes, epErr := p.loadSeasonEpisodesWithGate(ctx, strconv.Itoa(raw.ID), s.ID, s.Season, gate)
				if epErr != nil {
					continue
				}
				backfilledEpisodes = append(backfilledEpisodes, tvmazeBackfilledSeasonEpisodes{
					Season:   s.Season,
					SeasonID: s.ID,
					Episodes: epRes,
				})
				regCount, hasUndated := summarizeTVmazeSeasonEpisodes(epRes.Episodes)
				if regCount <= 0 {
					continue
				}
				finished := !hasUndated && isTVmazeSeasonPastEnded(raw.Status, s.Season, idx, totalSeasons, s.EndDate, nextEpisodeSeason, now)
				seasons[idx].EpisodeCount = regCount
				seasons[idx].EpisodeCountProvisional = !finished
				snapshotMap[s.Season] = tvmazeSeasonCountEvidence{
					RegularCount:      regCount,
					EndDate:           s.EndDate,
					HasUndatedRegular: hasUndated,
					Source:            "targeted_season_episodes",
				}
			}
			if len(snapshotMap) > 0 {
				updatedSnapshot = &tvmazeSeasonCountSnapshot{
					ShowID:  strconv.Itoa(raw.ID),
					Source:  "targeted_season_episodes",
					Seasons: snapshotMap,
				}
			}
		}
	}

	knownTotalEpisodes := 0
	allFinalSeasonsCounted := totalSeasons > 0 && (isShowEnded || allHadExplicitOrder)
	for _, s := range seasons {
		if s.EpisodeCount > 0 && !s.EpisodeCountProvisional {
			knownTotalEpisodes += s.EpisodeCount
		} else {
			allFinalSeasonsCounted = false
		}
		if !isShowEnded && !explicitOrder[s.Season] {
			allFinalSeasonsCounted = false
		}
	}
	if !allFinalSeasonsCounted {
		knownTotalEpisodes = 0
	}

	genres := make([]string, 0, len(raw.Genres))
	for _, g := range raw.Genres {
		if trimmed := strings.TrimSpace(g); trimmed != "" {
			genres = append(genres, trimmed)
		}
	}

	seriesModel := "series"
	if strings.Contains(strings.ToLower(raw.Type), "movie") {
		seriesModel = "movie"
	}

	return ShowDetails{
		Provider:           p.Name(),
		ID:                 strconv.Itoa(raw.ID),
		Title:              strings.TrimSpace(raw.Name),
		Synonyms:           []string{},
		Description:        cleanShowDetailsDescription(raw.Summary),
		Poster:             tvmazeBestImage(raw.Image, false),
		Format:             strings.TrimSpace(raw.Type),
		Status:             strings.TrimSpace(raw.Status),
		SeasonYear:         seasonYear,
		StartDate:          strings.TrimSpace(raw.Premiered),
		EndDate:            strings.TrimSpace(raw.Ended),
		Episodes:           knownTotalEpisodes,
		Duration:           duration,
		CountryOfOrigin:    country,
		Score:              score,
		ScoreScale:         scoreScale,
		Genres:             genres,
		Studios:            []string{},
		Producers:          []string{},
		Networks:           networks,
		Schedule:           schedule,
		ExternalIDs:        externalIDs,
		Seasons:            seasons,
		Tags:               []ShowTag{},
		Rankings:           []ShowRanking{},
		Links:              links,
		ScoreDistribution:  []ShowScoreBucket{},
		StatusDistribution: []ShowStatusBucket{},
		NextAiring:         nextAiring,
		StreamingEpisodes:  []ShowStreamingEpisode{},
		AiringSchedule:     []ShowNextAiring{},
		FeaturedCharacters: []ShowPerson{},
		Related:            []ShowRelated{},
		Recommendations:    []ShowRecommendation{},
		URL:                showURL,
		Attribution: &ShowAttribution{
			PrimaryProvider: p.Name(),
			PrimaryID:       strconv.Itoa(raw.ID),
			PrimaryURL:      showURL,
			SeriesModel:     seriesModel,
			LicenseNote:     "Data provided by TVmaze under CC BY-SA 4.0.",
			Sections: map[string]ShowProviderSection{
				"overview":   {Supported: true, Provider: p.Name()},
				"episodes":   {Supported: true, Provider: p.Name()},
				"characters": {Supported: true, Provider: p.Name()},
				"staff":      {Supported: true, Provider: p.Name()},
				"related":    {Supported: false, Note: "Related franchise entries are not provided by TVmaze."},
				"statistics": {Supported: false, Note: "Community score and status distributions are not provided by TVmaze."},
			},
		},
	}, updatedSnapshot, backfilledEpisodes, nil
}

func (p *TVmaze) loadSeasonEpisodesWithGate(ctx context.Context, showID, seasonID string, season int, gate *showRateGate) (ShowEpisodes, error) {
	var raw []tvmazeEpisodePayload
	var endpoint string
	if strings.TrimSpace(seasonID) != "" {
		endpoint = fmt.Sprintf("%s/seasons/%s/episodes", p.baseURL, url.PathEscape(strings.TrimSpace(seasonID)))
	} else {
		endpoint = fmt.Sprintf("%s/shows/%s/episodes?specials=1", p.baseURL, url.PathEscape(strings.TrimSpace(showID)))
	}
	if err := doShowJSONGet(ctx, p.client, endpoint, p.Name(), "show episodes", gate, &raw); err != nil {
		return ShowEpisodes{}, err
	}
	episodes := make([]ShowEpisode, 0, len(raw))
	for _, item := range raw {
		if strings.TrimSpace(seasonID) == "" && season > 0 && item.Season != season {
			continue
		}
		epSeason := item.Season
		if epSeason <= 0 {
			epSeason = season
		}
		epType := strings.TrimSpace(item.Type)
		if epType == "" {
			if item.Number > 0 {
				epType = "regular"
			} else {
				epType = "special"
			}
		}
		score := 0.0
		if item.Rating.Average != nil && *item.Rating.Average > 0 {
			score = *item.Rating.Average
		}
		episodes = append(episodes, ShowEpisode{
			ID:        strconv.Itoa(item.ID),
			Season:    epSeason,
			Number:    item.Number,
			Type:      epType,
			Title:     strings.TrimSpace(item.Name),
			Summary:   cleanShowDetailsDescription(item.Summary),
			Thumbnail: tvmazeBestImage(item.Image, false),
			AirDate:   strings.TrimSpace(item.Airdate),
			AiringAt:  parseTVmazeAirstamp(item.Airstamp),
			Duration:  item.Runtime,
			Score:     score,
			URL:       safeShowExternalURL(safeTVmazeHTTPSURL(item.URL)),
			Provider:  p.Name(),
		})
	}
	return ShowEpisodes{
		Provider: p.Name(),
		ID:       strings.TrimSpace(showID),
		Season:   season,
		Episodes: episodes,
	}, nil
}

func (p *TVmaze) loadShowPeopleWithGate(ctx context.Context, showID, kind string, gate *showRateGate) ([]ShowPerson, error) {
	if kind == "characters" {
		var raw []struct {
			Person struct {
				ID    int         `json:"id"`
				Name  string      `json:"name"`
				Image tvmazeImage `json:"image"`
			} `json:"person"`
			Character struct {
				ID    int         `json:"id"`
				Name  string      `json:"name"`
				Image tvmazeImage `json:"image"`
			} `json:"character"`
			Voice bool `json:"voice"`
			Self  bool `json:"self"`
		}
		endpoint := fmt.Sprintf("%s/shows/%s/cast", p.baseURL, url.PathEscape(strings.TrimSpace(showID)))
		if err := doShowJSONGet(ctx, p.client, endpoint, p.Name(), "show people", gate, &raw); err != nil {
			return nil, err
		}
		out := make([]ShowPerson, 0, len(raw))
		seen := map[string]bool{}
		for _, entry := range raw {
			charName := strings.TrimSpace(entry.Character.Name)
			personName := strings.TrimSpace(entry.Person.Name)
			if charName == "" && personName == "" {
				continue
			}
			role := "Cast"
			performerLabel := "Performer"
			if entry.Voice {
				role = "Voice"
				performerLabel = "Voice Cast"
			} else if entry.Self {
				role = "Self"
				performerLabel = "Self"
			}
			charID := ""
			if entry.Character.ID > 0 && entry.Person.ID > 0 {
				charID = fmt.Sprintf("%d:%d", entry.Character.ID, entry.Person.ID)
			} else if entry.Character.ID > 0 {
				charID = strconv.Itoa(entry.Character.ID)
			} else if entry.Person.ID > 0 {
				charID = "p-" + strconv.Itoa(entry.Person.ID)
			} else {
				charID = fmt.Sprintf("%s:%s", charName, personName)
			}
			if seen[charID] {
				continue
			}
			seen[charID] = true
			if charName == "" {
				charName = personName
			}
			vas := []ShowPerson{}
			if personName != "" {
				vas = append(vas, ShowPerson{
					ID:             strconv.Itoa(entry.Person.ID),
					Name:           personName,
					Image:          tvmazeBestImage(entry.Person.Image, false),
					PerformerLabel: performerLabel,
				})
			}
			out = append(out, ShowPerson{
				ID:          charID,
				Name:        charName,
				Image:       tvmazeBestImage(entry.Character.Image, false),
				Role:        role,
				VoiceActors: vas,
			})
		}
		return out, nil
	}

	var rawCrew []struct {
		Type   string `json:"type"`
		Person struct {
			ID    int         `json:"id"`
			Name  string      `json:"name"`
			Image tvmazeImage `json:"image"`
		} `json:"person"`
	}
	endpoint := fmt.Sprintf("%s/shows/%s/crew", p.baseURL, url.PathEscape(strings.TrimSpace(showID)))
	if err := doShowJSONGet(ctx, p.client, endpoint, p.Name(), "show people", gate, &rawCrew); err != nil {
		return nil, err
	}
	out := make([]ShowPerson, 0, len(rawCrew))
	seen := map[string]bool{}
	for _, entry := range rawCrew {
		name := strings.TrimSpace(entry.Person.Name)
		role := strings.TrimSpace(entry.Type)
		if name == "" {
			continue
		}
		id := strconv.Itoa(entry.Person.ID)
		key := id + "::" + role
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, ShowPerson{
			ID:          id,
			Name:        name,
			Image:       tvmazeBestImage(entry.Person.Image, false),
			Role:        role,
			VoiceActors: []ShowPerson{},
		})
	}
	return out, nil
}

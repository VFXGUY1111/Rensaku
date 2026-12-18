package metadata

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	tmdbBaseURL        = "https://api.themoviedb.org/3"
	tmdbImageURL       = "https://image.tmdb.org/t/p/w342"
	tmdbDetailImageURL = "https://image.tmdb.org/t/p"
)

type TMDB struct {
	client         *Client
	baseURL        string
	imageURL       string
	detailImageURL string
	now            func() time.Time
}

func NewTMDB(client *Client) *TMDB {
	if client == nil {
		client = NewClient(nil)
	}
	return &TMDB{client: client, baseURL: tmdbBaseURL, imageURL: tmdbImageURL, detailImageURL: tmdbDetailImageURL, now: time.Now}
}

func newTMDBWithBaseURL(client *Client, baseURL string) *TMDB {
	provider := NewTMDB(client)
	provider.baseURL = strings.TrimRight(baseURL, "/")
	provider.imageURL = provider.baseURL + "/images"
	return provider
}

func (p *TMDB) Name() string { return "TheMovieDB" }

func (p *TMDB) Capabilities() Capabilities {
	return Capabilities{
		Search:             true,
		Seasons:            true,
		SeasonDetails:      true,
		EpisodeList:        true,
		EpisodeTitles:      true,
		ShowDetails:        true,
		ShowPeople:         true,
		ShowEpisodes:       true,
		RequiresCredential: true,
	}
}

func (p *TMDB) Validate(ctx context.Context, credentials Credentials) error {
	return p.getJSON(ctx, "/authentication", "credential validation", credentials, &struct{}{})
}

func (p *TMDB) Search(ctx context.Context, query string, credentials Credentials) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	var response struct {
		Results []struct {
			ID               int    `json:"id"`
			Name             string `json:"name"`
			Title            string `json:"title"`
			MediaType        string `json:"media_type"`
			OriginalLanguage string `json:"original_language"`
			Overview         string `json:"overview"`
			PosterPath       string `json:"poster_path"`
			FirstAirDate     string `json:"first_air_date"`
			ReleaseDate      string `json:"release_date"`
		} `json:"results"`
	}
	path := "/search/multi?include_adult=false&language=en-US&page=1&query=" + url.QueryEscape(query)
	if err := p.getJSON(ctx, path, "search", credentials, &response); err != nil {
		return nil, err
	}
	hits := make([]SearchHit, 0, len(response.Results))
	for _, item := range response.Results {
		if item.ID <= 0 || (item.MediaType != "tv" && item.MediaType != "movie") {
			continue
		}
		title, date, contentType, mediaType := strings.TrimSpace(item.Name), item.FirstAirDate, "TV series", "TV"
		if item.MediaType == "movie" {
			title, date, contentType, mediaType = strings.TrimSpace(item.Title), item.ReleaseDate, "Movie", "Movie"
		}
		if title == "" {
			continue
		}
		year := ""
		if len(date) >= 4 {
			year = date[:4]
		}
		hits = append(hits, SearchHit{ID: strconv.Itoa(item.ID), Title: title, Year: year, Provider: p.Name(), Poster: p.posterURL(item.PosterPath), Summary: strings.TrimSpace(item.Overview), ContentType: contentType, MediaType: mediaType, Language: item.OriginalLanguage, Premiered: date})
	}
	return hits, nil
}

type tmdbSeriesDetails struct {
	Seasons []struct {
		AirDate      string `json:"air_date"`
		EpisodeCount int    `json:"episode_count"`
		Name         string `json:"name"`
		Overview     string `json:"overview"`
		PosterPath   string `json:"poster_path"`
		Number       int    `json:"season_number"`
	} `json:"seasons"`
}

func (p *TMDB) loadSeries(ctx context.Context, id string, credentials Credentials) (tmdbSeriesDetails, error) {
	var details tmdbSeriesDetails
	err := p.getJSON(ctx, "/tv/"+url.PathEscape(id)+"?language=en-US", "load series", credentials, &details)
	return details, err
}

func (p *TMDB) LoadSeasons(ctx context.Context, id string, credentials Credentials) ([]int, error) {
	details, err := p.loadSeries(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	result := make([]int, 0, len(details.Seasons))
	for _, season := range details.Seasons {
		if season.Number > 0 {
			result = append(result, season.Number)
		}
	}
	sort.Ints(result)
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons"}
	}
	return result, nil
}

func (p *TMDB) LoadSeasonDetails(ctx context.Context, id string, credentials Credentials) ([]SeasonDetail, error) {
	details, err := p.loadSeries(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	result := make([]SeasonDetail, 0, len(details.Seasons))
	for _, season := range details.Seasons {
		if season.Number <= 0 {
			continue
		}
		year := ""
		if len(season.AirDate) >= 4 {
			year = season.AirDate[:4]
		}
		result = append(result, SeasonDetail{Season: season.Number, Name: strings.TrimSpace(season.Name), Episodes: season.EpisodeCount, Year: year, Premiered: season.AirDate, Poster: p.posterURL(season.PosterPath), Summary: strings.TrimSpace(season.Overview)})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Season < result[j].Season })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details"}
	}
	return result, nil
}

func (p *TMDB) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	var response struct {
		Episodes []struct {
			Number int    `json:"episode_number"`
			Name   string `json:"name"`
		} `json:"episodes"`
	}
	path := "/tv/" + url.PathEscape(id) + "/season/" + strconv.Itoa(season) + "?language=en-US"
	if err := p.getJSON(ctx, path, "load episodes", credentials, &response); err != nil {
		return nil, err
	}
	result := make([]EpisodeInfo, 0, len(response.Episodes))
	for _, episode := range response.Episodes {
		if episode.Number > 0 {
			result = append(result, EpisodeInfo{Number: episode.Number, Title: strings.TrimSpace(episode.Name)})
		}
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Number < result[j].Number })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: p.Name(), Operation: "load episodes"}
	}
	return result, nil
}

func (p *TMDB) getJSON(ctx context.Context, path, operation string, credentials Credentials, target any) error {
	requestURL, headers, err := p.authenticatedRequest(path, credentials)
	if err != nil {
		return err
	}
	err = p.client.DoJSONGetWithRetry(ctx, requestURL, p.Name()+" "+operation, headers, target, tmdbMaxGetAttempts)
	if providerError, ok := err.(*ProviderError); ok {
		providerError.Provider = p.Name()
		providerError.Err = sanitizeMetadataRequestError(providerError.Err)
		if providerError.Status == http.StatusUnauthorized || providerError.Status == http.StatusForbidden {
			providerError.Code = ErrorInvalidCredentials
		}
	}
	return sanitizeMetadataRequestError(err)
}

func (p *TMDB) authenticatedRequest(path string, credentials Credentials) (string, http.Header, error) {
	requestURL := p.baseURL + path
	headers := make(http.Header)
	if token := strings.TrimSpace(credentials.AccessToken); token != "" {
		headers.Set("Authorization", "Bearer "+token)
		return requestURL, headers, nil
	}
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		return "", nil, &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "authentication", Err: fmt.Errorf("API key or access token is required")}
	}
	parsed, err := url.Parse(requestURL)
	if err != nil {
		return "", nil, sanitizeMetadataRequestError(err)
	}
	query := parsed.Query()
	query.Set("api_key", key)
	parsed.RawQuery = query.Encode()
	return parsed.String(), headers, nil
}

func (p *TMDB) posterURL(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return ""
	}
	if strings.HasPrefix(path, "http://") || strings.HasPrefix(path, "https://") {
		return path
	}
	return strings.TrimRight(p.imageURL, "/") + "/" + strings.TrimLeft(path, "/")
}

var (
	tmdbIMDbIDPattern     = regexp.MustCompile(`^tt\d+$`)
	tmdbWikidataIDPattern = regexp.MustCompile(`^Q\d+$`)
	tmdbSocialHandleRx    = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)
)

func (p *TMDB) safeDetailImageURL(rawPath, size string) string {
	trimmed := strings.TrimSpace(rawPath)
	if trimmed == "" {
		return ""
	}
	if strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
		return safeShowImageURL(trimmed)
	}
	base := strings.TrimRight(strings.TrimSpace(p.detailImageURL), "/")
	if base == "" {
		base = tmdbDetailImageURL
	}
	cleanSize := strings.Trim(strings.TrimSpace(size), "/")
	if cleanSize == "" {
		cleanSize = "w342"
	}
	return safeShowImageURL(base + "/" + cleanSize + "/" + strings.TrimLeft(trimmed, "/"))
}

func isTMDBStatusFinalized(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "ended", "canceled":
		return true
	default:
		return false
	}
}

func isTMDBStatusOngoing(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "returning series", "in production", "planned", "pilot":
		return true
	default:
		return false
	}
}

func parseTMDBDate(iso string) (time.Time, bool) {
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

func roundTMDBScore(v float64) float64 {
	if v <= 0 {
		return 0
	}
	return math.Round(v*10) / 10
}

func isTMDBShowDetailsAnimation(details ShowDetails) bool {
	if strings.Contains(strings.ToLower(details.Format), "anim") {
		return true
	}
	for _, genre := range details.Genres {
		lower := strings.ToLower(strings.TrimSpace(genre))
		if lower == "animation" || lower == "anime" || strings.Contains(lower, "anim") {
			return true
		}
	}
	return false
}

func (p *TMDB) loadShowDetailsWithGate(ctx context.Context, id string, credentials Credentials, gate *showRateGate) (ShowDetails, error) {
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("invalid TheMovieDB TV series ID")}
	}
	canonicalID := strconv.Itoa(number)

	var raw struct {
		ID             int      `json:"id"`
		Name           string   `json:"name"`
		OriginalName   string   `json:"original_name"`
		Overview       string   `json:"overview"`
		Type           string   `json:"type"`
		Status         string   `json:"status"`
		InProduction   bool     `json:"in_production"`
		FirstAirDate   string   `json:"first_air_date"`
		LastAirDate    string   `json:"last_air_date"`
		EpisodeRunTime []int    `json:"episode_run_time"`
		OriginCountry  []string `json:"origin_country"`
		Adult          bool     `json:"adult"`
		VoteAverage    float64  `json:"vote_average"`
		PosterPath     string   `json:"poster_path"`
		BackdropPath   string   `json:"backdrop_path"`
		Homepage       string   `json:"homepage"`
		Genres         []struct {
			Name string `json:"name"`
		} `json:"genres"`
		Networks []struct {
			Name string `json:"name"`
		} `json:"networks"`
		ProductionCompanies []struct {
			Name string `json:"name"`
		} `json:"production_companies"`
		CreatedBy []struct {
			Name string `json:"name"`
		} `json:"created_by"`
		LastEpisodeToAir *struct {
			Runtime int `json:"runtime"`
		} `json:"last_episode_to_air"`
		NextEpisodeToAir *struct {
			SeasonNumber int `json:"season_number"`
		} `json:"next_episode_to_air"`
		Seasons []struct {
			ID           int    `json:"id"`
			SeasonNumber int    `json:"season_number"`
			Name         string `json:"name"`
			EpisodeCount int    `json:"episode_count"`
			AirDate      string `json:"air_date"`
			PosterPath   string `json:"poster_path"`
			Overview     string `json:"overview"`
		} `json:"seasons"`
		ExternalIDs *struct {
			IMDbID      string `json:"imdb_id"`
			TVDBID      *int   `json:"tvdb_id"`
			WikidataID  string `json:"wikidata_id"`
			TwitterID   string `json:"twitter_id"`
			InstagramID string `json:"instagram_id"`
			FacebookID  string `json:"facebook_id"`
		} `json:"external_ids"`
		Videos *struct {
			Results []struct {
				Site     string `json:"site"`
				Key      string `json:"key"`
				Type     string `json:"type"`
				Official bool   `json:"official"`
			} `json:"results"`
		} `json:"videos"`
	}

	path := "/tv/" + url.PathEscape(canonicalID) + "?language=en-US&append_to_response=external_ids,videos"
	requestURL, headers, reqErr := p.authenticatedRequest(path, credentials)
	if reqErr != nil {
		return ShowDetails{}, reqErr
	}
	if err := doShowJSONGetWithOptions(ctx, p.client, requestURL, p.Name(), "show details", gate, &raw, showJSONRequestOptions{
		Headers:                    headers,
		Treat401And403AsCredential: true,
		MaxAttempts:                tmdbMaxGetAttempts,
	}); err != nil {
		return ShowDetails{}, err
	}
	if raw.ID <= 0 || raw.ID != number || strings.TrimSpace(raw.Name) == "" {
		return ShowDetails{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}

	nowFn := p.now
	if nowFn == nil {
		nowFn = time.Now
	}
	now := nowFn()
	utcToday := time.Date(now.UTC().Year(), now.UTC().Month(), now.UTC().Day(), 0, 0, 0, 0, time.UTC)

	title := strings.TrimSpace(raw.Name)
	nativeTitle := ""
	if orig := strings.TrimSpace(raw.OriginalName); orig != "" && !strings.EqualFold(orig, title) {
		nativeTitle = orig
	}

	seasonYear := 0
	startDate := strings.TrimSpace(raw.FirstAirDate)
	if len(startDate) >= 4 {
		if y, yErr := strconv.Atoi(startDate[:4]); yErr == nil && y > 0 {
			seasonYear = y
		}
	}

	isFinalized := !raw.InProduction && isTMDBStatusFinalized(raw.Status)
	isOngoing := raw.InProduction || isTMDBStatusOngoing(raw.Status)
	endDate := ""
	if isFinalized {
		endDate = strings.TrimSpace(raw.LastAirDate)
	}

	duration := 0
	for _, rt := range raw.EpisodeRunTime {
		if rt > 0 {
			duration = rt
			break
		}
	}
	if duration <= 0 && raw.LastEpisodeToAir != nil && raw.LastEpisodeToAir.Runtime > 0 {
		duration = raw.LastEpisodeToAir.Runtime
	}

	country := ""
	for _, c := range raw.OriginCountry {
		if trimmed := strings.TrimSpace(c); trimmed != "" {
			country = trimmed
			break
		}
	}

	score := roundTMDBScore(raw.VoteAverage)
	scoreScale := 0
	if score > 0 {
		scoreScale = 10
	}

	genres := make([]string, 0, len(raw.Genres))
	seenGenres := map[string]bool{}
	for _, g := range raw.Genres {
		name := strings.TrimSpace(g.Name)
		if name == "" || seenGenres[strings.ToLower(name)] {
			continue
		}
		seenGenres[strings.ToLower(name)] = true
		genres = append(genres, name)
	}

	networks := make([]string, 0, len(raw.Networks))
	seenNets := map[string]bool{}
	for _, n := range raw.Networks {
		name := strings.TrimSpace(n.Name)
		if name == "" || seenNets[strings.ToLower(name)] {
			continue
		}
		seenNets[strings.ToLower(name)] = true
		networks = append(networks, name)
	}

	studios := make([]string, 0, len(raw.ProductionCompanies))
	seenStudios := map[string]bool{}
	for _, comp := range raw.ProductionCompanies {
		name := strings.TrimSpace(comp.Name)
		if name == "" || seenStudios[strings.ToLower(name)] {
			continue
		}
		seenStudios[strings.ToLower(name)] = true
		studios = append(studios, name)
	}

	producers := make([]string, 0, len(raw.CreatedBy))
	seenProducers := map[string]bool{}
	for _, c := range raw.CreatedBy {
		name := strings.TrimSpace(c.Name)
		if name == "" || seenProducers[strings.ToLower(name)] {
			continue
		}
		seenProducers[strings.ToLower(name)] = true
		producers = append(producers, name)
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
	addLink("Official Site", "INFO", safeShowExternalURL(raw.Homepage))

	externalIDs := map[string]string{}
	if raw.ExternalIDs != nil {
		if imdb := strings.TrimSpace(raw.ExternalIDs.IMDbID); tmdbIMDbIDPattern.MatchString(imdb) {
			externalIDs["imdb"] = imdb
			addLink("IMDb", "INFO", "https://www.imdb.com/title/"+imdb)
		}
		if raw.ExternalIDs.TVDBID != nil && *raw.ExternalIDs.TVDBID > 0 {
			externalIDs["thetvdb"] = strconv.Itoa(*raw.ExternalIDs.TVDBID)
		}
		if wiki := strings.TrimSpace(raw.ExternalIDs.WikidataID); tmdbWikidataIDPattern.MatchString(wiki) {
			externalIDs["wikidata"] = wiki
			addLink("Wikidata", "INFO", "https://www.wikidata.org/wiki/"+wiki)
		}
		if tw := strings.TrimPrefix(strings.TrimSpace(raw.ExternalIDs.TwitterID), "@"); tmdbSocialHandleRx.MatchString(tw) {
			addLink("Twitter", "SOCIAL", "https://x.com/"+tw)
		}
		if ig := strings.TrimPrefix(strings.TrimSpace(raw.ExternalIDs.InstagramID), "@"); tmdbSocialHandleRx.MatchString(ig) {
			addLink("Instagram", "SOCIAL", "https://www.instagram.com/"+ig)
		}
		if fb := strings.TrimPrefix(strings.TrimSpace(raw.ExternalIDs.FacebookID), "@"); tmdbSocialHandleRx.MatchString(fb) {
			addLink("Facebook", "SOCIAL", "https://www.facebook.com/"+fb)
		}
	}
	if len(externalIDs) == 0 {
		externalIDs = nil
	}

	trailerURL := ""
	if raw.Videos != nil {
		bestRank := -1
		for _, v := range raw.Videos.Results {
			candidate := safeShowTrailerURL(v.Site, v.Key)
			if candidate == "" {
				continue
			}
			kind := strings.ToLower(strings.TrimSpace(v.Type))
			rank := 0
			switch {
			case kind == "trailer" && v.Official:
				rank = 4
			case kind == "trailer":
				rank = 3
			case kind == "teaser" && v.Official:
				rank = 2
			case kind == "teaser":
				rank = 1
			}
			if rank > bestRank {
				bestRank = rank
				trailerURL = candidate
			}
		}
	}

	nextEpisodeSeason := 0
	if raw.NextEpisodeToAir != nil && raw.NextEpisodeToAir.SeasonNumber > 0 {
		nextEpisodeSeason = raw.NextEpisodeToAir.SeasonNumber
	}

	seasons := make([]ShowSeasonSummary, 0, len(raw.Seasons))
	for _, s := range raw.Seasons {
		if s.SeasonNumber <= 0 {
			continue
		}
		seasonID := ""
		if s.ID > 0 {
			seasonID = strconv.Itoa(s.ID)
		}
		epCount := s.EpisodeCount
		if epCount < 0 {
			epCount = 0
		}
		seasons = append(seasons, ShowSeasonSummary{
			ID:           seasonID,
			Season:       s.SeasonNumber,
			Name:         strings.TrimSpace(s.Name),
			EpisodeCount: epCount,
			PremiereDate: strings.TrimSpace(s.AirDate),
			Poster:       p.safeDetailImageURL(s.PosterPath, "w342"),
			Summary:      strings.TrimSpace(s.Overview),
		})
	}
	sort.Slice(seasons, func(i, j int) bool { return seasons[i].Season < seasons[j].Season })

	knownTotalEpisodes := 0
	allFinalSeasonsCounted := len(seasons) > 0 && isFinalized
	for i := range seasons {
		s := &seasons[i]
		premiereParsed, hasPremiere := parseTMDBDate(s.PremiereDate)
		premiereStarted := hasPremiere && !premiereParsed.After(utcToday)

		provisional := false
		if s.EpisodeCount <= 0 || !premiereStarted {
			provisional = true
		} else if isOngoing {
			if (nextEpisodeSeason > 0 && s.Season == nextEpisodeSeason) || i == len(seasons)-1 {
				provisional = true
			}
		} else if !isFinalized {
			provisional = true
		}
		s.EpisodeCountProvisional = provisional

		if s.EpisodeCount > 0 && !s.EpisodeCountProvisional {
			knownTotalEpisodes += s.EpisodeCount
		} else {
			allFinalSeasonsCounted = false
		}
	}
	if !allFinalSeasonsCounted {
		knownTotalEpisodes = 0
	}

	showURL := fmt.Sprintf("https://www.themoviedb.org/tv/%d", raw.ID)

	return ShowDetails{
		Provider:           p.Name(),
		ID:                 strconv.Itoa(raw.ID),
		Title:              title,
		NativeTitle:        nativeTitle,
		Synonyms:           []string{},
		Description:        strings.TrimSpace(raw.Overview),
		Poster:             p.safeDetailImageURL(raw.PosterPath, "w342"),
		Banner:             p.safeDetailImageURL(raw.BackdropPath, "w1280"),
		Format:             strings.TrimSpace(raw.Type),
		Status:             strings.TrimSpace(raw.Status),
		SeasonYear:         seasonYear,
		StartDate:          startDate,
		EndDate:            endDate,
		Episodes:           knownTotalEpisodes,
		Duration:           duration,
		CountryOfOrigin:    country,
		IsAdult:            raw.Adult,
		Score:              score,
		ScoreScale:         scoreScale,
		Genres:             genres,
		Studios:            studios,
		Producers:          producers,
		Networks:           networks,
		ExternalIDs:        externalIDs,
		Seasons:            seasons,
		Tags:               []ShowTag{},
		Rankings:           []ShowRanking{},
		Links:              links,
		TrailerURL:         trailerURL,
		ScoreDistribution:  []ShowScoreBucket{},
		StatusDistribution: []ShowStatusBucket{},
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
			SeriesModel:     "series",
			LicenseNote:     "This product uses the TMDB API but is not endorsed or certified by TMDB.",
			Sections: map[string]ShowProviderSection{
				"overview":   {Supported: true, Provider: p.Name()},
				"episodes":   {Supported: true, Provider: p.Name()},
				"characters": {Supported: true, Provider: p.Name()},
				"staff":      {Supported: true, Provider: p.Name()},
				"related":    {Supported: false, Note: "Related franchise entries are not provided for TheMovieDB."},
				"statistics": {Supported: false, Note: "Community score and status distributions are not provided by TheMovieDB."},
			},
		},
	}, nil
}

func (p *TMDB) loadSeasonEpisodesWithGate(ctx context.Context, showID string, season int, credentials Credentials, gate *showRateGate) (ShowEpisodes, error) {
	number, err := strconv.Atoi(strings.TrimSpace(showID))
	if err != nil || number <= 0 {
		return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show episodes", Err: fmt.Errorf("invalid TheMovieDB TV series ID")}
	}
	if season < 0 {
		return ShowEpisodes{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show episodes", Err: fmt.Errorf("invalid season number")}
	}
	canonicalID := strconv.Itoa(number)
	// Season 0 is used by ShowDetailsDialog as a no-season sentinel when a show has no regular seasons.
	if season == 0 {
		return ShowEpisodes{
			Provider: p.Name(),
			ID:       canonicalID,
			Season:   0,
			Episodes: []ShowEpisode{},
		}, nil
	}

	var raw struct {
		Episodes []struct {
			ID            int     `json:"id"`
			SeasonNumber  int     `json:"season_number"`
			EpisodeNumber int     `json:"episode_number"`
			EpisodeType   string  `json:"episode_type"`
			Name          string  `json:"name"`
			Overview      string  `json:"overview"`
			AirDate       string  `json:"air_date"`
			Runtime       int     `json:"runtime"`
			StillPath     string  `json:"still_path"`
			VoteAverage   float64 `json:"vote_average"`
		} `json:"episodes"`
	}

	path := "/tv/" + url.PathEscape(canonicalID) + "/season/" + strconv.Itoa(season) + "?language=en-US"
	requestURL, headers, reqErr := p.authenticatedRequest(path, credentials)
	if reqErr != nil {
		return ShowEpisodes{}, reqErr
	}
	if err := doShowJSONGetWithOptions(ctx, p.client, requestURL, p.Name(), "show episodes", gate, &raw, showJSONRequestOptions{
		Headers:                    headers,
		Treat401And403AsCredential: true,
		MaxAttempts:                tmdbMaxGetAttempts,
	}); err != nil {
		return ShowEpisodes{}, err
	}

	episodes := make([]ShowEpisode, 0, len(raw.Episodes))
	for _, item := range raw.Episodes {
		if item.EpisodeNumber <= 0 {
			continue
		}
		epSeason := item.SeasonNumber
		if epSeason <= 0 {
			epSeason = season
		}
		epType := strings.TrimSpace(item.EpisodeType)
		if epType == "" {
			epType = "regular"
		}
		epURL := fmt.Sprintf("https://www.themoviedb.org/tv/%d/season/%d/episode/%d", number, epSeason, item.EpisodeNumber)
		episodes = append(episodes, ShowEpisode{
			ID:        strconv.Itoa(item.ID),
			Season:    epSeason,
			Number:    item.EpisodeNumber,
			Type:      epType,
			Title:     strings.TrimSpace(item.Name),
			Summary:   strings.TrimSpace(item.Overview),
			Thumbnail: p.safeDetailImageURL(item.StillPath, "w300"),
			AirDate:   strings.TrimSpace(item.AirDate),
			AiringAt:  0,
			Duration:  item.Runtime,
			Score:     roundTMDBScore(item.VoteAverage),
			URL:       safeShowExternalURL(epURL),
			Provider:  p.Name(),
		})
	}
	sort.Slice(episodes, func(i, j int) bool { return episodes[i].Number < episodes[j].Number })

	return ShowEpisodes{
		Provider: p.Name(),
		ID:       canonicalID,
		Season:   season,
		Episodes: episodes,
	}, nil
}

func (p *TMDB) loadShowPeopleWithGate(
	ctx context.Context,
	showID string,
	kind string,
	isAnimation bool,
	hasKnownAnimation bool,
	credentials Credentials,
	gate *showRateGate,
) ([]ShowPerson, error) {
	number, err := strconv.Atoi(strings.TrimSpace(showID))
	if err != nil || number <= 0 {
		return nil, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show people", Err: fmt.Errorf("invalid TheMovieDB TV series ID")}
	}
	canonicalID := strconv.Itoa(number)

	var raw struct {
		Cast []struct {
			ID                int    `json:"id"`
			Name              string `json:"name"`
			OriginalName      string `json:"original_name"`
			ProfilePath       string `json:"profile_path"`
			Order             int    `json:"order"`
			TotalEpisodeCount int    `json:"total_episode_count"`
			Roles             []struct {
				Character    string `json:"character"`
				EpisodeCount int    `json:"episode_count"`
			} `json:"roles"`
		} `json:"cast"`
		Crew []struct {
			ID                int    `json:"id"`
			Name              string `json:"name"`
			OriginalName      string `json:"original_name"`
			ProfilePath       string `json:"profile_path"`
			Department        string `json:"department"`
			TotalEpisodeCount int    `json:"total_episode_count"`
			Jobs              []struct {
				Job          string `json:"job"`
				EpisodeCount int    `json:"episode_count"`
			} `json:"jobs"`
		} `json:"crew"`
	}

	path := "/tv/" + url.PathEscape(canonicalID) + "/aggregate_credits?language=en-US"
	requestURL, headers, reqErr := p.authenticatedRequest(path, credentials)
	if reqErr != nil {
		return nil, reqErr
	}
	if err := doShowJSONGetWithOptions(ctx, p.client, requestURL, p.Name(), "show people", gate, &raw, showJSONRequestOptions{
		Headers:                    headers,
		Treat401And403AsCredential: true,
		MaxAttempts:                tmdbMaxGetAttempts,
	}); err != nil {
		return nil, err
	}

	if kind == "characters" {
		sort.SliceStable(raw.Cast, func(i, j int) bool {
			ci := raw.Cast[i].TotalEpisodeCount
			if ci < 0 {
				ci = 0
			}
			cj := raw.Cast[j].TotalEpisodeCount
			if cj < 0 {
				cj = 0
			}
			if ci != cj {
				return ci > cj
			}
			return raw.Cast[i].Order < raw.Cast[j].Order
		})
		out := make([]ShowPerson, 0, len(raw.Cast))
		seen := map[string]bool{}
		performerLabel := ""
		if hasKnownAnimation {
			if isAnimation {
				performerLabel = "Voice Cast"
			} else {
				performerLabel = "Performer"
			}
		}

		for _, entry := range raw.Cast {
			actorName := strings.TrimSpace(entry.Name)
			roleNames := make([]string, 0, len(entry.Roles))
			seenRoles := map[string]bool{}
			for _, role := range entry.Roles {
				charName := strings.TrimSpace(role.Character)
				if charName == "" || seenRoles[strings.ToLower(charName)] {
					continue
				}
				seenRoles[strings.ToLower(charName)] = true
				roleNames = append(roleNames, charName)
			}
			charDisplay := strings.Join(roleNames, " / ")
			if charDisplay == "" && actorName == "" {
				continue
			}
			if charDisplay == "" {
				charDisplay = actorName
			}

			personID := strconv.Itoa(entry.ID)
			if entry.ID <= 0 {
				personID = charDisplay + ":" + actorName
			}
			if seen[personID] {
				continue
			}
			seen[personID] = true

			badge := "Cast"
			if entry.TotalEpisodeCount == 1 {
				badge = "1 episode"
			} else if entry.TotalEpisodeCount > 1 {
				badge = fmt.Sprintf("%d episodes", entry.TotalEpisodeCount)
			}

			actorNative := ""
			if orig := strings.TrimSpace(entry.OriginalName); orig != "" && !strings.EqualFold(orig, actorName) {
				actorNative = orig
			}

			vas := []ShowPerson{}
			if actorName != "" {
				vas = append(vas, ShowPerson{
					ID:             personID,
					Name:           actorName,
					NativeName:     actorNative,
					Image:          p.safeDetailImageURL(entry.ProfilePath, "w185"),
					PerformerLabel: performerLabel,
				})
			}

			out = append(out, ShowPerson{
				ID:          personID,
				Name:        charDisplay,
				Role:        badge,
				VoiceActors: vas,
			})
		}
		return out, nil
	}

	sort.SliceStable(raw.Crew, func(i, j int) bool {
		ci := raw.Crew[i].TotalEpisodeCount
		if ci < 0 {
			ci = 0
		}
		cj := raw.Crew[j].TotalEpisodeCount
		if cj < 0 {
			cj = 0
		}
		return ci > cj
	})
	out := make([]ShowPerson, 0, len(raw.Crew))
	seen := map[string]bool{}
	for _, entry := range raw.Crew {
		name := strings.TrimSpace(entry.Name)
		if name == "" {
			continue
		}
		nativeName := ""
		if orig := strings.TrimSpace(entry.OriginalName); orig != "" && !strings.EqualFold(orig, name) {
			nativeName = orig
		}
		portrait := p.safeDetailImageURL(entry.ProfilePath, "w185")
		id := strconv.Itoa(entry.ID)
		if entry.ID <= 0 {
			id = name
		}

		jobs := make([]string, 0, len(entry.Jobs))
		for _, j := range entry.Jobs {
			if trimmed := strings.TrimSpace(j.Job); trimmed != "" {
				jobs = append(jobs, trimmed)
			}
		}
		if len(jobs) == 0 {
			if dept := strings.TrimSpace(entry.Department); dept != "" {
				jobs = append(jobs, dept)
			} else {
				jobs = append(jobs, "Crew")
			}
		}
		for _, job := range jobs {
			dedupeKey := id + "::" + strings.ToLower(job)
			if seen[dedupeKey] {
				continue
			}
			seen[dedupeKey] = true
			out = append(out, ShowPerson{
				ID:          id,
				Name:        name,
				NativeName:  nativeName,
				Image:       portrait,
				Role:        job,
				VoiceActors: []ShowPerson{},
			})
		}
	}
	return out, nil
}

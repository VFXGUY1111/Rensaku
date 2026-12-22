package metadata

import (
	"context"
	"errors"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const omdbBaseURL = "https://www.omdbapi.com/"

type OMDb struct {
	client  *Client
	baseURL string
}

func NewOMDb(client *Client) *OMDb {
	if client == nil {
		client = NewClient(nil)
	}
	return &OMDb{client: client, baseURL: omdbBaseURL}
}

func newOMDbWithBaseURL(client *Client, baseURL string) *OMDb {
	provider := NewOMDb(client)
	provider.baseURL = strings.TrimRight(baseURL, "/") + "/"
	return provider
}

func (p *OMDb) Name() string { return "OMDb" }

func (p *OMDb) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, ShowPeople: true, ShowEpisodes: true, RequiresCredential: true}
}

func (p *OMDb) Validate(ctx context.Context, credentials Credentials) error {
	var response omdbTitleResponse
	return p.getJSON(ctx, url.Values{"i": {"tt0111161"}}, "credential validation", credentials, &response)
}

func (p *OMDb) Search(ctx context.Context, query string, credentials Credentials) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	var response struct {
		Search []struct {
			Title  string `json:"Title"`
			Year   string `json:"Year"`
			IMDbID string `json:"imdbID"`
			Type   string `json:"Type"`
			Poster string `json:"Poster"`
		} `json:"Search"`
		Response string `json:"Response"`
		Error    string `json:"Error"`
	}
	values := url.Values{"s": {query}, "page": {"1"}}
	if err := p.getJSON(ctx, values, "search", credentials, &response); err != nil {
		return nil, err
	}
	result := make([]SearchHit, 0, len(response.Search))
	for _, item := range response.Search {
		id := strings.TrimSpace(item.IMDbID)
		title := strings.TrimSpace(item.Title)
		if id == "" || title == "" || (!strings.EqualFold(item.Type, "series") && !strings.EqualFold(item.Type, "movie")) {
			continue
		}
		contentType, mediaType := "TV series", "TV"
		if strings.EqualFold(item.Type, "movie") {
			contentType, mediaType = "Movie", "Movie"
		}
		hit := SearchHit{ID: id, Title: title, Year: firstYear(item.Year), Provider: p.Name(), Poster: omdbValue(item.Poster), ContentType: contentType, MediaType: mediaType}
		var details omdbTitleResponse
		if err := p.getJSON(ctx, url.Values{"i": {id}, "plot": {"short"}}, "load series details", credentials, &details); err == nil {
			hit.Summary = omdbValue(details.Plot)
			hit.Language = omdbValue(details.Language)
			hit.Genres = splitOMDbList(details.Genre)
			hit.Runtime = firstNumber(details.Runtime)
			hit.SeasonCount = firstNumber(details.TotalSeasons)
			if hit.Poster == "" {
				hit.Poster = omdbValue(details.Poster)
			}
			if hit.Year == "" {
				hit.Year = firstYear(details.Year)
			}
		}
		result = append(result, hit)
	}
	return result, nil
}

func (p *OMDb) LoadSeasons(ctx context.Context, id string, credentials Credentials) ([]int, error) {
	var response omdbTitleResponse
	if err := p.getJSON(ctx, url.Values{"i": {id}}, "load series", credentials, &response); err != nil {
		return nil, err
	}
	count := firstNumber(response.TotalSeasons)
	if count <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons"}
	}
	result := make([]int, count)
	for index := range result {
		result[index] = index + 1
	}
	return result, nil
}

func (p *OMDb) LoadSeasonDetails(ctx context.Context, id string, credentials Credentials) ([]SeasonDetail, error) {
	seasons, err := p.LoadSeasons(ctx, id, credentials)
	if err != nil {
		return nil, err
	}
	result := make([]SeasonDetail, 0, len(seasons))
	for _, number := range seasons {
		season, loadErr := p.loadSeason(ctx, id, number, credentials)
		if loadErr != nil {
			continue
		}
		first, last := episodeDateRange(season.Episodes)
		year := ""
		if len(first) >= 4 {
			year = first[:4]
		}
		result = append(result, SeasonDetail{Season: number, Name: fmt.Sprintf("Season %d", number), Episodes: len(season.Episodes), Year: year, Premiered: first, Ended: last})
	}
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details"}
	}
	return result, nil
}

func (p *OMDb) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	response, err := p.loadSeason(ctx, id, season, credentials)
	if err != nil {
		return nil, err
	}
	result := make([]EpisodeInfo, 0, len(response.Episodes))
	for _, episode := range response.Episodes {
		number := firstNumber(episode.Episode)
		if number <= 0 {
			continue
		}
		result = append(result, EpisodeInfo{Number: number, Title: omdbValue(episode.Title)})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Number < result[j].Number })
	if len(result) == 0 {
		return nil, &ProviderError{Code: ErrorNoEpisodes, Provider: p.Name(), Operation: "load episodes"}
	}
	return result, nil
}

type omdbTitleResponse struct {
	Title        string `json:"Title"`
	Year         string `json:"Year"`
	Plot         string `json:"Plot"`
	Language     string `json:"Language"`
	Genre        string `json:"Genre"`
	Runtime      string `json:"Runtime"`
	Poster       string `json:"Poster"`
	TotalSeasons string `json:"totalSeasons"`
	Response     string `json:"Response"`
	Error        string `json:"Error"`
}

type omdbSeasonResponse struct {
	Season   string `json:"Season"`
	Episodes []struct {
		Title    string `json:"Title"`
		Released string `json:"Released"`
		Episode  string `json:"Episode"`
	} `json:"Episodes"`
	Response string `json:"Response"`
	Error    string `json:"Error"`
}

func (p *OMDb) loadSeason(ctx context.Context, id string, season int, credentials Credentials) (omdbSeasonResponse, error) {
	var response omdbSeasonResponse
	err := p.getJSON(ctx, url.Values{"i": {id}, "Season": {strconv.Itoa(season)}}, "load season", credentials, &response)
	return response, err
}

func (p *OMDb) getJSON(ctx context.Context, values url.Values, operation string, credentials Credentials, target any) error {
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		return &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "authentication", Err: fmt.Errorf("API key is required")}
	}
	values = cloneValues(values)
	values.Set("apikey", key)
	values.Set("r", "json")
	requestURL := p.baseURL + "?" + values.Encode()
	if err := p.client.DoJSON(ctx, http.MethodGet, requestURL, p.Name()+" "+operation, nil, target); err != nil {
		var providerError *ProviderError
		if errors.As(err, &providerError) && providerError != nil {
			providerError.Provider = p.Name()
			if providerError.Status == http.StatusUnauthorized || providerError.Status == http.StatusForbidden {
				providerError.Code = ErrorInvalidCredentials
			}
		}
		return scrubOMDbSecretError(err, key)
	}
	var response, message string
	switch typed := target.(type) {
	case *omdbTitleResponse:
		response, message = typed.Response, typed.Error
	case *omdbSeasonResponse:
		response, message = typed.Response, typed.Error
	case *struct {
		Search []struct {
			Title  string `json:"Title"`
			Year   string `json:"Year"`
			IMDbID string `json:"imdbID"`
			Type   string `json:"Type"`
			Poster string `json:"Poster"`
		} `json:"Search"`
		Response string `json:"Response"`
		Error    string `json:"Error"`
	}:
		response, message = typed.Response, typed.Error
	}
	if strings.EqualFold(strings.TrimSpace(response), "False") {
		return scrubOMDbSecretError(omdbResponseError(p.Name(), operation, message), key)
	}
	return nil
}

func omdbResponseError(provider, operation, message string) error {
	lower := strings.ToLower(strings.TrimSpace(message))
	code := ErrorBadResponse
	switch {
	case strings.Contains(lower, "invalid api key"):
		code = ErrorInvalidCredentials
	case strings.Contains(lower, "request limit"), strings.Contains(lower, "too many requests"):
		code = ErrorRateLimited
	case strings.Contains(lower, "not found"), strings.Contains(lower, "incorrect imdb id"):
		code = ErrorNoResults
	}
	return &ProviderError{Code: code, Provider: provider, Operation: operation, Err: fmt.Errorf("%s", strings.TrimSpace(message))}
}

func cloneValues(source url.Values) url.Values {
	result := make(url.Values, len(source))
	for key, values := range source {
		result[key] = append([]string(nil), values...)
	}
	return result
}

func omdbValue(value string) string {
	value = strings.TrimSpace(value)
	if strings.EqualFold(value, "N/A") {
		return ""
	}
	return value
}

func firstYear(value string) string {
	for index := 0; index+4 <= len(value); index++ {
		candidate := value[index : index+4]
		if _, err := strconv.Atoi(candidate); err == nil {
			return candidate
		}
	}
	return ""
}

func firstNumber(value string) int {
	fields := strings.FieldsFunc(value, func(r rune) bool { return r < '0' || r > '9' })
	if len(fields) == 0 {
		return 0
	}
	number, _ := strconv.Atoi(fields[0])
	return number
}

func splitOMDbList(value string) []string {
	value = omdbValue(value)
	if value == "" {
		return nil
	}
	parts := strings.Split(value, ",")
	result := make([]string, 0, len(parts))
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			result = append(result, part)
		}
	}
	return result
}

func episodeDateRange(episodes []struct {
	Title    string `json:"Title"`
	Released string `json:"Released"`
	Episode  string `json:"Episode"`
}) (string, string) {
	var first, last string
	for _, episode := range episodes {
		value := omdbValue(episode.Released)
		if value == "" {
			continue
		}
		parsed, err := time.Parse("02 Jan 2006", value)
		if err != nil {
			continue
		}
		date := parsed.Format("2006-01-02")
		if first == "" || date < first {
			first = date
		}
		if last == "" || date > last {
			last = date
		}
	}
	return first, last
}

const (
	omdbPeoplePageSize  = 24
	omdbMaxSeasonsLimit = 200
	omdbLicenseNote     = "OMDb API by Brian Fritz. Content licensed under CC BY-NC 4.0. OMDb is not endorsed by or affiliated with IMDb.com."
)

var (
	omdbIMDbIDPattern = regexp.MustCompile(`^tt\d{7,10}$`)
	omdbYearPattern   = regexp.MustCompile(`\d{4}`)
)

func omdbCredentialBytes(credentials Credentials) []byte {
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		return nil
	}
	return []byte(key)
}

func validateOMDbID(id, operation string) (string, error) {
	canonical := strings.ToLower(strings.TrimSpace(id))
	if !omdbIMDbIDPattern.MatchString(canonical) {
		return "", &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  "OMDb",
			Operation: operation,
			Err:       fmt.Errorf("invalid OMDb IMDb ID"),
		}
	}
	return canonical, nil
}

func cleanOMDbText(value string) string {
	cleaned := omdbValue(value)
	if cleaned == "" {
		return ""
	}
	return omdbValue(html.UnescapeString(cleaned))
}

func splitOMDbCleanList(value string) []string {
	cleaned := cleanOMDbText(value)
	if cleaned == "" {
		return []string{}
	}
	parts := strings.Split(cleaned, ",")
	result := make([]string, 0, len(parts))
	seen := make(map[string]bool)
	for _, part := range parts {
		item := cleanOMDbText(part)
		if item == "" {
			continue
		}
		lower := strings.ToLower(item)
		if seen[lower] {
			continue
		}
		seen[lower] = true
		result = append(result, item)
	}
	return result
}

func scrubOMDbSecretError(err error, secretKey string) error {
	if err == nil {
		return nil
	}
	cleaned := sanitizeMetadataRequestError(err)
	if secretKey == "" {
		return cleaned
	}
	if pe, ok := cleaned.(*ProviderError); ok && pe != nil {
		cp := *pe
		if cp.Err != nil {
			msg := redactSensitiveString(cp.Err.Error())
			if strings.Contains(msg, secretKey) {
				msg = strings.ReplaceAll(msg, secretKey, "REDACTED")
			}
			if msg != cp.Err.Error() {
				cp.Err = fmt.Errorf("%s", msg)
			}
		}
		return &cp
	}
	msg := redactSensitiveString(cleaned.Error())
	if strings.Contains(msg, secretKey) {
		msg = strings.ReplaceAll(msg, secretKey, "REDACTED")
		return fmt.Errorf("%s", msg)
	}
	return cleaned
}

func validateOMDbPosterURL(raw string) string {
	safe := safeShowImageURL(cleanOMDbText(raw))
	if safe == "" {
		return ""
	}
	parsed, err := url.Parse(safe)
	if err != nil || parsed.Scheme != "https" || parsed.User != nil {
		return ""
	}
	if strings.EqualFold(parsed.Hostname(), "img.omdbapi.com") {
		return ""
	}
	for k := range parsed.Query() {
		if strings.EqualFold(k, "apikey") || strings.EqualFold(k, "api_key") {
			return ""
		}
	}
	return safe
}

func parseOMDbDate(raw string) string {
	cleaned := cleanOMDbText(raw)
	if cleaned == "" {
		return ""
	}
	for _, layout := range []string{"2006-01-02", "02 Jan 2006", "2 Jan 2006"} {
		if parsed, err := time.Parse(layout, cleaned); err == nil {
			return parsed.Format("2006-01-02")
		}
	}
	return ""
}

func parseOMDbYearRange(raw string) (int, string, string) {
	cleaned := cleanOMDbText(raw)
	if cleaned == "" {
		return 0, "", ""
	}
	years := omdbYearPattern.FindAllString(cleaned, -1)
	if len(years) == 0 {
		return 0, "", ""
	}
	startYearStr := years[0]
	seasonYear, _ := strconv.Atoi(startYearStr)
	endYear := ""
	if len(years) >= 2 && years[1] != startYearStr {
		endYear = years[1]
	}
	return seasonYear, startYearStr, endYear
}

func parseOMDbRating(raw string) float64 {
	cleaned := cleanOMDbText(raw)
	if cleaned == "" {
		return 0
	}
	val, err := strconv.ParseFloat(cleaned, 64)
	if err != nil || val <= 0 || val > 10 {
		return 0
	}
	return val
}

func parseOMDbVotes(raw string) int {
	cleaned := strings.ReplaceAll(cleanOMDbText(raw), ",", "")
	if cleaned == "" {
		return 0
	}
	n, err := strconv.Atoi(cleaned)
	if err != nil || n <= 0 {
		return 0
	}
	return n
}

func omdbIMDbTitleURL(imdbID string) string {
	canonical := strings.ToLower(strings.TrimSpace(imdbID))
	if !omdbIMDbIDPattern.MatchString(canonical) {
		return ""
	}
	return "https://www.imdb.com/title/" + canonical + "/"
}

type omdbShowTitlePayload struct {
	Title        string `json:"Title"`
	Year         string `json:"Year"`
	Rated        string `json:"Rated"`
	Released     string `json:"Released"`
	Runtime      string `json:"Runtime"`
	Genre        string `json:"Genre"`
	Director     string `json:"Director"`
	Writer       string `json:"Writer"`
	Actors       string `json:"Actors"`
	Plot         string `json:"Plot"`
	Country      string `json:"Country"`
	Poster       string `json:"Poster"`
	IMDbRating   string `json:"imdbRating"`
	IMDbVotes    string `json:"imdbVotes"`
	IMDbID       string `json:"imdbID"`
	Type         string `json:"Type"`
	TotalSeasons string `json:"totalSeasons"`
	Website      string `json:"Website"`
	Response     string `json:"Response"`
	Error        string `json:"Error"`
}

type omdbShowSeasonPayload struct {
	Title        string `json:"Title"`
	Season       string `json:"Season"`
	TotalSeasons string `json:"totalSeasons"`
	Episodes     []struct {
		Title      string `json:"Title"`
		Released   string `json:"Released"`
		Episode    string `json:"Episode"`
		IMDbRating string `json:"imdbRating"`
		IMDbID     string `json:"imdbID"`
	} `json:"Episodes"`
	Response string `json:"Response"`
	Error    string `json:"Error"`
}

func (p *OMDb) getShowJSONWithGate(ctx context.Context, values url.Values, operation string, credentials Credentials, gate *showRateGate, target any) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	key := strings.TrimSpace(credentials.APIKey)
	if key == "" {
		return &ProviderError{
			Code:      ErrorMissingCredentials,
			Provider:  p.Name(),
			Operation: "authentication",
			Err:       fmt.Errorf("API key is required"),
		}
	}
	q := cloneValues(values)
	q.Set("apikey", key)
	q.Set("r", "json")
	requestURL := p.baseURL + "?" + q.Encode()

	err := doShowJSONGetWithOptions(ctx, p.client, requestURL, p.Name(), operation, gate, target, showJSONRequestOptions{
		Treat401And403AsCredential: true,
	})
	if err != nil {
		return scrubOMDbSecretError(err, key)
	}

	var response, message string
	switch typed := target.(type) {
	case *omdbShowTitlePayload:
		response, message = typed.Response, typed.Error
	case *omdbShowSeasonPayload:
		response, message = typed.Response, typed.Error
	}
	if strings.EqualFold(strings.TrimSpace(response), "False") {
		appErr := omdbResponseError(p.Name(), operation, cleanOMDbText(message))
		appErr = scrubOMDbSecretError(appErr, key)
		if pe, ok := appErr.(*ProviderError); ok && pe.Code == ErrorRateLimited && gate != nil {
			gate.Observe(nil, http.StatusTooManyRequests)
		}
		return appErr
	}
	return nil
}

func buildOMDbPeople(actorsRaw, directorsRaw, writersRaw string) ([]ShowPerson, []ShowPerson) {
	actorNames := splitOMDbCleanList(actorsRaw)
	cast := make([]ShowPerson, 0, len(actorNames))
	for i, name := range actorNames {
		cast = append(cast, ShowPerson{
			ID:          fmt.Sprintf("omdb:actor:%d", i+1),
			Name:        name,
			Role:        "Actor",
			VoiceActors: []ShowPerson{},
		})
	}

	type crewEntry struct {
		name  string
		roles []string
	}
	order := make([]string, 0)
	byLower := make(map[string]*crewEntry)
	addRole := func(name, role string) {
		lower := strings.ToLower(name)
		entry, ok := byLower[lower]
		if !ok {
			entry = &crewEntry{name: name, roles: []string{role}}
			byLower[lower] = entry
			order = append(order, lower)
			return
		}
		for _, existing := range entry.roles {
			if existing == role {
				return
			}
		}
		entry.roles = append(entry.roles, role)
	}
	for _, name := range splitOMDbCleanList(directorsRaw) {
		addRole(name, "Director")
	}
	for _, name := range splitOMDbCleanList(writersRaw) {
		addRole(name, "Writer")
	}

	crew := make([]ShowPerson, 0, len(order))
	for i, lower := range order {
		entry := byLower[lower]
		crew = append(crew, ShowPerson{
			ID:          fmt.Sprintf("omdb:crew:%d", i+1),
			Name:        entry.name,
			Role:        strings.Join(entry.roles, ", "),
			VoiceActors: []ShowPerson{},
		})
	}
	return cast, crew
}

func (p *OMDb) loadShowDetailsAndPeopleWithGate(ctx context.Context, id string, credentials Credentials, gate *showRateGate) (ShowDetails, []ShowPerson, []ShowPerson, error) {
	canonicalID, err := validateOMDbID(id, "show details")
	if err != nil {
		return ShowDetails{}, nil, nil, err
	}

	var raw omdbShowTitlePayload
	if err := p.getShowJSONWithGate(ctx, url.Values{"i": {canonicalID}, "plot": {"full"}}, "show details", credentials, gate, &raw); err != nil {
		return ShowDetails{}, nil, nil, err
	}
	if respID := strings.ToLower(cleanOMDbText(raw.IMDbID)); respID != "" && respID != canonicalID {
		return ShowDetails{}, nil, nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: "show details",
			Err:       fmt.Errorf("OMDb returned mismatched IMDb ID %q instead of %q", respID, canonicalID),
		}
	}

	title := cleanOMDbText(raw.Title)
	if title == "" {
		return ShowDetails{}, nil, nil, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}

	respType := strings.ToLower(cleanOMDbText(raw.Type))
	var format, seriesModel string
	switch respType {
	case "series":
		format = "TV"
		seriesModel = "season"
	case "movie":
		format = "MOVIE"
		seriesModel = "release"
	default:
		return ShowDetails{}, nil, nil, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: "show details",
			Err:       fmt.Errorf("unsupported OMDb media type %q", respType),
		}
	}

	seasonYear, yearStart, yearEnd := parseOMDbYearRange(raw.Year)
	startDate := parseOMDbDate(raw.Released)
	if startDate == "" {
		startDate = yearStart
	}
	if seasonYear <= 0 && len(startDate) >= 4 {
		seasonYear, _ = strconv.Atoi(startDate[:4])
	}
	endDate := ""
	if respType == "series" {
		endDate = yearEnd
	}

	description := cleanOMDbText(raw.Plot)
	description = multiNewlinePattern.ReplaceAllString(strings.ReplaceAll(description, "\r\n", "\n"), "\n\n")

	duration := firstNumber(cleanOMDbText(raw.Runtime))
	if duration < 0 {
		duration = 0
	}

	score := parseOMDbRating(raw.IMDbRating)
	scoreScale := 0
	if score > 0 {
		scoreScale = 10
	}
	scoringUsers := parseOMDbVotes(raw.IMDbVotes)

	seasons := make([]ShowSeasonSummary, 0)
	if respType == "series" {
		totalSeasons := firstNumber(cleanOMDbText(raw.TotalSeasons))
		if totalSeasons > omdbMaxSeasonsLimit {
			totalSeasons = omdbMaxSeasonsLimit
		}
		for s := 1; s <= totalSeasons; s++ {
			seasons = append(seasons, ShowSeasonSummary{
				ID:     strconv.Itoa(s),
				Season: s,
				Name:   fmt.Sprintf("Season %d", s),
			})
		}
	}

	links := make([]ShowExternalLink, 0, 2)
	seenLinks := make(map[string]bool)
	addLink := func(site, linkType, rawURL string) {
		safe := safeShowExternalURL(rawURL)
		if safe == "" {
			return
		}
		key := strings.ToLower(site) + "|" + safe
		if seenLinks[key] {
			return
		}
		seenLinks[key] = true
		links = append(links, ShowExternalLink{Site: site, Type: linkType, URL: safe})
	}
	if imdbURL := omdbIMDbTitleURL(canonicalID); imdbURL != "" {
		addLink("IMDb", "INFO", imdbURL)
	}
	if website := cleanOMDbText(raw.Website); website != "" {
		addLink("Official Website", "INFO", website)
	}

	cast, crew := buildOMDbPeople(raw.Actors, raw.Director, raw.Writer)
	episodesSupported := respType == "series" && len(seasons) > 0

	details := ShowDetails{
		Provider:           p.Name(),
		ID:                 canonicalID,
		Title:              title,
		Synonyms:           []string{},
		Description:        description,
		Poster:             validateOMDbPosterURL(raw.Poster),
		Format:             format,
		Status:             "",
		SeasonYear:         seasonYear,
		StartDate:          startDate,
		EndDate:            endDate,
		Duration:           duration,
		CountryOfOrigin:    cleanOMDbText(raw.Country),
		Rating:             cleanOMDbText(raw.Rated),
		Score:              score,
		ScoreScale:         scoreScale,
		ScoringUsers:       scoringUsers,
		Genres:             splitOMDbCleanList(raw.Genre),
		Studios:            []string{},
		Producers:          []string{},
		Networks:           []string{},
		Seasons:            seasons,
		Tags:               []ShowTag{},
		Rankings:           []ShowRanking{},
		Links:              links,
		ScoreDistribution:  []ShowScoreBucket{},
		StatusDistribution: []ShowStatusBucket{},
		StreamingEpisodes:  []ShowStreamingEpisode{},
		AiringSchedule:     []ShowNextAiring{},
		FeaturedCharacters: []ShowPerson{},
		Related:            []ShowRelated{},
		Recommendations:    []ShowRecommendation{},
		URL:                "",
		Attribution: &ShowAttribution{
			PrimaryProvider: p.Name(),
			PrimaryID:       canonicalID,
			PrimaryURL:      "https://www.omdbapi.com/",
			SeriesModel:     seriesModel,
			LicenseNote:     omdbLicenseNote,
			Sections: map[string]ShowProviderSection{
				"overview":   {Supported: true, Provider: p.Name()},
				"episodes":   {Supported: episodesSupported, Provider: p.Name()},
				"characters": {Supported: len(cast) > 0, Provider: p.Name()},
				"staff":      {Supported: len(crew) > 0, Provider: p.Name()},
				"related":    {Supported: false, Provider: p.Name()},
				"statistics": {Supported: false, Provider: p.Name()},
			},
		},
	}
	return details, cast, crew, nil
}

func (p *OMDb) loadSeasonEpisodesWithGate(ctx context.Context, id string, season int, credentials Credentials, gate *showRateGate) (ShowEpisodes, error) {
	canonicalID, err := validateOMDbID(id, "show episodes")
	if err != nil {
		return ShowEpisodes{}, err
	}
	if season <= 0 {
		return ShowEpisodes{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: "show episodes",
			Err:       fmt.Errorf("invalid OMDb season number"),
		}
	}

	var raw omdbShowSeasonPayload
	values := url.Values{"i": {canonicalID}, "Season": {strconv.Itoa(season)}}
	if err := p.getShowJSONWithGate(ctx, values, "show episodes", credentials, gate, &raw); err != nil {
		return ShowEpisodes{}, err
	}
	if respSeason := firstNumber(cleanOMDbText(raw.Season)); respSeason > 0 && respSeason != season {
		return ShowEpisodes{}, &ProviderError{
			Code:      ErrorBadResponse,
			Provider:  p.Name(),
			Operation: "show episodes",
			Err:       fmt.Errorf("OMDb returned mismatched season %d instead of %d", respSeason, season),
		}
	}

	episodes := make([]ShowEpisode, 0, len(raw.Episodes))
	seenNums := make(map[int]bool, len(raw.Episodes))
	for _, ep := range raw.Episodes {
		num := firstNumber(cleanOMDbText(ep.Episode))
		if num <= 0 || seenNums[num] {
			continue
		}
		seenNums[num] = true
		title := cleanOMDbText(ep.Title)
		if title == "" {
			title = fmt.Sprintf("Episode %d", num)
		}
		epIMDb := strings.ToLower(cleanOMDbText(ep.IMDbID))
		epID := fmt.Sprintf("%s:s%d:e%d", canonicalID, season, num)
		epURL := ""
		if omdbIMDbIDPattern.MatchString(epIMDb) {
			epID = epIMDb
			epURL = omdbIMDbTitleURL(epIMDb)
		}
		episodes = append(episodes, ShowEpisode{
			ID:       epID,
			Season:   season,
			Number:   num,
			Type:     "regular",
			Title:    title,
			AirDate:  parseOMDbDate(ep.Released),
			Score:    parseOMDbRating(ep.IMDbRating),
			URL:      epURL,
			Provider: p.Name(),
		})
	}
	sort.Slice(episodes, func(i, j int) bool { return episodes[i].Number < episodes[j].Number })

	return ShowEpisodes{
		Provider:    p.Name(),
		ID:          canonicalID,
		Season:      season,
		Episodes:    episodes,
		Page:        1,
		HasNextPage: false,
		Total:       len(episodes),
	}, nil
}

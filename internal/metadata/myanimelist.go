package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

const myAnimeListAPIBaseURL = "https://api.myanimelist.net/v2"

type MyAnimeList struct {
	client  *Client
	baseURL string
	tvmaze  *TVmaze
}

func NewMyAnimeList(client *Client) *MyAnimeList {
	if client == nil {
		client = NewClient(nil)
	}
	return &MyAnimeList{client: client, baseURL: myAnimeListAPIBaseURL, tvmaze: NewTVmaze(client)}
}
func newMyAnimeListWithBaseURL(client *Client, baseURL string) *MyAnimeList {
	p := NewMyAnimeList(client)
	p.baseURL = strings.TrimRight(baseURL, "/")
	return p
}
func (p *MyAnimeList) Name() string { return "MyAnimeList" }
func (p *MyAnimeList) Capabilities() Capabilities {
	return Capabilities{Search: true, Seasons: true, SeasonDetails: true, EpisodeList: true, EpisodeTitles: true, ShowDetails: true, RequiresCredential: true}
}
func (p *MyAnimeList) Validate(ctx context.Context, c Credentials) error {
	if strings.TrimSpace(c.ClientID) == "" {
		return &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "validate"}
	}
	var response malListResponse
	return p.getJSON(ctx, "/anime?q=Naruto&limit=1", "validate", c, &response)
}
func (p *MyAnimeList) Search(ctx context.Context, query string, c Credentials) ([]SearchHit, error) {
	if strings.TrimSpace(c.ClientID) == "" {
		return nil, &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "search"}
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errEnterTitle
	}
	values := url.Values{}
	values.Set("q", query)
	values.Set("limit", "20")
	values.Set("fields", "id,title,main_picture,alternative_titles,start_date,end_date,synopsis,media_type,status,genres,num_episodes,average_episode_duration,start_season,source")
	var response malListResponse
	if err := p.getJSON(ctx, "/anime?"+values.Encode(), "search", c, &response); err != nil {
		return nil, err
	}
	hits := make([]SearchHit, 0, len(response.Data))
	for _, entry := range response.Data {
		if hit, ok := malSearchHit(entry.Node); ok {
			hits = append(hits, hit)
		}
	}
	if len(hits) == 0 {
		return nil, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "search"}
	}
	return hits, nil
}
func (p *MyAnimeList) LoadSeasons(ctx context.Context, id string, c Credentials) ([]int, error) {
	item, err := p.loadAnime(ctx, id, c, "load seasons")
	if err != nil {
		return nil, err
	}
	if item.NumEpisodes <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load seasons"}
	}
	return []int{malSeasonNumber(item)}, nil
}
func (p *MyAnimeList) LoadSeasonDetails(ctx context.Context, id string, c Credentials) ([]SeasonDetail, error) {
	item, err := p.loadAnime(ctx, id, c, "load season details")
	if err != nil {
		return nil, err
	}
	if item.NumEpisodes <= 0 {
		return nil, &ProviderError{Code: ErrorNoSeasons, Provider: p.Name(), Operation: "load season details"}
	}
	season := malSeasonNumber(item)
	return []SeasonDetail{{Season: season, Name: fmt.Sprintf("Season %d", season), Episodes: item.NumEpisodes, Year: malYear(item.StartDate), Premiered: item.StartDate, Ended: item.EndDate, Poster: item.MainPicture.best(), Summary: strings.TrimSpace(item.Synopsis)}}, nil
}
func (p *MyAnimeList) LoadEpisodes(ctx context.Context, id string, season int, credentials Credentials) ([]EpisodeInfo, error) {
	item, err := p.loadAnime(ctx, id, credentials, "load episode-title fallback")
	if err != nil {
		return nil, err
	}
	if season != malSeasonNumber(item) {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("selected season does not match the MyAnimeList release")}
	}
	return p.loadVerifiedTVmazeEpisodes(ctx, item)
}

func (p *MyAnimeList) loadVerifiedTVmazeEpisodes(ctx context.Context, item malAnime) ([]EpisodeInfo, error) {
	titles := append([]string{item.Title, item.AlternativeTitles.English, item.AlternativeTitles.Japanese}, item.AlternativeTitles.Synonyms...)
	uniqueQueries := make(map[string]string)
	for _, title := range titles {
		if normalized := normalizeEpisodeFallbackTitle(title); normalized != "" {
			uniqueQueries[normalized] = strings.TrimSpace(title)
		}
	}
	allHits := make([]SearchHit, 0)
	for _, query := range uniqueQueries {
		hits, searchErr := p.tvmaze.Search(ctx, query, Credentials{})
		if searchErr == nil {
			allHits = append(allHits, hits...)
		}
	}

	seasonsByShow := make(map[string][]SeasonDetail)
	seenShows := make(map[string]struct{})
	for _, hit := range allHits {
		if _, seen := seenShows[hit.ID]; seen {
			continue
		}
		seenShows[hit.ID] = struct{}{}
		details, detailErr := p.tvmaze.LoadSeasonDetails(ctx, hit.ID, Credentials{})
		if detailErr == nil {
			seasonsByShow[hit.ID] = details
		}
	}

	match, err := resolveVerifiedTVmazeFallback(episodeTitleFallbackRequest{
		Titles: titles, Year: malAnimeYear(item), EpisodeCount: item.NumEpisodes,
	}, allHits, seasonsByShow)
	if err != nil {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: err}
	}

	episodes, err := p.tvmaze.LoadEpisodes(ctx, match.Hit.ID, match.Season.Season, Credentials{})
	if err != nil {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("TVmaze fallback failed: %w", err)}
	}
	if err := validateCompleteEpisodeTitles(episodes, item.NumEpisodes); err != nil {
		return nil, &ProviderError{Code: ErrorTitlesUnavailable, Provider: p.Name(), Operation: "load episodes", Err: fmt.Errorf("TVmaze fallback was incomplete: %w", err)}
	}
	return episodes, nil
}
func (p *MyAnimeList) loadAnime(ctx context.Context, id string, c Credentials, operation string) (malAnime, error) {
	if strings.TrimSpace(c.ClientID) == "" {
		return malAnime{}, &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: operation}
	}
	id = strings.TrimSpace(id)
	number, err := strconv.Atoi(id)
	if err != nil || number <= 0 {
		return malAnime{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: operation, Err: fmt.Errorf("invalid MyAnimeList ID")}
	}
	fields := "id,title,main_picture,alternative_titles,start_date,end_date,synopsis,media_type,status,genres,num_episodes,average_episode_duration,start_season,source"
	var item malAnime
	if err := p.getJSON(ctx, "/anime/"+url.PathEscape(id)+"?fields="+url.QueryEscape(fields), operation, c, &item); err != nil {
		return malAnime{}, err
	}
	if item.ID <= 0 {
		return malAnime{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: operation}
	}
	return item, nil
}
func (p *MyAnimeList) getJSON(ctx context.Context, path, operation string, c Credentials, target any) error {
	headers := make(http.Header)
	headers.Set("X-MAL-CLIENT-ID", strings.TrimSpace(c.ClientID))
	err := p.client.DoJSON(ctx, http.MethodGet, p.baseURL+path, "MyAnimeList "+operation, headers, target)
	if pe, ok := err.(*ProviderError); ok {
		pe.Provider = p.Name()
		pe.Operation = operation
		if pe.Status == http.StatusUnauthorized || pe.Status == http.StatusForbidden {
			pe.Code = ErrorInvalidCredentials
		}
	}
	return err
}

type malListResponse struct {
	Data []struct {
		Node malAnime `json:"node"`
	} `json:"data"`
}
type malAnime struct {
	ID                int        `json:"id"`
	Title             string     `json:"title"`
	MainPicture       malPicture `json:"main_picture"`
	AlternativeTitles struct {
		Synonyms []string `json:"synonyms"`
		English  string   `json:"en"`
		Japanese string   `json:"ja"`
	} `json:"alternative_titles"`
	StartDate string `json:"start_date"`
	EndDate   string `json:"end_date"`
	Synopsis  string `json:"synopsis"`
	MediaType string `json:"media_type"`
	Status    string `json:"status"`
	Genres    []struct {
		Name string `json:"name"`
	} `json:"genres"`
	NumEpisodes            int `json:"num_episodes"`
	AverageEpisodeDuration int `json:"average_episode_duration"`
	StartSeason            struct {
		Year   int    `json:"year"`
		Season string `json:"season"`
	} `json:"start_season"`
	Source string `json:"source"`
}
type malPicture struct {
	Medium string `json:"medium"`
	Large  string `json:"large"`
}

func (p malPicture) best() string {
	if strings.TrimSpace(p.Large) != "" {
		return strings.TrimSpace(p.Large)
	}
	return strings.TrimSpace(p.Medium)
}
func malSearchHit(item malAnime) (SearchHit, bool) {
	if item.ID <= 0 || strings.TrimSpace(item.Title) == "" {
		return SearchHit{}, false
	}
	title := strings.TrimSpace(item.AlternativeTitles.English)
	if title == "" {
		title = strings.TrimSpace(item.Title)
	}
	if title == "" {
		title = strings.TrimSpace(item.AlternativeTitles.Japanese)
	}
	genres := make([]string, 0, len(item.Genres))
	for _, genre := range item.Genres {
		if name := strings.TrimSpace(genre.Name); name != "" {
			genres = append(genres, name)
		}
	}
	return SearchHit{ID: strconv.Itoa(item.ID), Title: title, Year: malAnimeYear(item), Provider: "MyAnimeList", Poster: item.MainPicture.best(), Summary: strings.TrimSpace(item.Synopsis), ContentType: "Anime", MediaType: malLabel(item.MediaType), Language: malLabel(item.Source), Genres: genres, Status: malLabel(item.Status), Premiered: item.StartDate, Ended: item.EndDate, SeasonCount: 1, EpisodeCount: item.NumEpisodes, Runtime: malDurationMinutes(item.AverageEpisodeDuration)}, true
}
func malAnimeYear(item malAnime) string {
	if item.StartSeason.Year > 0 {
		return strconv.Itoa(item.StartSeason.Year)
	}
	return malYear(item.StartDate)
}
func malYear(value string) string {
	value = strings.TrimSpace(value)
	if len(value) >= 4 {
		if _, err := strconv.Atoi(value[:4]); err == nil {
			return value[:4]
		}
	}
	return ""
}

var malSeasonPatterns = []*regexp.Regexp{regexp.MustCompile(`(?i)\bseason\s+(\d+)\b`), regexp.MustCompile(`(?i)\b(\d+)(?:st|nd|rd|th)\s+season\b`), regexp.MustCompile(`(?i)\b(?:part|cour)\s+(\d+)\b`)}

func malSeasonNumber(item malAnime) int {
	for _, value := range append([]string{item.AlternativeTitles.English, item.Title, item.AlternativeTitles.Japanese}, item.AlternativeTitles.Synonyms...) {
		for _, pattern := range malSeasonPatterns {
			if match := pattern.FindStringSubmatch(value); len(match) == 2 {
				if n, err := strconv.Atoi(match[1]); err == nil && n > 0 {
					return n
				}
			}
		}
	}
	return 1
}
func malLabel(value string) string {
	value = strings.TrimSpace(strings.ReplaceAll(value, "_", " "))
	if value == "" {
		return ""
	}
	words := strings.Fields(value)
	for i, word := range words {
		upper := strings.ToUpper(word)
		if upper == "TV" || upper == "OVA" || upper == "ONA" {
			words[i] = upper
		} else {
			words[i] = strings.ToUpper(word[:1]) + strings.ToLower(word[1:])
		}
	}
	return strings.Join(words, " ")
}

const malShowDetailsFields = "id,title,main_picture,alternative_titles,start_date,end_date,synopsis,mean,rank,popularity,num_list_users,num_scoring_users,nsfw,media_type,status,genres,num_episodes,start_season,broadcast,source,average_episode_duration,rating,background,related_anime,recommendations,studios,statistics"

type malFlexInt int

func (v *malFlexInt) UnmarshalJSON(data []byte) error {
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" || trimmed == "null" || trimmed == `""` {
		*v = 0
		return nil
	}
	if len(trimmed) >= 2 && trimmed[0] == '"' && trimmed[len(trimmed)-1] == '"' {
		var s string
		if err := json.Unmarshal(data, &s); err != nil {
			return err
		}
		s = strings.TrimSpace(s)
		if s == "" {
			*v = 0
			return nil
		}
		n, err := strconv.Atoi(s)
		if err != nil {
			return err
		}
		*v = malFlexInt(n)
		return nil
	}
	var n int
	if err := json.Unmarshal(data, &n); err != nil {
		return err
	}
	*v = malFlexInt(n)
	return nil
}

type malShowDetailsPayload struct {
	ID                int        `json:"id"`
	Title             string     `json:"title"`
	MainPicture       malPicture `json:"main_picture"`
	AlternativeTitles struct {
		Synonyms []string `json:"synonyms"`
		English  string   `json:"en"`
		Japanese string   `json:"ja"`
	} `json:"alternative_titles"`
	StartDate  string  `json:"start_date"`
	EndDate    string  `json:"end_date"`
	Synopsis   string  `json:"synopsis"`
	Background string  `json:"background"`
	Mean       float64 `json:"mean"`
	Rank       int     `json:"rank"`
	Popularity int     `json:"popularity"`
	NumList    int     `json:"num_list_users"`
	NumScoring int     `json:"num_scoring_users"`
	NSFW       string  `json:"nsfw"`
	MediaType  string  `json:"media_type"`
	Status     string  `json:"status"`
	Genres     []struct {
		Name string `json:"name"`
	} `json:"genres"`
	Studios []struct {
		Name string `json:"name"`
	} `json:"studios"`
	NumEpisodes            int `json:"num_episodes"`
	AverageEpisodeDuration int `json:"average_episode_duration"`
	StartSeason            struct {
		Year   int    `json:"year"`
		Season string `json:"season"`
	} `json:"start_season"`
	Broadcast struct {
		DayOfTheWeek string `json:"day_of_the_week"`
		StartTime    string `json:"start_time"`
	} `json:"broadcast"`
	Source       string `json:"source"`
	Rating       string `json:"rating"`
	RelatedAnime []struct {
		Node struct {
			ID          int        `json:"id"`
			Title       string     `json:"title"`
			MainPicture malPicture `json:"main_picture"`
		} `json:"node"`
		RelationType          string `json:"relation_type"`
		RelationTypeFormatted string `json:"relation_type_formatted"`
	} `json:"related_anime"`
	Recommendations []struct {
		Node struct {
			ID          int        `json:"id"`
			Title       string     `json:"title"`
			MainPicture malPicture `json:"main_picture"`
		} `json:"node"`
		NumRecommendations int `json:"num_recommendations"`
	} `json:"recommendations"`
	Statistics *struct {
		Status struct {
			Watching    malFlexInt `json:"watching"`
			Completed   malFlexInt `json:"completed"`
			OnHold      malFlexInt `json:"on_hold"`
			Dropped     malFlexInt `json:"dropped"`
			PlanToWatch malFlexInt `json:"plan_to_watch"`
		} `json:"status"`
		NumListUsers malFlexInt `json:"num_list_users"`
	} `json:"statistics"`
}

func malDurationMinutes(seconds int) int {
	if seconds <= 0 {
		return 0
	}
	return seconds / 60
}

func formatMALRating(raw string) string {
	clean := strings.ToLower(strings.TrimSpace(raw))
	switch clean {
	case "":
		return ""
	case "g":
		return "G - All Ages"
	case "pg":
		return "PG - Children"
	case "pg_13":
		return "PG-13"
	case "r":
		return "R - 17+"
	case "r+":
		return "R+"
	case "rx":
		return "Rx"
	default:
		return malLabel(raw)
	}
}

func formatMALBroadcast(dayOfWeek, startTime string) string {
	day := ""
	switch strings.ToLower(strings.TrimSpace(dayOfWeek)) {
	case "monday":
		day = "Mondays"
	case "tuesday":
		day = "Tuesdays"
	case "wednesday":
		day = "Wednesdays"
	case "thursday":
		day = "Thursdays"
	case "friday":
		day = "Fridays"
	case "saturday":
		day = "Saturdays"
	case "sunday":
		day = "Sundays"
	}
	timeStr := strings.TrimSpace(startTime)
	switch {
	case day != "" && timeStr != "":
		return fmt.Sprintf("%s at %s (JST)", day, timeStr)
	case timeStr != "":
		return fmt.Sprintf("%s (JST)", timeStr)
	case day != "":
		return day
	default:
		return ""
	}
}

func cleanMALPlainText(value string) string {
	trimmed := strings.TrimSpace(strings.ReplaceAll(value, "\r\n", "\n"))
	if trimmed == "" {
		return ""
	}
	return multiNewlinePattern.ReplaceAllString(trimmed, "\n\n")
}

func malStartSeasonLabel(raw string) string {
	upper := strings.ToUpper(strings.TrimSpace(raw))
	switch upper {
	case "WINTER", "SPRING", "SUMMER", "FALL":
		return upper
	default:
		return ""
	}
}

func malSeriesModel(mediaType string) string {
	if strings.EqualFold(strings.TrimSpace(mediaType), "movie") {
		return "movie"
	}
	return "release"
}

func (p *MyAnimeList) loadShowDetailsWithGate(ctx context.Context, id string, credentials Credentials, gate *showRateGate) (ShowDetails, error) {
	if err := ctx.Err(); err != nil {
		return ShowDetails{}, err
	}
	clientID := strings.TrimSpace(credentials.ClientID)
	if clientID == "" {
		return ShowDetails{}, &ProviderError{Code: ErrorMissingCredentials, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("Client ID is required")}
	}
	number, err := strconv.Atoi(strings.TrimSpace(id))
	if err != nil || number <= 0 {
		return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("invalid MyAnimeList ID")}
	}
	canonicalID := strconv.Itoa(number)

	requestURL := p.baseURL + "/anime/" + url.PathEscape(canonicalID) + "?fields=" + url.QueryEscape(malShowDetailsFields)
	headers := make(http.Header)
	headers.Set("X-MAL-CLIENT-ID", clientID)

	var raw malShowDetailsPayload
	if err := doShowJSONGetWithOptions(ctx, p.client, requestURL, p.Name(), "show details", gate, &raw, showJSONRequestOptions{
		Headers:                    headers,
		Treat401And403AsCredential: true,
	}); err != nil {
		return ShowDetails{}, err
	}
	if raw.ID <= 0 {
		return ShowDetails{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}
	if raw.ID != number {
		return ShowDetails{}, &ProviderError{Code: ErrorBadResponse, Provider: p.Name(), Operation: "show details", Err: fmt.Errorf("MyAnimeList returned mismatched anime ID %d instead of %d", raw.ID, number)}
	}
	baseTitle := strings.TrimSpace(raw.Title)
	enTitle := strings.TrimSpace(raw.AlternativeTitles.English)
	jaTitle := strings.TrimSpace(raw.AlternativeTitles.Japanese)
	displayTitle := enTitle
	if displayTitle == "" {
		displayTitle = baseTitle
	}
	if displayTitle == "" {
		displayTitle = jaTitle
	}
	if displayTitle == "" {
		return ShowDetails{}, &ProviderError{Code: ErrorNoResults, Provider: p.Name(), Operation: "show details"}
	}

	synonyms := make([]string, 0, len(raw.AlternativeTitles.Synonyms))
	seenSyn := map[string]bool{}
	for _, syn := range raw.AlternativeTitles.Synonyms {
		clean := strings.TrimSpace(syn)
		if clean == "" || seenSyn[strings.ToLower(clean)] {
			continue
		}
		seenSyn[strings.ToLower(clean)] = true
		synonyms = append(synonyms, clean)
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

	studios := make([]string, 0, len(raw.Studios))
	seenStudios := map[string]bool{}
	for _, st := range raw.Studios {
		name := strings.TrimSpace(st.Name)
		if name == "" || seenStudios[strings.ToLower(name)] {
			continue
		}
		seenStudios[strings.ToLower(name)] = true
		studios = append(studios, name)
	}

	rankings := []ShowRanking{}
	if raw.Rank > 0 {
		rankings = append(rankings, ShowRanking{Rank: raw.Rank, Type: "RATED", AllTime: true})
	}
	if raw.Popularity > 0 {
		rankings = append(rankings, ShowRanking{Rank: raw.Popularity, Type: "POPULAR", AllTime: true})
	}

	statusDist := []ShowStatusBucket{}
	statsUsers := 0
	if raw.Statistics != nil {
		statsUsers = int(raw.Statistics.NumListUsers)
		for _, pair := range []struct {
			status string
			amount int
		}{
			{"COMPLETED", int(raw.Statistics.Status.Completed)},
			{"WATCHING", int(raw.Statistics.Status.Watching)},
			{"PLAN_TO_WATCH", int(raw.Statistics.Status.PlanToWatch)},
			{"ON_HOLD", int(raw.Statistics.Status.OnHold)},
			{"DROPPED", int(raw.Statistics.Status.Dropped)},
		} {
			if pair.amount > 0 {
				statusDist = append(statusDist, ShowStatusBucket{Status: pair.status, Amount: pair.amount})
			}
		}
	}

	popularityMembers := raw.NumList
	if statsUsers > popularityMembers {
		popularityMembers = statsUsers
	}
	if popularityMembers < 0 {
		popularityMembers = 0
	}
	scoringUsers := raw.NumScoring
	if scoringUsers < 0 {
		scoringUsers = 0
	}
	episodes := raw.NumEpisodes
	if episodes < 0 {
		episodes = 0
	}
	score := 0.0
	scoreScale := 0
	if raw.Mean > 0 {
		score = raw.Mean
		scoreScale = 10
	}

	seasonYear := raw.StartSeason.Year
	if seasonYear <= 0 {
		if y, yErr := strconv.Atoi(malYear(raw.StartDate)); yErr == nil && y > 0 {
			seasonYear = y
		}
	}

	related := []ShowRelated{}
	seenRel := map[string]bool{}
	for _, entry := range raw.RelatedAnime {
		nodeTitle := strings.TrimSpace(entry.Node.Title)
		if entry.Node.ID <= 0 || nodeTitle == "" {
			continue
		}
		relation := strings.ToUpper(strings.TrimSpace(entry.RelationType))
		if relation == "" {
			relation = strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(entry.RelationTypeFormatted), " ", "_"))
		}
		if relation == "" {
			relation = "OTHER"
		}
		relID := strconv.Itoa(entry.Node.ID)
		dedupeKey := relation + "|" + relID
		if seenRel[dedupeKey] {
			continue
		}
		seenRel[dedupeKey] = true
		related = append(related, ShowRelated{
			ID:        relID,
			Title:     nodeTitle,
			Relation:  relation,
			MediaType: "ANIME",
			Poster:    safeShowImageURL(entry.Node.MainPicture.best()),
			URL:       fmt.Sprintf("https://myanimelist.net/anime/%d", entry.Node.ID),
		})
	}

	recs := []ShowRecommendation{}
	seenRec := map[string]bool{}
	for _, entry := range raw.Recommendations {
		nodeTitle := strings.TrimSpace(entry.Node.Title)
		if entry.Node.ID <= 0 || nodeTitle == "" {
			continue
		}
		recID := strconv.Itoa(entry.Node.ID)
		if seenRec[recID] {
			continue
		}
		seenRec[recID] = true
		count := entry.NumRecommendations
		if count < 0 {
			count = 0
		}
		recs = append(recs, ShowRecommendation{
			ID:     recID,
			Title:  nodeTitle,
			Poster: safeShowImageURL(entry.Node.MainPicture.best()),
			Rating: count,
		})
	}

	isAdult := strings.EqualFold(strings.TrimSpace(raw.NSFW), "black") ||
		strings.EqualFold(strings.TrimSpace(raw.Rating), "rx")
	showURL := fmt.Sprintf("https://myanimelist.net/anime/%d", number)

	return ShowDetails{
		Provider:           p.Name(),
		ID:                 canonicalID,
		IDMal:              0,
		Title:              displayTitle,
		EnglishTitle:       enTitle,
		RomajiTitle:        baseTitle,
		NativeTitle:        jaTitle,
		Synonyms:           synonyms,
		Description:        cleanMALPlainText(raw.Synopsis),
		Background:         cleanMALPlainText(raw.Background),
		Poster:             safeShowImageURL(raw.MainPicture.best()),
		Format:             malLabel(raw.MediaType),
		Status:             malLabel(raw.Status),
		Season:             malStartSeasonLabel(raw.StartSeason.Season),
		SeasonYear:         seasonYear,
		StartDate:          strings.TrimSpace(raw.StartDate),
		EndDate:            strings.TrimSpace(raw.EndDate),
		Episodes:           episodes,
		Duration:           malDurationMinutes(raw.AverageEpisodeDuration),
		Source:             malLabel(raw.Source),
		IsAdult:            isAdult,
		Rating:             formatMALRating(raw.Rating),
		Score:              score,
		ScoreScale:         scoreScale,
		Popularity:         popularityMembers,
		ScoringUsers:       scoringUsers,
		Genres:             genres,
		Studios:            studios,
		Producers:          []string{},
		Networks:           []string{},
		Schedule:           formatMALBroadcast(raw.Broadcast.DayOfTheWeek, raw.Broadcast.StartTime),
		Seasons:            []ShowSeasonSummary{},
		Tags:               []ShowTag{},
		Rankings:           rankings,
		Links:              []ShowExternalLink{},
		ScoreDistribution:  []ShowScoreBucket{},
		StatusDistribution: statusDist,
		StreamingEpisodes:  []ShowStreamingEpisode{},
		AiringSchedule:     []ShowNextAiring{},
		FeaturedCharacters: []ShowPerson{},
		Related:            related,
		Recommendations:    recs,
		URL:                showURL,
		Attribution: &ShowAttribution{
			PrimaryProvider: p.Name(),
			PrimaryID:       canonicalID,
			PrimaryURL:      showURL,
			SeriesModel:     malSeriesModel(raw.MediaType),
			Sections: map[string]ShowProviderSection{
				"overview":   {Supported: true, Provider: p.Name()},
				"episodes":   {Supported: false, Note: "MyAnimeList official API v2 does not provide episode titles or directories."},
				"characters": {Supported: false, Note: "Characters and voice cast are not provided by the official MyAnimeList API v2."},
				"staff":      {Supported: false, Note: "Staff credits are not provided by the official MyAnimeList API v2."},
				"related":    {Supported: true, Provider: p.Name()},
				"statistics": {Supported: true, Provider: p.Name()},
			},
		},
	}, nil
}

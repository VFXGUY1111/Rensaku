import type { ProviderCapability } from "../types/providers";

export type Provider = {
  name: string;
  note: string;
  logo: string;
  credential?: "tmdb" | "tvdb" | "omdb" | "mal" | "anidb";
  bestFor: string;
  provides: string[];
  limitation?: string;
  website: string;
  domain: string;
  category: string;
  overview: string;
  rensakuBehavior: string[];
  capabilities: ProviderCapability[];
  privacy: string;
  cachePolicy: string;
  brandColor: string;
  supportsShowDetails?: boolean;
};

export const providers: Provider[] = [
  {
    name: "TVmaze",
    supportsShowDetails: true,
    category: "Television metadata provider",
    domain: "tvmaze.com",
    brandColor: "#18a9d6",
    capabilities: [
      { label: "Search", value: "Supported", supported: true },
      { label: "Posters", value: "Supported", supported: true },
      { label: "Seasons", value: "Supported", supported: true },
      { label: "Episode titles", value: "Supported", supported: true },
      { label: "Credential", value: "Not required", supported: true },
      { label: "Caching", value: "Standard", supported: true },
    ],
    privacy:
      "Rensaku sends the title being searched and provider-specific IDs. Local filenames are not sent during metadata search.",
    cachePolicy:
      "Search and metadata responses may be reused during the current workflow.",
    note: "TV metadata, seasons, and episode titles",
    logo: "/provider-logos/tvmaze.png",
    bestFor: "TV-series identification and episode naming without an account.",
    provides: [
      "Show metadata and posters",
      "Season information",
      "Episode titles",
    ],
    limitation:
      "Anime release grouping may differ from anime-specific databases.",
    website: "https://www.tvmaze.com/",
    overview:
      "TVmaze is a television-focused database with show, season, cast, schedule, and episode information.",
    rensakuBehavior: [
      "Searches TV series",
      "Loads seasons and episode titles",
      "Requires no credential",
    ],
  },
  {
    name: "MyAnimeList",
    supportsShowDetails: true,
    category: "Anime metadata provider",
    domain: "myanimelist.net",
    brandColor: "#2e51a2",
    capabilities: [
      { label: "Search", value: "Supported", supported: true },
      { label: "Posters", value: "Supported", supported: true },
      { label: "Alternative titles", value: "Supported", supported: true },
      {
        label: "Episode titles",
        value: "Verified TVmaze fallback",
        supported: true,
      },
      { label: "Credential", value: "Client ID", supported: true },
      {
        label: "Caching",
        value: "Strict no-store (Show Details)",
        supported: true,
      },
    ],
    privacy:
      "Rensaku sends the search title, provider ID, and configured Client ID. Local filenames are not sent during metadata search.",
    cachePolicy:
      "Full Show Details uses strict no-store behavior without persistent or Go session caching; transient dialog state clears when closed or when the Client ID changes.",
    note: "Official anime metadata with verified TVmaze episode titles",
    logo: "/provider-logos/myanimelist.png",
    credential: "mal",
    bestFor: "Official anime search, rankings, and release metadata.",
    provides: [
      "Anime and alternative titles",
      "Posters, synopsis, and rankings",
      "Related anime and recommendations",
    ],
    limitation:
      "The official API does not provide episode directories or character/staff lists. For renaming, Rensaku uses TVmaze only after strict matching. A Client ID is required.",
    website: "https://myanimelist.net/",
    overview:
      "MyAnimeList is an anime and manga catalog with official API access for searchable release metadata.",
    rensakuBehavior: [
      "Uses the official API for search and Show Details",
      "Keeps Full Show Details strictly native without session caching",
      "Uses verified TVmaze episode-title fallback for renaming",
    ],
  },
  {
    name: "AniList",
    supportsShowDetails: true,
    category: "Anime discovery provider",
    domain: "anilist.co",
    brandColor: "#02a9ff",
    capabilities: [
      { label: "Search", value: "Supported", supported: true },
      { label: "Posters", value: "Supported", supported: true },
      { label: "Alternative titles", value: "Supported", supported: true },
      { label: "Episode titles", value: "Limited", supported: false },
      { label: "Credential", value: "Not required", supported: true },
      { label: "Caching", value: "Standard", supported: true },
    ],
    privacy:
      "Rensaku sends the title being searched and provider-specific IDs. Local filenames are not sent during metadata search.",
    cachePolicy:
      "Metadata is retained only as needed by the active Rensaku workflow.",
    note: "Anime metadata and alternative titles",
    logo: "/provider-logos/anilist.svg",
    bestFor:
      "Modern anime discovery, alternative titles, and release metadata.",
    provides: [
      "Anime search",
      "Posters and descriptions",
      "Release and media information",
    ],
    limitation:
      "Episode-title availability is incomplete and varies by release.",
    website: "https://anilist.co/",
    overview:
      "AniList is an anime and manga discovery platform with a flexible GraphQL metadata API.",
    rensakuBehavior: [
      "Searches anime",
      "Loads normalized release metadata",
      "Uses available episode information when present",
    ],
  },
  {
    name: "Kitsu",
    supportsShowDetails: true,
    category: "Anime metadata provider",
    domain: "kitsu.app",
    brandColor: "#f75239",
    capabilities: [
      { label: "Search", value: "Supported", supported: true },
      { label: "Posters", value: "Supported", supported: true },
      { label: "Related releases", value: "Supported", supported: true },
      { label: "Episode titles", value: "When available", supported: true },
      { label: "Credential", value: "Not required", supported: true },
      { label: "Caching", value: "ETag revalidation", supported: true },
    ],
    privacy:
      "Rensaku sends the title being searched and provider-specific IDs. Local filenames are not sent during metadata search.",
    cachePolicy:
      "Full Show Details revalidates on each dialog session using bounded in-memory ETags (no persistent caching).",
    note: "Anime metadata and related-release matching",
    logo: "/provider-logos/kitsu.svg",
    bestFor: "Anime metadata, score histograms, and related releases.",
    provides: [
      "Anime search, synopsis, and ratings",
      "Paginated episodes, characters, and staff",
      "Related anime, manga, and streaming links",
    ],
    limitation:
      "Some releases have incomplete episode metadata, and public recommendations or watch-status breakdowns are unavailable.",
    website: "https://kitsu.app/",
    overview:
      "Kitsu is an anime and manga platform with structured relationships between related releases.",
    rensakuBehavior: [
      "Searches anime and loads native Show Details",
      "Revalidates Show Details with conditional ETags in memory",
      "Lazily paginates episodes, characters, and staff",
    ],
  },
  {
    name: "TheMovieDB",
    supportsShowDetails: true,
    category: "Movie and television provider",
    domain: "themoviedb.org",
    brandColor: "#01b4e4",
    capabilities: [
      { label: "Movie search", value: "Supported", supported: true },
      { label: "TV search", value: "Supported", supported: true },
      { label: "Posters", value: "Supported", supported: true },
      { label: "Episode titles", value: "Supported", supported: true },
      { label: "Credential", value: "Required", supported: true },
      { label: "Caching", value: "Standard", supported: true },
    ],
    privacy:
      "Rensaku sends the search title, provider-specific IDs, and the configured API credential. Local filenames are not sent.",
    cachePolicy:
      "Metadata is retained only as needed by the active Rensaku workflow.",
    note: "Movie and TV metadata with episode titles",
    logo: "/provider-logos/tmdb_short.svg",
    credential: "tmdb",
    bestFor: "Movies, television series, posters, and structured season data.",
    provides: [
      "Movie and TV search",
      "Posters and release details",
      "Season and episode titles",
    ],
    limitation: "An API key or access token is required.",
    website: "https://www.themoviedb.org/",
    overview:
      "The Movie Database is a community-maintained movie and television metadata catalog.",
    rensakuBehavior: [
      "Searches movies and TV",
      "Loads season structures",
      "Loads episode titles",
    ],
  },
  {
    name: "TheTVDB",
    supportsShowDetails: true,
    category: "Television metadata provider",
    domain: "thetvdb.com",
    brandColor: "#57c784",
    capabilities: [
      { label: "Search", value: "Supported", supported: true },
      { label: "Posters", value: "Supported", supported: true },
      { label: "Seasons", value: "Supported", supported: true },
      { label: "Episode titles", value: "Supported", supported: true },
      { label: "Credential", value: "Required", supported: true },
      { label: "Caching", value: "Standard", supported: true },
    ],
    privacy:
      "Rensaku sends the search title, provider-specific IDs, and the configured API credential. Local filenames are not sent.",
    cachePolicy:
      "Show Details caches responses in memory for up to 15 minutes per session and clears immediately when your API key changes or is removed (no disk persistence).",
    note: "TV metadata, seasons, and episode titles",
    logo: "/provider-logos/tvdb.svg",
    credential: "tvdb",
    bestFor: "Television release structures, seasons, and episode naming.",
    provides: [
      "TV search and full Show Details",
      "Aired-order seasons, specials, and episodes",
      "Cast, crew, artwork, and external IDs",
    ],
    limitation:
      "An API key is required, and anime grouping may differ from anime-specific sources.",
    website: "https://thetvdb.com/",
    overview:
      "TheTVDB is a television metadata database focused on series, seasons, episodes, and artwork.",
    rensakuBehavior: [
      "Searches television releases",
      "Loads season details",
      "Loads episode titles",
    ],
  },
  {
    name: "OMDb",
    supportsShowDetails: true,
    category: "IMDb-oriented metadata provider",
    domain: "omdbapi.com",
    brandColor: "#f5c518",
    capabilities: [
      { label: "Movie search", value: "Supported", supported: true },
      { label: "TV search", value: "Supported", supported: true },
      { label: "Release facts", value: "Supported", supported: true },
      { label: "Episode data", value: "Season episodes", supported: true },
      { label: "Credential", value: "Required", supported: true },
      { label: "Caching", value: "Standard", supported: true },
    ],
    privacy:
      "Rensaku sends the search title, provider-specific IDs, and the configured API key. Local filenames are not sent.",
    cachePolicy:
      "Show Details caches responses in memory for up to 15 minutes per session and clears immediately when your API key changes or is removed (no disk persistence).",
    note: "IMDb-based movie and TV metadata",
    logo: "/provider-logos/omdb.ico",
    credential: "omdb",
    bestFor:
      "Lightweight movie and television lookup using IMDb-oriented records.",
    provides: [
      "Movie and TV Show Details",
      "IMDb ratings, cast, and crew credits",
      "Lazy per-season episode listings",
    ],
    limitation:
      "An API key is required, and season detail is more limited than dedicated TV sources.",
    website: "https://www.omdbapi.com/",
    overview:
      "OMDb provides a compact web API for IMDb-oriented movie and television metadata.",
    rensakuBehavior: [
      "Searches supported titles",
      "Loads basic release facts",
      "Loads supported episode information",
    ],
  },
  {
    name: "AniDB",
    supportsShowDetails: true,
    category: "Detailed anime database",
    domain: "anidb.net",
    brandColor: "#5a9bd5",
    capabilities: [
      { label: "Title search", value: "Cached index", supported: true },
      { label: "Posters", value: "Supported", supported: true },
      { label: "Release details", value: "Supported", supported: true },
      { label: "Episode titles", value: "Authenticated UDP", supported: true },
      {
        label: "Credential",
        value: "Client ID + AniDB account",
        supported: true,
      },
      { label: "Caching", value: "Heavy local cache", supported: true },
    ],
    privacy:
      "Rensaku sends provider-specific IDs and the registered client identifier for live metadata. UDP episode-title loading also authenticates with the configured AniDB account. Local filenames are not sent.",
    cachePolicy:
      "Rensaku caches the title index and HTTP XML anime records locally for 24 hours (reused by Show Details even on refresh), caches UDP episode titles locally, and clears session state when credentials change.",
    note: "Detailed anime metadata and authenticated UDP episode titles",
    logo: "/provider-logos/anidb.png",
    credential: "anidb",
    bestFor:
      "Detailed anime release identification, full Show Details, and extensive alternative-title matching.",
    provides: [
      "Cached anime title search",
      "Full Show Details (characters, voice actors, staff, tags, and relations)",
      "Regular episodes and specials from cached HTTP XML",
      "Authenticated UDP episode titles for renaming",
    ],
    limitation:
      "The first uncached episode-title load is intentionally paced to protect the AniDB account and client; later loads use the local cache.",
    website: "https://anidb.net/",
    overview:
      "AniDB is a detailed anime database with broad title coverage and release-specific information.",
    rensakuBehavior: [
      "Searches a locally cached title index",
      "Caches HTTP metadata, posters, and episode titles",
      "Loads regular episode titles through authenticated paced UDP",
      "Stops live HTTP requests when AniDB reports a temporary block",
    ],
  },
];

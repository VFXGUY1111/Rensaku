export type ShowNavEntry = {
  id: string;
  title: string;
};

export type PeopleLoadStatus = "idle" | "loading" | "ready" | "error";

export type PeopleTabState<TPerson = unknown> = {
  status: PeopleLoadStatus;
  items: TPerson[];
  loadedPage: number;
  pendingPage: number;
  hasNextPage: boolean;
  total: number;
  error: string;
  requestId: number;
};

export type ShowCacheEntry<TDetails = unknown, TPerson = unknown> = {
  id: string;
  detailsStatus: PeopleLoadStatus;
  details: TDetails | null;
  detailsError: string;
  detailsRequestId: number;
  characters: PeopleTabState<TPerson>;
  staff: PeopleTabState<TPerson>;
};

export function safeShowHttpsUrl(raw?: string): string | undefined;
export function formatShowEnumLabel(value?: string): string;
export function formatWatchStatusLabel(status?: string): string;
export function sortStatusDistribution<
  T extends { status: string; amount: number },
>(buckets?: T[]): T[];
export function formatCountryOfOrigin(code?: string): string;
export function formatDisplayDate(iso?: string): string;
export function formatDateRange(startDate?: string, endDate?: string): string;
export function formatUnixDate(unixSeconds?: number): string;
export function formatUnixUTCTimestamp(unixSeconds?: number): string;
export function splitSynopsisParagraphs(description?: string): string[];
export function splitSynopsisContent(description?: string): {
  body: string[];
  notes: string[];
  previewParagraphs: string[];
  shouldCollapse: boolean;
};
export function splitSpoilerTags<
  T extends { name: string; isSpoiler?: boolean },
>(tags?: T[]): { safe: T[]; spoilers: T[] };
export function selectVisibleTags<
  T extends { name: string; isSpoiler?: boolean },
>(
  tags: T[] | undefined,
  showSpoilers: boolean,
  safeLimit?: number,
): {
  visible: T[];
  safeCount: number;
  spoilerCount: number;
  hiddenSafeCount: number;
};
export function formatShowSeasonYear(
  season?: string,
  seasonYear?: number,
  startDate?: string,
): string;
export function formatRankingParts(ranking?: {
  rank: number;
  type?: string;
  format?: string;
  year?: number;
  season?: string;
  allTime?: boolean;
}): { headline: string; scope: string };
export function formatRankingSummary(ranking?: {
  rank: number;
  type?: string;
  format?: string;
  year?: number;
  season?: string;
  allTime?: boolean;
}): string;
export function formatNextAiringSummary(
  nextAiring?: { episode: number; airingAt: number } | null,
  nowMs?: number,
): { episode: number; countdown: string; airingAtIso: string } | null;
export function parseStreamingEpisodeTitle(rawTitle?: string): {
  episodeNumber: number | null;
  episodeLabel: string | null;
  title: string;
  rawTitle: string;
};
export function partitionAndSortRelations<
  T extends {
    id: string;
    title: string;
    relation?: string;
    mediaType?: string;
  },
>(relations?: T[]): { anime: T[]; source: T[] };
export function categorizeExternalLinks<
  T extends { site: string; type?: string; language?: string; url: string },
>(links?: T[]): { official: T[]; streaming: T[]; other: T[] };
export function formatExternalLinkQualifier(
  link: { site: string; language?: string; url: string },
  siblings?: Array<{ site: string; language?: string; url: string }>,
): string;

export function pushShowNav(
  stack: ShowNavEntry[],
  id: string,
  title?: string,
): ShowNavEntry[];
export function popShowNav<T extends ShowNavEntry = ShowNavEntry>(
  stack: T[],
): {
  stack: T[];
  previous: T | null;
};
export function updateShowNavTitle(
  stack: ShowNavEntry[],
  id: string,
  title: string,
): ShowNavEntry[];

export function createEmptyPeopleState<
  TPerson = unknown,
>(): PeopleTabState<TPerson>;
export function createEmptyShowEntry<TDetails = unknown, TPerson = unknown>(
  id: string,
): ShowCacheEntry<TDetails, TPerson>;
export function mergePeoplePage<TPerson extends { id: string; role?: string }>(
  existingItems: TPerson[],
  incomingItems: TPerson[] | undefined,
  page: number,
  kind: "characters" | "staff",
): TPerson[];
export function nextPeoplePageToLoad(
  peopleState: PeopleTabState<unknown>,
): number | null;
export function retryPeoplePageTarget(
  peopleState: PeopleTabState<unknown>,
): number;
export function beginPeopleRequest<TPerson>(
  peopleState: PeopleTabState<TPerson>,
  page: number,
  requestId: number,
): PeopleTabState<TPerson>;
export function completePeopleRequest<
  TPerson extends { id: string; role?: string },
>(
  peopleState: PeopleTabState<TPerson>,
  payload: {
    id?: string;
    kind?: string;
    people?: TPerson[];
    hasNextPage?: boolean;
    total?: number;
  },
  page: number,
  requestId: number,
  kind: "characters" | "staff",
  expectedId?: string,
): PeopleTabState<TPerson>;
export function failPeopleRequest<TPerson>(
  peopleState: PeopleTabState<TPerson>,
  errorMessage: string,
  requestId: number,
): PeopleTabState<TPerson>;
export function cancelPendingPeopleRequest<TPerson>(
  peopleState: PeopleTabState<TPerson>,
): PeopleTabState<TPerson>;
export function resetEntryForRefresh<TDetails, TPerson>(
  entry: ShowCacheEntry<TDetails, TPerson>,
  requestId: number,
): ShowCacheEntry<TDetails, TPerson>;
export function filterVerifiedStreamingEpisodes<T>(
  details?: {
    format?: string;
    episodes?: number;
    streamingEpisodes?: T[];
  } | null,
): T[];
export function formatEpisodeDuration(
  duration?: number,
  format?: string,
  episodes?: number,
): string;
export function safeShowPortraitUrl(raw?: string): string | undefined;
export function resolveEpisodesTabCount(
  details?: {
    status?: string;
    episodes?: number;
    format?: string;
    seasons?: Array<{
      episodeCount?: number;
      episodeCountProvisional?: boolean;
    }>;
    streamingEpisodes?: unknown[];
    airingSchedule?: unknown[];
  } | null,
): number;
export function formatEpisodesCoverage(
  totalEpisodes?: number,
  streamingCount?: number,
  scheduleCount?: number,
): {
  streamingTitle: string;
  scheduleTitle: string;
  summaryNote: string;
};

export type ProviderShowNavEntry = {
  provider: string;
  id: string;
  title: string;
};
export type EpisodesSeasonState<TEpisode = unknown> = {
  status: PeopleLoadStatus;
  items: TEpisode[];
  loadedPage?: number;
  pendingPage?: number;
  hasNextPage?: boolean;
  total?: number;
  error: string;
  requestId: number;
};
export type ProviderShowCacheEntry<
  TDetails = unknown,
  TPerson = unknown,
  TEpisode = unknown,
> = ShowCacheEntry<TDetails, TPerson> & {
  provider: string;
  episodesBySeason: Record<string, EpisodesSeasonState<TEpisode>>;
};
export function showEntryKey(provider?: string, id?: string): string;
export function formatShowScoreBadge(
  score?: number,
  scoreScale?: number,
  provider?: string,
): string;
export function showSectionSupported(
  details:
    | {
        attribution?: { sections?: Record<string, { supported?: boolean }> };
        provider?: string;
      }
    | null
    | undefined,
  sectionKey: string,
): boolean;
export function showPeopleLabels(
  details:
    | { provider?: string; format?: string; genres?: string[] }
    | null
    | undefined,
): {
  charactersTab: string;
  staffTab: string;
  defaultPerformer: string;
  emptyCharacters: string;
  emptyStaff: string;
};
export function pickInitialShowSeason(
  seasons: Array<{ season: number }> | undefined,
  focusedSeason?: number,
): number;
export function createEmptyEpisodesState<
  TEpisode = unknown,
>(): EpisodesSeasonState<TEpisode>;
export function beginEpisodesRequest<TEpisode>(
  state: EpisodesSeasonState<TEpisode> | undefined,
  requestId: number,
  page?: number,
): EpisodesSeasonState<TEpisode>;
export function completeEpisodesRequest<TEpisode>(
  state: EpisodesSeasonState<TEpisode> | undefined,
  payload: {
    provider?: string;
    id?: string;
    season?: number;
    episodes?: TEpisode[];
    page?: number;
    hasNextPage?: boolean;
    total?: number;
  },
  requestId: number,
  expectedId?: string,
  expectedSeason?: number,
  expectedProvider?: string,
  page?: number,
): EpisodesSeasonState<TEpisode>;
export function failEpisodesRequest<TEpisode>(
  state: EpisodesSeasonState<TEpisode> | undefined,
  errorMessage: string,
  requestId: number,
): EpisodesSeasonState<TEpisode>;
export function createEmptyProviderShowEntry<
  TDetails = unknown,
  TPerson = unknown,
  TEpisode = unknown,
>(
  provider: string,
  id: string,
): ProviderShowCacheEntry<TDetails, TPerson, TEpisode>;
export function pushProviderShowNav(
  stack: ProviderShowNavEntry[],
  provider: string,
  id: string,
  title?: string,
): ProviderShowNavEntry[];
export function updateProviderShowNavTitle(
  stack: ProviderShowNavEntry[],
  provider: string,
  id: string,
  title: string,
): ProviderShowNavEntry[];
export const ARTWORK_RETRY_DELAYS_MS: readonly number[];
export function canRetryArtworkUrl(url?: string, attempt?: number): boolean;
export function nextArtworkRetryDelay(
  url?: string,
  attempt?: number,
): number | null;
export const TVMAZE_ARTWORK_STALL_MS: number;
export type ArtworkLifecycleState = {
  src: string;
  fallbackSrc: string;
  candidate: string;
  usingFallbackSrc: boolean;
  generation: number;
  retryAttempt: number;
  retrying: boolean;
  loaded: boolean;
  cachedInstant: boolean;
  failed: boolean;
  fallbackAttempted: boolean;
  fallbackInFlight: boolean;
  directErroredDuringFallback: boolean;
};
export type ArtworkLifecycleEvent =
  | { type: "SOURCE_CHANGED"; src?: string; fallbackSrc?: string }
  | { type: "DIRECT_LOAD"; generation: number; syncCacheHit?: boolean }
  | { type: "DIRECT_ERROR"; generation: number }
  | { type: "RETRY_TIMER_FIRED"; generation: number }
  | { type: "STALL_TIMEOUT"; generation: number }
  | { type: "FALLBACK_SUCCESS"; generation: number; dataUrl?: string }
  | { type: "FALLBACK_FAILED"; generation: number };
export function isTVmazeArtworkFallbackUrl(url?: string): boolean;
export function shouldTriggerArtworkStallFallback(options: {
  url?: string;
  loaded?: boolean;
  failed?: boolean;
  fallbackRequested?: boolean;
}): boolean;
export function canApplyArtworkFallbackResult(options: {
  activeGeneration: number;
  requestGeneration: number;
  loaded: boolean;
}): boolean;
export function createArtworkLifecycleState(
  src?: string,
  fallbackSrc?: string,
): ArtworkLifecycleState;
export function transitionArtworkState(
  state: ArtworkLifecycleState,
  event: ArtworkLifecycleEvent,
): ArtworkLifecycleState;
export function isTVmazeSeasonComplete(
  details:
    | {
        status?: string;
        seasons?: Array<{ season?: number }>;
        nextAiring?: { episode?: number };
      }
    | null
    | undefined,
  seasonSummary:
    | {
        season?: number;
        episodeCount?: number;
        episodeCountProvisional?: boolean;
        endDate?: string;
      }
    | null
    | undefined,
  cachedEpisodes?: Array<{ number?: number; type?: string; airDate?: string }>,
  nowMs?: number,
): boolean;
export function resolveSeasonPillBadge(
  details:
    | {
        status?: string;
        seasons?: Array<{ season?: number }>;
        nextAiring?: { episode?: number };
      }
    | null
    | undefined,
  seasonSummary:
    | {
        season?: number;
        episodeCount?: number;
        episodeCountProvisional?: boolean;
        endDate?: string;
      }
    | null
    | undefined,
  cachedSeasonState:
    | EpisodesSeasonState<{ number?: number; type?: string; airDate?: string }>
    | undefined,
  nowMs?: number,
): { count: number; provisional: boolean; label: string };
export function resolveSeasonSummaryEpisodeText(
  details:
    | {
        status?: string;
        seasons?: Array<{ season?: number }>;
        nextAiring?: { episode?: number };
      }
    | null
    | undefined,
  seasonSummary:
    | {
        season?: number;
        episodeCount?: number;
        episodeCountProvisional?: boolean;
        endDate?: string;
      }
    | null
    | undefined,
  cachedSeasonState:
    | EpisodesSeasonState<{ number?: number; type?: string; airDate?: string }>
    | undefined,
  nowMs?: number,
  requestExpected?: boolean,
): string;
export function formatSeasonOverviewEpisodeLabel(
  seasonSummary:
    | {
        season?: number;
        episodeCount?: number;
        episodeCountProvisional?: boolean;
        endDate?: string;
      }
    | null
    | undefined,
  details?: {
    status?: string;
    seasons?: Array<{ season?: number }>;
    nextAiring?: { episode?: number };
  } | null,
  nowMs?: number,
): string;
export function resolveNativeEpisodesDisplayState(options?: {
  isAniList?: boolean;
  episodesSupported?: boolean;
  episodesState?: EpisodesSeasonState<unknown>;
  episodesRequestExpected?: boolean;
}): {
  isLoading: boolean;
  hasError: boolean;
  hasEpisodes: boolean;
  showEmpty: boolean;
};
export function isShowDetailsSupportedForHit(
  selectedHit: { provider?: string; mediaType?: string } | null | undefined,
  providers?: Array<{
    value?: string;
    name?: string;
    supportsShowDetails?: boolean;
  }>,
): boolean;
export function resolveEpisodesTabBadgeCount(
  details?: {
    status?: string;
    episodes?: number;
    format?: string;
    provider?: string;
    attribution?: { sections?: Record<string, { supported?: boolean }> };
    seasons?: Array<{
      episodeCount?: number;
      episodeCountProvisional?: boolean;
    }>;
    streamingEpisodes?: unknown[];
    airingSchedule?: unknown[];
  } | null,
): number;
export function clearShowEntriesForProvider<T extends Record<string, unknown>>(
  entries: T,
  provider: string,
): T;
export function canAcceptShowDetailsResponse(options?: {
  open?: boolean;
  activeRequestId?: number;
  responseRequestId?: number;
  provider?: string;
  activeCredentialEpoch?: number;
  responseCredentialEpoch?: number;
}): boolean;
export type ShowDetailsErrorKind =
  | "missing-credentials"
  | "invalid-credentials"
  | "rate-limited"
  | "not-found"
  | "load-failed";

export type ShowDetailsErrorClassification = {
  kind: ShowDetailsErrorKind;
  title: string;
  subtitle: string;
  summary: string;
  detail: string;
  canConfigureSettings: boolean;
};

export function beginShowDetailsLoad<
  T extends {
    id: string;
    detailsStatus: "idle" | "loading" | "ready" | "error";
    details: unknown;
    detailsError: string;
    detailsRequestId: number;
    characters: unknown;
    staff: unknown;
  },
>(entry: T | null | undefined, requestId: number, forceRefresh?: boolean): T;

export function pruneUnloadedShowErrors<
  T extends Record<string, { details?: unknown; detailsStatus?: string }>,
>(entries: T): T;

export function providerCredentialKeyForShow(
  providerName?: string | null,
): "mal" | "tmdb" | "tvdb" | "omdb" | "anidb" | null;

export function formatCleanShowDetailsError(
  rawError?: string | null,
  providerName?: string | null,
): string;

export function classifyShowDetailsError(
  rawError?: string | null,
  providerName?: string | null,
): ShowDetailsErrorClassification;

export const SHOW_DETAILS_BUSY_DELAY_MS: number;

export function resolveDelayedShowDetailsBusy(
  active?: boolean,
  delayElapsed?: boolean,
): boolean;

export const SHOW_DETAILS_RETRY_FEEDBACK_MIN_MS: number;

export function resolveShowDetailsRetryBusy(options?: {
  retrying?: boolean;
  feedbackHoldActive?: boolean;
  hasDetails?: boolean;
}): boolean;

export const EPISODES_MAX_PAGE: number;

export function mergeEpisodesPage<
  T extends { id?: string; season?: number; number?: number; title?: string },
>(
  existingItems: T[] | undefined,
  incomingItems: T[] | undefined,
  page?: number,
): T[];

export function nextEpisodesPageToLoad<T>(
  state?: EpisodesSeasonState<T> | null,
): number | null;

export function retryEpisodesPageTarget<T>(
  state?: EpisodesSeasonState<T> | null,
): number;

export function hasReachedEpisodesPageLimit<T>(
  state?: EpisodesSeasonState<T> | null,
  totalCount?: number,
): boolean;

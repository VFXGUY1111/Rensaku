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
export function popShowNav(stack: ShowNavEntry[]): {
  stack: ShowNavEntry[];
  previous: ShowNavEntry | null;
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
    episodes?: number;
    format?: string;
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

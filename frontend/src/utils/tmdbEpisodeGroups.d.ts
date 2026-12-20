import type { EpisodeGroupSummary, Hit, SeasonDetail } from "../types/metadata";
import type { metadata } from "../wailsjs/wailsjs/go/models";
import type { FilenameRow } from "../types/filename";
import type {
  EpisodesSeasonState,
  ProviderShowCacheEntry,
} from "./showDetails";

export const ORIGINAL_SEASONS_VALUE: string;
export type EpisodeGroupState = {
  showKey: string;
  groups: EpisodeGroupSummary[];
  selectedGroupId: string;
  originalSeasons: SeasonDetail[];
  originalSpecialsCount: number;
};
export const EMPTY_EPISODE_GROUP_STATE: EpisodeGroupState;
export type ImportedRowBaseline = {
  episode: number;
  detectedEpisode: number;
  detectedSeason?: number;
  episodeEnd?: number;
  absoluteEpisode?: number;
  absoluteEpisodeEnd?: number;
  absoluteEpisodeSource?: FilenameRow["absoluteEpisodeSource"];
  absoluteCandidate?: number;
  numberingKind?: string;
  numberingConfidence?: string;
  numberingSource?: string;
  episodeTitle: string;
};
export function showKeyForHit(hit?: Hit | null): string;
export function activeEpisodeGroupIdForHit(
  groupState: EpisodeGroupState,
  hit?: Hit | null,
): string;
export function normalizeEpisodeGroupSelection(value?: string): string;
export function episodeGroupSelectValue(groupId?: string): string;
export function episodeGroupCategoryLabel(groupType: number): string;
export type EpisodeGroupOptionParts = {
  displayName: string;
  metaDetail: string;
  label: string;
  title: string;
  itemTitle: string;
};
export function formatEpisodeGroupOptionParts(
  group: EpisodeGroupSummary,
  allGroups?: EpisodeGroupSummary[],
  resolvedGroupDetails?: metadata.ShowEpisodeGroupDetails | null,
): EpisodeGroupOptionParts;
export function formatEpisodeGroupOptionLabel(
  group: EpisodeGroupSummary,
  allGroups?: EpisodeGroupSummary[],
  resolvedGroupDetails?: metadata.ShowEpisodeGroupDetails | null,
): string;
export function buildEpisodeGroupSelectOptions(
  groups: EpisodeGroupSummary[] | undefined,
  originalSeasons?: Array<{
    season?: number;
    episodes?: number;
    episodeCount?: number;
  }>,
  originalSpecialsCount?: number,
  resolvedGroupsById?: Record<string, metadata.ShowEpisodeGroupDetails>,
): Array<{
  value: string;
  id: string;
  group: string;
  displayName: string;
  metaDetail: string;
  label: string;
  detail: string;
  title: string;
  itemTitle: string;
}>;
export function showEpisodesSeasonCacheKey(
  groupId: string | undefined,
  seasonNumber: number,
): string;
export function clearEpisodeGroupsCacheForShow<T>(
  cache: Record<string, T>,
  showKey: string,
): Record<string, T>;
export function clearAllTMDBEpisodeGroupsCache<T>(
  cache: Record<string, T>,
): Record<string, T>;
export function populateGroupEpisodesIntoEntry<
  TDetails,
  TPerson,
  TEpisode extends metadata.ShowEpisode,
>(
  entry: ProviderShowCacheEntry<TDetails, TPerson, TEpisode>,
  groupId: string,
  groupDetails: metadata.ShowEpisodeGroupDetails,
): ProviderShowCacheEntry<TDetails, TPerson, TEpisode>;
export function resolveGroupEpisodesTabState<TEpisode>(
  rawSeasonState: EpisodesSeasonState<TEpisode> | undefined,
  options?: {
    selectedEpisodeGroupId?: string;
    episodeGroupStatus?: string;
    episodeGroupError?: string;
    activeDetailsSeasonsCount?: number;
  },
): EpisodesSeasonState<TEpisode> | undefined;
export function resolveEffectiveShowDetailsForGroup(
  baseDetails: metadata.ShowDetails | null,
  groupDetails: metadata.ShowEpisodeGroupDetails | null | undefined,
): metadata.ShowDetails | null;
export function buildImportedRowBaseline(row: FilenameRow): ImportedRowBaseline;
export function resetRowToImportedBaseline<T extends FilenameRow>(
  row: T,
  baseline: ImportedRowBaseline | undefined,
): T;
export function resolveAbsoluteCandidateWithGroupSafety<T extends FilenameRow>(
  row: T,
  seasonDetails: SeasonDetail[],
  usingEpisodeGroup?: boolean,
): T;
export function detectSeasonHintFromRow(row?: FilenameRow): number;
export function clearAllTMDBShowEntries<T>(
  entries: Record<string, T>,
): Record<string, T>;
export function normalizeBaselinePath(fullPath?: string): string;
export function clampSeasonToProviderDetails(
  requestedSeason: number,
  seasonDetails: SeasonDetail[],
): number;
export function mergeBaselinesForRows(
  existingMap: Map<string, ImportedRowBaseline>,
  rows: FilenameRow[],
): Map<string, ImportedRowBaseline>;
export function migrateBaselinesAfterRename(
  existingMap: Map<string, ImportedRowBaseline>,
  renamedPairs: Array<{ old: string; new: string }>,
): Map<string, ImportedRowBaseline>;
export type EpisodeGroupWarningOverflow = {
  season: number;
  maxEpisode: number;
  available: number;
  text: string;
};
export type EpisodeGroupWarningDetails = {
  title: string;
  description: string;
  shortStatus: string;
  selectedGroupName: string;
  selectedGroupType: number;
  selectedGroupTypeLabel: string;
  importedSeasonCount: number;
  importedSeasons: number[];
  selectedGroupPartCount: number;
  overflows: EpisodeGroupWarningOverflow[];
  conflictSamples: string[];
  comparableCount: number;
  titleMatchCount: number;
  titleConflictCount: number;
  explanation: string;
  preservedMessage: string;
  recommendations: string[];
  diagnosticText: string;
};
export function buildEpisodeGroupWarningDetails(options?: {
  selectedGroup?: EpisodeGroupSummary | null;
  groupSeasons?: SeasonDetail[];
  importedSeasons?: number[];
  rangeOverflowSeasons?: Array<{
    season: number;
    maxEpisode: number;
    available: number;
  }>;
  conflictSamples?: string[];
  comparableCount?: number;
  titleMatchCount?: number;
  titleConflictCount?: number;
  seasonAlignedPartition?: boolean;
  context?: "load" | "switch";
}): EpisodeGroupWarningDetails;
export type EpisodeGroupTitleSafetyResult = {
  safe: boolean;
  reason: string;
  warningDetails?: EpisodeGroupWarningDetails | null;
  mode:
    | "canonical"
    | "group-verified"
    | "group-compatible"
    | "blocked-range"
    | "blocked-story-arc"
    | "blocked-identity";
  strategy?:
    | "canonical"
    | "direct-canonical"
    | "group-relative"
    | "canonical-sequence"
    | "blocked";
  titleByPath?: Map<string, string> | null;
  partByPath?: Map<string, number> | null;
  matchedCount?: number;
  totalGroupEpisodes?: number;
  comparableCount: number;
  titleMatchCount: number;
  titleConflictCount: number;
  explicitArcScheme: boolean;
  rangeOverflowSeasons: Array<{
    season: number;
    maxEpisode: number;
    available: number;
  }>;
};
export function normalizeComparableTitle(value?: string): string;
export function titlesMatchForVerification(
  importedTitle?: string,
  providerTitle?: string,
): boolean;
export function evaluateEpisodeGroupTitleLoadSafety(options?: {
  rows?: FilenameRow[];
  selectedGroup?: EpisodeGroupSummary | null;
  groupDetails?: metadata.ShowEpisodeGroupDetails | null;
  groupSeasons?: SeasonDetail[];
  originalSeasons?: SeasonDetail[];
  fetchedResults?: Array<{
    season: number;
    episodes: Array<{
      number: number;
      title: string;
      absoluteEpisode?: number;
    }>;
  }>;
  baselineTitlesByPath?: Map<string, string> | null;
  fallbackSeason?: number;
}): EpisodeGroupTitleSafetyResult;
export type TMDBEpisodeGroupTitleLoadResult =
  | { handled: false; cancelled: false; safe: true }
  | { handled: true; cancelled: true; safe: false }
  | {
      handled: true;
      cancelled: false;
      safe: false;
      mapping: EpisodeGroupTitleSafetyResult;
      warningDetails: EpisodeGroupWarningDetails | null;
      status: string;
      diagnosticReason: string;
    }
  | {
      handled: true;
      cancelled: false;
      safe: true;
      mapping: EpisodeGroupTitleSafetyResult;
      previewByPath: Map<string, FilenameRow>;
      matched: number;
      loaded: number;
      isCanonicalRemap: boolean;
      status: string;
    };
export function executeTMDBEpisodeGroupTitleLoad(options: {
  rows: FilenameRow[];
  providerName: string;
  selectedGroup?: EpisodeGroupSummary | null;
  groupSeasons?: SeasonDetail[];
  originalSeasons?: SeasonDetail[];
  baselineTitlesByPath?: Map<string, string> | null;
  fallbackSeason?: number;
  fetchGroup: () => Promise<metadata.ShowEpisodeGroupDetails>;
  applyAbsolutes?: (nextRows: FilenameRow[]) => FilenameRow[];
  buildPreview: (nextRows: FilenameRow[]) => Promise<FilenameRow[] | unknown>;
  isCurrent?: () => boolean;
}): Promise<TMDBEpisodeGroupTitleLoadResult>;

export type SeasonPartLabelMode = "season" | "part";
export type SeasonPartMappingSummary = {
  verified: boolean;
  hidePhantomSeasons: boolean;
  strategy:
    | "none"
    | "canonical"
    | "direct-canonical"
    | "group-relative"
    | "canonical-sequence";
  partLabelMode: SeasonPartLabelMode;
  labels: Record<number, string> | null;
  hasFiles: Record<number, boolean> | null;
};
export function classifyEpisodeGroupPartLabelMode(options?: {
  selectedGroup?: EpisodeGroupSummary | null;
  groupDetails?: metadata.ShowEpisodeGroupDetails | null;
  originalSeasons?: SeasonDetail[];
  mappingStrategy?: string;
  buckets?: Map<
    number,
    { total: number; selected: number; sources: Set<number> }
  > | null;
  explicitArcScheme?: boolean;
}): SeasonPartLabelMode;
export function formatSeasonSecondaryLine(options?: {
  displayName?: string;
  unitLabel?: string;
  number?: number;
  year?: string;
  episodesText?: string;
}): string;
export function buildSeasonPartMappingSummary(options?: {
  rows?: FilenameRow[];
  selectedGroup?: EpisodeGroupSummary | null;
  groupDetails?: metadata.ShowEpisodeGroupDetails | null;
  groupSeasons?: SeasonDetail[];
  originalSeasons?: SeasonDetail[];
  baselineTitlesByPath?: Map<string, string> | null;
  fallbackSeason?: number;
}): SeasonPartMappingSummary;
export type ActiveGroupDetailsStatus = "idle" | "loading" | "ready" | "error";
export type ActiveGroupDetailsState = {
  requestKey: string;
  provider: string;
  showId: string;
  showKey: string;
  groupId: string;
  credentialEpoch: number;
  refreshNonce: number;
  status: ActiveGroupDetailsStatus;
  details: metadata.ShowEpisodeGroupDetails | null;
  error: string;
};
export const EMPTY_ACTIVE_GROUP_DETAILS_STATE: ActiveGroupDetailsState;
export function buildActiveGroupDetailsRequestKey(options?: {
  provider?: string;
  showId?: string;
  groupId?: string;
  credentialEpoch?: number;
  refreshNonce?: number;
}): string;
export function createActiveGroupDetailsCoordinator(
  onStateChange?: (nextState: ActiveGroupDetailsState) => void,
): {
  getState: () => ActiveGroupDetailsState;
  reset: () => ActiveGroupDetailsState;
  seedReady: (options?: {
    provider?: string;
    showId?: string;
    showKey?: string;
    groupId?: string;
    credentialEpoch?: number;
    refreshNonce?: number;
    details?: metadata.ShowEpisodeGroupDetails | null;
  }) => ActiveGroupDetailsState;
  seedError: (options?: {
    provider?: string;
    showId?: string;
    showKey?: string;
    groupId?: string;
    credentialEpoch?: number;
    refreshNonce?: number;
    error?: string;
  }) => ActiveGroupDetailsState;
  ensure: (options: {
    provider: string;
    showId: string;
    showKey: string;
    groupId: string;
    credentialEpoch?: number;
    refreshNonce?: number;
    fetcher: () => Promise<metadata.ShowEpisodeGroupDetails | null>;
  }) => Promise<ActiveGroupDetailsState>;
};
export function resolveFocusedSeasonHasFiles(
  focusedSeason: number,
  mappingSummary?: SeasonPartMappingSummary | null,
  detectedCounts?: Record<number, number> | null,
): boolean;
export type TMDBTitleLoadBranchResult = {
  action: "cancelled" | "blocked" | "applied" | "standard";
  completionStatus: string | null;
  completionWarningDetails: EpisodeGroupWarningDetails | null;
};
export function runTMDBTitleLoadBranch(options: {
  rows: FilenameRow[];
  episodeProvider: string;
  episodeShowId: string;
  activeGroupSummary?: EpisodeGroupSummary | null;
  activeGroupSeasons?: SeasonDetail[];
  activeOriginalSeasons?: SeasonDetail[];
  canonicalOriginalSeasons?: SeasonDetail[];
  allImportedSeasons?: number[] | null;
  baselineTitlesByPath?: Map<string, string> | null;
  fallbackSeason?: number;
  loadCanonicalSeason1Episodes: () => Promise<metadata.EpisodeInfo[]>;
  loadShowEpisodeGroup: () => Promise<metadata.ShowEpisodeGroupDetails>;
  applyAbsolutes?: (nextRows: FilenameRow[]) => FilenameRow[];
  buildPreview: (nextRows: FilenameRow[]) => Promise<FilenameRow[] | unknown>;
  isCurrentOriginal?: () => boolean;
  isCurrentGroup?: () => boolean;
  loadStandardSeasons?: () => Promise<void>;
  onApplyRows?: (previewByPath: Map<string, FilenameRow>) => void;
  onDiagnostic?: (reason: string) => void;
  onSuccessSound?: () => void;
  onErrorSound?: () => void;
}): Promise<TMDBTitleLoadBranchResult>;
export function shouldDeferTMDBSeasonMismatchForEpisodeGroups(options?: {
  provider?: string;
  originalSeasons?: SeasonDetail[];
  groups?: EpisodeGroupSummary[];
  seasonNumbers?: number[];
  hasExplicitEvidence?: boolean;
  nextSeason?: number;
}): boolean;
export function isVerifiedMappedSeasonTarget(
  targetSeason: number,
  mappingSummary?: SeasonPartMappingSummary | null,
): boolean;
export function resolvePreferredMappedSeason(
  requestedSeason: number,
  mappingSummary?: SeasonPartMappingSummary | null,
  seasonDetails?: SeasonDetail[],
): number;

export type CanonicalDisplayEpisodeRef = {
  season: number;
  number: number;
};
export function buildCanonicalEpisodeDisplayMap(
  groupDetails?: metadata.ShowEpisodeGroupDetails | null,
  originalSeasons?: Array<{
    season?: number;
    episodes?: number;
    episodeCount?: number;
  }>,
): Map<string, CanonicalDisplayEpisodeRef>;
export function resolveEpisodeGroupCardBadges(options?: {
  episode?: {
    id?: string;
    season?: number;
    number?: number;
    originalSeason?: number | null;
    originalEpisode?: number | null;
  };
  selectedSeason?: number;
  hasActiveEpisodeGroup?: boolean;
  originalSeasons?: Array<{
    season?: number;
    episodes?: number;
    episodeCount?: number;
  }>;
  canonicalDisplayMap?: Map<string, CanonicalDisplayEpisodeRef> | null;
}): { badge: string; canonicalLabel: string };

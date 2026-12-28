import type { SeasonDetail } from "../types/metadata";
import type { SeasonPartLabelMode } from "./tmdbEpisodeGroups.js";

export const SEASON_SEARCH_THRESHOLD: number;
export const SEASON_QUICK_JUMP_THRESHOLD: number;

export type MappedImportedCount = {
  rawCount: number;
  mappedCount: number;
  isMultiSeason: boolean;
  useMappedCount: boolean;
  displayCount: number;
};

export type FilterSeasonOptionsInput = {
  query?: string;
  importedOnly?: boolean;
  showTitle?: string;
  unitLabel?: string;
  hasFilesForSeason?: ((season: number) => boolean) | null;
  mappedSeasonLabels?: Record<number, string> | null;
};

export type HorizontalScrollMetrics = {
  isOverflowing: boolean;
  canScrollLeft: boolean;
  canScrollRight: boolean;
  maxScroll: number;
};

export function formatSidebarSeasonUnit(
  partLabelMode?: SeasonPartLabelMode,
): "Part" | "Season";

export function resolveDisplayedSidebarSeason(
  rawSeason: number,
  seasonDetails?: SeasonDetail[],
  mappingSummary?: {
    verified?: boolean;
    hidePhantomSeasons?: boolean;
  } | null,
): number;

export function resolveMappedImportedCount(
  importedSeasonTotals?: Record<number, number>,
  mappedSeasonHasFiles?: Record<number, boolean>,
): MappedImportedCount;

export function resolveTablistKeyNavigation(
  key: string,
  currentIndex: number,
  count: number,
): number | null;

export function shouldEnableSeasonSearch(seasonCount: number): boolean;

export function shouldShowSeasonQuickJump(seasonCount: number): boolean;

export function shouldShowImportedOnlyFilter(
  seasons: SeasonDetail[],
  hasFilesForSeason: (season: number) => boolean,
): boolean;

export function filterSeasonOptions(
  seasons: SeasonDetail[],
  options?: FilterSeasonOptionsInput,
): SeasonDetail[];

export function resolveComboboxActiveSeason(
  filteredSeasons: SeasonDetail[],
  currentHighlightedSeason?: number | null,
  committedSeason?: number | null,
): number | null;

export function resolveListboxKeyNavigation(
  key: string,
  currentIndex: number,
  count: number,
): number | null;

export function resolveHorizontalScrollMetrics(input?: {
  scrollLeft?: number;
  clientWidth?: number;
  scrollWidth?: number;
}): HorizontalScrollMetrics;

export function resolveHorizontalStepScrollLeft(input?: {
  scrollLeft?: number;
  clientWidth?: number;
  scrollWidth?: number;
  direction?: "left" | "right";
}): number;

export function resolveRevealScrollPosition(input?: {
  scrollOffset?: number;
  viewportSize?: number;
  contentSize?: number;
  itemStart?: number;
  itemSize?: number;
  padding?: number;
}): number | null;

export function resolveTablistWheelScrollLeft(input?: {
  scrollLeft?: number;
  clientWidth?: number;
  scrollWidth?: number;
  deltaX?: number;
  deltaY?: number;
}): number | null;

export function formatQuickJumpSeasonLabel(
  item: { season?: number; name?: string } | null | undefined,
  options?: {
    isTVDB?: boolean;
    hasActiveEpisodeGroup?: boolean;
    badgeLabel?: string;
  },
): string;

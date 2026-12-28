import type { SeasonDetail } from "../types/metadata";
import type { SeasonPartLabelMode } from "./tmdbEpisodeGroups.js";

export type MappedImportedCount = {
  rawCount: number;
  mappedCount: number;
  isMultiSeason: boolean;
  useMappedCount: boolean;
  displayCount: number;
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

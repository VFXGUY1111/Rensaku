import type { FilenameRow } from "../types/filename";
export type SeasonEpisode = {
  number: number;
  absoluteEpisode?: number;
  title: string;
};
export type SeasonEpisodeResult = { season: number; episodes: SeasonEpisode[] };
export type ImportedSeasonSummary = {
  season: number;
  firstEpisode: number;
  lastEpisode: number;
  fileCount: number;
};
export type ImportedSeasonPrimaryEvidence = ImportedSeasonSummary & {
  title: string;
};
export type ImportedSeasonInventory = {
  title: string;
  seasons: ImportedSeasonSummary[];
  seasonNumbers: number[];
  hasExplicitEvidence: boolean;
  isMultiSeason: boolean;
  evidenceSource: "filename" | "folder" | "both" | "none";
  evidenceLabel: string;
  primaryEvidence: ImportedSeasonPrimaryEvidence | null;
};
export function extractImportedEpisodeTitle(
  original: string,
  episode?: number,
): string;
export function effectiveRowSeason(row?: {
  detectedSeason?: number;
  detectedFolderSeason?: number;
}): number;
export function formatImportedSeasonsPhrase(seasons: number[]): string;
export function buildImportedSeasonInventory(
  rows: FilenameRow[],
  fallbackTitle?: string,
): ImportedSeasonInventory;
export function selectPreferredMetadataSeason(
  seasonDetails: Array<{ season: number }>,
  inventory: ImportedSeasonInventory,
): number | null;
export function evaluateMetadataSeasonMismatch(
  inventory: ImportedSeasonInventory,
  selectedSeason: number,
): boolean;
export function importedSeasonNumbers(
  rows: FilenameRow[],
  fallbackSeason?: number,
): number[];
export function defaultImportedSeason(
  rows: Array<{
    detectedSeason?: number;
    detectedFolderSeason?: number;
    included?: boolean;
  }>,
): number | null;
export function seasonFocusKind(
  rows: Array<{ detectedSeason?: number; detectedFolderSeason?: number }>,
  requestedSeason: number,
): "imported" | "provider-only" | "ambiguous";
export function detectedSeasonCounts(
  rows: FilenameRow[],
  selectedOnly?: boolean,
): Record<number, number>;
export function episodeMapsBySeason(results: SeasonEpisodeResult[]): {
  titles: Map<number, Map<number, string>>;
  absolutes: Map<number, Map<number, number>>;
};
export function applyEpisodeTitlesBySeason(
  rows: FilenameRow[],
  maps: ReturnType<typeof episodeMapsBySeason>,
  fallbackSeason?: number,
): FilenameRow[];
export type SeriesAbsoluteEpisodeContext = {
  year?: string | number;
  premiered?: string;
  seasonCount?: number;
  episodeCount?: number;
};
export function deriveSeriesAbsoluteEpisode(
  season: number,
  episode: number,
  seasonDetails: Array<{ season: number; episodes: number }>,
  seriesContext?: SeriesAbsoluteEpisodeContext | null,
): number | null;
export function mismatchDialogEpisodeRangeConflict(options: {
  focusOnly?: boolean;
  displaySeasons?: Array<{ season: number; lastEpisode: number }>;
  imported?: { season: number; lastEpisode: number } | null;
  selectedSeason?: number;
  selectedEpisodeCount?: number;
}): { lastEpisode: number; season: number } | null;
export type FilenameTableSeasonSectionItem = {
  row: FilenameRow;
  index: number;
};
export type FilenameTableSeasonSection = {
  key: string;
  season: number;
  label: string;
  totalCount: number;
  selectedCount: number;
  countLabel: string;
  items: FilenameTableSeasonSectionItem[];
};
export type FilenameTableSeasonSections = {
  showDividers: boolean;
  sections: FilenameTableSeasonSection[];
};
export function buildFilenameTableSeasonSections(
  rows: FilenameRow[],
): FilenameTableSeasonSections;

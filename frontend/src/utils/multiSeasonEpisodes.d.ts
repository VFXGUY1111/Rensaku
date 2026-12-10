import type { FilenameRow } from "../types/filename";
export type SeasonEpisode = {
  number: number;
  absoluteEpisode?: number;
  title: string;
};
export type SeasonEpisodeResult = { season: number; episodes: SeasonEpisode[] };
export function importedSeasonNumbers(
  rows: FilenameRow[],
  fallbackSeason?: number,
): number[];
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

import type { Hit, SeasonDetail } from "../types/metadata";

export function buildSeasonMetadata(
  show: Hit | null,
  seasonDetail: SeasonDetail | undefined,
): Hit | null;

export function chooseVerifiedSeason(
  seasonDetails: Array<{ season: number }>,
  explicitEvidence: { season: number } | null,
  verification: {
    strongEvidence?: boolean;
    recommendedSeason?: number | null;
  } | null,
): number | null;

export function buildVerifiedSeasonMetadata(
  show: Hit | null,
  seasonDetail: SeasonDetail | undefined,
): Hit | null;

export function seasonEpisodeRangeIssue(
  rows: Array<{ episode: number; episodeEnd?: number }>,
  episodeCount: number,
  season: number,
): string | null;

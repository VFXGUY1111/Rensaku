export type ComparableEpisodeTitle = { number: number; title: string };
export type SeasonTitleScore = {
  season: number;
  comparableTitles: number;
  matchedTitles: number;
  confidence: number;
};
export type SeasonVerificationResult = {
  recommendedSeason: number | null;
  comparableTitles: number;
  matchedTitles: number;
  confidence: number;
  lead: number;
  strongEvidence: boolean;
  scores: SeasonTitleScore[];
};
export const SEASON_VERIFICATION_THRESHOLDS: Readonly<{
  minimumComparableTitles: number;
  minimumConfidence: number;
  minimumLead: number;
}>;
export function normalizeEpisodeTitle(value: string): string;
export function isPlaceholderEpisodeTitle(value: string): boolean;
export function verifySeasonTitles(
  imported: ComparableEpisodeTitle[],
  seasons: Array<{ season: number; episodes: ComparableEpisodeTitle[] }>,
): SeasonVerificationResult;

export function deriveAbsoluteEpisode(
  season: number,
  episode: number,
  seasonDetails: Array<{ season: number; episodes: number }>,
): number | null;

export function detectSeasonFromFilename(value: string): number | null;

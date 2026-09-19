/**
 * Builds season-specific display metadata without mutating the stable show hit.
 */
export function buildSeasonMetadata(show, seasonDetail) {
  if (!show) return null;

  return {
    ...show,
    poster: seasonDetail?.poster || show.poster,
    year: seasonDetail?.year || show.year,
    episodeCount: seasonDetail?.episodes || show.episodeCount,
  };
}

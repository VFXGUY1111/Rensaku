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

export function seasonSelectionState(show, seasonDetails, selectedSeason) {
  const detail = seasonDetails.find((item) => item.season === selectedSeason);
  return {
    selectedShow: buildSeasonMetadata(show, detail),
    seasons: seasonDetails,
    selectedSeason,
  };
}

export function chooseVerifiedSeason(
  seasonDetails,
  explicitEvidence,
  verification,
) {
  if (explicitEvidence) return null;
  const recommended = verification?.strongEvidence
    ? Number(verification.recommendedSeason || 0)
    : 0;
  if (recommended <= 0) return null;
  return seasonDetails.some((item) => Number(item.season) === recommended)
    ? recommended
    : null;
}

export function buildVerifiedSeasonMetadata(show, seasonDetail) {
  if (!show) return null;
  return {
    ...show,
    title: show.title,
    poster: seasonDetail?.poster || show.poster,
    year: seasonDetail?.year || show.year,
    episodeCount: seasonDetail?.episodes || show.episodeCount,
  };
}

export function multiSeasonEpisodeRangeIssue(
  rows,
  seasonDetails,
  fallbackSeason,
) {
  const details = new Map(
    (Array.isArray(seasonDetails) ? seasonDetails : []).map((item) => [
      Number(item.season),
      Number(item.episodes) || 0,
    ]),
  );
  const groups = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const rowSeason =
      Number(row.detectedSeason) ||
      Number(row.detectedFolderSeason) ||
      Number(fallbackSeason) ||
      1;
    const group = groups.get(rowSeason) ?? [];
    group.push(row);
    groups.set(rowSeason, group);
  }
  for (const [rowSeason, group] of groups) {
    const issue = seasonEpisodeRangeIssue(
      group,
      details.get(rowSeason) ?? 0,
      rowSeason,
    );
    if (issue) return issue;
  }
  return null;
}

export function seasonEpisodeRangeIssue(rows, episodeCount, season) {
  if (!Array.isArray(rows) || rows.length === 0 || episodeCount <= 0)
    return null;
  const highestEpisode = Math.max(
    ...rows.map((row) =>
      Math.max(Number(row.episode || 0), Number(row.episodeEnd || 0)),
    ),
  );
  if (highestEpisode <= episodeCount) return null;
  return `The selected files exceed Season ${season}'s ${episodeCount} available episodes. Choose a valid first episode or another season.`;
}

export function buildSeasonOverrideDetails(
  rows,
  importedSeason,
  selectedSeason,
  episodeCount,
) {
  if (importedSeason === selectedSeason || episodeCount <= 0) return null;
  const selectedRows = rows.filter((row) => row.included);
  if (!selectedRows.length) return null;
  const firstEpisode = Math.min(
    ...selectedRows.map((row) =>
      Math.min(row.episode, row.episodeEnd ?? row.episode),
    ),
  );
  const lastEpisode = Math.max(
    ...selectedRows.map((row) =>
      Math.max(row.episode, row.episodeEnd ?? row.episode),
    ),
  );
  if (lastEpisode <= episodeCount) return null;
  const rangeSpan = Math.max(0, lastEpisode - firstEpisode);
  return {
    importedSeason,
    selectedSeason,
    firstEpisode,
    lastEpisode,
    episodeCount,
    selectedFileCount: selectedRows.length,
    excessFileCount: Math.max(0, selectedRows.length - episodeCount),
    unavailableFirstEpisode: episodeCount + 1,
    unavailableLastEpisode: lastEpisode,
    maximumFirstEpisode: Math.max(1, episodeCount - rangeSpan),
  };
}

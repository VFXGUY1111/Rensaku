export function importedSeasonNumbers(rows, fallbackSeason = 1) {
  const seasons = new Set(
    (Array.isArray(rows) ? rows : [])
      .filter((row) => row?.included !== false)
      .map((row) => Number(row?.detectedSeason) || Number(fallbackSeason) || 1)
      .filter((value) => value >= 1),
  );
  return [...seasons].sort((a, b) => a - b);
}

export function defaultImportedSeason(rows) {
  const seasons = Object.keys(detectedSeasonCounts(rows, true))
    .map(Number)
    .filter((season) => season >= 1)
    .sort((left, right) => left - right);
  return seasons[0] ?? null;
}

export function seasonFocusKind(rows, requestedSeason) {
  const counts = detectedSeasonCounts(rows);
  if ((counts[Number(requestedSeason)] ?? 0) > 0) return "imported";
  return Object.keys(counts).length > 0 ? "provider-only" : "ambiguous";
}

export function detectedSeasonCounts(rows, selectedOnly = false) {
  const counts = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (selectedOnly && row?.included === false) continue;
    const season = Number(row?.detectedSeason) || 0;
    if (season < 1) continue;
    counts.set(season, (counts.get(season) ?? 0) + 1);
  }
  return Object.fromEntries([...counts.entries()].sort(([a], [b]) => a - b));
}

export function episodeMapsBySeason(results) {
  const titles = new Map();
  const absolutes = new Map();
  for (const result of Array.isArray(results) ? results : []) {
    const titleMap = new Map();
    const absoluteMap = new Map();
    for (const episode of Array.isArray(result?.episodes)
      ? result.episodes
      : []) {
      titleMap.set(Number(episode.number), String(episode.title ?? ""));
      if ((episode.absoluteEpisode ?? 0) > 0)
        absoluteMap.set(
          Number(episode.number),
          Number(episode.absoluteEpisode),
        );
    }
    titles.set(Number(result.season), titleMap);
    absolutes.set(Number(result.season), absoluteMap);
  }
  return { titles, absolutes };
}

export function applyEpisodeTitlesBySeason(rows, maps, fallbackSeason = 1) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const season = Number(row?.detectedSeason) || Number(fallbackSeason) || 1;
    const titleMap = maps.titles.get(season) ?? new Map();
    const absoluteMap = maps.absolutes.get(season) ?? new Map();
    const hasAbsolute = absoluteMap.has(Number(row.episode));
    return {
      ...row,
      absoluteEpisode: absoluteMap.get(Number(row.episode)),
      absoluteEpisodeSource: hasAbsolute ? "provider" : undefined,
      episodeTitle:
        titleMap.get(Number(row.episode)) ??
        row.episodeTitle ??
        `Episode ${row.episode}`,
    };
  });
}

export const SEASON_VERIFICATION_THRESHOLDS = Object.freeze({
  minimumComparableTitles: 4,
  minimumConfidence: 80,
  minimumLead: 20,
});

export function detectSeasonFromFilename(value) {
  const match = String(value ?? "").match(
    /(?:^|[ ._-])S(?:eason)?[ ._-]*0*(\d{1,4})(?=(?:[ ._-]*E(?:pisode)?[ ._-]*0*\d{1,4})|[ ._-]|$)/i,
  );
  const season = Number(match?.[1] ?? 0);
  return Number.isInteger(season) && season > 0 ? season : null;
}

export function normalizeEpisodeTitle(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(?:part|pt)\s+(\d+)\b/g, "part $1")
    .replace(/\s+/g, " ")
    .trim();
}

export function isPlaceholderEpisodeTitle(value) {
  return /^episode\s+\d+$/i.test(String(value ?? "").trim());
}

function titlesMatch(importedTitle, providerTitle) {
  const imported = normalizeEpisodeTitle(importedTitle);
  const provider = normalizeEpisodeTitle(providerTitle);
  if (!imported || !provider) return false;
  if (imported === provider) return true;
  const shorter = imported.length <= provider.length ? imported : provider;
  const longer = imported.length > provider.length ? imported : provider;
  return shorter.length >= 8 && longer.includes(shorter);
}

export function verifySeasonTitles(imported, seasons) {
  const usableImported = imported.filter(
    (episode) =>
      episode.number > 0 &&
      String(episode.title ?? "").trim() !== "" &&
      !isPlaceholderEpisodeTitle(episode.title),
  );
  const scores = seasons
    .filter((item) => item.season > 0)
    .map((item) => {
      const byNumber = new Map(
        item.episodes.map((episode) => [episode.number, episode.title]),
      );
      let comparableTitles = 0;
      let matchedTitles = 0;
      for (const episode of usableImported) {
        const providerTitle = byNumber.get(episode.number);
        if (!String(providerTitle ?? "").trim()) continue;
        comparableTitles += 1;
        if (titlesMatch(episode.title, providerTitle)) matchedTitles += 1;
      }
      return {
        season: item.season,
        comparableTitles,
        matchedTitles,
        confidence:
          comparableTitles > 0 ? (matchedTitles / comparableTitles) * 100 : 0,
      };
    })
    .sort(
      (left, right) =>
        right.confidence - left.confidence ||
        right.matchedTitles - left.matchedTitles ||
        left.season - right.season,
    );
  const best = scores[0];
  const second = scores[1];
  const lead = best ? best.confidence - (second?.confidence ?? 0) : 0;
  const threshold = SEASON_VERIFICATION_THRESHOLDS;
  const strongEvidence = Boolean(
    best &&
    best.comparableTitles >= threshold.minimumComparableTitles &&
    best.confidence >= threshold.minimumConfidence &&
    lead >= threshold.minimumLead,
  );
  return {
    recommendedSeason: strongEvidence && best ? best.season : null,
    comparableTitles: best?.comparableTitles ?? 0,
    matchedTitles: best?.matchedTitles ?? 0,
    confidence: best?.confidence ?? 0,
    lead,
    strongEvidence,
    scores,
  };
}

export function deriveAbsoluteEpisode(season, episode, seasonDetails) {
  const selectedSeason = Number(season);
  const localEpisode = Number(episode);
  if (
    !Number.isInteger(selectedSeason) ||
    selectedSeason < 1 ||
    !Number.isInteger(localEpisode) ||
    localEpisode < 1
  )
    return null;
  if (selectedSeason === 1) return localEpisode;
  const regular = new Map(
    (Array.isArray(seasonDetails) ? seasonDetails : [])
      .filter((item) => Number(item.season) > 0)
      .map((item) => [Number(item.season), Number(item.episodes)]),
  );
  let previousTotal = 0;
  for (let priorSeason = 1; priorSeason < selectedSeason; priorSeason += 1) {
    const count = regular.get(priorSeason);
    if (!Number.isInteger(count) || count <= 0) return null;
    previousTotal += count;
  }
  return previousTotal + localEpisode;
}

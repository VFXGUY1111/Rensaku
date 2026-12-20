import {
  deriveAbsoluteEpisode,
  detectSeasonFromFilename,
} from "./seasonVerification.js";

export function effectiveRowSeason(row) {
  const filenameSeason = Number(row?.detectedSeason) || 0;
  if (filenameSeason >= 1) return filenameSeason;
  const folderSeason = Number(row?.detectedFolderSeason) || 0;
  return folderSeason >= 1 ? folderSeason : 0;
}

const EPISODE_TITLE_MARKERS = [
  /(?:^|[ ._-])(?:S(?:eason)?[ ._-]*0*\d{1,4}[ ._-]*(?:E|EP|Episode)[ ._-]*0*\d{1,4}|0*\d{1,3}x0*\d{1,4})(?:(?:[ ._-]+(?:-[ ._-]*(?:E|EP|Episode)|to[ ._-]*(?:E|EP|Episode)?)[ ._-]*0*\d{1,4})|(?:[ ._-]*(?:E|EP|Episode)[ ._-]*0*\d{1,4}))?[ab]?(?:v\d+)?[ ._-]+(.+)$/i,
  /(?:^|[ ._-])(?:E|EP|Episode)[ ._-]*0*\d{1,4}[ab]?(?:v\d+)?[ ._-]+(.+)$/i,
  /(?:^|[ ._-])(?:SP|Special|OVA)[ ._-]*0*\d{1,4}(?:v\d+)?[ ._-]+(.+)$/i,
];
const EPISODE_TITLE_NOISE_RX =
  /\s*(?:\[(?:2160p|1080p|720p|480p|4k|uhd|hdr(?:10)?|dv|10-?bit|web(?:-?dl|rip)?|blu-?ray|bdrip|bdremux|hdtv|hevc|h\.?26[45]|x26[45]|av1|vp9|aac(?:\d(?:\.\d)?)?|ddp?(?:\d(?:\.\d)?)?|flac|opus|dual(?:-?audio)?|multi(?:-?subs?)?|[0-9A-F]{8})\]|(?:^|[ ._-])(?:2160p|1080p|720p|480p|4k|uhd|hdr(?:10)?|10-?bit|web-?dl|webrip|bdrip|bdremux|hdtv|hevc|h\.?26[45]|x26[45]|av1|vp9|aac(?:\d(?:\.\d)?)?|ddp?(?:\d(?:\.\d)?)?|flac|opus|dual-?audio|multi-?subs?)(?=$|[ ._-]))/gi;

export function extractImportedEpisodeTitle(original, episode = 1) {
  const fallback = `Episode ${Number(episode) || 1}`;
  const stem = (
    String(original ?? "")
      .split(/[\\/]/)
      .pop() || ""
  ).replace(/\.[^.]+$/, "");
  let raw = "";
  for (const pattern of EPISODE_TITLE_MARKERS) {
    const match = stem.match(pattern);
    if (match?.[1]) {
      raw = match[1];
      break;
    }
  }
  if (!raw) return fallback;
  let cleaned = raw;
  for (let i = 0; i < 4; i += 1) {
    const next = cleaned.replace(EPISODE_TITLE_NOISE_RX, " ");
    if (next === cleaned) break;
    cleaned = next;
  }
  cleaned = cleaned
    .replace(/^[ _.-]+|[ _.-]+$/g, "")
    .replace(/[._]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function seriesPrefixFromFilename(name) {
  return String(name ?? "")
    .replace(/\.[^.]+$/, "")
    .replace(
      /(?:^|[ ._\-])S(?:eason)?[ ._\-]*0*\d{1,4}(?:[ ._\-]*E(?:pisode)?[ ._\-]*0*\d{1,4})?.*$/i,
      "",
    )
    .replace(/[._]+/g, " ")
    .trim();
}

export function formatImportedSeasonsPhrase(seasons) {
  const list = (Array.isArray(seasons) ? seasons : [])
    .map(Number)
    .filter((v) => v >= 1);
  if (list.length === 0) return "";
  if (list.length === 1) return `Season ${list[0]}`;
  if (list.length === 2) return `Seasons ${list[0]} and ${list[1]}`;
  return `Seasons ${list.join(", ")}`;
}

export function buildImportedSeasonInventory(rows, fallbackTitle = "") {
  const included = (Array.isArray(rows) ? rows : []).filter(
    (row) => row?.included !== false,
  );
  if (!included.length) {
    return {
      title: String(fallbackTitle ?? "").trim(),
      seasons: [],
      seasonNumbers: [],
      hasExplicitEvidence: false,
      isMultiSeason: false,
      evidenceSource: "none",
      evidenceLabel: "filename season markers",
      primaryEvidence: null,
    };
  }
  const buckets = new Map();
  let explicitRows = 0;
  let hasFilenameEvidence = false;
  let hasFolderEvidence = false;
  for (const row of included) {
    const filenameSeason =
      Number(row?.detectedSeason) ||
      detectSeasonFromFilename(row?.original) ||
      0;
    const folderSeason = Number(row?.detectedFolderSeason) || 0;
    const season =
      filenameSeason >= 1
        ? filenameSeason
        : folderSeason >= 1
          ? folderSeason
          : 0;
    if (season < 1) continue;
    explicitRows += 1;
    if (filenameSeason >= 1) hasFilenameEvidence = true;
    if (folderSeason >= 1) hasFolderEvidence = true;
    const episode = Number(row?.detectedEpisode) || Number(row?.episode) || 0;
    const existing = buckets.get(season);
    if (!existing) {
      buckets.set(season, {
        season,
        firstEpisode: episode > 0 ? episode : 1,
        lastEpisode: episode > 0 ? episode : 1,
        hasEpisode: episode > 0,
        fileCount: 1,
      });
    } else {
      existing.fileCount += 1;
      if (episode > 0) {
        existing.firstEpisode = existing.hasEpisode
          ? Math.min(existing.firstEpisode, episode)
          : episode;
        existing.lastEpisode = existing.hasEpisode
          ? Math.max(existing.lastEpisode, episode)
          : episode;
        existing.hasEpisode = true;
      }
    }
  }
  const hasExplicitEvidence =
    explicitRows > 0 && explicitRows >= Math.ceil(included.length * 0.6);
  const seasons = hasExplicitEvidence
    ? [...buckets.values()]
        .sort((l, r) => l.season - r.season)
        .map(({ season, firstEpisode, lastEpisode, fileCount }) => ({
          season,
          firstEpisode,
          lastEpisode,
          fileCount,
        }))
    : [];
  const seasonNumbers = seasons.map((item) => item.season);
  const evidenceSource = !hasExplicitEvidence
    ? "none"
    : hasFilenameEvidence && hasFolderEvidence
      ? "both"
      : hasFilenameEvidence
        ? "filename"
        : "folder";
  const evidenceLabel =
    evidenceSource === "both"
      ? "filename and folder season markers"
      : evidenceSource === "folder"
        ? "folder season markers"
        : "filename season markers";
  const title =
    seriesPrefixFromFilename(included[0]?.original) ||
    String(fallbackTitle ?? "").trim();
  return {
    title,
    seasons,
    seasonNumbers,
    hasExplicitEvidence,
    isMultiSeason: seasons.length > 1,
    evidenceSource,
    evidenceLabel,
    primaryEvidence: seasons.length ? { title, ...seasons[0] } : null,
  };
}

export function selectPreferredMetadataSeason(seasonDetails, inventory) {
  if (
    !inventory?.hasExplicitEvidence ||
    !Array.isArray(inventory.seasonNumbers)
  )
    return null;
  const available = new Set(
    (Array.isArray(seasonDetails) ? seasonDetails : [])
      .map((i) => Number(i?.season) || 0)
      .filter((s) => s >= 1),
  );
  for (const s of inventory.seasonNumbers) if (available.has(s)) return s;
  return null;
}

export function evaluateMetadataSeasonMismatch(inventory, selectedSeason) {
  if (!inventory?.hasExplicitEvidence) return false;
  const target = Number(selectedSeason) || 0;
  return target >= 1 && !inventory.seasonNumbers.includes(target);
}

export function importedSeasonNumbers(rows, fallbackSeason = 1) {
  const seasons = new Set(
    (Array.isArray(rows) ? rows : [])
      .filter((row) => row?.included !== false)
      .map((row) => effectiveRowSeason(row) || Number(fallbackSeason) || 1)
      .filter((value) => value >= 1),
  );
  return [...seasons].sort((a, b) => a - b);
}

export function defaultImportedSeason(rows) {
  const seasons = Object.keys(detectedSeasonCounts(rows, true))
    .map(Number)
    .filter((s) => s >= 1)
    .sort((a, b) => a - b);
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
    const season = effectiveRowSeason(row);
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
    const season = effectiveRowSeason(row) || Number(fallbackSeason) || 1;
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
function seriesPremiereYear(seriesContext) {
  if (!seriesContext) return 0;
  const fromPremiered = Number(
    String(seriesContext.premiered ?? "").match(/^(\d{4})/)?.[1] ?? 0,
  );
  if (Number.isInteger(fromPremiered) && fromPremiered >= 1900) {
    return fromPremiered;
  }
  const fromYear = Number(
    String(seriesContext.year ?? "").match(/^(\d{4})/)?.[1] ?? 0,
  );
  return Number.isInteger(fromYear) && fromYear >= 1900 ? fromYear : 0;
}

export function deriveSeriesAbsoluteEpisode(
  season,
  episode,
  seasonDetails,
  seriesContext = null,
) {
  const selectedSeason = Number(season);
  const localEpisode = Number(episode);
  if (
    !Number.isInteger(selectedSeason) ||
    selectedSeason < 1 ||
    !Number.isInteger(localEpisode) ||
    localEpisode < 1
  ) {
    return null;
  }
  if (selectedSeason < 1900) {
    const sorted = (Array.isArray(seasonDetails) ? seasonDetails : [])
      .filter((item) => Number(item?.season) > 0)
      .sort((a, b) => Number(a.season) - Number(b.season));
    const selectedItem = sorted.find(
      (item) => Number(item.season) === selectedSeason,
    );
    if (selectedItem?.absoluteVerified === false) return null;
    for (const item of sorted) {
      if (Number(item.season) >= selectedSeason) break;
      if (item?.absoluteVerified === false) return null;
    }
    return deriveAbsoluteEpisode(selectedSeason, localEpisode, seasonDetails);
  }
  const regular = new Map();
  for (const item of Array.isArray(seasonDetails) ? seasonDetails : []) {
    const s = Number(item?.season);
    if (!Number.isInteger(s) || s < 1) continue;
    regular.set(s, Number(item?.episodes));
  }
  const regularSeasons = [...regular.keys()].sort((a, b) => a - b);
  if (
    regularSeasons.length === 0 ||
    regularSeasons[0] < 1900 ||
    !regular.has(selectedSeason)
  ) {
    return null;
  }
  const premiereYear = seriesPremiereYear(seriesContext);
  if (!premiereYear || regularSeasons[0] !== premiereYear) {
    return null;
  }
  const selectedCount = regular.get(selectedSeason);
  if (!Number.isInteger(selectedCount) || selectedCount <= 0) {
    return null;
  }
  const expectedSeasonCount = Number(seriesContext?.seasonCount) || 0;
  if (expectedSeasonCount > 0 && regularSeasons.length < expectedSeasonCount) {
    return null;
  }
  let previousTotal = 0;
  for (const priorSeason of regularSeasons) {
    if (priorSeason >= selectedSeason) break;
    const count = regular.get(priorSeason);
    if (!Number.isInteger(count) || count <= 0) return null;
    previousTotal += count;
  }
  let contiguousThroughSelected = true;
  for (let year = premiereYear; year <= selectedSeason; year += 1) {
    const count = regular.get(year);
    if (!Number.isInteger(count) || count <= 0) {
      contiguousThroughSelected = false;
      break;
    }
  }
  if (!contiguousThroughSelected) {
    const expectedEpisodeCount = Number(seriesContext?.episodeCount) || 0;
    let totalRegularEpisodes = 0;
    let allPositive = true;
    for (const s of regularSeasons) {
      const c = regular.get(s);
      if (!Number.isInteger(c) || c <= 0) {
        allPositive = false;
        break;
      }
      totalRegularEpisodes += c;
    }
    const provenCompleteWithHiatus =
      allPositive &&
      expectedSeasonCount > 0 &&
      regularSeasons.length === expectedSeasonCount &&
      expectedEpisodeCount > 0 &&
      totalRegularEpisodes === expectedEpisodeCount;
    if (!provenCompleteWithHiatus) {
      return null;
    }
  }
  return previousTotal + localEpisode;
}

export function mismatchDialogEpisodeRangeConflict({
  focusOnly = false,
  displaySeasons = [],
  imported = null,
  selectedSeason = 0,
  selectedEpisodeCount = 0,
}) {
  if (focusOnly) return null;
  const limit = Number(selectedEpisodeCount) || 0;
  if (limit <= 0) return null;
  const list =
    Array.isArray(displaySeasons) && displaySeasons.length
      ? displaySeasons
      : imported
        ? [imported]
        : [];
  if (!list.length) return null;
  if (list.length === 1) {
    const last = Number(list[0]?.lastEpisode) || 0;
    return last > limit
      ? { lastEpisode: last, season: Number(list[0]?.season) || 0 }
      : null;
  }
  const target = Number(selectedSeason) || 0;
  const matching = list.find((item) => Number(item?.season) === target);
  if (!matching) return null;
  const last = Number(matching.lastEpisode) || 0;
  return last > limit ? { lastEpisode: last, season: target } : null;
}
export function buildFilenameTableSeasonSections(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) {
    return { showDividers: false, sections: [] };
  }
  const distinctPositiveSeasons = new Set();
  for (const row of list) {
    const season = effectiveRowSeason(row);
    if (season >= 1) distinctPositiveSeasons.add(season);
  }
  if (distinctPositiveSeasons.size < 2) {
    return { showDividers: false, sections: [] };
  }
  const sections = [];
  let current = null;
  for (let index = 0; index < list.length; index += 1) {
    const row = list[index];
    const season = effectiveRowSeason(row);
    if (!current || current.season !== season) {
      current = {
        key: season >= 1 ? `season-${season}-${index}` : `unresolved-${index}`,
        season,
        label:
          season >= 1
            ? `Season ${String(season).padStart(2, "0")}`
            : "Season unresolved",
        totalCount: 0,
        selectedCount: 0,
        countLabel: "",
        items: [],
      };
      sections.push(current);
    }
    current.items.push({ row, index });
    current.totalCount += 1;
    if (row?.included !== false) current.selectedCount += 1;
  }
  for (const section of sections) {
    section.countLabel =
      section.selectedCount === section.totalCount
        ? `${section.totalCount} file${section.totalCount === 1 ? "" : "s"}`
        : `${section.selectedCount} of ${section.totalCount} selected`;
  }
  return { showDividers: true, sections };
}

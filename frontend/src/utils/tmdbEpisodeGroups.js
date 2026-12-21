import { detectSeasonFromFilename } from "./seasonVerification.js";
import {
  effectiveRowSeason,
  extractImportedEpisodeTitle,
} from "./multiSeasonEpisodes.js";

export const ORIGINAL_SEASONS_VALUE = "__original__";

export const EMPTY_EPISODE_GROUP_STATE = Object.freeze({
  showKey: "",
  groups: [],
  selectedGroupId: "",
  originalSeasons: [],
  originalSpecialsCount: 0,
});

export function showKeyForHit(hit) {
  if (!hit?.provider || !hit?.id) return "";
  return `${String(hit.provider).trim()}:${String(hit.id).trim()}`;
}

export function activeEpisodeGroupIdForHit(groupState, hit) {
  if (!hit || hit.provider !== "TheMovieDB" || !groupState?.showKey) return "";
  return groupState.showKey === showKeyForHit(hit)
    ? normalizeEpisodeGroupSelection(groupState.selectedGroupId)
    : "";
}

export function normalizeEpisodeGroupSelection(value) {
  const clean = String(value ?? "").trim();
  return !clean || clean === ORIGINAL_SEASONS_VALUE ? "" : clean;
}

export function episodeGroupSelectValue(groupId) {
  return normalizeEpisodeGroupSelection(groupId) || ORIGINAL_SEASONS_VALUE;
}

export function episodeGroupCategoryLabel(groupType) {
  switch (Number(groupType)) {
    case 6:
      return "Production orders";
    case 7:
      return "TV orders";
    case 1:
      return "Original air date orders";
    case 3:
      return "DVD orders";
    case 4:
      return "Digital orders";
    case 5:
      return "Story arc orders";
    case 2:
      return "Absolute orders";
    default:
      return "Other supported orders";
  }
}

export function formatEpisodeGroupOptionParts(
  group,
  allGroups = [],
  resolvedGroupDetails = null,
) {
  const name = String(group?.name || "").trim() || "Alternative order";
  const typeLabel = String(group?.typeLabel || "").trim();
  const network = String(group?.network || "").trim();
  const description = String(group?.description || "").trim();
  const metaParts = [];
  if (typeLabel) metaParts.push(typeLabel);
  if (network) metaParts.push(network);
  if (
    resolvedGroupDetails &&
    resolvedGroupDetails.groupId === group?.id &&
    Array.isArray(resolvedGroupDetails.seasons)
  ) {
    const regularParts = resolvedGroupDetails.seasons.filter(
      (s) => Number(s?.summary?.season || 0) > 0,
    );
    const regularEps = regularParts.reduce(
      (sum, s) =>
        sum +
        Number(
          s?.summary?.episodeCount ??
            (Array.isArray(s?.episodes) ? s.episodes.length : 0),
        ),
      0,
    );
    const specialsCount = Array.isArray(resolvedGroupDetails.specials)
      ? resolvedGroupDetails.specials.length
      : 0;
    metaParts.push(
      `${regularParts.length} ${regularParts.length === 1 ? "part" : "parts"}`,
    );
    if (regularEps > 0) metaParts.push(`${regularEps} regular`);
    if (specialsCount > 0)
      metaParts.push(
        `${specialsCount} ${specialsCount === 1 ? "special" : "specials"}`,
      );
  } else {
    const groupCount = Number(group?.groupCount || 0);
    const episodeCount = Number(group?.episodeCount || 0);
    if (groupCount > 0)
      metaParts.push(`${groupCount} ${groupCount === 1 ? "part" : "parts"}`);
    if (episodeCount > 0) metaParts.push(`${episodeCount} total eps`);
  }
  const collides = (Array.isArray(allGroups) ? allGroups : []).some(
    (other) =>
      other &&
      other.id !== group?.id &&
      (String(other?.name || "").trim() || "Alternative order") === name &&
      String(other?.typeLabel || "").trim() === typeLabel &&
      String(other?.network || "").trim() === network &&
      Number(other?.groupCount || 0) === Number(group?.groupCount || 0) &&
      Number(other?.episodeCount || 0) === Number(group?.episodeCount || 0),
  );
  if (collides && group?.id) {
    metaParts.push(`#${String(group.id).slice(0, 6)}`);
  }
  const metaDetail = metaParts.join(" · ");
  const label = metaDetail ? `${name} · ${metaDetail}` : name;
  const title = description ? `${label}\n${description}` : label;
  return {
    displayName: name,
    metaDetail,
    label,
    title,
    itemTitle: description,
  };
}

export function formatEpisodeGroupOptionLabel(
  group,
  allGroups = [],
  resolvedGroupDetails = null,
) {
  return formatEpisodeGroupOptionParts(group, allGroups, resolvedGroupDetails)
    .label;
}

export function buildEpisodeGroupSelectOptions(
  groups,
  originalSeasons = [],
  originalSpecialsCount = 0,
  resolvedGroupsById = {},
) {
  const origList = Array.isArray(originalSeasons)
    ? originalSeasons.filter((s) => Number(s?.season || 0) > 0)
    : [];
  const origRegularTotal = origList.reduce(
    (sum, s) => sum + Number(s?.episodes || s?.episodeCount || 0),
    0,
  );
  const specials = Math.max(0, Number(originalSpecialsCount || 0));
  const origMeta = [];
  if (origList.length > 0)
    origMeta.push(
      `${origList.length} ${origList.length === 1 ? "season" : "seasons"}`,
    );
  if (origRegularTotal > 0) origMeta.push(`${origRegularTotal} regular`);
  if (specials > 0)
    origMeta.push(`${specials} ${specials === 1 ? "special" : "specials"}`);
  const origMetaDetail = origMeta.join(" · ");
  const origLabel = origMetaDetail
    ? `Original Seasons · ${origMetaDetail}`
    : "Original Seasons";
  const origDetail = "Default TMDB canonical season structure";
  const list = Array.isArray(groups) ? groups : [];
  return [
    {
      value: ORIGINAL_SEASONS_VALUE,
      id: "",
      group: "Canonical",
      displayName: "Original Seasons",
      metaDetail: origMetaDetail || origDetail,
      label: origLabel,
      detail: origDetail,
      title: `${origLabel}\n${origDetail}`,
      itemTitle: "",
    },
    ...list.map((group) => {
      const parts = formatEpisodeGroupOptionParts(
        group,
        list,
        resolvedGroupsById?.[group.id] ?? null,
      );
      return {
        value: String(group.id),
        id: String(group.id),
        group: episodeGroupCategoryLabel(group.type),
        displayName: parts.displayName,
        metaDetail: parts.metaDetail,
        label: parts.label,
        detail:
          group.description || `${group.typeLabel || "Alternative"} order`,
        title: parts.title,
        itemTitle: parts.itemTitle,
      };
    }),
  ];
}

export function showEpisodesSeasonCacheKey(groupId, seasonNumber) {
  const cleanGroup = normalizeEpisodeGroupSelection(groupId);
  const cleanSeason = Math.max(0, Number(seasonNumber) || 0);
  return cleanGroup
    ? `eg:${cleanGroup}:s${cleanSeason}`
    : `canonical:s${cleanSeason}`;
}

export function clearEpisodeGroupsCacheForShow(cache, showKey) {
  const next = {};
  const prefix = `${String(showKey || "")}:eg:`;
  for (const [k, v] of Object.entries(cache || {}))
    if (!k.startsWith(prefix)) next[k] = v;
  return next;
}

export function clearAllTMDBEpisodeGroupsCache(cache) {
  const next = {};
  for (const [k, v] of Object.entries(cache || {}))
    if (!k.startsWith("themoviedb:")) next[k] = v;
  return next;
}

export function clearAllTMDBShowEntries(entries) {
  const next = {};
  for (const [k, v] of Object.entries(entries || {}))
    if (!k.startsWith("themoviedb:")) next[k] = v;
  return next;
}

export function normalizeBaselinePath(fullPath) {
  return String(fullPath || "")
    .replace(/\\/g, "/")
    .toLowerCase();
}

export function clampSeasonToProviderDetails(requestedSeason, seasonDetails) {
  const list = Array.isArray(seasonDetails)
    ? seasonDetails.filter((s) => Number(s?.season || 0) > 0)
    : [];
  const req = Math.max(1, Number(requestedSeason || 1));
  if (!list.length) return req;
  return list.some((s) => Number(s.season) === req)
    ? req
    : Number(list[0].season);
}

export function mergeBaselinesForRows(existingMap, rows) {
  const next = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.fullPath) continue;
    const key = normalizeBaselinePath(row.fullPath);
    next.set(key, existingMap?.get(key) ?? buildImportedRowBaseline(row));
  }
  return next;
}

export function migrateBaselinesAfterRename(existingMap, renamedPairs) {
  const next = new Map(existingMap instanceof Map ? existingMap : []);
  for (const pair of Array.isArray(renamedPairs) ? renamedPairs : []) {
    if (!pair?.old || !pair?.new) continue;
    const oldKey = normalizeBaselinePath(pair.old);
    const newKey = normalizeBaselinePath(pair.new);
    if (oldKey === newKey) continue;
    const prev = next.get(oldKey);
    if (prev) {
      next.delete(oldKey);
      next.set(newKey, prev);
    }
  }
  return next;
}

export function populateGroupEpisodesIntoEntry(entry, groupId, groupDetails) {
  if (!entry || !groupId || !groupDetails) return entry;
  const cleanGroup = normalizeEpisodeGroupSelection(groupId);
  if (!cleanGroup) return entry;
  const nextEps = { ...(entry.episodesBySeason || {}) };
  const seasons = Array.isArray(groupDetails.seasons)
    ? groupDetails.seasons
    : [];
  for (const sb of seasons) {
    const sNum = Number(sb?.summary?.season || 0);
    if (sNum <= 0) continue;
    const sKey = showEpisodesSeasonCacheKey(cleanGroup, sNum);
    nextEps[sKey] = {
      status: "ready",
      items: Array.isArray(sb.episodes) ? sb.episodes : [],
      error: "",
      requestId: (nextEps[sKey]?.requestId ?? 0) + 1,
    };
  }
  if (seasons.length === 0) {
    const sKey = showEpisodesSeasonCacheKey(cleanGroup, 0);
    nextEps[sKey] = {
      status: "ready",
      items: [],
      error: "",
      requestId: (nextEps[sKey]?.requestId ?? 0) + 1,
    };
  }
  return { ...entry, episodesBySeason: nextEps };
}

export function resolveGroupEpisodesTabState(
  rawSeasonState,
  {
    selectedEpisodeGroupId = "",
    episodeGroupStatus = "idle",
    episodeGroupError = "",
    activeDetailsSeasonsCount = 0,
  } = {},
) {
  if (!normalizeEpisodeGroupSelection(selectedEpisodeGroupId))
    return rawSeasonState;
  if (episodeGroupStatus === "error" && !rawSeasonState)
    return {
      status: "error",
      items: [],
      error: episodeGroupError || "Failed to load episode group.",
      requestId: 0,
    };
  if (episodeGroupStatus === "loading" && !rawSeasonState)
    return { status: "loading", items: [], error: "", requestId: 0 };
  if (
    episodeGroupStatus === "ready" &&
    !rawSeasonState &&
    activeDetailsSeasonsCount === 0
  )
    return { status: "ready", items: [], error: "", requestId: 0 };
  return rawSeasonState;
}

export function resolveEffectiveShowDetailsForGroup(baseDetails, groupDetails) {
  if (!baseDetails || !groupDetails) return baseDetails;
  const summaries = (
    Array.isArray(groupDetails.seasons) ? groupDetails.seasons : []
  )
    .map((e) => e?.summary)
    .filter((s) => Boolean(s && Number(s.season || 0) > 0));
  const st = String(baseDetails.status || "")
    .trim()
    .toLowerCase();
  const isFinal = st === "ended" || st === "canceled";
  const allComplete =
    summaries.length > 0 &&
    summaries.every(
      (s) => Number(s.episodeCount || 0) > 0 && !s.episodeCountProvisional,
    );
  const totalEpisodes =
    isFinal && allComplete
      ? summaries.reduce((sum, s) => sum + Number(s.episodeCount || 0), 0)
      : 0;
  return { ...baseDetails, seasons: summaries, episodes: totalEpisodes };
}

export function buildImportedRowBaseline(row) {
  return {
    episode: Number(row?.episode) || 1,
    detectedEpisode: Number(row?.detectedEpisode) || Number(row?.episode) || 1,
    detectedSeason:
      Number(row?.detectedSeason || 0) > 0
        ? Number(row.detectedSeason)
        : undefined,
    episodeEnd:
      Number(row?.episodeEnd || 0) > 0 ? Number(row.episodeEnd) : undefined,
    absoluteEpisode:
      Number(row?.absoluteEpisode || 0) > 0
        ? Number(row.absoluteEpisode)
        : undefined,
    absoluteEpisodeEnd:
      Number(row?.absoluteEpisodeEnd || 0) > 0
        ? Number(row.absoluteEpisodeEnd)
        : undefined,
    absoluteEpisodeSource: row?.absoluteEpisodeSource,
    absoluteCandidate:
      Number(row?.absoluteCandidate || 0) > 0
        ? Number(row.absoluteCandidate)
        : undefined,
    numberingKind: row?.numberingKind,
    numberingConfidence: row?.numberingConfidence,
    numberingSource: row?.numberingSource,
    episodeTitle:
      String(row?.episodeTitle || "").trim() ||
      `Episode ${Number(row?.episode) || 1}`,
  };
}

export function resetRowToImportedBaseline(row, baseline) {
  if (!baseline) {
    const fallbackEp = Number(row?.detectedEpisode || row?.episode || 1);
    const parsedSeason = detectSeasonFromFilename(row?.original);
    return {
      ...row,
      episode: fallbackEp,
      detectedEpisode: fallbackEp,
      detectedSeason:
        parsedSeason && parsedSeason > 0 ? parsedSeason : undefined,
      absoluteEpisode: undefined,
      absoluteEpisodeEnd: undefined,
      absoluteEpisodeSource: undefined,
      episodeTitle: `Episode ${fallbackEp}`,
      newName: row.original,
    };
  }
  return { ...row, ...baseline, newName: row.original };
}

export function resolveAbsoluteCandidateWithGroupSafety(
  row,
  seasonDetails,
  usingEpisodeGroup = false,
) {
  const candidate = Number(row?.absoluteCandidate || 0);
  const details = Array.isArray(seasonDetails) ? seasonDetails : [];
  if (candidate <= 0 || details.length === 0) return row;
  const sorted = details
    .filter((i) => Number(i?.season || 0) > 0)
    .sort((l, r) => Number(l.season) - Number(r.season));
  let consumed = 0,
    expectedSeason = 1;
  for (const d of sorted) {
    const sNum = Number(d.season),
      count = Number(d.episodes || 0);
    if (count <= 0) return row;
    if (
      usingEpisodeGroup &&
      (d.absoluteVerified === false || sNum !== expectedSeason)
    )
      return row;
    if (candidate <= consumed + count) {
      return {
        ...row,
        detectedSeason: sNum,
        episode: candidate - consumed,
        detectedEpisode: candidate - consumed,
        absoluteEpisode: candidate,
        absoluteEpisodeSource: "filename",
        numberingKind: "absolute",
        numberingConfidence: "metadata-resolved",
        numberingSource: "filename+metadata",
      };
    }
    consumed += count;
    expectedSeason += 1;
  }
  return row;
}

export function detectSeasonHintFromRow(row) {
  return (
    Number(row?.detectedSeason || 0) ||
    Number(row?.detectedFolderSeason || 0) ||
    detectSeasonFromFilename(row?.original) ||
    0
  );
}

const UNAMBIGUOUS_ROMAN_NUMERALS = new Map([
  ["ii", "2"],
  ["iii", "3"],
  ["iv", "4"],
  ["vi", "6"],
  ["vii", "7"],
  ["viii", "8"],
  ["ix", "9"],
  ["x", "10"],
  ["xi", "11"],
  ["xii", "12"],
  ["xiii", "13"],
  ["xiv", "14"],
  ["xv", "15"],
]);
const ROMAN_AFTER_MARKER = new Map([
  ["i", "1"],
  ["v", "5"],
  ...UNAMBIGUOUS_ROMAN_NUMERALS,
]);

const COMBINING_DIACRITICS_RE = new RegExp(
  `[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`,
  "g",
);

export function normalizeComparableTitle(value) {
  const base = String(value ?? "")
    .normalize("NFD")
    .replace(COMBINING_DIACRITICS_RE, "")
    .toLowerCase()
    .replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (!base) return "";
  const tokens = base.split(" ");
  const normalized = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const nxt = tokens[i + 1] ?? "";
    if (
      (tok === "part" ||
        tok === "pt" ||
        tok === "no" ||
        tok === "num" ||
        tok === "ep" ||
        tok === "episode") &&
      nxt
    ) {
      const barePartOnly =
        (tok === "part" || tok === "pt") && tokens.length === 2 && i === 0;
      if (!barePartOnly && /^\d+$/.test(nxt)) {
        normalized.push(String(Number(nxt)));
        i += 1;
        continue;
      }
      if (!barePartOnly && ROMAN_AFTER_MARKER.has(nxt)) {
        normalized.push(ROMAN_AFTER_MARKER.get(nxt));
        i += 1;
        continue;
      }
    }
    if (/^\d+$/.test(tok)) {
      normalized.push(String(Number(tok)));
    } else if (UNAMBIGUOUS_ROMAN_NUMERALS.has(tok)) {
      normalized.push(UNAMBIGUOUS_ROMAN_NUMERALS.get(tok));
    } else if (tok === "v" && i === tokens.length - 1 && tokens.length > 1) {
      normalized.push("5");
    } else {
      normalized.push(tok);
    }
  }
  return normalized.join(" ");
}

function isComparableEpisodeTitle(value) {
  const clean = String(value ?? "").trim();
  if (!clean) return false;
  if (/^(?:episode|ep|e)\s*0*\d+$/i.test(clean)) return false;
  if (/^\d+$/.test(clean)) return false;
  return normalizeComparableTitle(clean).length > 0;
}

function isWordPrefixAbbreviation(shortStr, longStr) {
  if (shortStr.length < 5) return false;
  const a = shortStr.split(" ");
  const b = longStr.split(" ");
  if (a.length === 0 || a.length !== b.length) return false;
  return a.every((word, idx) => word.length > 0 && b[idx].startsWith(word));
}

export function titlesMatchForVerification(importedTitle, providerTitle) {
  const a = normalizeComparableTitle(importedTitle);
  const b = normalizeComparableTitle(providerTitle);
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.min(a.length, b.length) >= 6) {
    if (` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `)) return true;
  }
  if (isWordPrefixAbbreviation(a, b) || isWordPrefixAbbreviation(b, a)) {
    return true;
  }
  return false;
}

function isDescriptiveGroupPartName(partName) {
  const norm = normalizeComparableTitle(partName);
  if (norm.length < 4) return false;
  return !/^(?:season|seasons|special|specials|part|parts|volume|vol|cour|book|chapter)\s*\d*$/i.test(
    norm,
  );
}

function hasExplicitGroupPartEvidence(row, rowSeason, partName) {
  const pathText = String(row?.fullPath || "").replace(/\\/g, "/");
  const segments = pathText.split("/").filter(Boolean);
  const folderSegments = segments.slice(0, -1).filter(Boolean);
  const stem = String(row?.original || "").replace(/\.[^.]+$/, "");
  const candidates = [...folderSegments, stem].filter(Boolean);
  const arcRx = new RegExp(
    `(?:^|[\\s._\\-\\[\\(])(?:story[\\s._-]*arc|arc)[\\s._-]*0*${rowSeason}(?=$|[\\s._\\-\\]\\)])`,
    "i",
  );
  for (const seg of candidates) {
    if (arcRx.test(seg)) return true;
  }
  // Check descriptive arc names against folder segments only so canonical episode titles
  // like "S01E01 - To You, in 2000 Years - The Fall of Shiganshina (1)" aren't mistaken for explicit arc folders.
  if (isDescriptiveGroupPartName(partName)) {
    const normPart = normalizeComparableTitle(partName);
    for (const seg of folderSegments) {
      const normSeg = normalizeComparableTitle(seg);
      if (normSeg === normPart || ` ${normSeg} `.includes(` ${normPart} `))
        return true;
    }
  }
  return false;
}

export function buildEpisodeGroupWarningDetails({
  selectedGroup = null,
  groupSeasons = [],
  importedSeasons = [],
  rangeOverflowSeasons = [],
  conflictSamples = [],
  comparableCount = 0,
  titleMatchCount = 0,
  titleConflictCount = 0,
  seasonAlignedPartition = false,
  context = "load",
} = {}) {
  const groupName = String(selectedGroup?.name || "Episode Group").trim();
  const groupType = Number(selectedGroup?.type || 0);
  const groupTypeLabel = String(
    selectedGroup?.typeLabel || "Alternative",
  ).trim();
  const seasonsSorted = [
    ...new Set(
      (Array.isArray(importedSeasons) ? importedSeasons : [])
        .map(Number)
        .filter((s) => s > 0),
    ),
  ].sort((a, b) => a - b);
  const resolvedPartCount = (
    Array.isArray(groupSeasons) ? groupSeasons : []
  ).filter((s) => Number(s?.season || 0) > 0).length;
  const selectedGroupPartCount =
    resolvedPartCount > 0
      ? resolvedPartCount
      : Math.max(0, Number(selectedGroup?.groupCount || 0));
  const overflows = (
    Array.isArray(rangeOverflowSeasons) ? rangeOverflowSeasons : []
  ).map((x) => {
    const season = Number(x?.season || 0);
    const maxEpisode = Number(x?.maxEpisode || 0);
    const available = Number(x?.available || 0);
    return {
      season,
      maxEpisode,
      available,
      text: `Season ${season}: Episode ${maxEpisode} exceeds ${available} available`,
    };
  });
  const isSwitch = context === "switch";
  const shortStatus = isSwitch
    ? overflows.length > 0
      ? `Switched to ${groupName}. Numbering mismatch.`
      : `Switched to ${groupName}. Verify Story arc numbering.`
    : `Episode titles not applied. ${groupName} numbering mismatch.`;
  const description = isSwitch
    ? overflows.length > 0
      ? "The imported season numbering does not match this episode group's part counts."
      : "This episode group uses Story arc numbering instead of canonical TV seasons."
    : "Episode titles were not applied because the imported files do not align with the selected episode group.";
  const samples = Array.isArray(conflictSamples)
    ? conflictSamples.filter(Boolean)
    : [];
  let explanation = "";
  if (groupType === 5) {
    const looksSeasonAligned =
      Boolean(seasonAlignedPartition) ||
      (overflows.length === 0 &&
        seasonsSorted.length > 0 &&
        selectedGroupPartCount === seasonsSorted.length);
    explanation = looksSeasonAligned
      ? `This ${groupTypeLabel} group aligns with your ${seasonsSorted.length} imported season${seasonsSorted.length === 1 ? "" : "s"}, so automatic mapping paused only because imported episode titles did not sufficiently match.`
      : "Canonical TV season numbering (SxxExx) groups episodes by broadcast season, whereas Story arc episode groups split episodes into narrative arc parts that do not map 1-to-1 to TV seasons.";
    if (titleConflictCount > 0) {
      explanation += ` ${titleMatchCount} of ${comparableCount} comparable imported titles matched this ${groupTypeLabel} order.`;
    } else if (overflows.length === 0 && !isSwitch) {
      explanation +=
        " Without explicit arc naming or matching episode titles, the mapping is ambiguous.";
    }
  } else if (overflows.length > 0) {
    explanation = `Canonical imported episode numbers exceed the available episode counts for the matching parts in ${groupName} (${groupTypeLabel}), so group-relative numbers cannot be safely applied.`;
  } else if (titleConflictCount > 0) {
    explanation = `${titleMatchCount} of ${comparableCount} comparable imported titles matched ${groupName} (${groupTypeLabel}), so automatic mapping was paused to avoid applying unrelated titles.`;
  } else {
    explanation = `Could not unambiguously verify how the imported files map to ${groupName} (${groupTypeLabel}) using TMDB canonical episode identity.`;
  }
  const preservedMessage =
    "Existing filenames were preserved and canonical SxxExx markers were kept unchanged.";
  const isOriginalOrder =
    selectedGroup?.id === "original" ||
    groupName.toLowerCase() === "original seasons";
  const looksLikeWrongShow =
    Number(comparableCount || 0) > 0 &&
    Number(titleMatchCount || 0) === 0 &&
    Number(titleConflictCount || 0) === Number(comparableCount || 0);
  const recommendations = isOriginalOrder
    ? looksLikeWrongShow
      ? [
          "The selected show's episode titles do not match your imported files. Select the correct show before loading episode titles.",
        ]
      : [
          "Choose a compatible Season order, such as Production or Digital, if available, or verify that the selected show matches your imported files.",
        ]
    : [
        "Switch to Original Seasons or a compatible order (such as Production or Digital).",
      ];
  if (!isOriginalOrder && groupType === 5) {
    recommendations.push(
      "If these files follow this Story arc order, use explicit arc naming or matching episode titles before loading titles.",
    );
  }
  const diagnosticLines = [
    shortStatus,
    `Selected Episode Group: ${groupName} (${groupTypeLabel})`,
    `Imported seasons: ${seasonsSorted.length}${seasonsSorted.length ? ` (${seasonsSorted.map((s) => `Season ${s}`).join(", ")})` : ""}`,
    `Selected group parts: ${selectedGroupPartCount}`,
    ...overflows.map((o) => o.text),
    ...(samples.length ? [`Title conflicts: ${samples.join("; ")}`] : []),
    explanation,
    preservedMessage,
    `Recommended action: ${recommendations.join(" ")}`,
  ];
  return {
    title: "Episode group numbering mismatch",
    description,
    shortStatus,
    selectedGroupName: groupName,
    selectedGroupType: groupType,
    selectedGroupTypeLabel: groupTypeLabel,
    importedSeasonCount: seasonsSorted.length,
    importedSeasons: seasonsSorted,
    selectedGroupPartCount,
    overflows,
    conflictSamples: samples,
    comparableCount: Number(comparableCount || 0),
    titleMatchCount: Number(titleMatchCount || 0),
    titleConflictCount: Number(titleConflictCount || 0),
    explanation,
    preservedMessage,
    recommendations,
    diagnosticText: diagnosticLines.join("\n"),
  };
}

function titlesAreCompatible(tStats, minRatio = 0.7) {
  if (tStats.comparableCount === 0 || tStats.titleConflictCount === 0) {
    return true;
  }
  return (
    tStats.comparableCount >= 4 &&
    tStats.titleMatchCount >= Math.ceil(tStats.comparableCount * minRatio)
  );
}

function isValidCanonicalIdentity(ep) {
  return (
    ep?.originalSeason != null &&
    Number.isInteger(Number(ep.originalSeason)) &&
    Number(ep.originalSeason) >= 0 &&
    ep?.originalEpisode != null &&
    Number.isInteger(Number(ep.originalEpisode)) &&
    Number(ep.originalEpisode) > 0
  );
}

function resolveWithCanonicalGroupDetails({
  rows,
  selectedGroup,
  groupDetails,
  groupSeasons,
  originalSeasons,
  baselineTitlesByPath,
  fallbackSeason,
}) {
  const allRows = Array.isArray(rows) ? rows : [];
  const groupName = String(selectedGroup?.name || "Episode Group").trim();
  const groupType = Number(selectedGroup?.type || 0);
  const groupTypeLabel = String(
    selectedGroup?.typeLabel || "Alternative",
  ).trim();
  const seasonsArr = (
    Array.isArray(groupDetails?.seasons) ? groupDetails.seasons : []
  ).filter((sb) => Number(sb?.summary?.season || 0) > 0);
  const sortedParts = [...seasonsArr].sort(
    (a, b) => Number(a.summary.season) - Number(b.summary.season),
  );
  const effectiveGroupSeasons = sortedParts.length
    ? sortedParts.map((sb) => ({
        season: Number(sb.summary.season),
        name: String(sb.summary.name || "").trim(),
        episodes: Array.isArray(sb.episodes) ? sb.episodes.length : 0,
      }))
    : Array.isArray(groupSeasons)
      ? groupSeasons
      : [];
  const partCountMap = new Map();
  const partNameMap = new Map();
  for (const item of effectiveGroupSeasons) {
    const sNum = Number(item?.season || 0);
    if (sNum <= 0) continue;
    partCountMap.set(sNum, Number(item?.episodes || 0));
    partNameMap.set(sNum, String(item?.name || "").trim());
  }

  const byGroupPos = new Map();
  const byCanonical = new Map();
  const idCounts = new Map();
  const allRegularEps = [];
  let missingCanonicalCount = 0;

  for (const sb of sortedParts) {
    const pSeason = Number(sb.summary.season);
    const eps = Array.isArray(sb.episodes) ? sb.episodes : [];
    for (const ep of eps) {
      const pNum = Number(ep?.number || 0);
      if (pNum > 0) byGroupPos.set(`${pSeason}:${pNum}`, ep);
      const epId = String(ep?.id || "").trim();
      if (epId) idCounts.set(epId, (idCounts.get(epId) ?? 0) + 1);
      if (isValidCanonicalIdentity(ep)) {
        const key = `${Number(ep.originalSeason)}:${Number(ep.originalEpisode)}`;
        const bucket = byCanonical.get(key) ?? [];
        bucket.push(ep);
        byCanonical.set(key, bucket);
      } else {
        missingCanonicalCount += 1;
      }
      allRegularEps.push(ep);
    }
  }

  const duplicateCanonicalKeys = new Set();
  for (const [k, list] of byCanonical.entries()) {
    if (list.length > 1) duplicateCanonicalKeys.add(k);
  }
  const hasDuplicateIds = [...idCounts.values()].some((c) => c > 1);
  const hasPromotedSpecial = allRegularEps.some(
    (ep) => isValidCanonicalIdentity(ep) && Number(ep.originalSeason) === 0,
  );

  const validOrigSeasons = (
    Array.isArray(originalSeasons) ? originalSeasons : []
  )
    .filter((s) => Number(s?.season || 0) > 0 && Number(s?.episodes || 0) > 0)
    .sort((a, b) => Number(a.season) - Number(b.season));
  const isSingleCanonicalSeason =
    validOrigSeasons.length === 1 && Number(validOrigSeasons[0].season) === 1;
  const singleCanonicalTotal = isSingleCanonicalSeason
    ? Number(validOrigSeasons[0].episodes)
    : 0;

  const uniqueRegularCanonicalCount = [...byCanonical.entries()].filter(
    ([k, list]) => !k.startsWith("0:") && list.length === 1,
  ).length;
  const flattenedRegular = [];
  for (const sb of sortedParts) {
    const epsSorted = [...(Array.isArray(sb.episodes) ? sb.episodes : [])].sort(
      (a, b) => Number(a?.number || 0) - Number(b?.number || 0),
    );
    for (const ep of epsSorted) flattenedRegular.push(ep);
  }
  const regularEpisodesAllCanonical =
    missingCanonicalCount === 0 &&
    duplicateCanonicalKeys.size === 0 &&
    !hasDuplicateIds &&
    allRegularEps.length > 0;

  // Check whether the group's regular parts contiguously partition canonical Season 1 (1..N), e.g., Saga Española 24/23/12.
  let partsPartitionSingleCanonical = false;
  if (
    isSingleCanonicalSeason &&
    singleCanonicalTotal > 0 &&
    regularEpisodesAllCanonical &&
    !hasPromotedSpecial &&
    uniqueRegularCanonicalCount === singleCanonicalTotal &&
    sortedParts.length > 0
  ) {
    let cursor = 1;
    partsPartitionSingleCanonical = sortedParts.every((sb, idx) => {
      if (Number(sb.summary.season) !== idx + 1) return false;
      const eps = Array.isArray(sb.episodes) ? sb.episodes : [];
      if (!eps.length) return false;
      for (const ep of eps) {
        if (
          Number(ep.originalSeason) !== 1 ||
          Number(ep.originalEpisode) !== cursor
        )
          return false;
        cursor += 1;
      }
      return true;
    });
    if (cursor - 1 !== singleCanonicalTotal) {
      partsPartitionSingleCanonical = false;
    }
  }

  const totalCanonicalRegularEps = validOrigSeasons.reduce(
    (sum, s) => sum + Number(s.episodes || 0),
    0,
  );
  const lastCanonSeasonObj = validOrigSeasons.length
    ? validOrigSeasons[validOrigSeasons.length - 1]
    : null;
  const lastCanonSeason = Number(lastCanonSeasonObj?.season || 0);
  const lastCanonSeasonMaxEp = Number(lastCanonSeasonObj?.episodes || 0);
  const byCanonicalTail = new Map();
  if (
    !isSingleCanonicalSeason &&
    validOrigSeasons.length >= 2 &&
    lastCanonSeason > 0 &&
    lastCanonSeasonMaxEp > 0 &&
    regularEpisodesAllCanonical &&
    uniqueRegularCanonicalCount === totalCanonicalRegularEps
  ) {
    const endKey = `${lastCanonSeason}:${lastCanonSeasonMaxEp}`;
    const idxLast = flattenedRegular.findIndex(
      (ep) =>
        `${Number(ep.originalSeason)}:${Number(ep.originalEpisode)}` === endKey,
    );
    if (idxLast >= 0) {
      let prevTailOrigEp = 0;
      let offset = 1;
      for (let i = idxLast + 1; i < flattenedRegular.length; i += 1) {
        const tailEp = flattenedRegular[i];
        if (Number(tailEp.originalSeason) !== 0) break;
        const origEpNum = Number(tailEp.originalEpisode);
        if (origEpNum <= 0) break;
        if (prevTailOrigEp > 0 && origEpNum !== prevTailOrigEp + 1) break;
        byCanonicalTail.set(
          `${lastCanonSeason}:${lastCanonSeasonMaxEp + offset}`,
          tailEp,
        );
        prevTailOrigEp = origEpNum;
        offset += 1;
      }
    }
  }

  let directConflictStats = null;
  let canonicalSeqStats = null;
  const rowsBySeason = new Map();
  const maxEpBySeason = new Map();
  for (const row of allRows) {
    const sNum = effectiveRowSeason(row) || Number(fallbackSeason) || 1;
    const epNum = Number(row?.episode || 0);
    const maxEp = Math.max(epNum, Number(row?.episodeEnd || 0));
    maxEpBySeason.set(sNum, Math.max(maxEpBySeason.get(sNum) ?? 0, maxEp));
    const bucket = rowsBySeason.get(sNum) ?? [];
    bucket.push(row);
    rowsBySeason.set(sNum, bucket);
  }
  const importedSeasonsList = [...rowsBySeason.keys()].sort((a, b) => a - b);

  const getBaselineTitle = (row) => {
    const normPath = normalizeBaselinePath(row?.fullPath);
    const fromBaseline = baselineTitlesByPath?.get?.(normPath);
    return isComparableEpisodeTitle(fromBaseline)
      ? String(fromBaseline).trim()
      : extractImportedEpisodeTitle(row?.original, row?.episode);
  };

  const evaluateTitlesForPairs = (pairs) => {
    let comparableCount = 0;
    let titleMatchCount = 0;
    let titleConflictCount = 0;
    const conflictSamples = [];
    for (const { row, ep, sNum } of pairs) {
      if (!ep?.title) continue;
      const importedTitle = getBaselineTitle(row);
      if (!isComparableEpisodeTitle(importedTitle)) continue;
      comparableCount += 1;
      if (titlesMatchForVerification(importedTitle, ep.title)) {
        titleMatchCount += 1;
      } else {
        titleConflictCount += 1;
        if (conflictSamples.length < 2) {
          conflictSamples.push(
            `S${String(sNum).padStart(2, "0")}E${String(row.episode).padStart(2, "0")} "${importedTitle}" != "${ep.title}"`,
          );
        }
      }
    }
    return {
      comparableCount,
      titleMatchCount,
      titleConflictCount,
      conflictSamples,
    };
  };

  const blockWithDetails = ({
    mode,
    reasonText,
    explanationOverride = "",
    overflows = [],
    conflictSamples = [],
    comparableCount = 0,
    titleMatchCount = 0,
    titleConflictCount = 0,
    explicitArcScheme = false,
  }) => {
    const warningDetails = buildEpisodeGroupWarningDetails({
      selectedGroup,
      groupSeasons: effectiveGroupSeasons,
      importedSeasons: importedSeasonsList,
      rangeOverflowSeasons: overflows,
      conflictSamples,
      comparableCount,
      titleMatchCount,
      titleConflictCount,
      seasonAlignedPartition: partsPartitionSingleCanonical,
      context: "load",
    });
    if (mode === "blocked-identity" || explanationOverride) {
      const displayExplanation = explanationOverride || reasonText;
      warningDetails.description = displayExplanation;
      warningDetails.explanation = displayExplanation;
      warningDetails.diagnosticText = [
        warningDetails.shortStatus,
        `Selected Episode Group: ${groupName} (${groupTypeLabel})`,
        `Imported seasons: ${importedSeasonsList.length}${importedSeasonsList.length ? ` (${importedSeasonsList.map((s) => `Season ${s}`).join(", ")})` : ""}`,
        `Selected group parts: ${warningDetails.selectedGroupPartCount}`,
        ...overflows.map(
          (o) =>
            `Season ${o.season}: Episode ${o.maxEpisode} exceeds ${o.available} available`,
        ),
        ...(conflictSamples.length
          ? [`Title conflicts: ${conflictSamples.join("; ")}`]
          : []),
        displayExplanation,
        warningDetails.preservedMessage,
        `Recommended action: ${warningDetails.recommendations.join(" ")}`,
      ].join("\n");
    }
    return {
      safe: false,
      mode,
      strategy: "blocked",
      reason: `${reasonText} Existing filenames were preserved.`,
      warningDetails,
      titleByPath: null,
      matchedCount: 0,
      totalGroupEpisodes: allRegularEps.length,
      comparableCount,
      titleMatchCount,
      titleConflictCount,
      explicitArcScheme,
      rangeOverflowSeasons: overflows,
    };
  };

  const explicitArcScheme =
    importedSeasonsList.length > 0 &&
    importedSeasonsList.every((sNum) => {
      const pName = partNameMap.get(sNum) || "";
      return (rowsBySeason.get(sNum) ?? []).every((row) =>
        hasExplicitGroupPartEvidence(row, sNum, pName),
      );
    });
  const anyExplicitArcFolder = importedSeasonsList.some((sNum) => {
    const pName = partNameMap.get(sNum) || "";
    return (rowsBySeason.get(sNum) ?? []).some((row) =>
      hasExplicitGroupPartEvidence(row, sNum, pName),
    );
  });

  const makeTitleMap = (pairs) => {
    const map = new Map();
    for (const { row, ep } of pairs) {
      if (row?.included !== false && row?.fullPath && ep?.title) {
        map.set(normalizeBaselinePath(row.fullPath), String(ep.title));
      }
    }
    return map;
  };

  const countIncludedPairs = (pairs) =>
    pairs.reduce((acc, { row }) => acc + (row?.included !== false ? 1 : 0), 0);

  const makePartMap = (pairs) => {
    const map = new Map();
    for (const { row, ep } of pairs) {
      const partSeason = Number(ep?.season || 0);
      if (row?.fullPath && partSeason > 0) {
        map.set(normalizeBaselinePath(row.fullPath), partSeason);
      }
    }
    return map;
  };

  // --- Integrity check when canonical identity is missing or duplicated ---
  // Note: originalSeason === 0 is valid (promoted Specials).
  const checkPairsIntegrity = (pairs) => {
    for (const { ep } of pairs) {
      if (!ep) continue;
      if (!isValidCanonicalIdentity(ep)) {
        return `Selected group "${groupName}" contains episodes missing TMDB canonical season/episode identity, so the mapping cannot be verified safely.`;
      }
      const cKey = `${Number(ep.originalSeason)}:${Number(ep.originalEpisode)}`;
      if (duplicateCanonicalKeys.has(cKey)) {
        return `Selected group "${groupName}" contains duplicate canonical episode identity (${cKey}), so the mapping is ambiguous.`;
      }
      const epId = String(ep?.id || "").trim();
      if (epId && (idCounts.get(epId) ?? 0) > 1) {
        return `Selected group "${groupName}" contains duplicate TMDB episode ID (${epId}) across multiple parts, so the mapping is ambiguous.`;
      }
    }
    return "";
  };

  // --- Strategy 1: Direct TMDB canonical identity match (rowSeason:rowEp -> originalSeason:originalEpisode) ---
  // Works for JJK S01E01..E59 (or S01E14..E21), AOT S01..S04 + promoted S00 finale specials (S04E29/30 -> S00E36/37), Breaking Bad, etc.
  const directPairs = [];
  let directAllMatched = true;
  let directHitDuplicate = false;
  let directHitKey = "";
  let usedTailFallback = false;
  let nonTailDirectCount = 0;
  for (const row of allRows) {
    const sNum =
      row?.detectedSeason === 0 && Number(row?.detectedFolderSeason || 0) === 0
        ? 0
        : effectiveRowSeason(row) || Number(fallbackSeason) || 1;
    const epNum = Number(row?.episode || 0);
    const key = `${sNum}:${epNum}`;
    const canonMatches = byCanonical.get(key) ?? [];
    if (canonMatches.length > 1) {
      directHitDuplicate = true;
      directHitKey = key;
      directAllMatched = false;
      break;
    }
    if (canonMatches.length === 1) {
      const epId = String(canonMatches[0]?.id || "").trim();
      if (epId && (idCounts.get(epId) ?? 0) > 1) {
        directHitDuplicate = true;
        directHitKey = epId;
        directAllMatched = false;
        break;
      }
      nonTailDirectCount += 1;
      directPairs.push({ row, ep: canonMatches[0], sNum });
    } else if (byCanonicalTail.has(key)) {
      const tailEp = byCanonicalTail.get(key);
      const epId = String(tailEp?.id || "").trim();
      if (epId && (idCounts.get(epId) ?? 0) > 1) {
        directHitDuplicate = true;
        directHitKey = epId;
        directAllMatched = false;
        break;
      }
      usedTailFallback = true;
      directPairs.push({ row, ep: tailEp, sNum });
    } else {
      directAllMatched = false;
      break;
    }
  }
  if (directHitDuplicate) {
    return blockWithDetails({
      mode: "blocked-identity",
      reasonText: `Selected group "${groupName}" contains duplicate canonical episode identity (${directHitKey}), so the mapping is ambiguous.`,
      explicitArcScheme,
    });
  }
  if (
    directAllMatched &&
    directPairs.length === allRows.length &&
    !anyExplicitArcFolder
  ) {
    const directIntegrityErr = checkPairsIntegrity(directPairs);
    if (directIntegrityErr) {
      return blockWithDetails({
        mode: "blocked-identity",
        reasonText: directIntegrityErr,
        explicitArcScheme,
      });
    }
    const tStats = evaluateTitlesForPairs(directPairs);
    const tailEvidenceSafe =
      !usedTailFallback ||
      nonTailDirectCount >= Math.min(lastCanonSeasonMaxEp, 8) ||
      (tStats.comparableCount > 0 && tStats.titleMatchCount > 0);
    const directRatio = directPairs.length >= 10 ? 0.5 : 0.7;
    if (tailEvidenceSafe && titlesAreCompatible(tStats, directRatio)) {
      return {
        safe: true,
        reason: "",
        mode: "group-verified",
        strategy: "direct-canonical",
        warningDetails: null,
        titleByPath: makeTitleMap(directPairs),
        partByPath: makePartMap(directPairs),
        matchedCount: countIncludedPairs(directPairs),
        totalGroupEpisodes: allRegularEps.length,
        ...tStats,
        explicitArcScheme,
        rangeOverflowSeasons: [],
      };
    }
    directConflictStats = tStats;
  }

  // --- Strategy 2: Group-relative match (rowSeason:rowEp -> partSeason:partEpNumber) ---
  // Verifies Saga Española (24/23/12), Production Seasons, Digital Italian Parts, and explicit/title-verified Story Arcs!
  const rangeOverflowSeasons = [];
  for (const [sNum, maxEp] of [...maxEpBySeason.entries()].sort(
    ([a], [b]) => a - b,
  )) {
    const available = partCountMap.get(sNum) ?? 0;
    if (available > 0 && maxEp > available) {
      rangeOverflowSeasons.push({ season: sNum, maxEpisode: maxEp, available });
    }
  }
  const groupPairs = [];
  let groupAllExist = true;
  for (const row of allRows) {
    const sNum = effectiveRowSeason(row) || Number(fallbackSeason) || 1;
    const ep = byGroupPos.get(`${sNum}:${Number(row?.episode || 0)}`);
    if (!ep) {
      groupAllExist = false;
      break;
    }
    groupPairs.push({ row, ep, sNum });
  }
  if (rangeOverflowSeasons.length === 0 && groupAllExist) {
    const groupIntegrityErr = checkPairsIntegrity(groupPairs);
    const tStats = evaluateTitlesForPairs(groupPairs);
    if (groupIntegrityErr) {
      return blockWithDetails({
        mode: "blocked-identity",
        reasonText: groupIntegrityErr,
        ...tStats,
        explicitArcScheme,
      });
    }
    const titleVerified =
      tStats.comparableCount > 0 &&
      tStats.titleConflictCount === 0 &&
      tStats.titleMatchCount >=
        (tStats.comparableCount === 1
          ? 1
          : Math.max(2, Math.ceil(tStats.comparableCount * 0.75)));
    const allPartsAreSeasonNamed =
      sortedParts.length > 0 &&
      sortedParts.every((sb) => isSeasonNamedPart(sb?.summary?.name));
    const anyPartIsSeasonNamed =
      sortedParts.length > 0 &&
      sortedParts.some((sb) => isSeasonNamedPart(sb?.summary?.name));
    const importedSeasonsCoverFullParts =
      importedSeasonsList.length > 0 &&
      importedSeasonsList.every((sNum) => {
        const sRows = rowsBySeason.get(sNum) ?? [];
        const pCount = partCountMap.get(sNum) ?? 0;
        const uniqueEps = new Set(sRows.map((r) => Number(r.episode || 0)));
        return (
          pCount > 0 &&
          uniqueEps.size === sRows.length &&
          sRows.length === pCount
        );
      });
    const hasPartialSeasonPartitionEvidence =
      anyPartIsSeasonNamed &&
      (importedSeasonsCoverFullParts ||
        (tStats.comparableCount > 0 && titlesAreCompatible(tStats, 0.5)));
    const groupPartitionMatchesImport =
      partsPartitionSingleCanonical &&
      !anyExplicitArcFolder &&
      (importedSeasonsList.length === sortedParts.length ||
        allPartsAreSeasonNamed ||
        hasPartialSeasonPartitionEvidence);
    if (groupPartitionMatchesImport && titlesAreCompatible(tStats, 0.5)) {
      return {
        safe: true,
        reason: "",
        mode: "group-verified",
        strategy: "group-relative",
        warningDetails: null,
        titleByPath: makeTitleMap(groupPairs),
        partByPath: makePartMap(groupPairs),
        matchedCount: countIncludedPairs(groupPairs),
        totalGroupEpisodes: allRegularEps.length,
        ...tStats,
        explicitArcScheme,
        rangeOverflowSeasons: [],
      };
    }
    if ((explicitArcScheme && titlesAreCompatible(tStats)) || titleVerified) {
      return {
        safe: true,
        reason: "",
        mode: "group-verified",
        strategy: "group-relative",
        warningDetails: null,
        titleByPath: makeTitleMap(groupPairs),
        partByPath: makePartMap(groupPairs),
        matchedCount: countIncludedPairs(groupPairs),
        totalGroupEpisodes: allRegularEps.length,
        ...tStats,
        explicitArcScheme,
        rangeOverflowSeasons: [],
      };
    }
    if (groupType !== 5) {
      return {
        safe: true,
        reason: "",
        mode: "group-compatible",
        strategy: "group-relative",
        warningDetails: null,
        titleByPath: makeTitleMap(groupPairs),
        partByPath: makePartMap(groupPairs),
        matchedCount: countIncludedPairs(groupPairs),
        totalGroupEpisodes: allRegularEps.length,
        ...tStats,
        explicitArcScheme,
        rangeOverflowSeasons: [],
      };
    }
    // Note: if groupType === 5 failed canonical-partition / explicit / title verification, fall through to Strategy 3!
    // If titleConflictCount > 0 on a non-canonical-partition group inside an explicit arc folder, keep blocked.
    if (explicitArcScheme && tStats.titleConflictCount > 0) {
      return blockWithDetails({
        mode: "blocked-story-arc",
        reasonText: `Imported titles conflict with ${groupName} (${tStats.titleMatchCount} of ${tStats.comparableCount} matched${tStats.conflictSamples.length ? `; e.g. ${tStats.conflictSamples.join("; ")}` : ""}).`,
        ...tStats,
        explicitArcScheme,
      });
    }
  }

  // --- Strategy 3: Canonical-sequence resolution for single-season canonical series (e.g., JJK S01=59) ---
  // Maps multi-season imports (S01/S02/S03) across Story Arcs Parts 1..7 via TMDB canonical episode identity
  // without assuming Season N === Part N and without mutating existing SxxExx markers.
  if (
    isSingleCanonicalSeason &&
    singleCanonicalTotal > 0 &&
    !anyExplicitArcFolder
  ) {
    if (missingCanonicalCount > 0) {
      return blockWithDetails({
        mode: "blocked-identity",
        reasonText: `Selected group "${groupName}" is missing TMDB canonical season/episode identity on ${missingCanonicalCount} episode${missingCanonicalCount === 1 ? "" : "s"}, so canonical sequence mapping cannot be verified.`,
        explicitArcScheme,
      });
    }
    if (duplicateCanonicalKeys.size > 0 || hasDuplicateIds) {
      return blockWithDetails({
        mode: "blocked-identity",
        reasonText: `Selected group "${groupName}" contains duplicate canonical episode identities, so canonical sequence mapping is ambiguous.`,
        explicitArcScheme,
      });
    }
    if (
      !hasPromotedSpecial &&
      uniqueRegularCanonicalCount === singleCanonicalTotal
    ) {
      const orderedCanonical = new Map();
      for (const ep of allRegularEps) {
        if (Number(ep.originalSeason) === 1) {
          orderedCanonical.set(Number(ep.originalEpisode), ep);
        }
      }
      // 3A: Complete contiguous multi-season sequence (e.g., JJK S01 1..24 + S02 1..23 + S03 1..12 === 59)
      let contiguousSeasons =
        importedSeasonsList.length >= 2 &&
        orderedCanonical.size === singleCanonicalTotal;
      const offsetBySeason = new Map();
      let cursor = 0;
      if (contiguousSeasons) {
        for (let idx = 0; idx < importedSeasonsList.length; idx += 1) {
          const sNum = importedSeasonsList[idx];
          if (sNum !== idx + 1) {
            contiguousSeasons = false;
            break;
          }
          const sRows = rowsBySeason.get(sNum) ?? [];
          const epNums = [
            ...new Set(sRows.map((r) => Number(r.episode || 0))),
          ].sort((a, b) => a - b);
          if (
            epNums.length !== sRows.length ||
            epNums[0] !== 1 ||
            epNums[epNums.length - 1] !== epNums.length
          ) {
            contiguousSeasons = false;
            break;
          }
          offsetBySeason.set(sNum, cursor);
          cursor += epNums.length;
        }
        if (cursor !== singleCanonicalTotal) contiguousSeasons = false;
      }
      if (contiguousSeasons) {
        const seqPairs = allRows.map((row) => {
          const sNum = effectiveRowSeason(row) || Number(fallbackSeason) || 1;
          const canonEp =
            (offsetBySeason.get(sNum) ?? 0) + Number(row.episode || 0);
          return { row, ep: orderedCanonical.get(canonEp), sNum };
        });
        if (seqPairs.every((p) => Boolean(p.ep))) {
          const tStats = evaluateTitlesForPairs(seqPairs);
          if (titlesAreCompatible(tStats, 0.5)) {
            return {
              safe: true,
              reason: "",
              mode: "group-verified",
              strategy: "canonical-sequence",
              warningDetails: null,
              titleByPath: makeTitleMap(seqPairs),
              partByPath: makePartMap(seqPairs),
              matchedCount: countIncludedPairs(seqPairs),
              totalGroupEpisodes: allRegularEps.length,
              ...tStats,
              explicitArcScheme,
              rangeOverflowSeasons: [],
            };
          }
          canonicalSeqStats = tStats;
        }
      }

      // 3B: Strict unique offset for small/clean subsets, plus constrained dominant-offset verification
      // for larger imperfect libraries (e.g., 15/23 vs runner-up 0-2/23) with consistent acceptance across stages.
      const offsetPairs = [];
      let allSeasonsResolved = true;
      let bestCandidateDiagnostic = null;
      let prevMaxCanonEp = 0;
      const usedCanonEps = new Set();
      for (const sNum of importedSeasonsList) {
        const sRows = rowsBySeason.get(sNum) ?? [];
        const maxEp = Math.max(...sRows.map((r) => Number(r.episode || 0)));
        const minEp = Math.min(...sRows.map((r) => Number(r.episode || 0)));
        if (minEp <= 0 || maxEp <= 0) {
          allSeasonsResolved = false;
          break;
        }
        const scored = [];
        for (
          let offset = 0;
          offset <= singleCanonicalTotal - maxEp;
          offset += 1
        ) {
          let fitsAll = true;
          let comp = 0;
          let matched = 0;
          let conflicts = 0;
          for (const row of sRows) {
            const ep = orderedCanonical.get(offset + Number(row.episode || 0));
            if (!ep) {
              fitsAll = false;
              break;
            }
            const importedTitle = getBaselineTitle(row);
            if (isComparableEpisodeTitle(importedTitle)) {
              comp += 1;
              if (titlesMatchForVerification(importedTitle, ep.title))
                matched += 1;
              else conflicts += 1;
            }
          }
          if (!fitsAll || comp === 0) continue;
          const strictMinNeeded =
            comp === 1 ? 1 : Math.max(2, Math.ceil(comp * 0.75));
          const strictPass =
            matched >= strictMinNeeded &&
            (conflicts === 0 || (comp >= 4 && matched >= strictMinNeeded));
          scored.push({ offset, comp, matched, conflicts, strictPass });
        }
        scored.sort(
          (a, b) =>
            b.matched - a.matched ||
            a.conflicts - b.conflicts ||
            a.offset - b.offset,
        );
        const best = scored[0] ?? null;
        const runnerUp = scored[1] ?? null;
        const runnerUpMatched = runnerUp?.matched ?? 0;
        const strictCandidates = scored.filter((item) => item.strictPass);
        const dominantMinNeeded = best
          ? Math.max(5, Math.ceil(best.comp * 0.55))
          : Infinity;
        const dominantMinGap = best
          ? Math.max(4, Math.ceil(best.comp * 0.3))
          : Infinity;
        const dominantPass = Boolean(
          best &&
          best.comp >= 8 &&
          best.matched >= dominantMinNeeded &&
          best.matched - runnerUpMatched >= dominantMinGap &&
          runnerUpMatched <= Math.floor(best.matched * 0.4),
        );
        const uniqueStrictPass = strictCandidates.length === 1;
        const winning = uniqueStrictPass
          ? strictCandidates[0]
          : dominantPass
            ? best
            : null;
        if (!winning) {
          if (best && best.matched > 0) {
            const candidatePairs = sRows
              .map((row) => ({
                row,
                ep: orderedCanonical.get(
                  best.offset + Number(row.episode || 0),
                ),
                sNum,
              }))
              .filter((p) => Boolean(p.ep));
            const reasonKind =
              strictCandidates.length > 1 ||
              (best.comp >= 8 &&
                best.matched >= dominantMinNeeded &&
                (best.matched - runnerUpMatched < dominantMinGap ||
                  runnerUpMatched > Math.floor(best.matched * 0.4)))
                ? "competing"
                : "low-confidence";
            if (
              !bestCandidateDiagnostic ||
              best.matched > bestCandidateDiagnostic.matched
            ) {
              bestCandidateDiagnostic = {
                season: sNum,
                matched: best.matched,
                comp: best.comp,
                runnerUpMatched,
                reasonKind,
                pairs: candidatePairs,
              };
            }
          }
          allSeasonsResolved = false;
          break;
        }
        const seasonMinCanon = winning.offset + minEp;
        const seasonMaxCanon = winning.offset + maxEp;
        if (prevMaxCanonEp > 0 && seasonMinCanon <= prevMaxCanonEp) {
          bestCandidateDiagnostic = {
            season: sNum,
            matched: winning.matched,
            comp: winning.comp,
            runnerUpMatched,
            reasonKind: "ordering-conflict",
            pairs: sRows
              .map((row) => ({
                row,
                ep: orderedCanonical.get(
                  winning.offset + Number(row.episode || 0),
                ),
                sNum,
              }))
              .filter((p) => Boolean(p.ep)),
          };
          allSeasonsResolved = false;
          break;
        }
        prevMaxCanonEp = seasonMaxCanon;
        for (const row of sRows) {
          const cEp = winning.offset + Number(row.episode || 0);
          if (usedCanonEps.has(cEp)) {
            allSeasonsResolved = false;
            break;
          }
          usedCanonEps.add(cEp);
          offsetPairs.push({ row, ep: orderedCanonical.get(cEp), sNum });
        }
        if (!allSeasonsResolved) break;
      }
      if (allSeasonsResolved && offsetPairs.length === allRows.length) {
        // Every season already passed strict-uniqueness or dominant-offset separation above,
        // with zero canonical overlaps and monotonic multi-season ordering; do not re-reject via 70% default.
        const tStats = evaluateTitlesForPairs(offsetPairs);
        return {
          safe: true,
          reason: "",
          mode: "group-verified",
          strategy: "canonical-sequence",
          warningDetails: null,
          titleByPath: makeTitleMap(offsetPairs),
          partByPath: makePartMap(offsetPairs),
          matchedCount: countIncludedPairs(offsetPairs),
          totalGroupEpisodes: allRegularEps.length,
          ...tStats,
          explicitArcScheme,
          rangeOverflowSeasons: [],
        };
      }
      if (bestCandidateDiagnostic) {
        const candStats = evaluateTitlesForPairs(bestCandidateDiagnostic.pairs);
        const explanationText =
          bestCandidateDiagnostic.reasonKind === "competing"
            ? `Found competing canonical mappings for Season ${bestCandidateDiagnostic.season}: best candidate matched ${bestCandidateDiagnostic.matched} of ${bestCandidateDiagnostic.comp} episode titles (runner-up matched ${bestCandidateDiagnostic.runnerUpMatched} of ${bestCandidateDiagnostic.comp}). Automatic loading was paused because the mapping is ambiguous.`
            : bestCandidateDiagnostic.reasonKind === "ordering-conflict"
              ? `Found conflicting season ordering for Season ${bestCandidateDiagnostic.season} (${bestCandidateDiagnostic.matched} of ${bestCandidateDiagnostic.comp} episode titles matched), contradicting the expected canonical sequence. Automatic loading was paused to keep filenames safe.`
              : `Found a possible canonical mapping for Season ${bestCandidateDiagnostic.season}: ${bestCandidateDiagnostic.matched} of ${bestCandidateDiagnostic.comp} episode titles matched. Automatic loading was paused because the mapping could not be verified confidently.`;
        return blockWithDetails({
          mode: groupType === 5 ? "blocked-story-arc" : "blocked-range",
          reasonText: `Episode titles were not applied: ${explanationText}`,
          explanationOverride: explanationText,
          overflows: [],
          ...candStats,
          explicitArcScheme,
        });
      }
    }
  }

  // Genuine conflict or ambiguity: preserve filenames and show concise warning + More details.
  if (directConflictStats) {
    return blockWithDetails({
      mode: groupType === 5 ? "blocked-story-arc" : "blocked-range",
      reasonText: `Episode titles were not applied: Imported titles conflict with ${groupName} (${directConflictStats.titleMatchCount} of ${directConflictStats.comparableCount} matched${directConflictStats.conflictSamples.length ? `; e.g. ${directConflictStats.conflictSamples.join("; ")}` : ""}).`,
      overflows: [],
      ...directConflictStats,
      explicitArcScheme,
    });
  }
  const groupFallbackStats =
    canonicalSeqStats ?? evaluateTitlesForPairs(groupPairs);
  if (rangeOverflowSeasons.length > 0) {
    const details = rangeOverflowSeasons
      .map((x) => `Season ${x.season} (ep ${x.maxEpisode} > ${x.available})`)
      .join(", ");
    return blockWithDetails({
      mode: groupType === 5 ? "blocked-story-arc" : "blocked-range",
      reasonText: `Episode titles were not applied: imported numbering exceeds ${groupName} (${groupTypeLabel}) parts for ${details} and could not be matched uniquely by TMDB canonical episode identity.`,
      overflows: rangeOverflowSeasons,
      ...groupFallbackStats,
      explicitArcScheme,
    });
  }
  const seasonsText = importedSeasonsList.map((s) => `Season ${s}`).join(", ");
  const reasonText =
    groupFallbackStats.titleConflictCount > 0
      ? `Episode titles were not applied: Imported titles conflict with ${groupName} (${groupFallbackStats.titleMatchCount} of ${groupFallbackStats.comparableCount} matched${groupFallbackStats.conflictSamples.length ? `; e.g. ${groupFallbackStats.conflictSamples.join("; ")}` : ""}).`
      : `Episode titles were not applied: Ambiguous mapping: cannot verify how ${seasonsText} files map onto ${groupName} by TMDB canonical episode identity.`;
  return blockWithDetails({
    mode: "blocked-story-arc",
    reasonText,
    ...groupFallbackStats,
    explicitArcScheme,
  });
}

export function evaluateEpisodeGroupTitleLoadSafety({
  rows,
  selectedGroup = null,
  groupDetails = null,
  groupSeasons = [],
  originalSeasons = [],
  fetchedResults = [],
  baselineTitlesByPath = null,
  fallbackSeason = 1,
} = {}) {
  if (!selectedGroup) {
    return {
      safe: true,
      reason: "",
      mode: "canonical",
      strategy: "canonical",
      warningDetails: null,
      titleByPath: null,
      matchedCount: 0,
      totalGroupEpisodes: 0,
      comparableCount: 0,
      titleMatchCount: 0,
      titleConflictCount: 0,
      explicitArcScheme: false,
      rangeOverflowSeasons: [],
    };
  }
  const allRows = Array.isArray(rows) ? rows : [];
  if (!allRows.length) {
    return {
      safe: true,
      reason: "",
      mode: "group-compatible",
      strategy: "group-relative",
      warningDetails: null,
      titleByPath: null,
      matchedCount: 0,
      totalGroupEpisodes: 0,
      comparableCount: 0,
      titleMatchCount: 0,
      titleConflictCount: 0,
      explicitArcScheme: false,
      rangeOverflowSeasons: [],
    };
  }
  if (
    groupDetails &&
    Array.isArray(groupDetails.seasons) &&
    groupDetails.seasons.length > 0
  ) {
    return resolveWithCanonicalGroupDetails({
      rows: allRows,
      selectedGroup,
      groupDetails,
      groupSeasons,
      originalSeasons,
      baselineTitlesByPath,
      fallbackSeason,
    });
  }
  const partCountMap = new Map();
  const partNameMap = new Map();
  for (const item of Array.isArray(groupSeasons) ? groupSeasons : []) {
    const sNum = Number(item?.season || 0);
    if (sNum <= 0) continue;
    partCountMap.set(sNum, Number(item?.episodes || 0));
    partNameMap.set(sNum, String(item?.name || "").trim());
  }
  const epMap = new Map();
  for (const res of Array.isArray(fetchedResults) ? fetchedResults : []) {
    const sNum = Number(res?.season || 0);
    const eps = Array.isArray(res?.episodes) ? res.episodes : [];
    if (sNum <= 0 || !eps.length) continue;
    const byNum = new Map();
    for (const ep of eps) byNum.set(Number(ep?.number || 0), ep);
    epMap.set(sNum, byNum);
  }

  const maxEpBySeason = new Map();
  const rowsBySeason = new Map();
  for (const row of allRows) {
    const sNum = effectiveRowSeason(row) || Number(fallbackSeason) || 1;
    const maxEp = Math.max(
      Number(row?.episode || 0),
      Number(row?.episodeEnd || 0),
    );
    maxEpBySeason.set(sNum, Math.max(maxEpBySeason.get(sNum) ?? 0, maxEp));
    const bucket = rowsBySeason.get(sNum) ?? [];
    bucket.push(row);
    rowsBySeason.set(sNum, bucket);
  }

  const rangeOverflowSeasons = [];
  for (const [sNum, maxEp] of [...maxEpBySeason.entries()].sort(
    ([a], [b]) => a - b,
  )) {
    const fetchedCount = epMap.get(sNum)?.size ?? 0;
    const partCount = partCountMap.get(sNum) ?? 0;
    const available = fetchedCount > 0 ? fetchedCount : partCount;
    if (available > 0 && maxEp > available) {
      rangeOverflowSeasons.push({ season: sNum, maxEpisode: maxEp, available });
    }
  }

  let comparableCount = 0;
  let titleMatchCount = 0;
  let titleConflictCount = 0;
  const conflictSamples = [];
  for (const row of allRows) {
    const sNum = effectiveRowSeason(row) || Number(fallbackSeason) || 1;
    const epObj = epMap.get(sNum)?.get(Number(row?.episode || 0));
    if (!epObj?.title) continue;
    const normPath = normalizeBaselinePath(row?.fullPath);
    const fromBaseline = baselineTitlesByPath?.get?.(normPath);
    const importedTitle = isComparableEpisodeTitle(fromBaseline)
      ? String(fromBaseline).trim()
      : extractImportedEpisodeTitle(row?.original, row?.episode);
    if (!isComparableEpisodeTitle(importedTitle)) continue;
    comparableCount += 1;
    if (titlesMatchForVerification(importedTitle, epObj.title)) {
      titleMatchCount += 1;
    } else {
      titleConflictCount += 1;
      if (conflictSamples.length < 2) {
        conflictSamples.push(
          `S${String(sNum).padStart(2, "0")}E${String(row.episode).padStart(2, "0")} "${importedTitle}" != "${epObj.title}"`,
        );
      }
    }
  }

  const importedSeasonsList = [...rowsBySeason.keys()].sort((a, b) => a - b);
  const explicitArcScheme =
    importedSeasonsList.length > 0 &&
    importedSeasonsList.every((sNum) => {
      const pName = partNameMap.get(sNum) || "";
      return (rowsBySeason.get(sNum) ?? []).every((row) =>
        hasExplicitGroupPartEvidence(row, sNum, pName),
      );
    });

  const groupName = String(selectedGroup?.name || "Episode Group").trim();
  const groupType = Number(selectedGroup?.type || 0);
  const groupTypeLabel = String(
    selectedGroup?.typeLabel || "Alternative",
  ).trim();

  if (rangeOverflowSeasons.length > 0) {
    const details = rangeOverflowSeasons
      .map((x) => `Season ${x.season} (ep ${x.maxEpisode} > ${x.available})`)
      .join(", ");
    const warningDetails = buildEpisodeGroupWarningDetails({
      selectedGroup,
      groupSeasons,
      importedSeasons: importedSeasonsList,
      rangeOverflowSeasons,
      conflictSamples,
      comparableCount,
      titleMatchCount,
      titleConflictCount,
      context: "load",
    });
    return {
      safe: false,
      mode: groupType === 5 ? "blocked-story-arc" : "blocked-range",
      reason: `Episode titles were not applied: imported numbering exceeds ${groupName} (${groupTypeLabel}) parts for ${details}. Existing filenames were preserved. Switch to Original Seasons or a compatible Production/Digital order.`,
      warningDetails,
      comparableCount,
      titleMatchCount,
      titleConflictCount,
      explicitArcScheme,
      rangeOverflowSeasons,
    };
  }

  if (groupType === 5) {
    if (explicitArcScheme && titleConflictCount === 0) {
      return {
        safe: true,
        reason: "",
        mode: "group-verified",
        warningDetails: null,
        comparableCount,
        titleMatchCount,
        titleConflictCount,
        explicitArcScheme,
        rangeOverflowSeasons,
      };
    }
    const minRequired =
      comparableCount === 1
        ? 1
        : Math.max(2, Math.ceil(comparableCount * 0.75));
    if (
      comparableCount > 0 &&
      titleConflictCount === 0 &&
      titleMatchCount >= minRequired
    ) {
      return {
        safe: true,
        reason: "",
        mode: "group-verified",
        warningDetails: null,
        comparableCount,
        titleMatchCount,
        titleConflictCount,
        explicitArcScheme,
        rangeOverflowSeasons,
      };
    }
    const seasonsText = importedSeasonsList
      .map((s) => `Season ${s}`)
      .join(", ");
    const detailText =
      titleConflictCount > 0
        ? `Imported titles conflict with ${groupName} (${titleMatchCount} of ${comparableCount} matched${conflictSamples.length ? `; e.g. ${conflictSamples.join("; ")}` : ""}).`
        : `Ambiguous mapping: cannot verify that ${seasonsText} files follow ${groupName}'s Story arc numbering.`;
    const warningDetails = buildEpisodeGroupWarningDetails({
      selectedGroup,
      groupSeasons,
      importedSeasons: importedSeasonsList,
      rangeOverflowSeasons,
      conflictSamples,
      comparableCount,
      titleMatchCount,
      titleConflictCount,
      context: "load",
    });
    return {
      safe: false,
      mode: "blocked-story-arc",
      reason: `Episode titles were not applied: ${detailText} Existing filenames were preserved. Switch to Original Seasons or a Production/Digital order, or use Story arc naming.`,
      warningDetails,
      comparableCount,
      titleMatchCount,
      titleConflictCount,
      explicitArcScheme,
      rangeOverflowSeasons,
    };
  }

  return {
    safe: true,
    reason: "",
    mode: "group-compatible",
    warningDetails: null,
    comparableCount,
    titleMatchCount,
    titleConflictCount,
    explicitArcScheme,
    rangeOverflowSeasons,
  };
}

export async function executeTMDBEpisodeGroupTitleLoad({
  rows,
  providerName,
  selectedGroup = null,
  groupSeasons = [],
  originalSeasons = [],
  baselineTitlesByPath = null,
  fallbackSeason = 1,
  fetchGroup,
  applyAbsolutes = (nextRows) => nextRows,
  buildPreview,
  isCurrent = () => true,
} = {}) {
  if (providerName !== "TheMovieDB" || !selectedGroup) {
    return { handled: false, cancelled: false, safe: true };
  }
  const groupDetails = await fetchGroup();
  if (!isCurrent()) {
    return { handled: true, cancelled: true, safe: false };
  }
  const mapping = evaluateEpisodeGroupTitleLoadSafety({
    rows,
    selectedGroup,
    groupDetails,
    groupSeasons,
    originalSeasons,
    baselineTitlesByPath,
    fallbackSeason,
  });
  if (!mapping.safe) {
    const warningDetails = mapping.warningDetails ?? null;
    return {
      handled: true,
      cancelled: false,
      safe: false,
      mapping,
      warningDetails,
      status: warningDetails?.shortStatus ?? mapping.reason,
      diagnosticReason: warningDetails?.diagnosticText ?? mapping.reason,
    };
  }
  const titleByPath = mapping.titleByPath ?? new Map();
  const isCanonicalRemap =
    mapping.strategy === "direct-canonical" ||
    mapping.strategy === "canonical-sequence";
  const updated = (Array.isArray(rows) ? rows : []).map((row) => {
    if (row.included === false) return row;
    const mappedTitle = titleByPath.get(normalizeBaselinePath(row.fullPath));
    if (!mappedTitle) return row;
    return {
      ...row,
      episodeTitle: mappedTitle,
      ...(isCanonicalRemap && row.absoluteEpisodeSource !== "filename"
        ? { absoluteEpisode: undefined, absoluteEpisodeSource: undefined }
        : {}),
    };
  });
  const absoluteRows = isCanonicalRemap ? updated : applyAbsolutes(updated);
  const preview = await buildPreview(absoluteRows);
  if (!isCurrent()) {
    return { handled: true, cancelled: true, safe: false };
  }
  const previewRows = Array.isArray(preview) ? preview : absoluteRows;
  const previewByPath = new Map(
    previewRows.map((row, index) => {
      const sourceRow = absoluteRows[index];
      if (sourceRow?.included === false) {
        return [row.fullPath, sourceRow];
      }
      return [
        row.fullPath,
        {
          ...row,
          episodeTitle:
            sourceRow?.episodeTitle ||
            row.episodeTitle ||
            `Episode ${row.episode}`,
        },
      ];
    }),
  );
  const matched = mapping.matchedCount ?? 0;
  const loaded = mapping.totalGroupEpisodes ?? matched;
  const groupName = String(selectedGroup?.name || "Episode Group").trim();
  const status = isCanonicalRemap
    ? `Loaded ${loaded} titles from ${providerName} (${groupName}, canonical identity); matched ${matched} files.`
    : `Loaded ${loaded} titles from ${providerName} (${groupName}); matched ${matched} files.`;
  return {
    handled: true,
    cancelled: false,
    safe: true,
    mapping,
    previewByPath,
    matched,
    loaded,
    isCanonicalRemap,
    status,
  };
}

function formatSourceSeasonsTag(seasons) {
  const sorted = [
    ...new Set(
      (Array.isArray(seasons) ? seasons : []).map(Number).filter((s) => s > 0),
    ),
  ].sort((a, b) => a - b);
  if (!sorted.length) return "";
  const fmt = (n) => `S${String(n).padStart(2, "0")}`;
  if (sorted.length === 1) return fmt(sorted[0]);
  const contiguous = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  if (contiguous && sorted.length >= 2) {
    return `${fmt(sorted[0])}–${fmt(sorted[sorted.length - 1])}`;
  }
  return sorted.map(fmt).join(", ");
}

const SEASON_NAMED_PART_RX =
  /^(?:season|temporada|saison|staffel|stagione|seizoen|sezon|säsong|sesong|kausi|mùa|сезон|シーズン)\s*0*\d+(?:\s*[:\-–]\s*.+)?$/i;

const GENERIC_NON_ARC_LABEL_RX =
  /^(?:season|seasons|special|specials|part|parts|parte|partes|partie|volume|vol|cour|book|chapter|temporada|saison|staffel|stagione)\s*\d*$/i;

function isSeasonNamedPart(name) {
  return SEASON_NAMED_PART_RX.test(String(name || "").trim());
}

function isDescriptiveArcLabel(name) {
  const norm = normalizeComparableTitle(name);
  return norm.length >= 4 && !GENERIC_NON_ARC_LABEL_RX.test(norm);
}

export function classifyEpisodeGroupPartLabelMode({
  selectedGroup = null,
  groupDetails = null,
  originalSeasons = [],
  mappingStrategy = "none",
  buckets = null,
  explicitArcScheme = false,
} = {}) {
  // Presentation-only classification derived from structure and part naming (never solely TMDB group type).
  if (!selectedGroup || selectedGroup.id === "original") return "season";
  const regularParts = (
    Array.isArray(groupDetails?.seasons) ? groupDetails.seasons : []
  ).filter((sb) => Number(sb?.summary?.season || 0) > 0);
  if (!regularParts.length) return "season";
  if (regularParts.some((sb) => isSeasonNamedPart(sb?.summary?.name))) {
    return "season";
  }

  let strictlyOneToOneWithLocal = false;
  let hasSharedLocalSeason = false;
  if (buckets instanceof Map && buckets.size > 0) {
    const usedLocalSeasons = new Set();
    strictlyOneToOneWithLocal = true;
    for (const [partSeason, entry] of buckets.entries()) {
      if (!entry || entry.total === 0) continue;
      const srcs = [...entry.sources];
      if (
        srcs.length !== 1 ||
        srcs[0] !== partSeason ||
        usedLocalSeasons.has(srcs[0])
      ) {
        strictlyOneToOneWithLocal = false;
      }
      for (const s of srcs) {
        if (usedLocalSeasons.has(s)) hasSharedLocalSeason = true;
        usedLocalSeasons.add(s);
      }
    }
  }

  const descriptiveCount = regularParts.filter((sb) =>
    isDescriptiveArcLabel(sb?.summary?.name),
  ).length;
  const mostlyDescriptive =
    descriptiveCount >= Math.ceil(regularParts.length * 0.7);
  if (!mostlyDescriptive) return "season";

  const validOrigSeasons = (
    Array.isArray(originalSeasons) ? originalSeasons : []
  ).filter((s) => Number(s?.season || 0) > 0 && Number(s?.episodes || 0) > 0);
  const splitsCanonical =
    regularParts.length > Math.max(1, validOrigSeasons.length);

  if (hasSharedLocalSeason) return "part";
  if (
    (mappingStrategy === "canonical-sequence" ||
      mappingStrategy === "direct-canonical") &&
    splitsCanonical
  ) {
    return "part";
  }
  if (
    mappingStrategy === "group-relative" &&
    explicitArcScheme &&
    splitsCanonical
  ) {
    return "part";
  }
  if (
    mappingStrategy === "group-relative" &&
    !strictlyOneToOneWithLocal &&
    splitsCanonical
  ) {
    return "part";
  }
  if (mappingStrategy === "blocked" && splitsCanonical) {
    return "part";
  }
  return "season";
}

export function formatSeasonSecondaryLine({
  displayName = "",
  unitLabel = "Season",
  number = 1,
  year = "",
  episodesText = "",
} = {}) {
  const prefix = `${unitLabel} ${number}`;
  const omitPrefix =
    String(displayName).trim().toLowerCase() === prefix.toLowerCase();
  return [omitPrefix ? "" : prefix, year, episodesText]
    .filter(Boolean)
    .join(" · ");
}

export function buildSeasonPartMappingSummary({
  rows,
  selectedGroup = null,
  groupDetails = null,
  groupSeasons = [],
  originalSeasons = [],
  baselineTitlesByPath = null,
  fallbackSeason = 1,
} = {}) {
  const empty = {
    verified: false,
    hidePhantomSeasons: false,
    strategy: "none",
    partLabelMode: "season",
    labels: null,
    hasFiles: null,
  };
  const allRows = Array.isArray(rows) ? rows : [];
  if (
    !selectedGroup ||
    !groupDetails ||
    !Array.isArray(groupDetails.seasons) ||
    !groupDetails.seasons.length ||
    !allRows.length
  ) {
    return empty;
  }
  // Evaluate across all imported rows (marked included for display mapping only)
  // so unchecking one file produces "58 of 59 files mapped" / "7 of 8 files mapped"
  // without weakening Load episode titles safety checks.
  const allIncluded = allRows.map((row) => ({ ...row, included: true }));
  const mapping = evaluateEpisodeGroupTitleLoadSafety({
    rows: allIncluded,
    selectedGroup,
    groupDetails,
    groupSeasons,
    originalSeasons,
    baselineTitlesByPath,
    fallbackSeason,
  });
  const structuralPartLabelMode = classifyEpisodeGroupPartLabelMode({
    selectedGroup,
    groupDetails,
    originalSeasons,
    mappingStrategy: "blocked",
    buckets: null,
    explicitArcScheme: Boolean(mapping.explicitArcScheme),
  });
  const validOrigCount = (
    Array.isArray(originalSeasons) ? originalSeasons : []
  ).filter(
    (s) => Number(s?.season || 0) > 0 && Number(s?.episodes || 0) > 0,
  ).length;
  const groupSplitsOrMergesCanonical =
    selectedGroup.id !== "original" &&
    validOrigCount > 0 &&
    groupDetails.seasons.filter((sb) => Number(sb?.summary?.season || 0) > 0)
      .length !== validOrigCount;
  if (!mapping.safe || !mapping.partByPath) {
    if (structuralPartLabelMode === "part" || groupSplitsOrMergesCanonical) {
      const realPartsUnverified = groupDetails.seasons
        .map((sb) => Number(sb?.summary?.season || 0))
        .filter((n) => n > 0);
      const unverifiedLabels = {};
      const unverifiedHasFiles = {};
      for (const pNum of realPartsUnverified) {
        unverifiedHasFiles[pNum] = false;
        unverifiedLabels[pNum] = "Unverified mapping";
      }
      return {
        verified: false,
        hidePhantomSeasons: false,
        strategy: "none",
        partLabelMode: structuralPartLabelMode,
        labels: unverifiedLabels,
        hasFiles: unverifiedHasFiles,
      };
    }
    return empty;
  }

  const realParts = new Set(
    groupDetails.seasons
      .map((sb) => Number(sb?.summary?.season || 0))
      .filter((n) => n > 0),
  );
  const buckets = new Map();
  let mappedTotal = 0;
  for (const row of allRows) {
    const partSeason = mapping.partByPath.get(
      normalizeBaselinePath(row?.fullPath),
    );
    if (!partSeason || !realParts.has(partSeason)) continue;
    mappedTotal += 1;
    const entry = buckets.get(partSeason) ?? {
      total: 0,
      selected: 0,
      sources: new Set(),
    };
    entry.total += 1;
    if (row?.included !== false) entry.selected += 1;
    const srcSeason = effectiveRowSeason(row);
    if (srcSeason > 0) entry.sources.add(srcSeason);
    buckets.set(partSeason, entry);
  }
  if (mappedTotal !== allRows.length) return empty;

  const labels = {};
  const hasFiles = {};
  for (const partSeason of realParts) {
    const entry = buckets.get(partSeason);
    if (!entry || entry.total === 0) {
      hasFiles[partSeason] = false;
      labels[partSeason] = "No local files";
      continue;
    }
    hasFiles[partSeason] = true;
    const srcList = [...entry.sources].sort((a, b) => a - b);
    const isDirectOneToOne =
      mapping.strategy === "group-relative" &&
      srcList.length === 1 &&
      srcList[0] === partSeason;
    if (isDirectOneToOne) {
      labels[partSeason] =
        entry.selected === entry.total
          ? `${entry.selected} file${entry.selected === 1 ? "" : "s"} selected`
          : `${entry.selected} of ${entry.total} files selected`;
    } else {
      const tag = formatSourceSeasonsTag(srcList);
      const countText =
        entry.selected === entry.total
          ? `${entry.selected} file${entry.selected === 1 ? "" : "s"} mapped`
          : `${entry.selected} of ${entry.total} files mapped`;
      labels[partSeason] = tag ? `${countText} (${tag})` : countText;
    }
  }
  const partLabelMode = classifyEpisodeGroupPartLabelMode({
    selectedGroup,
    groupDetails,
    originalSeasons,
    mappingStrategy: mapping.strategy || "group-relative",
    buckets,
    explicitArcScheme: Boolean(mapping.explicitArcScheme),
  });
  return {
    verified: true,
    hidePhantomSeasons: true,
    strategy: mapping.strategy || "group-relative",
    partLabelMode,
    labels,
    hasFiles,
  };
}

export const EMPTY_ACTIVE_GROUP_DETAILS_STATE = Object.freeze({
  requestKey: "",
  provider: "",
  showId: "",
  showKey: "",
  groupId: "",
  credentialEpoch: 0,
  refreshNonce: 0,
  status: "idle",
  details: null,
  error: "",
});

export function buildActiveGroupDetailsRequestKey({
  provider = "",
  showId = "",
  groupId = "",
  credentialEpoch = 0,
  refreshNonce = 0,
} = {}) {
  const cleanProvider = String(provider || "").trim();
  const cleanShowId = String(showId || "").trim();
  const cleanGroupId = String(groupId || "").trim();
  if (!cleanProvider || !cleanShowId || !cleanGroupId) return "";
  return `${cleanProvider}:${cleanShowId}:${cleanGroupId}:c${Number(credentialEpoch || 0)}:r${Number(refreshNonce || 0)}`;
}

export function createActiveGroupDetailsCoordinator(onStateChange = () => {}) {
  let state = EMPTY_ACTIVE_GROUP_DETAILS_STATE;
  let desiredKey = "";
  const inFlightByKey = new Map();

  const emit = (nextState) => {
    state = nextState;
    onStateChange(nextState);
    return nextState;
  };

  return {
    getState() {
      return state;
    },
    reset() {
      desiredKey = "";
      inFlightByKey.clear();
      if (state.status !== "idle" || state.requestKey || state.details) {
        return emit(EMPTY_ACTIVE_GROUP_DETAILS_STATE);
      }
      return state;
    },
    seedReady({
      provider = "",
      showId = "",
      showKey = "",
      groupId = "",
      credentialEpoch = 0,
      refreshNonce = 0,
      details = null,
    } = {}) {
      const requestKey = buildActiveGroupDetailsRequestKey({
        provider,
        showId,
        groupId,
        credentialEpoch,
        refreshNonce,
      });
      desiredKey = requestKey;
      inFlightByKey.delete(requestKey);
      return emit({
        requestKey,
        provider,
        showId,
        showKey,
        groupId,
        credentialEpoch,
        refreshNonce,
        status: "ready",
        details: details ?? null,
        error: "",
      });
    },
    seedError({
      provider = "",
      showId = "",
      showKey = "",
      groupId = "",
      credentialEpoch = 0,
      refreshNonce = 0,
      error = "Request failed",
    } = {}) {
      const requestKey = buildActiveGroupDetailsRequestKey({
        provider,
        showId,
        groupId,
        credentialEpoch,
        refreshNonce,
      });
      desiredKey = requestKey;
      inFlightByKey.delete(requestKey);
      return emit({
        requestKey,
        provider,
        showId,
        showKey,
        groupId,
        credentialEpoch,
        refreshNonce,
        status: "error",
        details: null,
        error: String(error || "Request failed"),
      });
    },
    ensure({
      provider = "",
      showId = "",
      showKey = "",
      groupId = "",
      credentialEpoch = 0,
      refreshNonce = 0,
      fetcher,
    } = {}) {
      const targetKey = buildActiveGroupDetailsRequestKey({
        provider,
        showId,
        groupId,
        credentialEpoch,
        refreshNonce,
      });
      if (!targetKey) {
        desiredKey = "";
        inFlightByKey.clear();
        if (state.status !== "idle" || state.requestKey || state.details) {
          emit(EMPTY_ACTIVE_GROUP_DETAILS_STATE);
        }
        return Promise.resolve(state);
      }
      desiredKey = targetKey;
      if (
        state.requestKey === targetKey &&
        (state.status === "ready" || state.status === "error")
      ) {
        return Promise.resolve(state);
      }
      const existing = inFlightByKey.get(targetKey);
      if (existing) {
        return existing.promise;
      }
      emit({
        requestKey: targetKey,
        provider,
        showId,
        showKey,
        groupId,
        credentialEpoch,
        refreshNonce,
        status: "loading",
        details: null,
        error: "",
      });
      const entry = { promise: null };
      let fetchPromise;
      try {
        fetchPromise = Promise.resolve(fetcher());
      } catch (syncErr) {
        fetchPromise = Promise.reject(syncErr);
      }
      const promise = fetchPromise.then(
        (details) => {
          if (inFlightByKey.get(targetKey) === entry) {
            inFlightByKey.delete(targetKey);
          }
          if (desiredKey !== targetKey) return state;
          return emit({
            requestKey: targetKey,
            provider,
            showId,
            showKey,
            groupId,
            credentialEpoch,
            refreshNonce,
            status: "ready",
            details: details ?? null,
            error: "",
          });
        },
        (err) => {
          if (inFlightByKey.get(targetKey) === entry) {
            inFlightByKey.delete(targetKey);
          }
          if (desiredKey !== targetKey) return state;
          return emit({
            requestKey: targetKey,
            provider,
            showId,
            showKey,
            groupId,
            credentialEpoch,
            refreshNonce,
            status: "error",
            details: null,
            error: String(err?.message || err || "Request failed"),
          });
        },
      );
      entry.promise = promise;
      inFlightByKey.set(targetKey, entry);
      return promise;
    },
  };
}

export function resolveFocusedSeasonHasFiles(
  focusedSeason,
  mappingSummary = null,
  detectedCounts = {},
) {
  const s = Math.max(1, Number(focusedSeason || 1));
  if (
    mappingSummary?.verified &&
    mappingSummary?.hasFiles &&
    Object.prototype.hasOwnProperty.call(mappingSummary.hasFiles, s)
  ) {
    return Boolean(mappingSummary.hasFiles[s]);
  }
  return Number(detectedCounts?.[s] ?? 0) > 0;
}

export async function runTMDBTitleLoadBranch({
  rows,
  episodeProvider,
  episodeShowId,
  activeGroupSummary = null,
  activeGroupSeasons = [],
  activeOriginalSeasons = [],
  canonicalOriginalSeasons = [],
  allImportedSeasons = null,
  baselineTitlesByPath = null,
  fallbackSeason = 1,
  loadCanonicalSeason1Episodes,
  loadShowEpisodeGroup,
  applyAbsolutes = (nextRows) => nextRows,
  buildPreview,
  isCurrentOriginal = () => true,
  isCurrentGroup = () => true,
  loadStandardSeasons,
  onApplyRows,
  onDiagnostic,
  onSuccessSound,
  onErrorSound,
} = {}) {
  const allRows = Array.isArray(rows) ? rows : [];
  const importedSeasons = Array.isArray(allImportedSeasons)
    ? allImportedSeasons
    : [
        ...new Set(
          allRows.map((row) => effectiveRowSeason(row)).filter((s) => s > 0),
        ),
      ].sort((a, b) => a - b);

  const needsCanonicalSingleSeasonSequence =
    importedSeasons.length >= 2 || importedSeasons.some((s) => s > 1);
  if (
    episodeProvider === "TheMovieDB" &&
    !activeGroupSummary &&
    needsCanonicalSingleSeasonSequence &&
    Array.isArray(canonicalOriginalSeasons) &&
    canonicalOriginalSeasons.length === 1 &&
    Number(canonicalOriginalSeasons[0].season) === 1 &&
    Number(canonicalOriginalSeasons[0].episodes) > 0
  ) {
    const origSummary = {
      id: "original",
      name: "Original Seasons",
      type: 1,
      typeLabel: "Original air date",
      groupCount: 1,
      episodeCount: Number(canonicalOriginalSeasons[0].episodes),
    };
    const origResult = await executeTMDBEpisodeGroupTitleLoad({
      rows: allRows,
      providerName: episodeProvider,
      selectedGroup: origSummary,
      groupSeasons: canonicalOriginalSeasons,
      originalSeasons: canonicalOriginalSeasons,
      baselineTitlesByPath,
      fallbackSeason,
      fetchGroup: async () => {
        const loaded = await loadCanonicalSeason1Episodes();
        const eps = Array.isArray(loaded) ? loaded : [];
        return {
          provider: episodeProvider,
          id: episodeShowId,
          groupId: "original",
          name: "Original Seasons",
          type: 1,
          typeLabel: "Original air date",
          seasons: [
            {
              summary: {
                season: 1,
                name: "Season 1",
                episodeCount: eps.length,
                episodeCountProvisional: false,
                premiereDate: "",
                endDate: "",
              },
              episodes: eps.map((ep) => ({
                id: String(ep.id || ep.number),
                season: 1,
                number: Number(ep.number),
                originalSeason: 1,
                originalEpisode: Number(ep.number),
                title: String(ep.title || ""),
                provider: episodeProvider,
              })),
            },
          ],
        };
      },
      buildPreview,
      isCurrent: isCurrentOriginal,
    });
    if (origResult.cancelled) {
      return {
        action: "cancelled",
        completionStatus: null,
        completionWarningDetails: null,
      };
    }
    if (origResult.handled) {
      if (!origResult.safe) {
        onDiagnostic?.(origResult.diagnosticReason);
        onErrorSound?.();
        return {
          action: "blocked",
          completionStatus: origResult.status,
          completionWarningDetails: origResult.warningDetails ?? null,
        };
      }
      onApplyRows?.(origResult.previewByPath);
      onSuccessSound?.();
      return {
        action: "applied",
        completionStatus: origResult.status,
        completionWarningDetails: null,
      };
    }
  }

  if (episodeProvider === "TheMovieDB" && activeGroupSummary) {
    const groupResult = await executeTMDBEpisodeGroupTitleLoad({
      rows: allRows,
      providerName: episodeProvider,
      selectedGroup: activeGroupSummary,
      groupSeasons: activeGroupSeasons,
      originalSeasons: activeOriginalSeasons,
      baselineTitlesByPath,
      fallbackSeason,
      fetchGroup: loadShowEpisodeGroup,
      applyAbsolutes,
      buildPreview,
      isCurrent: isCurrentGroup,
    });
    if (groupResult.cancelled) {
      return {
        action: "cancelled",
        completionStatus: null,
        completionWarningDetails: null,
      };
    }
    if (groupResult.handled) {
      if (!groupResult.safe) {
        onDiagnostic?.(groupResult.diagnosticReason);
        onErrorSound?.();
        return {
          action: "blocked",
          completionStatus: groupResult.status,
          completionWarningDetails: groupResult.warningDetails ?? null,
        };
      }
      onApplyRows?.(groupResult.previewByPath);
      onSuccessSound?.();
      return {
        action: "applied",
        completionStatus: groupResult.status,
        completionWarningDetails: null,
      };
    }
  }

  await loadStandardSeasons?.();
  return {
    action: "standard",
    completionStatus: null,
    completionWarningDetails: null,
  };
}

export function shouldDeferTMDBSeasonMismatchForEpisodeGroups({
  provider = "",
  originalSeasons = [],
  groups = [],
  seasonNumbers = [],
  hasExplicitEvidence = false,
  nextSeason = 1,
} = {}) {
  if (provider !== "TheMovieDB" || !hasExplicitEvidence) return false;
  const importedList = (Array.isArray(seasonNumbers) ? seasonNumbers : [])
    .map(Number)
    .filter((s) => s > 0);
  if (!importedList.length) return false;
  const maxImported = Math.max(...importedList);
  if (maxImported < 2) return false;
  const validOrig = (
    Array.isArray(originalSeasons) ? originalSeasons : []
  ).filter((s) => Number(s?.season || 0) > 0 && Number(s?.episodes || 0) > 0);
  if (validOrig.length !== 1 || Number(validOrig[0].season) !== 1) {
    return false;
  }
  if (Number(nextSeason || 1) !== 1) return false;
  const groupList = Array.isArray(groups) ? groups : [];
  return groupList.some(
    (g) =>
      Number(g?.groupCount || 0) >= maxImported &&
      Number(g?.episodeCount || 0) > 0,
  );
}

export function isVerifiedMappedSeasonTarget(
  targetSeason,
  mappingSummary = null,
) {
  const s = Math.max(1, Number(targetSeason || 1));
  return Boolean(
    mappingSummary?.verified &&
    mappingSummary?.hasFiles &&
    Object.prototype.hasOwnProperty.call(mappingSummary.hasFiles, s) &&
    mappingSummary.hasFiles[s],
  );
}

export function resolvePreferredMappedSeason(
  requestedSeason,
  mappingSummary = null,
  seasonDetails = [],
) {
  const baseSeason = Math.max(1, Number(requestedSeason || 1));
  if (
    mappingSummary?.verified &&
    mappingSummary?.hidePhantomSeasons &&
    mappingSummary?.hasFiles
  ) {
    if (isVerifiedMappedSeasonTarget(baseSeason, mappingSummary)) {
      return baseSeason;
    }
    const mappedParts = Object.entries(mappingSummary.hasFiles)
      .filter(([, has]) => Boolean(has))
      .map(([k]) => Number(k))
      .filter((n) => n > 0)
      .sort((a, b) => a - b);
    if (mappedParts.length > 0) {
      return mappedParts[0];
    }
  }
  const valid = (Array.isArray(seasonDetails) ? seasonDetails : []).filter(
    (item) => Number(item?.season || 0) >= 1,
  );
  if (
    mappingSummary?.verified &&
    mappingSummary?.hidePhantomSeasons &&
    valid.length > 0 &&
    !valid.some((item) => Number(item.season) === baseSeason)
  ) {
    return Math.max(1, Number(valid[0].season || 1));
  }
  return baseSeason;
}

export function buildCanonicalEpisodeDisplayMap(
  groupDetails = null,
  originalSeasons = [],
) {
  const result = new Map();
  const validOrigSeasons = (
    Array.isArray(originalSeasons) ? originalSeasons : []
  )
    .filter((s) => Number(s?.season || 0) > 0)
    .map((s) => ({
      season: Number(s.season),
      episodes: Number(s?.episodes ?? s?.episodeCount ?? 0),
    }))
    .filter((s) => s.episodes > 0)
    .sort((a, b) => a.season - b.season);

  // Only remap Episode Group card badges for multi-season canonical shows (e.g. AoT S01..S04).
  // Single-season canonical shows (e.g. JJK S01=59) keep their group-relative badges (e.g. S02E01).
  if (validOrigSeasons.length < 2) return result;

  const seasonsArr = (
    Array.isArray(groupDetails?.seasons) ? groupDetails.seasons : []
  ).filter((sb) => Number(sb?.summary?.season || 0) > 0);
  if (!seasonsArr.length) return result;

  const sortedParts = [...seasonsArr].sort(
    (a, b) => Number(a.summary.season) - Number(b.summary.season),
  );
  const byCanonical = new Map();
  const idCounts = new Map();
  const flattenedRegular = [];
  let missingCanonicalCount = 0;

  for (const sb of sortedParts) {
    const epsSorted = [...(Array.isArray(sb.episodes) ? sb.episodes : [])].sort(
      (a, b) => Number(a?.number || 0) - Number(b?.number || 0),
    );
    for (const ep of epsSorted) {
      flattenedRegular.push(ep);
      const epId = String(ep?.id || "").trim();
      if (epId) idCounts.set(epId, (idCounts.get(epId) ?? 0) + 1);
      if (isValidCanonicalIdentity(ep)) {
        const key = `${Number(ep.originalSeason)}:${Number(ep.originalEpisode)}`;
        const bucket = byCanonical.get(key) ?? [];
        bucket.push(ep);
        byCanonical.set(key, bucket);
      } else {
        missingCanonicalCount += 1;
      }
    }
  }

  const hasDuplicateCanonical = [...byCanonical.values()].some(
    (list) => list.length > 1,
  );
  const hasDuplicateIds = [...idCounts.values()].some((c) => c > 1);
  if (
    missingCanonicalCount > 0 ||
    hasDuplicateCanonical ||
    hasDuplicateIds ||
    !flattenedRegular.length
  ) {
    return result;
  }

  const totalCanonicalRegularEps = validOrigSeasons.reduce(
    (sum, s) => sum + s.episodes,
    0,
  );
  const uniqueRegularCanonicalCount = [...byCanonical.entries()].filter(
    ([k, list]) => !k.startsWith("0:") && list.length === 1,
  ).length;
  const lastCanonSeasonObj = validOrigSeasons[validOrigSeasons.length - 1];
  const lastCanonSeason = lastCanonSeasonObj.season;
  const lastCanonSeasonMaxEp = lastCanonSeasonObj.episodes;

  const tailByCanonKey = new Map();
  if (uniqueRegularCanonicalCount === totalCanonicalRegularEps) {
    const endKey = `${lastCanonSeason}:${lastCanonSeasonMaxEp}`;
    const idxLast = flattenedRegular.findIndex(
      (ep) =>
        `${Number(ep.originalSeason)}:${Number(ep.originalEpisode)}` === endKey,
    );
    if (idxLast >= 0) {
      let prevTailOrigEp = 0;
      let offset = 1;
      for (let i = idxLast + 1; i < flattenedRegular.length; i += 1) {
        const tailEp = flattenedRegular[i];
        if (Number(tailEp.originalSeason) !== 0) break;
        const origEpNum = Number(tailEp.originalEpisode);
        if (origEpNum <= 0) break;
        if (prevTailOrigEp > 0 && origEpNum !== prevTailOrigEp + 1) break;
        tailByCanonKey.set(`0:${origEpNum}`, {
          season: lastCanonSeason,
          number: lastCanonSeasonMaxEp + offset,
        });
        prevTailOrigEp = origEpNum;
        offset += 1;
      }
    }
  }

  for (const ep of flattenedRegular) {
    const origS = Number(ep.originalSeason);
    const origE = Number(ep.originalEpisode);
    const epId = String(ep?.id || "").trim();
    const posKey = `pos:${Number(ep?.season || 0)}:${Number(ep?.number || 0)}`;
    const mapped =
      origS > 0 && origE > 0
        ? { season: origS, number: origE }
        : (tailByCanonKey.get(`${origS}:${origE}`) ?? null);
    if (!mapped) continue;
    if (epId) result.set(`id:${epId}`, mapped);
    result.set(posKey, mapped);
  }
  return result;
}

export function resolveEpisodeGroupCardBadges({
  episode,
  selectedSeason = 1,
  hasActiveEpisodeGroup = false,
  originalSeasons = [],
  canonicalDisplayMap = null,
} = {}) {
  const rawSeason = Number(episode?.season ?? selectedSeason ?? 1);
  const rawNumber = Number(episode?.number || 0);
  if (rawNumber <= 0) {
    return { badge: "Special", canonicalLabel: "" };
  }
  const origSeason =
    episode?.originalSeason != null ? Number(episode.originalSeason) : null;
  const origEpisode =
    episode?.originalEpisode != null ? Number(episode.originalEpisode) : null;
  const hasCanonical =
    origSeason != null &&
    Number.isInteger(origSeason) &&
    origSeason >= 0 &&
    origEpisode != null &&
    Number.isInteger(origEpisode) &&
    origEpisode > 0;

  let displaySeason = rawSeason;
  let displayNumber = rawNumber;

  if (hasActiveEpisodeGroup && hasCanonical) {
    const epId = String(episode?.id || "").trim();
    if (canonicalDisplayMap instanceof Map) {
      const fromMap =
        (epId ? canonicalDisplayMap.get(`id:${epId}`) : null) ??
        canonicalDisplayMap.get(`pos:${rawSeason}:${rawNumber}`) ??
        null;
      if (fromMap) {
        displaySeason = fromMap.season;
        displayNumber = fromMap.number;
      }
    } else {
      const validOrigCount = (
        Array.isArray(originalSeasons) ? originalSeasons : []
      ).filter(
        (s) =>
          Number(s?.season || 0) > 0 &&
          Number(s?.episodes ?? s?.episodeCount ?? 0) > 0,
      ).length;
      if (validOrigCount >= 2 && origSeason > 0 && origEpisode > 0) {
        displaySeason = origSeason;
        displayNumber = origEpisode;
      }
    }
  }

  const fmt = (s, n) =>
    `S${String(s).padStart(2, "0")}E${String(n).padStart(2, "0")}`;
  const badge = fmt(displaySeason, displayNumber);
  const hasCanonicalMismatch =
    hasCanonical &&
    (origSeason !== displaySeason || origEpisode !== displayNumber);
  const canonicalLabel = hasCanonicalMismatch
    ? `TMDB ${fmt(origSeason, origEpisode)}`
    : "";
  return { badge, canonicalLabel };
}

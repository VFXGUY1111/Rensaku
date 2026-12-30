const ANIME_RELATION_PRIORITY = [
  "PREQUEL",
  "SEQUEL",
  "PARENT",
  "PARENT_STORY",
  "FULL_STORY",
  "SIDE_STORY",
  "SPIN_OFF",
  "ALTERNATIVE",
  "ALTERNATIVE_VERSION",
  "ALTERNATIVE_SETTING",
  "CHARACTER",
  "SUMMARY",
  "COMPILATION",
  "CONTAINS",
  "OTHER",
];

const SOURCE_RELATION_PRIORITY = ["SOURCE", "ADAPTATION"];

const STATUS_DISTRIBUTION_ORDER = [
  "COMPLETED",
  "CURRENT",
  "WATCHING",
  "PLANNING",
  "PLAN_TO_WATCH",
  "PAUSED",
  "ON_HOLD",
  "DROPPED",
  "REPEATING",
];

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const COUNTRY_NAMES = {
  JP: "Japan",
  JPN: "Japan",
  KR: "South Korea",
  KOR: "South Korea",
  CN: "China",
  CHN: "China",
  TW: "Taiwan",
  TWN: "Taiwan",
  US: "United States",
  USA: "United States",
  GB: "United Kingdom",
  GBR: "United Kingdom",
  CA: "Canada",
  CAN: "Canada",
  AU: "Australia",
  AUS: "Australia",
  DE: "Germany",
  DEU: "Germany",
  FR: "France",
  FRA: "France",
  IT: "Italy",
  ITA: "Italy",
  ES: "Spain",
  ESP: "Spain",
  BR: "Brazil",
  BRA: "Brazil",
  MX: "Mexico",
  MEX: "Mexico",
  IN: "India",
  IND: "India",
  RU: "Russia",
  RUS: "Russia",
  SE: "Sweden",
  SWE: "Sweden",
  NO: "Norway",
  NOR: "Norway",
  DK: "Denmark",
  DNK: "Denmark",
  NL: "Netherlands",
  NLD: "Netherlands",
  BE: "Belgium",
  BEL: "Belgium",
  IE: "Ireland",
  IRL: "Ireland",
  NZ: "New Zealand",
  NZL: "New Zealand",
  SG: "Singapore",
  SGP: "Singapore",
  HK: "Hong Kong",
  HKG: "Hong Kong",
  TH: "Thailand",
  THA: "Thailand",
  PH: "Philippines",
  PHL: "Philippines",
  ID: "Indonesia",
  IDN: "Indonesia",
  PL: "Poland",
  POL: "Poland",
  CZ: "Czechia",
  CZE: "Czechia",
  TR: "Turkey",
  TUR: "Turkey",
  IL: "Israel",
  ISR: "Israel",
  ZA: "South Africa",
  ZAF: "South Africa",
};

const WATCH_STATUS_LABELS = {
  CURRENT: "Watching",
  WATCHING: "Watching",
  COMPLETED: "Completed",
  PLANNING: "Plan to Watch",
  PLAN_TO_WATCH: "Plan to Watch",
  PAUSED: "Paused",
  ON_HOLD: "On Hold",
  DROPPED: "Dropped",
  REPEATING: "Rewatching",
};

const STREAMING_EPISODE_PATTERN =
  /^\s*episode\s+(\d+(?:\.\d+)?)\s*(?:[-–—:]\s*(.*))?$/i;

const SYNOPSIS_SOURCE_PATTERN = /^\(\s*source\s*:[^)]+\)\s*$/i;
const SYNOPSIS_NOTE_PATTERN = /^notes?\s*:/i;

export function safeShowHttpsUrl(raw) {
  if (!raw || typeof raw !== "string") return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" || !parsed.hostname) return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function formatShowEnumLabel(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  const upper = trimmed.toUpperCase();
  if (upper === "TV" || upper === "OVA" || upper === "ONA") return upper;
  if (upper === "TV_SHORT") return "TV Short";
  return upper
    .toLowerCase()
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function formatWatchStatusLabel(status) {
  const upper = String(status || "")
    .trim()
    .toUpperCase();
  if (!upper) return "";
  return WATCH_STATUS_LABELS[upper] || formatShowEnumLabel(upper);
}

export function sortStatusDistribution(buckets) {
  const list = Array.isArray(buckets) ? buckets : [];
  const rankOf = (status) => {
    const idx = STATUS_DISTRIBUTION_ORDER.indexOf(
      String(status || "")
        .trim()
        .toUpperCase(),
    );
    return idx === -1 ? STATUS_DISTRIBUTION_ORDER.length : idx;
  };
  return [...list].sort((a, b) => rankOf(a?.status) - rankOf(b?.status));
}

export function formatCountryOfOrigin(code) {
  const trimmed = String(code || "").trim();
  if (!trimmed) return "";
  const upper = trimmed.toUpperCase();
  if (COUNTRY_NAMES[upper]) return COUNTRY_NAMES[upper];
  if (trimmed.length <= 3 && /^[A-Za-z]+$/.test(trimmed)) return upper;
  return trimmed;
}

export function formatDisplayDate(iso) {
  const trimmed = String(iso || "").trim();
  if (!trimmed) return "";
  const match = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(trimmed);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : 0;
  const day = match[3] ? Number(match[3]) : 0;
  if (month >= 1 && month <= 12) {
    const monthName = MONTHS_SHORT[month - 1];
    if (day >= 1 && day <= 31) {
      return `${monthName} ${day}, ${year}`;
    }
    return `${monthName} ${year}`;
  }
  return String(year);
}

export function formatDateRange(startDate, endDate) {
  const start = formatDisplayDate(startDate);
  const end = formatDisplayDate(endDate);
  if (start && end && start !== end) return `${start} – ${end}`;
  return start || end || "";
}

export function formatUnixDate(unixSeconds) {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return "";
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const monthName = MONTHS_SHORT[date.getUTCMonth()];
  return `${monthName} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

export function formatUnixUTCTimestamp(unixSeconds) {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return "";
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const pad2 = (n) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`;
}

export function splitSynopsisParagraphs(description) {
  if (!description || typeof description !== "string") return [];
  return description
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((part) => part.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}

export function splitSynopsisContent(description) {
  const all = splitSynopsisParagraphs(description);
  const body = [];
  const notes = [];
  for (const paragraph of all) {
    if (
      SYNOPSIS_SOURCE_PATTERN.test(paragraph) ||
      SYNOPSIS_NOTE_PATTERN.test(paragraph)
    ) {
      notes.push(paragraph);
    } else {
      body.push(paragraph);
    }
  }
  const totalBodyChars = body.reduce((sum, p) => sum + p.length, 0);
  const previewParagraphs = body.slice(0, 3);
  const previewChars = previewParagraphs.reduce((sum, p) => sum + p.length, 0);
  const hiddenChars = totalBodyChars - previewChars;
  const shouldCollapse =
    body.length > 3 && totalBodyChars > 1150 && hiddenChars > 260;

  return {
    body,
    notes,
    previewParagraphs: shouldCollapse ? previewParagraphs : body,
    shouldCollapse,
  };
}

export function splitSpoilerTags(tags) {
  const list = Array.isArray(tags) ? tags : [];
  const safe = [];
  const spoilers = [];
  for (const tag of list) {
    if (!tag || !tag.name) continue;
    if (tag.isSpoiler) spoilers.push(tag);
    else safe.push(tag);
  }
  return { safe, spoilers };
}

export function selectVisibleTags(tags, showSpoilers, safeLimit = 18) {
  const { safe, spoilers } = splitSpoilerTags(tags);
  const visibleSafe = safe.slice(0, safeLimit);
  return {
    visible: showSpoilers ? [...visibleSafe, ...spoilers] : visibleSafe,
    safeCount: safe.length,
    spoilerCount: spoilers.length,
    hiddenSafeCount: Math.max(0, safe.length - visibleSafe.length),
  };
}

export function formatShowSeasonYear(season, seasonYear, startDate) {
  const formattedSeason = formatShowEnumLabel(season);
  const year =
    Number(seasonYear) > 0
      ? String(seasonYear)
      : typeof startDate === "string" && startDate.length >= 4
        ? startDate.slice(0, 4)
        : "";
  if (formattedSeason && year) return `${formattedSeason} ${year}`;
  return year || formattedSeason || "";
}

export function formatRankingParts(ranking) {
  if (!ranking || !ranking.rank) return { headline: "", scope: "" };
  const kind =
    ranking.type === "RATED"
      ? "Highest Rated"
      : ranking.type === "POPULAR"
        ? "Most Popular"
        : formatShowEnumLabel(ranking.type);
  const format = formatShowEnumLabel(ranking.format);
  const period = ranking.allTime
    ? "All-Time"
    : formatShowSeasonYear(ranking.season, ranking.year, "");
  return {
    headline: `#${ranking.rank} ${kind}`,
    scope: [format, period].filter(Boolean).join(" · "),
  };
}

export function formatRankingSummary(ranking) {
  const { headline, scope } = formatRankingParts(ranking);
  if (!headline) return "";
  return scope ? `${headline} · ${scope}` : headline;
}

export function formatNextAiringSummary(nextAiring, nowMs = Date.now()) {
  if (
    !nextAiring ||
    !Number.isFinite(nextAiring.episode) ||
    nextAiring.episode <= 0 ||
    !Number.isFinite(nextAiring.airingAt) ||
    nextAiring.airingAt <= 0
  ) {
    return null;
  }
  const targetMs = nextAiring.airingAt * 1000;
  const diffSec = Math.floor((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return null;

  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);

  let countdown = "";
  if (days > 0) {
    countdown = hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  } else if (hours > 0) {
    countdown = minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  } else {
    countdown = `${Math.max(1, minutes)}m`;
  }

  return {
    episode: nextAiring.episode,
    countdown,
    airingAtIso: new Date(targetMs).toISOString(),
  };
}

// Parses only explicit episode labels already present in AniList streaming titles;
// never fabricates episode numbers when AniList omits them.
export function parseStreamingEpisodeTitle(rawTitle) {
  const cleaned = String(rawTitle || "").trim();
  if (!cleaned) {
    return {
      episodeNumber: null,
      episodeLabel: null,
      title: "",
      rawTitle: "",
    };
  }
  const match = STREAMING_EPISODE_PATTERN.exec(cleaned);
  if (!match) {
    return {
      episodeNumber: null,
      episodeLabel: null,
      title: cleaned,
      rawTitle: cleaned,
    };
  }
  const rawNum = match[1];
  const parsedNum = Number(rawNum);
  if (!Number.isFinite(parsedNum) || parsedNum <= 0) {
    return {
      episodeNumber: null,
      episodeLabel: null,
      title: cleaned,
      rawTitle: cleaned,
    };
  }
  const episodeNumber = Number.isInteger(parsedNum) ? parsedNum : null;
  const subtitle = (match[2] || "").trim();
  return {
    episodeNumber,
    episodeLabel: `EP ${rawNum}`,
    title: subtitle || `Episode ${rawNum}`,
    rawTitle: cleaned,
  };
}

export function partitionAndSortRelations(relations) {
  const list = Array.isArray(relations) ? relations : [];
  const anime = [];
  const source = [];

  for (let index = 0; index < list.length; index++) {
    const item = list[index];
    if (!item || !item.id || !item.title) continue;
    const mediaType = String(item.mediaType || "ANIME").toUpperCase();
    const wrapped = { item, index };
    if (mediaType === "ANIME") {
      anime.push(wrapped);
    } else {
      source.push(wrapped);
    }
  }

  const rankOf = (priorityList, relation) => {
    const upper = String(relation || "").toUpperCase();
    const pos = priorityList.indexOf(upper);
    return pos === -1 ? priorityList.length : pos;
  };

  anime.sort((a, b) => {
    const diff =
      rankOf(ANIME_RELATION_PRIORITY, a.item.relation) -
      rankOf(ANIME_RELATION_PRIORITY, b.item.relation);
    return diff !== 0 ? diff : a.index - b.index;
  });

  source.sort((a, b) => {
    const diff =
      rankOf(SOURCE_RELATION_PRIORITY, a.item.relation) -
      rankOf(SOURCE_RELATION_PRIORITY, b.item.relation);
    return diff !== 0 ? diff : a.index - b.index;
  });

  return {
    anime: anime.map((entry) => entry.item),
    source: source.map((entry) => entry.item),
  };
}

export function categorizeExternalLinks(links) {
  const list = Array.isArray(links) ? links : [];
  const official = [];
  const streaming = [];
  const other = [];
  for (const link of list) {
    if (!link) continue;
    const safeUrl = safeShowHttpsUrl(link.url);
    if (!safeUrl) continue;
    const normalized = { ...link, url: safeUrl };
    const type = String(link.type || "").toUpperCase();
    if (type === "STREAMING") {
      streaming.push(normalized);
    } else if (type === "INFO") {
      official.push(normalized);
    } else {
      other.push(normalized);
    }
  }
  return { official, streaming, other };
}

export function formatExternalLinkQualifier(link, siblings) {
  if (!link) return "";
  const lang = String(link.language || "").trim();
  if (lang) return lang;
  const siteKey = String(link.site || "")
    .trim()
    .toLowerCase();
  const duplicateCount = Array.isArray(siblings)
    ? siblings.filter(
        (item) =>
          String(item?.site || "")
            .trim()
            .toLowerCase() === siteKey,
      ).length
    : 0;
  if (duplicateCount <= 1) return "";
  try {
    const parsed = new URL(link.url);
    const segment = parsed.pathname.split("/").filter(Boolean)[0] || "";
    if (!segment) return "";
    if (
      ["twitter.com", "www.twitter.com", "x.com", "www.x.com"].includes(
        parsed.hostname.toLowerCase(),
      )
    ) {
      return segment.startsWith("@") ? segment : `@${segment}`;
    }
    return segment;
  } catch {
    return "";
  }
}

export function pushShowNav(stack, id, title = "") {
  const cleanId = String(id || "").trim();
  const cleanTitle = String(title || "").trim();
  const current = Array.isArray(stack) ? stack : [];
  if (!cleanId) return [...current];
  const top = current[current.length - 1];
  if (top && top.id === cleanId) {
    if (cleanTitle && top.title !== cleanTitle) {
      return [...current.slice(0, -1), { id: cleanId, title: cleanTitle }];
    }
    return [...current];
  }
  return [...current, { id: cleanId, title: cleanTitle }];
}

export function popShowNav(stack) {
  if (!Array.isArray(stack) || stack.length <= 1) {
    return {
      stack: Array.isArray(stack) ? [...stack] : [],
      previous: null,
    };
  }
  const next = stack.slice(0, -1);
  return {
    stack: next,
    previous: next[next.length - 1] ?? null,
  };
}

export function updateShowNavTitle(stack, id, title) {
  const cleanId = String(id || "").trim();
  const cleanTitle = String(title || "").trim();
  if (!Array.isArray(stack) || !cleanId || !cleanTitle) {
    return Array.isArray(stack) ? [...stack] : [];
  }
  let changed = false;
  const next = stack.map((entry) => {
    if (entry.id === cleanId && entry.title !== cleanTitle) {
      changed = true;
      return { ...entry, title: cleanTitle };
    }
    return entry;
  });
  return changed ? next : stack;
}

export function createEmptyPeopleState() {
  return {
    status: "idle",
    items: [],
    loadedPage: 0,
    pendingPage: 0,
    hasNextPage: false,
    total: 0,
    error: "",
    requestId: 0,
  };
}

export function createEmptyShowEntry(id) {
  return {
    id: String(id || "").trim(),
    detailsStatus: "idle",
    details: null,
    detailsError: "",
    detailsRequestId: 0,
    characters: createEmptyPeopleState(),
    staff: createEmptyPeopleState(),
  };
}

export function mergePeoplePage(existingItems, incomingItems, page, kind) {
  const incoming = Array.isArray(incomingItems) ? incomingItems : [];
  const base = page === 1 || !Array.isArray(existingItems) ? [] : existingItems;
  const dedupeKey = (person) =>
    kind === "staff"
      ? `${person.id}::${String(person.role || "").trim()}`
      : String(person.id);

  const seen = new Set();
  const merged = [];
  for (const person of base) {
    if (!person || !person.id) continue;
    const key = dedupeKey(person);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(person);
  }
  for (const person of incoming) {
    if (!person || !person.id) continue;
    const key = dedupeKey(person);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(person);
  }
  return merged;
}

export function nextPeoplePageToLoad(peopleState) {
  if (
    !peopleState ||
    peopleState.status !== "ready" ||
    !peopleState.hasNextPage
  ) {
    return null;
  }
  return Math.max(1, peopleState.loadedPage + 1);
}

export function retryPeoplePageTarget(peopleState) {
  if (!peopleState) return 1;
  if (peopleState.pendingPage > 0) return peopleState.pendingPage;
  return Math.max(1, peopleState.loadedPage + 1);
}

export function beginPeopleRequest(peopleState, page, requestId) {
  const current = peopleState || createEmptyPeopleState();
  return {
    ...current,
    status: "loading",
    pendingPage: Math.max(1, page),
    error: "",
    requestId,
  };
}

function canonicalPeopleShowId(rawId) {
  const trimmed = String(rawId ?? "").trim();
  if (!trimmed) return "";
  if (/^\d+$/.test(trimmed)) {
    return String(Number(trimmed));
  }
  return trimmed;
}

export function completePeopleRequest(
  peopleState,
  payload,
  page,
  requestId,
  kind,
  expectedId,
) {
  if (!peopleState || peopleState.requestId !== requestId) {
    return peopleState;
  }
  if (expectedId !== undefined && expectedId !== null) {
    const wantId = canonicalPeopleShowId(expectedId);
    const gotId = canonicalPeopleShowId(payload?.id);
    if (wantId && gotId && wantId !== gotId) {
      return failPeopleRequest(
        peopleState,
        "Received mismatched show metadata.",
        requestId,
      );
    }
  }
  const gotKind = String(payload?.kind ?? "").trim();
  if (gotKind && gotKind !== kind) {
    return failPeopleRequest(
      peopleState,
      "Received mismatched cast or staff section.",
      requestId,
    );
  }
  const items = mergePeoplePage(peopleState.items, payload?.people, page, kind);
  return {
    ...peopleState,
    status: "ready",
    items,
    loadedPage: page,
    pendingPage: 0,
    hasNextPage: Boolean(payload?.hasNextPage),
    total: payload?.hasNextPage ? 0 : items.length,
    error: "",
  };
}

export function failPeopleRequest(peopleState, errorMessage, requestId) {
  if (!peopleState || peopleState.requestId !== requestId) {
    return peopleState;
  }
  return {
    ...peopleState,
    status: "error",
    error: String(errorMessage || "Request failed"),
  };
}

export function cancelPendingPeopleRequest(peopleState) {
  if (!peopleState || peopleState.status !== "loading") {
    return peopleState;
  }
  return {
    ...peopleState,
    status: peopleState.loadedPage > 0 ? "ready" : "idle",
    pendingPage: 0,
    requestId: peopleState.requestId + 1,
  };
}

export function resetEntryForRefresh(entry, requestId) {
  const id = entry?.id || "";
  return {
    id,
    detailsStatus: "loading",
    details: entry?.details ?? null,
    detailsError: "",
    detailsRequestId: requestId,
    characters: entry?.characters
      ? cancelPendingPeopleRequest(entry.characters)
      : createEmptyPeopleState(),
    staff: entry?.staff
      ? cancelPendingPeopleRequest(entry.staff)
      : createEmptyPeopleState(),
  };
}

export function filterVerifiedStreamingEpisodes(details) {
  const list = Array.isArray(details?.streamingEpisodes)
    ? details.streamingEpisodes
    : [];
  if (list.length === 0) return [];
  const format = String(details?.format || "")
    .trim()
    .toUpperCase();
  const episodes = Number(details?.episodes || 0);

  const distinctIntegers = new Set();
  let maxInteger = 0;
  let numberedCount = 0;
  let unnumberedCount = 0;

  const perSiteIntegers = new Map();
  const seenExact = new Set();
  const annotated = [];

  for (let index = 0; index < list.length; index++) {
    const ep = list[index];
    if (!ep) continue;
    const rawTitle = String(ep.title || "").trim();
    const rawUrl = String(ep.url || "").trim();
    const rawSite = String(ep.site || "").trim();
    const exactKey = `${rawSite.toLowerCase()}|${rawTitle.toLowerCase()}|${rawUrl}`;
    if (seenExact.has(exactKey)) {
      continue;
    }
    seenExact.add(exactKey);

    const match = STREAMING_EPISODE_PATTERN.exec(rawTitle);
    const parsedNum = match ? Number(match[1]) : Number.POSITIVE_INFINITY;

    if (match && Number.isFinite(parsedNum) && parsedNum > 0) {
      numberedCount++;
      if (Number.isInteger(parsedNum)) {
        distinctIntegers.add(parsedNum);
        if (parsedNum > maxInteger) maxInteger = parsedNum;
        if (rawSite) {
          const siteKey = rawSite.toLowerCase();
          if (!perSiteIntegers.has(siteKey)) {
            perSiteIntegers.set(siteKey, new Set());
          }
          perSiteIntegers.get(siteKey).add(parsedNum);
        }
      } else if (episodes > 0 && Math.floor(parsedNum) > episodes) {
        return [];
      }
    } else {
      unnumberedCount++;
    }

    const validNum = match && Number.isFinite(parsedNum) && parsedNum > 0;
    annotated.push({
      ep,
      sortNum: validNum ? parsedNum : Number.POSITIVE_INFINITY,
      index,
    });
  }

  // Single-episode movies allow up to 3 unnumbered bonus/promo items, while rejecting leaked TV series.
  const isSingleMovie = format === "MOVIE" && episodes <= 1;
  if (isSingleMovie) {
    if (distinctIntegers.size > 1 || maxInteger > 1) {
      return [];
    }
    if (numberedCount === 0 && annotated.length > 3) {
      return [];
    }
  } else if (episodes > 0) {
    // Reject cross-season TV leaks where numbered main episodes exceed the release's episode count
    // (e.g., 24 S1 episodes on 23-ep Season 2), while preserving .5 recaps, unnumbered specials,
    // and multi-provider / dual-stream entries whose integer episode numbers stay within bounds.
    if (distinctIntegers.size > episodes || maxInteger > episodes) {
      return [];
    }
    for (const siteSet of perSiteIntegers.values()) {
      if (siteSet.size > episodes) {
        return [];
      }
    }
    if (numberedCount === 0 && unnumberedCount > episodes) {
      return [];
    }
    if (
      numberedCount > 0 &&
      unnumberedCount > Math.max(4, Math.ceil(episodes / 2))
    ) {
      return [];
    }
  }

  annotated.sort((a, b) =>
    a.sortNum !== b.sortNum ? a.sortNum - b.sortNum : a.index - b.index,
  );
  return annotated.map((entry) => entry.ep);
}

export function formatEpisodeDuration(duration, format, episodes) {
  const mins = Number(duration || 0);
  if (!Number.isFinite(mins) || mins <= 0) return "";
  const isSingleRelease =
    String(format || "")
      .trim()
      .toUpperCase() === "MOVIE" || Number(episodes || 0) === 1;
  return isSingleRelease ? `${mins} min` : `${mins} min / ep`;
}

const ANILIST_DEFAULT_IMAGE_PATTERN = /\/default\.(?:jpg|jpeg|png)$/i;

export function safeShowPortraitUrl(raw) {
  const safe = safeShowHttpsUrl(raw);
  if (!safe) return undefined;
  try {
    const parsed = new URL(safe);
    if (
      parsed.hostname.toLowerCase().endsWith("anilist.co") &&
      ANILIST_DEFAULT_IMAGE_PATTERN.test(parsed.pathname)
    ) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return safe;
}

function isFinalizedShowStatus(status) {
  const clean = String(status || "")
    .trim()
    .toLowerCase();
  return clean === "ended" || clean === "canceled";
}

function isOngoingShowStatus(status) {
  const clean = String(status || "")
    .trim()
    .toLowerCase();
  return (
    clean === "running" ||
    clean === "returning series" ||
    clean === "in production" ||
    clean === "planned" ||
    clean === "pilot"
  );
}

export function resolveEpisodesTabCount(details) {
  const total = Number(details?.episodes || 0);
  if (Number.isFinite(total) && total > 0) {
    return total;
  }
  const seasons = Array.isArray(details?.seasons) ? details.seasons : [];
  const status = String(details?.status || "")
    .trim()
    .toLowerCase();
  if (
    isFinalizedShowStatus(status) &&
    seasons.length > 0 &&
    seasons.every(
      (s) => Number(s?.episodeCount || 0) > 0 && !s?.episodeCountProvisional,
    )
  ) {
    return seasons.reduce((sum, s) => sum + Number(s.episodeCount || 0), 0);
  }
  return (
    filterVerifiedStreamingEpisodes(details).length ||
    (Array.isArray(details?.airingSchedule)
      ? details.airingSchedule.length
      : 0) ||
    0
  );
}

export function formatEpisodesCoverage(
  totalEpisodes,
  streamingCount,
  scheduleCount,
) {
  const total = Number(totalEpisodes || 0);
  const partialStreaming =
    total > 0 && streamingCount > 0 && streamingCount < total;
  const partialSchedule =
    total > 0 && scheduleCount > 0 && scheduleCount < total;

  let summaryNote =
    "AniList does not provide streaming episode entries for this release.";
  if (partialStreaming) {
    summaryNote = `AniList lists ${streamingCount} of ${total} streaming entries; episode descriptions are unavailable and schedule dates are shown in UTC.`;
  } else if (streamingCount > 0) {
    summaryNote =
      "Streaming entries from AniList — list may be incomplete, synopses are unavailable, and schedule dates are shown in UTC.";
  } else if (partialSchedule) {
    summaryNote = `AniList lists UTC broadcast timestamps for ${scheduleCount} of ${total} episodes, without episode titles or descriptions.`;
  } else if (scheduleCount > 0) {
    summaryNote =
      "AniList lists UTC broadcast timestamps for these episodes, without episode titles or descriptions.";
  }

  return {
    streamingTitle: partialStreaming
      ? `Streaming Episodes on AniList (${streamingCount} of ${total})`
      : `Streaming Episodes (${streamingCount})`,
    scheduleTitle: partialSchedule
      ? `Broadcast Schedule · UTC (${scheduleCount} of ${total})`
      : `Broadcast Schedule · UTC (${scheduleCount})`,
    summaryNote,
  };
}
export function showEntryKey(provider, id) {
  const cleanProvider = String(provider || "AniList")
    .trim()
    .toLowerCase();
  const cleanId = String(id || "").trim();
  return cleanId ? `${cleanProvider}:${cleanId}` : "";
}

export function formatShowScoreBadge(score, scoreScale, provider = "AniList") {
  const num = Number(score || 0);
  if (!Number.isFinite(num) || num <= 0) return "";
  const scale = Number(scoreScale || 0);
  const label = String(provider || "AniList").trim() || "AniList";
  if (scale === 10) {
    const badgeLabel = label.toLowerCase() === "omdb" ? "IMDb" : label;
    return `${num}/10 ${badgeLabel}`;
  }
  return `${num}% ${label} Score`;
}

export function showSectionSupported(details, sectionKey) {
  const sections = details?.attribution?.sections;
  if (sections && Object.prototype.hasOwnProperty.call(sections, sectionKey)) {
    return Boolean(sections[sectionKey]?.supported);
  }
  const provider = String(details?.provider || "AniList")
    .trim()
    .toLowerCase();
  if (provider === "anilist" || provider === "kitsu") return true;
  if (provider === "myanimelist") {
    return (
      sectionKey === "overview" ||
      sectionKey === "related" ||
      sectionKey === "statistics"
    );
  }
  if (provider === "thetvdb") {
    return (
      sectionKey === "overview" ||
      sectionKey === "episodes" ||
      sectionKey === "characters" ||
      sectionKey === "staff"
    );
  }
  if (provider === "anidb") {
    return sectionKey !== "statistics";
  }
  if (provider === "omdb") {
    const isMovie =
      String(details?.format || "")
        .trim()
        .toUpperCase() === "MOVIE";
    if (
      sectionKey === "overview" ||
      sectionKey === "characters" ||
      sectionKey === "staff"
    ) {
      return true;
    }
    if (sectionKey === "episodes") {
      return !isMovie;
    }
    return false;
  }
  return sectionKey === "overview" || sectionKey === "episodes";
}

export function showPeopleLabels(details) {
  const provider = String(details?.provider || "AniList").trim();
  const lower = provider.toLowerCase();
  const isAnimeCatalog =
    lower === "anilist" || lower === "kitsu" || lower === "anidb";
  const genres = Array.isArray(details?.genres) ? details.genres : [];
  const isAnimation =
    /anim/i.test(String(details?.format || "")) ||
    genres.some((g) => /anim/i.test(String(g || "")));
  if (isAnimeCatalog) {
    return {
      charactersTab: "Characters",
      staffTab: "Staff",
      defaultPerformer: "Japanese VA",
      emptyCharacters: `No character entries were returned by ${provider}.`,
      emptyStaff: `No production staff credits were returned by ${provider}.`,
    };
  }
  return {
    charactersTab: "Cast",
    staffTab: "Crew",
    defaultPerformer: isAnimation ? "Voice Cast" : "Performer",
    emptyCharacters: `No cast entries were returned by ${provider}.`,
    emptyStaff: `No crew credits were returned by ${provider}.`,
  };
}

export function pickInitialShowSeason(seasons, focusedSeason = 0) {
  const list = Array.isArray(seasons)
    ? seasons.filter((s) => Number(s?.season || 0) > 0)
    : [];
  if (!list.length) return 0;
  const focused = Number(focusedSeason || 0);
  if (focused > 0 && list.some((s) => Number(s.season) === focused)) {
    return focused;
  }
  return Number(list[0].season);
}

export function createEmptyEpisodesState() {
  return {
    status: "idle",
    items: [],
    loadedPage: 0,
    pendingPage: 0,
    hasNextPage: false,
    total: 0,
    error: "",
    requestId: 0,
  };
}

export function beginEpisodesRequest(state, requestId, page = 1) {
  const current = state || createEmptyEpisodesState();
  return {
    ...current,
    status: "loading",
    pendingPage: Math.max(1, page),
    error: "",
    requestId,
  };
}

export function completeEpisodesRequest(
  state,
  payload,
  requestId,
  expectedId,
  expectedSeason,
  expectedProvider,
  page = 1,
) {
  if (!state || state.requestId !== requestId) return state;
  if (expectedProvider) {
    const gotProvider = String(payload?.provider || "")
      .trim()
      .toLowerCase();
    if (
      gotProvider &&
      gotProvider !== String(expectedProvider).trim().toLowerCase()
    ) {
      return failEpisodesRequest(
        state,
        "Received mismatched provider episodes.",
        requestId,
      );
    }
  }
  if (expectedId) {
    const wantId = canonicalPeopleShowId(expectedId);
    const gotId = canonicalPeopleShowId(payload?.id);
    if (wantId && gotId && wantId !== gotId) {
      return failEpisodesRequest(
        state,
        "Received mismatched show episodes.",
        requestId,
      );
    }
  }
  if (
    Number(expectedSeason || 0) > 0 &&
    Number(payload?.season || 0) > 0 &&
    Number(payload.season) !== Number(expectedSeason)
  ) {
    return failEpisodesRequest(
      state,
      "Received mismatched season episodes.",
      requestId,
    );
  }
  const cleanPage = Math.max(1, Number(page || payload?.page || 1));
  const items = mergeEpisodesPage(state.items, payload?.episodes, cleanPage);
  return {
    ...state,
    status: "ready",
    items,
    loadedPage: cleanPage,
    pendingPage: 0,
    hasNextPage: Boolean(payload?.hasNextPage),
    total: Number(payload?.total || 0),
    error: "",
  };
}

export function failEpisodesRequest(state, errorMessage, requestId) {
  if (!state || state.requestId !== requestId) return state;
  return {
    ...state,
    status: "error",
    error: String(errorMessage || "Failed to load episodes"),
  };
}

export function createEmptyProviderShowEntry(provider, id) {
  return {
    ...createEmptyShowEntry(id),
    provider: String(provider || "AniList").trim() || "AniList",
    episodesBySeason: {},
  };
}

export function pushProviderShowNav(stack, provider, id, title = "") {
  const cleanProvider = String(provider || "AniList").trim() || "AniList";
  const cleanId = String(id || "").trim();
  const cleanTitle = String(title || "").trim();
  const current = Array.isArray(stack) ? stack : [];
  if (!cleanId) return [...current];
  const key = showEntryKey(cleanProvider, cleanId);
  const top = current[current.length - 1];
  if (top && showEntryKey(top.provider, top.id) === key) {
    if (cleanTitle && top.title !== cleanTitle) {
      return [
        ...current.slice(0, -1),
        { provider: cleanProvider, id: cleanId, title: cleanTitle },
      ];
    }
    return [...current];
  }
  return [
    ...current,
    { provider: cleanProvider, id: cleanId, title: cleanTitle },
  ];
}

export function updateProviderShowNavTitle(stack, provider, id, title) {
  const key = showEntryKey(provider, id);
  const cleanTitle = String(title || "").trim();
  if (!Array.isArray(stack) || !key || !cleanTitle) {
    return Array.isArray(stack) ? [...stack] : [];
  }
  let changed = false;
  const next = stack.map((entry) => {
    if (
      showEntryKey(entry.provider, entry.id) === key &&
      entry.title !== cleanTitle
    ) {
      changed = true;
      return { ...entry, title: cleanTitle };
    }
    return entry;
  });
  return changed ? next : stack;
}
export const ARTWORK_RETRY_DELAYS_MS = Object.freeze([350, 1000]);

export function canRetryArtworkUrl(url, attempt) {
  const index = Number(attempt);
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= ARTWORK_RETRY_DELAYS_MS.length
  ) {
    return false;
  }
  return Boolean(safeShowHttpsUrl(url));
}

export function nextArtworkRetryDelay(url, attempt) {
  if (!canRetryArtworkUrl(url, attempt)) return null;
  return ARTWORK_RETRY_DELAYS_MS[attempt];
}
export const TVMAZE_ARTWORK_STALL_MS = 2500;

export function isTVmazeArtworkFallbackUrl(url) {
  const safe = safeShowHttpsUrl(url);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.toLowerCase() === "static.tvmaze.com" &&
      parsed.port === "" &&
      parsed.username === "" &&
      parsed.password === ""
    );
  } catch {
    return false;
  }
}

export function shouldTriggerArtworkStallFallback({
  url,
  loaded,
  failed,
  fallbackRequested,
}) {
  if (loaded || failed || fallbackRequested) return false;
  return isTVmazeArtworkFallbackUrl(url);
}

export function canApplyArtworkFallbackResult({
  activeGeneration,
  requestGeneration,
  loaded,
}) {
  return !loaded && activeGeneration === requestGeneration;
}

export function createArtworkLifecycleState(src = "", fallbackSrc = "") {
  const cleanSrc = String(src || "");
  const cleanFallback = String(fallbackSrc || "");
  return {
    src: cleanSrc,
    fallbackSrc: cleanFallback,
    candidate: cleanSrc || cleanFallback || "",
    usingFallbackSrc: Boolean(!cleanSrc && cleanFallback),
    generation: 0,
    retryAttempt: 0,
    retrying: false,
    loaded: false,
    cachedInstant: false,
    failed: false,
    fallbackAttempted: false,
    fallbackInFlight: false,
    directErroredDuringFallback: false,
  };
}

function advanceArtworkToFallbackOrFail(state) {
  if (
    !state.usingFallbackSrc &&
    state.fallbackSrc &&
    state.fallbackSrc !== state.src
  ) {
    return {
      ...state,
      candidate: state.fallbackSrc,
      usingFallbackSrc: true,
      generation: state.generation + 1,
      retryAttempt: 0,
      retrying: false,
      loaded: false,
      cachedInstant: false,
      failed: false,
      fallbackAttempted: false,
      fallbackInFlight: false,
      directErroredDuringFallback: false,
    };
  }
  return {
    ...state,
    loaded: false,
    cachedInstant: false,
    retrying: false,
    failed: true,
    fallbackInFlight: false,
  };
}

export function transitionArtworkState(state, event) {
  if (!state || !event) return state;
  switch (event.type) {
    case "SOURCE_CHANGED": {
      const nextSrc = String(event.src || "");
      const nextFallback = String(event.fallbackSrc || "");
      if (nextSrc === state.src && nextFallback === state.fallbackSrc) {
        return state;
      }
      return {
        ...createArtworkLifecycleState(nextSrc, nextFallback),
        generation: state.generation + 1,
      };
    }
    case "DIRECT_LOAD": {
      if (event.generation !== state.generation) return state;
      if (
        state.loaded &&
        !state.retrying &&
        !state.failed &&
        !state.fallbackInFlight
      ) {
        return state;
      }
      return {
        ...state,
        loaded: true,
        cachedInstant: Boolean(event.syncCacheHit),
        retrying: false,
        failed: false,
        fallbackInFlight: false,
      };
    }
    case "DIRECT_ERROR": {
      if (event.generation !== state.generation || state.loaded) return state;
      if (state.fallbackInFlight) {
        return {
          ...state,
          loaded: false,
          cachedInstant: false,
          retrying: true,
          directErroredDuringFallback: true,
        };
      }
      if (nextArtworkRetryDelay(state.candidate, state.retryAttempt) !== null) {
        return {
          ...state,
          loaded: false,
          cachedInstant: false,
          retrying: true,
        };
      }
      if (
        !state.fallbackAttempted &&
        isTVmazeArtworkFallbackUrl(state.candidate)
      ) {
        return {
          ...state,
          loaded: false,
          cachedInstant: false,
          retrying: true,
          fallbackAttempted: true,
          fallbackInFlight: true,
          directErroredDuringFallback: true,
        };
      }
      return advanceArtworkToFallbackOrFail(state);
    }
    case "RETRY_TIMER_FIRED": {
      if (
        event.generation !== state.generation ||
        state.loaded ||
        !state.retrying
      ) {
        return state;
      }
      return {
        ...state,
        retrying: false,
        retryAttempt: state.retryAttempt + 1,
      };
    }
    case "STALL_TIMEOUT": {
      if (event.generation !== state.generation) return state;
      if (
        state.retrying ||
        !shouldTriggerArtworkStallFallback({
          url: state.candidate,
          loaded: state.loaded,
          failed: state.failed,
          fallbackRequested: state.fallbackAttempted,
        })
      ) {
        return state;
      }
      return {
        ...state,
        fallbackAttempted: true,
        fallbackInFlight: true,
      };
    }
    case "FALLBACK_SUCCESS": {
      if (
        !canApplyArtworkFallbackResult({
          activeGeneration: state.generation,
          requestGeneration: event.generation,
          loaded: state.loaded,
        })
      ) {
        return state;
      }
      if (!event.dataUrl || typeof event.dataUrl !== "string") {
        return transitionArtworkState(state, {
          type: "FALLBACK_FAILED",
          generation: event.generation,
        });
      }
      return {
        ...state,
        candidate: event.dataUrl,
        generation: state.generation + 1,
        retryAttempt: 0,
        retrying: false,
        loaded: false,
        cachedInstant: false,
        failed: false,
        fallbackAttempted: true,
        fallbackInFlight: false,
        directErroredDuringFallback: false,
      };
    }
    case "FALLBACK_FAILED": {
      if (event.generation !== state.generation || state.loaded) return state;
      if (!state.directErroredDuringFallback) {
        return {
          ...state,
          fallbackInFlight: false,
        };
      }
      return advanceArtworkToFallbackOrFail({
        ...state,
        fallbackInFlight: false,
      });
    }
    default:
      return state;
  }
}
function isPastCalendarDay(isoDate, nowMs = Date.now()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || "").trim());
  if (!match) return false;
  const endMs = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  const d = new Date(nowMs);
  const utcTodayMinus1Ms = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() - 1,
  );
  return endMs < utcTodayMinus1Ms;
}

function isFinalListedSeasonEntry(details, seasonSummary) {
  const seasons = Array.isArray(details?.seasons) ? details.seasons : [];
  return (
    seasons.length > 0 &&
    Number(seasons[seasons.length - 1]?.season) ===
      Number(seasonSummary?.season)
  );
}

function isRegularEpisodeEntry(ep) {
  if (Number(ep?.number || 0) <= 0) return false;
  const epType = String(ep?.type || "")
    .trim()
    .toLowerCase();
  if (!epType) return true;
  if (epType === "special" || epType.endsWith("_special")) return false;
  return (
    epType === "regular" ||
    epType === "standard" ||
    epType === "finale" ||
    epType === "mid_season" ||
    epType === "mid-season"
  );
}

function hasUndatedRegularEpisodes(cachedEpisodes = []) {
  const list = Array.isArray(cachedEpisodes) ? cachedEpisodes : [];
  return list.some(
    (ep) => isRegularEpisodeEntry(ep) && !String(ep?.airDate || "").trim(),
  );
}

function isTrustworthySeasonOrderTotal(
  details,
  seasonSummary,
  cachedEpisodes = [],
  nowMs = Date.now(),
) {
  const summaryCount = Number(seasonSummary?.episodeCount || 0);
  if (summaryCount <= 0 || seasonSummary?.episodeCountProvisional) {
    return false;
  }
  const status = String(details?.status || "")
    .trim()
    .toLowerCase();
  const provider = String(details?.provider || "")
    .trim()
    .toLowerCase();
  if (status === "ended" && provider === "tvmaze") return true;
  if (isFinalizedShowStatus(status)) {
    return !hasUndatedRegularEpisodes(cachedEpisodes);
  }
  const isFinalSeason = isFinalListedSeasonEntry(details, seasonSummary);
  if (isOngoingShowStatus(status) && isFinalSeason) return false;
  if (
    details?.nextAiring &&
    Number(details.nextAiring.episode) > 0 &&
    isFinalSeason
  ) {
    return false;
  }
  if (hasUndatedRegularEpisodes(cachedEpisodes)) return false;
  const endDate = String(seasonSummary?.endDate || "").trim();
  if (endDate) {
    return isPastCalendarDay(endDate, nowMs);
  }
  return !isFinalSeason;
}

export function isTVmazeSeasonComplete(
  details,
  seasonSummary,
  cachedEpisodes = [],
  nowMs = Date.now(),
) {
  const status = String(details?.status || "")
    .trim()
    .toLowerCase();
  const provider = String(details?.provider || "")
    .trim()
    .toLowerCase();
  if (status === "ended" && provider === "tvmaze") return true;
  if (isFinalizedShowStatus(status)) {
    if (seasonSummary?.episodeCountProvisional) return false;
    return !hasUndatedRegularEpisodes(cachedEpisodes);
  }
  if (
    isTrustworthySeasonOrderTotal(details, seasonSummary, cachedEpisodes, nowMs)
  ) {
    return true;
  }
  if (!seasonSummary || !isPastCalendarDay(seasonSummary.endDate, nowMs)) {
    return false;
  }
  const isFinalSeason = isFinalListedSeasonEntry(details, seasonSummary);
  if (isOngoingShowStatus(status) && isFinalSeason) {
    return false;
  }
  if (
    details?.nextAiring &&
    Number(details.nextAiring.episode) > 0 &&
    isFinalSeason
  ) {
    return false;
  }
  return !hasUndatedRegularEpisodes(cachedEpisodes);
}

function resolveSeasonCountComparison(
  details,
  seasonSummary,
  cachedSeasonState,
  nowMs = Date.now(),
) {
  const items = Array.isArray(cachedSeasonState?.items)
    ? cachedSeasonState.items
    : [];
  const status = String(cachedSeasonState?.status || "idle");
  const hasItems = items.length > 0;
  const hasLoadedState = status === "ready" || hasItems;
  const regularCount = items.filter((ep) => Number(ep?.number || 0) > 0).length;
  const specialCount = items.filter(
    (ep) => Number(ep?.number || 0) <= 0,
  ).length;
  const summaryCount = Number(seasonSummary?.episodeCount || 0);
  const trustworthyTotal = isTrustworthySeasonOrderTotal(
    details,
    seasonSummary,
    items,
    nowMs,
  );
  const completeWithoutSummary = isTVmazeSeasonComplete(
    details,
    {
      ...seasonSummary,
      episodeCount: 0,
      episodeCountProvisional: false,
    },
    items,
    nowMs,
  );

  if (hasLoadedState) {
    if (trustworthyTotal && regularCount < summaryCount) {
      return {
        mode: "partial",
        regularCount,
        specialCount,
        expectedTotal: summaryCount,
        provisional: true,
      };
    }
    if (regularCount > 0) {
      const provisional =
        trustworthyTotal && regularCount === summaryCount
          ? false
          : !completeWithoutSummary;
      return {
        mode: "regular",
        regularCount,
        specialCount,
        expectedTotal: summaryCount,
        provisional,
      };
    }
    if (specialCount > 0) {
      return {
        mode: "specials-only",
        regularCount: 0,
        specialCount,
        expectedTotal: trustworthyTotal ? summaryCount : 0,
        provisional: false,
      };
    }
    return {
      mode: "empty",
      regularCount: 0,
      specialCount: 0,
      expectedTotal: trustworthyTotal ? summaryCount : 0,
      provisional: false,
    };
  }

  if (summaryCount > 0) {
    const provisional =
      Boolean(seasonSummary?.episodeCountProvisional) || !trustworthyTotal;
    return {
      mode: "summary-only",
      regularCount: summaryCount,
      specialCount: 0,
      expectedTotal: summaryCount,
      provisional,
    };
  }

  return {
    mode: "none",
    regularCount: 0,
    specialCount: 0,
    expectedTotal: 0,
    provisional: false,
  };
}

export function resolveSeasonPillBadge(
  details,
  seasonSummary,
  cachedSeasonState,
  nowMs = Date.now(),
) {
  const fact = resolveSeasonCountComparison(
    details,
    seasonSummary,
    cachedSeasonState,
    nowMs,
  );
  if (fact.mode === "partial") {
    return {
      count: fact.regularCount,
      provisional: true,
      label: `${fact.regularCount}/${fact.expectedTotal}`,
    };
  }
  if (fact.mode === "regular" || fact.mode === "summary-only") {
    return {
      count: fact.regularCount,
      provisional: fact.provisional,
      label: fact.provisional
        ? `${fact.regularCount}+`
        : String(fact.regularCount),
    };
  }
  if (fact.mode === "empty" && fact.expectedTotal > 0) {
    return {
      count: 0,
      provisional: true,
      label: `0/${fact.expectedTotal}`,
    };
  }
  return { count: 0, provisional: false, label: "" };
}

export function resolveSeasonSummaryEpisodeText(
  details,
  seasonSummary,
  cachedSeasonState,
  nowMs = Date.now(),
  requestExpected = true,
) {
  const fact = resolveSeasonCountComparison(
    details,
    seasonSummary,
    cachedSeasonState,
    nowMs,
  );
  const specialSuffix =
    fact.specialCount > 0
      ? ` (+${fact.specialCount} special${fact.specialCount === 1 ? "" : "s"})`
      : "";

  if (fact.mode === "partial") {
    return `${fact.regularCount} of ${fact.expectedTotal}${specialSuffix}`;
  }
  if (fact.mode === "regular") {
    const base = fact.provisional
      ? `${fact.regularCount}+`
      : String(fact.regularCount);
    return `${base}${specialSuffix}`;
  }
  if (fact.mode === "specials-only") {
    return `${fact.specialCount} special${fact.specialCount === 1 ? "" : "s"}`;
  }
  if (fact.mode === "empty" && fact.expectedTotal > 0) {
    return `0 of ${fact.expectedTotal}`;
  }
  if (fact.mode === "summary-only") {
    return fact.provisional
      ? `${fact.regularCount}+`
      : String(fact.regularCount);
  }

  const status = String(cachedSeasonState?.status || "idle");
  if (status === "error") return "Unavailable";
  if (status === "loading") return "Loading…";
  if (status === "idle") return requestExpected ? "Loading…" : "Unavailable";
  return "Unconfirmed";
}

export function formatSeasonOverviewEpisodeLabel(
  seasonSummary,
  details = null,
  nowMs = Date.now(),
) {
  const count = Number(seasonSummary?.episodeCount || 0);
  if (count <= 0) return "";
  const provisional = details
    ? Boolean(seasonSummary?.episodeCountProvisional) ||
      !isTrustworthySeasonOrderTotal(details, seasonSummary, [], nowMs)
    : Boolean(seasonSummary?.episodeCountProvisional);
  if (provisional) {
    return `${count}+ eps`;
  }
  return `${count} ep${count === 1 ? "" : "s"}`;
}
export function resolveNativeEpisodesDisplayState({
  isAniList = false,
  episodesSupported = false,
  episodesState,
  episodesRequestExpected = false,
} = {}) {
  const items = Array.isArray(episodesState?.items) ? episodesState.items : [];
  const status = String(episodesState?.status || "idle");
  const active = !isAniList && Boolean(episodesSupported);
  const hasEpisodes = active && items.length > 0;
  const hasError = active && status === "error";
  const isLoading =
    active &&
    (status === "loading" ||
      (Boolean(episodesRequestExpected) &&
        (!episodesState || status === "idle")));
  const showEmpty = active && status === "ready" && items.length === 0;
  return {
    isLoading,
    hasError,
    hasEpisodes,
    showEmpty,
  };
}
export function isShowDetailsSupportedForHit(selectedHit, providers = []) {
  const providerName = String(selectedHit?.provider || "")
    .trim()
    .toLowerCase();
  if (!providerName) return false;
  let supported = false;
  const list = Array.isArray(providers) ? providers : [];
  if (list.length > 0) {
    const matched = list.find(
      (item) =>
        String(item?.value || item?.name || "")
          .trim()
          .toLowerCase() === providerName,
    );
    supported = Boolean(matched?.supportsShowDetails);
  } else {
    supported =
      providerName === "anilist" ||
      providerName === "tvmaze" ||
      providerName === "themoviedb" ||
      providerName === "myanimelist" ||
      providerName === "kitsu" ||
      providerName === "thetvdb" ||
      providerName === "omdb" ||
      providerName === "anidb";
  }
  if (!supported) return false;
  if (providerName === "themoviedb" || providerName === "thetvdb") {
    const mediaType = String(selectedHit?.mediaType || "")
      .trim()
      .toLowerCase();
    return mediaType === "tv" || mediaType === "tv series";
  }
  if (providerName === "omdb") {
    const mediaType = String(selectedHit?.mediaType || "")
      .trim()
      .toLowerCase();
    return (
      mediaType === "tv" || mediaType === "tv series" || mediaType === "movie"
    );
  }
  return true;
}

export function resolveEpisodesTabBadgeCount(details) {
  if (details && !showSectionSupported(details, "episodes")) {
    return 0;
  }
  return resolveEpisodesTabCount(details);
}

export function clearShowEntriesForProvider(entries, provider) {
  const cleanProvider = String(provider || "")
    .trim()
    .toLowerCase();
  if (!entries || typeof entries !== "object" || !cleanProvider) {
    return entries && typeof entries === "object" ? entries : {};
  }
  const prefix = `${cleanProvider}:`;
  let changed = false;
  const next = {};
  for (const [key, value] of Object.entries(entries)) {
    if (String(key).toLowerCase().startsWith(prefix)) {
      changed = true;
      continue;
    }
    next[key] = value;
  }
  return changed ? next : entries;
}

export function canAcceptShowDetailsResponse({
  open = false,
  activeRequestId = 0,
  responseRequestId = 0,
  provider = "",
  activeCredentialEpoch = 0,
  responseCredentialEpoch = 0,
} = {}) {
  if (!open) return false;
  if (!responseRequestId || activeRequestId !== responseRequestId) {
    return false;
  }
  const providerLower = String(provider || "")
    .trim()
    .toLowerCase();
  if (
    (providerLower === "themoviedb" ||
      providerLower === "myanimelist" ||
      providerLower === "thetvdb" ||
      providerLower === "omdb" ||
      providerLower === "anidb") &&
    activeCredentialEpoch !== responseCredentialEpoch
  ) {
    return false;
  }
  return true;
}

export function beginShowDetailsLoad(entry, requestId, forceRefresh = false) {
  const base = entry || createEmptyShowEntry("");
  const preservePreloadError = !base.details && Boolean(base.detailsError);
  if (forceRefresh) {
    const reset = resetEntryForRefresh(base, requestId);
    return {
      ...base,
      ...reset,
      detailsError: preservePreloadError ? base.detailsError : "",
    };
  }
  return {
    ...base,
    detailsStatus: "loading",
    detailsError: preservePreloadError ? base.detailsError : "",
    detailsRequestId: requestId,
  };
}

export function pruneUnloadedShowErrors(entries) {
  if (!entries || typeof entries !== "object") return {};
  let changed = false;
  const next = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value && !value.details && value.detailsStatus === "error") {
      changed = true;
      continue;
    }
    next[key] = value;
  }
  return changed ? next : entries;
}

export function providerCredentialKeyForShow(providerName) {
  switch (
    String(providerName || "")
      .trim()
      .toLowerCase()
  ) {
    case "myanimelist":
      return "mal";
    case "themoviedb":
      return "tmdb";
    case "thetvdb":
      return "tvdb";
    case "omdb":
      return "omdb";
    case "anidb":
      return "anidb";
    default:
      return null;
  }
}

export function formatCleanShowDetailsError(rawError, providerName = "") {
  let clean = String(rawError || "").trim();
  if (!clean) return "";
  clean = clean.replace(/^error:\s*/i, "").trim();
  const cleanProvider = String(providerName || "").trim();
  if (cleanProvider) {
    const escaped = cleanProvider.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    clean = clean
      .replace(new RegExp(`^${escaped}\\s+show\\s+details\\s*:\\s*`, "i"), "")
      .replace(
        new RegExp(`^${escaped}\\s+show\\s+details\\b\\s*`, "i"),
        `${cleanProvider} `,
      )
      .trim();
  }
  clean = clean.replace(/^[a-z0-9\s_-]+?\bshow\s+details\s*:\s*/i, "").trim();
  return clean;
}

export function classifyShowDetailsError(rawError, providerName = "") {
  const provider = String(providerName || "Provider").trim() || "Provider";
  const raw = String(rawError || "").trim();
  const lower = raw.toLowerCase();
  const detail = formatCleanShowDetailsError(raw, provider);
  const providerLower = provider.toLowerCase();
  const credentialLabel =
    providerLower === "myanimelist" || providerLower === "anidb"
      ? "Client ID"
      : providerLower === "themoviedb"
        ? "API token or key"
        : providerLower === "thetvdb" || providerLower === "omdb"
          ? "API key"
          : "API credential";

  if (
    lower.includes("missing_credentials") ||
    lower.includes("client id is required") ||
    lower.includes("api key is required") ||
    lower.includes("token or api key is required") ||
    lower.includes("credential is required") ||
    /\b(token|api key|client id|credential)\b.*\brequired\b/i.test(raw)
  ) {
    return {
      kind: "missing-credentials",
      title: `${provider} ${credentialLabel} required`,
      subtitle: `${provider} ${credentialLabel} missing`,
      summary: `Add your ${provider} ${credentialLabel} in Settings to load full show details.`,
      detail: /^client id is required$/i.test(detail) ? "" : detail,
      canConfigureSettings: true,
    };
  }

  if (
    lower.includes("invalid_credentials") ||
    lower.includes("http 401") ||
    lower.includes("http 403") ||
    lower.includes("unauthorized") ||
    lower.includes("invalid api key") ||
    lower.includes("client version is invalid") ||
    lower.includes("outdated or not accepted") ||
    lower.includes("rejected")
  ) {
    return {
      kind: "invalid-credentials",
      title: `${provider} ${credentialLabel} rejected`,
      subtitle: `${provider} authentication failed`,
      summary: `${provider} rejected the configured ${credentialLabel}. Update it in Settings and try again.`,
      detail,
      canConfigureSettings: true,
    };
  }

  if (
    lower.includes("rate_limited") ||
    lower.includes("http 429") ||
    lower.includes("rate limit") ||
    lower.includes("request limit") ||
    lower.includes("too many requests") ||
    lower.includes("temporarily blocked") ||
    lower.includes("banned") ||
    lower.includes("retry-after") ||
    /\bwait\s+\d+/i.test(lower)
  ) {
    return {
      kind: "rate-limited",
      title: `${provider} rate limit reached`,
      subtitle: "Temporarily rate limited",
      summary: `${provider} is temporarily limiting requests. Wait a short moment before trying again.`,
      detail,
      canConfigureSettings: false,
    };
  }

  if (
    lower.includes("no_results") ||
    lower.includes("http 404") ||
    lower.includes("not found") ||
    lower.includes("no matching")
  ) {
    return {
      kind: "not-found",
      title: `Entry not found on ${provider}`,
      subtitle: `Not found on ${provider}`,
      summary: `This title could not be found on ${provider}.`,
      detail,
      canConfigureSettings: false,
    };
  }

  return {
    kind: "load-failed",
    title: "Could not load Show Details",
    subtitle: `${provider} details unavailable`,
    summary: `Rensaku could not load full details from ${provider} right now.`,
    detail,
    canConfigureSettings: false,
  };
}

export const SHOW_DETAILS_BUSY_DELAY_MS = 150;

export function resolveDelayedShowDetailsBusy(
  active = false,
  delayElapsed = false,
) {
  return Boolean(active && delayElapsed);
}

export const SHOW_DETAILS_RETRY_FEEDBACK_MIN_MS = 350;

export function resolveShowDetailsRetryBusy({
  retrying = false,
  feedbackHoldActive = false,
  hasDetails = false,
} = {}) {
  if (hasDetails) return false;
  return Boolean(retrying || feedbackHoldActive);
}

export const EPISODES_MAX_PAGE = 100;

export function mergeEpisodesPage(existingItems, incomingItems, page = 1) {
  const incoming = Array.isArray(incomingItems) ? incomingItems : [];
  const base =
    Number(page || 1) === 1 || !Array.isArray(existingItems)
      ? []
      : existingItems;
  const keyOf = (ep) => {
    const id = String(ep?.id || "").trim();
    if (id) return `id:${id}`;
    return `pos:${Number(ep?.season || 0)}:${Number(ep?.number || 0)}:${String(ep?.title || "").trim()}`;
  };
  const seen = new Set();
  const merged = [];
  for (const ep of base) {
    if (!ep) continue;
    const key = keyOf(ep);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(ep);
  }
  for (const ep of incoming) {
    if (!ep) continue;
    const key = keyOf(ep);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(ep);
  }
  merged.sort((a, b) => {
    const sDiff = Number(a?.season || 0) - Number(b?.season || 0);
    if (sDiff !== 0) return sDiff;
    return Number(a?.number || 0) - Number(b?.number || 0);
  });
  return merged;
}

export function nextEpisodesPageToLoad(state) {
  if (!state || state.status !== "ready" || !state.hasNextPage) {
    return null;
  }
  return Math.max(1, Number(state.loadedPage || 0) + 1);
}

export function retryEpisodesPageTarget(state) {
  if (!state) return 1;
  if (Number(state.pendingPage || 0) > 0) return Number(state.pendingPage);
  return Math.max(1, Number(state.loadedPage || 0) + 1);
}

export function hasReachedEpisodesPageLimit(state, totalCount = 0) {
  const loadedPage = Number(state?.loadedPage || 0);
  const itemsLen = Array.isArray(state?.items) ? state.items.length : 0;
  const total = Math.max(Number(totalCount || 0), Number(state?.total || 0));
  return loadedPage >= EPISODES_MAX_PAGE && total > itemsLen;
}

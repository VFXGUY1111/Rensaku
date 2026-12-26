import { mergeRowSubtitleSidecars } from "./folderRefresh.js";

export function normalizeLibraryPath(value) {
  const raw = String(value ?? "")
    .trim()
    .replace(/\\/g, "/");
  if (!raw) return "";
  const isUnc = /^\/\/[^/]/.test(raw);
  const body = raw.slice(isUnc ? 2 : 0).replace(/\/+/g, "/");
  let normalized = (isUnc ? "//" : "") + body;
  if (isUnc) {
    normalized = normalized.replace(/\/+$/g, "") || "//";
  } else if (/^[A-Za-z]:\/+$/.test(normalized)) {
    normalized = `${normalized[0]}:/`;
  } else if (normalized !== "/") {
    normalized = normalized.replace(/\/+$/g, "");
  }
  return normalized.toLowerCase();
}
export function sameLibraryPath(left, right) {
  const a = normalizeLibraryPath(left);
  const b = normalizeLibraryPath(right);
  return Boolean(a && b && a === b);
}
export function canUndoLibraryOrganizationForRoot(undoState, currentRoot) {
  return Boolean(
    undoState &&
    !undoState.recoveryUnresolved &&
    undoState.available &&
    sameLibraryPath(undoState.root, currentRoot),
  );
}
export function createLibraryPreviewWatcherCoordinator({ start, stop }) {
  let latestSession = 0;
  let desiredRoot = "";
  let queue = Promise.resolve();

  function enqueue(operation) {
    const run = queue.then(operation, operation);
    queue = run.catch(() => false);
    return run;
  }

  function syncStart(session, root) {
    const numericSession = Number(session);
    const nextRoot = String(root ?? "").trim();
    if (!Number.isFinite(numericSession) || numericSession < latestSession) {
      return Promise.resolve({ applied: false, stale: true, ok: false });
    }
    if (!nextRoot) {
      return syncStop(numericSession);
    }
    latestSession = numericSession;
    desiredRoot = nextRoot;
    return enqueue(async () => {
      if (
        numericSession !== latestSession ||
        !sameLibraryPath(desiredRoot, nextRoot)
      ) {
        return { applied: false, stale: true, ok: false };
      }
      try {
        await start(nextRoot);
        if (numericSession !== latestSession) {
          return { applied: false, stale: true, ok: false };
        }
        return { applied: true, stale: false, ok: true, root: nextRoot };
      } catch (error) {
        if (numericSession !== latestSession) {
          return { applied: false, stale: true, ok: false };
        }
        return {
          applied: true,
          stale: false,
          ok: false,
          root: nextRoot,
          error,
        };
      }
    });
  }

  function syncStop(session) {
    const numericSession = Number(session);
    if (!Number.isFinite(numericSession) || numericSession < latestSession) {
      return Promise.resolve({ applied: false, stale: true, ok: false });
    }
    latestSession = numericSession;
    desiredRoot = "";
    return enqueue(async () => {
      if (numericSession !== latestSession || desiredRoot !== "") {
        return { applied: false, stale: true, ok: false };
      }
      try {
        await stop();
        if (numericSession !== latestSession) {
          return { applied: false, stale: true, ok: false };
        }
        return { applied: true, stale: false, ok: true };
      } catch (error) {
        if (numericSession !== latestSession) {
          return { applied: false, stale: true, ok: false };
        }
        return { applied: true, stale: false, ok: false, error };
      }
    });
  }

  function reconcileCurrent() {
    const snapSession = latestSession;
    const snapRoot = desiredRoot;
    return enqueue(async () => {
      if (snapSession !== latestSession || snapRoot !== desiredRoot) {
        return { applied: false, stale: true, ok: false };
      }
      try {
        if (snapRoot) {
          await start(snapRoot);
        } else {
          await stop();
        }
        if (snapSession !== latestSession || snapRoot !== desiredRoot) {
          return { applied: false, stale: true, ok: false };
        }
        return { applied: true, stale: false, ok: true, root: snapRoot };
      } catch (error) {
        if (snapSession !== latestSession || snapRoot !== desiredRoot) {
          return { applied: false, stale: true, ok: false };
        }
        return {
          applied: true,
          stale: false,
          ok: false,
          root: snapRoot,
          error,
        };
      }
    });
  }

  return {
    syncStart,
    syncStop,
    reconcileCurrent,
    getState: () => ({ latestSession, desiredRoot }),
  };
}
export function enrichLibraryRows(rows, evidence) {
  const byPath = new Map(
    (Array.isArray(evidence) ? evidence : []).map((item) => [
      normalizeLibraryPath(item.fullPath),
      item,
    ]),
  );
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    ...row,
    ...(byPath.get(normalizeLibraryPath(row.fullPath)) || {}),
  }));
}
export function libraryActionBlocked(active, _seasons) {
  return Boolean(active);
}
export function sourceFolderCount(evidence) {
  const folders = new Set(
    (Array.isArray(evidence) ? evidence : []).map((item) =>
      normalizeLibraryPath(item?.relativeDirectory || "."),
    ),
  );
  return folders.size;
}
export function recursivePreviewCanvasClass(summary) {
  return summary
    ? "grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-2"
    : "grid min-h-0 grid-rows-[minmax(0,1fr)]";
}

export function libraryRootFolderLabel(root) {
  const normalized = String(root ?? "").replace(/[\\/]+$/g, "");
  const segments = normalized.split(/[\\/]+/).filter(Boolean);
  const leaf = segments.at(-1) ?? "";
  return leaf && !/^[A-Za-z]:$/.test(leaf) ? leaf : "Selected folder";
}
export function libraryGroupFullPath(root, relativeDirectory) {
  const selectedRoot = String(root ?? "").replace(/[\\/]+$/g, "");
  const relative = String(relativeDirectory ?? ".");
  if (!selectedRoot || relative === ".") return selectedRoot;
  const separator = selectedRoot.includes("\\") ? "\\" : "/";
  return `${selectedRoot}${separator}${relative.replace(/[\\/]+/g, separator)}`;
}
export function groupLibraryRows(rows, evidence, root = "") {
  const enriched = enrichLibraryRows(rows, evidence);
  const groups = new Map();
  for (const row of enriched) {
    const key = String(row.relativeDirectory || ".");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.entries()]
    .sort(([left], [right]) =>
      left.localeCompare(right, undefined, { numeric: true }),
    )
    .map(([key, groupedRows]) => ({
      key,
      label: key === "." ? libraryRootFolderLabel(root) : key,
      fullPath: libraryGroupFullPath(root, key),
      rows: groupedRows,
    }));
}
const RELEASE_NOISE_RX =
  /\s*(?:\[(?:2160p|1080p|720p|480p|4k|uhd|hdr(?:10)?|dv|web(?:-?dl|rip)?|blu-?ray|bdrip|bdremux|hdtv|hevc|h\.?26[45]|x26[45]|av1|vp9|aac(?:\d(?:\.\d)?)?|ddp?(?:\d(?:\.\d)?)?|flac|opus|dual(?:-?audio)?|multi(?:-?subs?)?|[0-9A-F]{8})\]|(?:2160p|1080p|720p|480p|4k|uhd|hdr(?:10)?|web-?dl|webrip|bdrip|bdremux|hdtv|hevc|h\.?26[45]|x26[45]|av1|aac|flac|opus))(?:\s*[-_. ]*)/gi;
const PURE_SEASON_RX =
  /^(?:(?:season|s)[ ._-]*0*\d{1,4}|0*\d{1,2}(?:st|nd|rd|th)[ ._-]+season|(?:part|cour)[ ._-]*0*\d{1,2})(?:[ ._-]+(?:part|cour)[ ._-]*0*\d{1,2})?$/i;
const TRAILING_SEASON_RX =
  /(?:[ ._-]+(?:season|s)[ ._-]*0*\d{1,4}|[ ._-]+0*\d{1,2}(?:st|nd|rd|th)[ ._-]+season)(?:[ ._-]+(?:part|cour)[ ._-]*0*\d{1,2})?$/i;
const STRUCTURAL_DIR_RX =
  /^(?:specials?|ovas?|onas?|extras?|bonus|subbed|dubbed|subs?|dubs?|dual[ ._-]*audio|english|japanese|raws?|bd|blu-?ray|web(?:-?dl|rip)?|dvd|tv|ncop|nced|creditless|trailers?|pvs?|(?:disc|disk|vol(?:ume)?)[ ._-]*0*\d{1,2})$/i;
const LEADING_EP_STEM_RX =
  /^(?:0*\d{1,4}(?:[ ._-]*-[ ._-]+.+)?|0*\d{1,4}[ ._]+(?:episode|ep)[ ._-]*0*\d{1,4}.*|s(?:eason)?[ ._-]*0*\d{1,4}[ ._-]*(?:e|ep|episode)[ ._-]*0*\d{1,4}.*|(?:e|ep|episode)[ ._-]*0*\d{1,4}(?:$|[ ._-]+.*))$/i;
const TRAILING_YEAR_RX = /\s*[\[(]((?:19|20)\d{2})[\])]\s*$/i;
const GENERIC_DIRS = new Set([
  "anime",
  "animes",
  "tv",
  "tv shows",
  "tv show",
  "series",
  "shows",
  "videos",
  "movies",
  "films",
  "media",
  "library",
  "downloads",
  "desktop",
  "documents",
  "new folder",
  "temp",
  "tmp",
  "incoming",
  "completed",
  "complete",
  "torrents",
  "unsorted",
  "misc",
  "other",
  "files",
  "watch",
  "test",
  "tests",
  "testing",
]);
const STRUCTURED_RX = [
  /(?:^|^(.*?)[ ._-]+)(?:S(?:eason)?[ ._-]*0*\d{1,4}[ ._-]*(?:E|EP|Episode)[ ._-]*0*\d{1,4}|0*\d{1,3}x0*\d{1,4})/i,
  /(?:^|^(.*?)[ ._-]+)(?:S(?:eason)?[ ._-]*0*\d{1,4})[ ._-]+(?:E(?:pisode)?[ ._-]*)?0*\d{1,4}/i,
  /(?:^|^(.*?)[ ._-]+)(?:SP|Special|OVA)[ ._-]*0*\d{1,4}/i,
  /(?:^|^(.*?)[ ._-]+)(?:E|EP|Episode)[ ._-]*0*\d{1,4}/i,
  /^(.*?)[ ._]*-[ ._]*0*\d{1,4}(?:[ ._-]*-[ ._-]*0*\d{1,4})?(?:v\d+)?(?:[ ._-]|$)/i,
];
const normKey = (v) =>
  String(v ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const cleanLbl = (v) =>
  String(v ?? "")
    .replace(RELEASE_NOISE_RX, " ")
    .replace(/^\s*\[[^\]]+\]\s*/, "")
    .replace(/[._]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[ _.-]+|[ _.-]+$/g, "");
function cleanDirCandidate(name) {
  const raw = String(name ?? "").trim();
  if (!raw || raw === "." || /^[A-Za-z]:$/.test(raw))
    return { title: "", structural: false };
  let cleaned = cleanLbl(raw.replace(TRAILING_YEAR_RX, ""));
  if (
    !cleaned ||
    PURE_SEASON_RX.test(cleaned) ||
    STRUCTURAL_DIR_RX.test(cleaned)
  )
    return { title: "", structural: true };
  const stripped = cleaned
    .replace(TRAILING_SEASON_RX, "")
    .replace(/[ _.-]+$/g, "")
    .trim();
  if (stripped !== cleaned) {
    if (!stripped) return { title: "", structural: true };
    cleaned = stripped;
  }
  return GENERIC_DIRS.has(normKey(cleaned))
    ? { title: "", structural: false }
    : { title: cleaned, structural: false };
}
function filenameTitle(name) {
  const stem = (
    String(name ?? "")
      .split(/[\\/]/)
      .pop() || ""
  ).replace(/\.[^.]+$/, "");
  for (const rx of STRUCTURED_RX) {
    const m = stem.match(rx);
    if (!m) continue;
    const c = cleanLbl(m[1] || "");
    return {
      matched: true,
      title:
        c && !PURE_SEASON_RX.test(c) && !STRUCTURAL_DIR_RX.test(c) ? c : "",
    };
  }
  return { matched: false, title: "" };
}
function rowDirSeriesTitle(row, root) {
  const full = String(row?.fullPath ?? "")
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean);
  const dirs =
    full.length > 1
      ? full.slice(0, -1)
      : [
          ...String(root ?? "")
            .replace(/\\/g, "/")
            .split("/")
            .filter(Boolean),
          ...String(row?.relativeDirectory ?? "")
            .replace(/\\/g, "/")
            .split("/")
            .filter((p) => p && p !== "."),
        ];
  for (let d = 0, i = dirs.length - 1; d < 4 && i >= 0; d += 1, i -= 1) {
    if (!dirs[i] || /^[A-Za-z]:$/.test(dirs[i])) return "";
    const { title, structural } = cleanDirCandidate(dirs[i]);
    if (title) return title;
    if (!structural) return "";
  }
  return "";
}
export function deriveSelectedLibraryTitle(
  rows,
  root = "",
  fallbackTitle = "",
) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return cleanDirCandidate(fallbackTitle).title;
  const byKey = new Map();
  for (const row of list) {
    const p = filenameTitle(row?.original);
    let cand = p.title || rowDirSeriesTitle(row, root);
    if (!cand && list.length === 1 && !p.matched) {
      const stem = (
        String(row?.original ?? "")
          .split(/[\\/]/)
          .pop() || ""
      )
        .replace(/\.[^.]+$/, "")
        .trim();
      if (stem && !LEADING_EP_STEM_RX.test(stem)) {
        const mv = cleanLbl(stem.replace(TRAILING_YEAR_RX, ""));
        if (mv && !PURE_SEASON_RX.test(mv) && !STRUCTURAL_DIR_RX.test(mv))
          cand = mv;
      }
    }
    const k = normKey(cand);
    if (k && !byKey.has(k)) byKey.set(k, cand);
  }
  if (byKey.size > 1) return "";
  if (byKey.size === 1) return [...byKey.values()][0];
  return cleanDirCandidate(fallbackTitle).title;
}
export function buildSelectedLibraryPreview(
  preview,
  selectedPaths,
  subtitlesIgnored,
) {
  const selected = new Set((selectedPaths || []).map(normalizeLibraryPath));
  const evidence = (preview.evidence || []).filter((item) =>
    selected.has(normalizeLibraryPath(item.fullPath)),
  );
  const rows = enrichLibraryRows(preview.scanResult?.rows || [], evidence)
    .filter((row) => selected.has(normalizeLibraryPath(row.fullPath)))
    .map((row) => ({
      ...row,
      included: true,
      newName: row.original,
      subtitleSidecars: subtitlesIgnored ? [] : row.subtitleSidecars,
    }));
  const seasons = [
    ...new Set(
      rows
        .map((row) => row.detectedSeason || row.detectedFolderSeason || 0)
        .filter((value) => value > 0),
    ),
  ].sort((a, b) => a - b);
  const subtitleMatched = subtitlesIgnored
    ? 0
    : rows.reduce(
        (total, row) => total + (row.subtitleSidecars || []).length,
        0,
      );
  const title = deriveSelectedLibraryTitle(
    rows,
    preview.root,
    preview.scanResult?.title || "",
  );
  const needsMetadata = rows.some(
    (row) =>
      row.numberingConfidence === "metadata-required" ||
      row.numberingConfidence === "unresolved",
  );
  return {
    ...preview,
    evidence,
    summary: { ...preview.summary, videosFound: rows.length },
    scanResult: {
      ...preview.scanResult,
      title,
      needsMetadata,
      rows,
      seasons: seasons.length ? seasons : [1],
      selectedSeason:
        seasons.length === 1 ? seasons[0] : seasons.length > 1 ? 0 : 1,
      subtitleMatched,
      subtitleUnmatched: subtitlesIgnored
        ? 0
        : preview.scanResult?.subtitleUnmatched || 0,
    },
  };
}
export function formatLibraryFolderLabel(value) {
  return String(value ?? "")
    .split(/[\\/]+/)
    .filter(Boolean)
    .join(" › ");
}
export function hasLibraryRowEvidence(currentRows, enrichedRows) {
  if (!Array.isArray(currentRows) || !Array.isArray(enrichedRows)) return true;
  if (currentRows.length !== enrichedRows.length) return true;
  return currentRows.every((row, index) => {
    const enriched = enrichedRows[index] || {};
    return (
      row.relativeDirectory === enriched.relativeDirectory &&
      row.folderKind === enriched.folderKind &&
      row.detectedFolderSeason === enriched.detectedFolderSeason &&
      row.scanWarning === enriched.scanWarning
    );
  });
}
export function shouldShowRowSourceContext(active, sourceFolderCountValue) {
  return Boolean(active && Number(sourceFolderCountValue) > 1);
}
export function preserveReadOnlyLibraryNames(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) =>
    row.newName === row.original ? row : { ...row, newName: row.original },
  );
}
export function shouldApplyEpisodeRangeValidation(
  libraryPreviewActive,
  movieTemplateActive,
) {
  return !libraryPreviewActive && !movieTemplateActive;
}
export function selectedLibrarySourceFolders(preview, selectedPaths) {
  const selected = new Set((selectedPaths || []).map(normalizeLibraryPath));
  const groups = groupLibraryRows(
    preview?.scanResult?.rows || [],
    preview?.evidence || [],
  );
  return groups
    .filter(
      (group) =>
        group.rows.length > 0 &&
        group.rows.every((row) =>
          selected.has(normalizeLibraryPath(row.fullPath)),
        ),
    )
    .map((group) => normalizeLibraryPath(group.key));
}
export function buildRefreshedLibrarySelection(
  preview,
  selectedPaths,
  selectedFolders,
  subtitlesIgnored,
) {
  const selected = new Set((selectedPaths || []).map(normalizeLibraryPath));
  const folders = new Set((selectedFolders || []).map(normalizeLibraryPath));
  const enriched = enrichLibraryRows(
    preview?.scanResult?.rows || [],
    preview?.evidence || [],
  );
  const retainedPaths = enriched
    .filter((row) => {
      const path = normalizeLibraryPath(row.fullPath);
      const folder = normalizeLibraryPath(row.relativeDirectory || ".");
      return selected.has(path) || folders.has(folder);
    })
    .map((row) => row.fullPath);
  return buildSelectedLibraryPreview(preview, retainedPaths, subtitlesIgnored);
}
export function mergeRefreshedLibrarySelection(
  preview,
  currentRows,
  selectedPaths,
  selectedFolders,
  subtitlesIgnored,
  fallbackLanguage = "",
) {
  const refreshed = buildRefreshedLibrarySelection(
    preview,
    selectedPaths,
    selectedFolders,
    subtitlesIgnored,
  );
  const currentByPath = new Map(
    (Array.isArray(currentRows) ? currentRows : []).map((row) => [
      normalizeLibraryPath(row.fullPath),
      row,
    ]),
  );
  const rows = (refreshed.scanResult?.rows || []).map((row) => {
    const existing = currentByPath.get(normalizeLibraryPath(row.fullPath));
    if (!existing) {
      return {
        ...row,
        subtitleSidecars: subtitlesIgnored
          ? []
          : mergeRowSubtitleSidecars(null, row, {
              fallbackLanguage,
              videoName: row.original,
            }),
      };
    }
    const nextVideoName =
      typeof existing.newName === "string" && existing.newName
        ? existing.newName
        : row.original;
    return {
      ...row,
      included:
        typeof existing.included === "boolean" ? existing.included : true,
      episodeTitle:
        typeof existing.episodeTitle === "string"
          ? existing.episodeTitle
          : row.episodeTitle,
      ...(existing.absoluteEpisode !== undefined
        ? {
            absoluteEpisode: existing.absoluteEpisode,
            absoluteEpisodeEnd: existing.absoluteEpisodeEnd,
            absoluteEpisodeSource: existing.absoluteEpisodeSource,
          }
        : {}),
      newName: nextVideoName,
      subtitleSidecars: subtitlesIgnored
        ? []
        : mergeRowSubtitleSidecars(existing, row, {
            fallbackLanguage,
            videoName: nextVideoName,
          }),
    };
  });
  const subtitleMatched = subtitlesIgnored
    ? 0
    : rows.reduce(
        (total, item) => total + (item.subtitleSidecars || []).length,
        0,
      );
  return {
    ...refreshed,
    scanResult: {
      ...refreshed.scanResult,
      rows,
      subtitleMatched,
    },
  };
}
export function organizationUndoSelectionPaths(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => !["blocked", "skipped"].includes(row.action))
    .map((row) => row.sourcePath)
    .filter(Boolean);
}
export function buildPostOrganizationLibrarySelection(
  preview,
  targetPaths,
  subtitlesIgnored,
) {
  return buildSelectedLibraryPreview(preview, targetPaths, subtitlesIgnored);
}
export function resolveOrganizationUndoVideoPaths(
  preview,
  restoredMoves,
  savedPaths,
) {
  const videoPaths = (preview?.scanResult?.rows ?? []).map(
    (row) => row.fullPath,
  );
  const videoPathKeys = new Set(videoPaths.map(normalizeLibraryPath));
  const restoredTargets = (Array.isArray(restoredMoves) ? restoredMoves : [])
    .map((move) => move?.targetPath)
    .filter((path) => path && videoPathKeys.has(normalizeLibraryPath(path)));
  const retainedSavedPaths = (
    Array.isArray(savedPaths) ? savedPaths : []
  ).filter((path) => path && videoPathKeys.has(normalizeLibraryPath(path)));
  const merged = [];
  const seen = new Set();
  for (const path of [...restoredTargets, ...retainedSavedPaths]) {
    const key = normalizeLibraryPath(path);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(path);
  }
  return merged.length ? merged : videoPaths;
}
export function subtitleStateAfterLibraryRefresh(
  preserveDecision,
  subtitlesIgnored,
  matchedCount,
) {
  if (preserveDecision && subtitlesIgnored) return "ignored";
  return Number(matchedCount) > 0 ? "pending" : "none";
}
const ORG_PROSE_CONNECTORS = [
  "and ",
  "or ",
  "to ",
  "into ",
  "from ",
  "because ",
  "while ",
  "when ",
  "before ",
  "after ",
  "during ",
  "-> ",
  "=> ",
];

const ORG_STATUS_PROSE_PREFIXES = [
  "failed ",
  "error ",
  "could ",
  "cannot ",
  "can't ",
  "timed ",
  "was ",
  "were ",
  "is ",
  "are ",
  "not ",
  "did ",
  "does ",
  "has ",
  "have ",
  "had ",
  "but ",
  "yet ",
  "remains ",
  "remain ",
];

const ORG_HONORIFIC_SEGMENTS = new Set([
  "dr",
  "mr",
  "ms",
  "mrs",
  "st",
  "jr",
  "sr",
  "vs",
]);

function isAsciiLetter(ch) {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
}

function isAsciiDigit(ch) {
  return ch >= "0" && ch <= "9";
}

function isAsciiAlphaNum(ch) {
  return isAsciiLetter(ch) || isAsciiDigit(ch);
}

function isTempTxFilename(name) {
  const low = String(name ?? "")
    .trim()
    .toLowerCase();
  return low.startsWith(".aniloom-transaction-") && low.endsWith(".tmp");
}

function sanitizeOrgPathLabel(raw) {
  const trimmed = String(raw ?? "").trim();
  const cleaned = trimmed.replace(/[/\\]+$/g, "");
  if (!cleaned) return "local path";
  if (cleaned.length === 2 && isAsciiLetter(cleaned[0]) && cleaned[1] === ":") {
    return "selected folder";
  }
  const parts = cleaned.split(/[\\/]+/).filter(Boolean);
  if (
    (trimmed.startsWith("\\\\") || trimmed.startsWith("//")) &&
    parts.length <= 2
  ) {
    return "network location";
  }
  if (!parts.length) return "local path";
  const base = parts[parts.length - 1];
  if (base === "." || base === "..") return "local path";
  if (isTempTxFilename(base)) return "temporary staging file";
  return base;
}

function hasGeneralOrgFileExtension(tail) {
  const low = String(tail ?? "")
    .trim()
    .toLowerCase();
  if (isTempTxFilename(low)) return true;
  const dot = low.lastIndexOf(".");
  if (dot <= 0 || dot === low.length - 1) return false;
  const ext = low.slice(dot);
  if (ext.length < 2 || ext.length > 9 || !isAsciiLetter(ext[1])) return false;
  for (let i = 2; i < ext.length; i += 1) {
    if (!isAsciiAlphaNum(ext[i])) return false;
  }
  return true;
}

function startsWithEmbeddedOrgPath(rest) {
  if (
    rest.length >= 3 &&
    isAsciiLetter(rest[0]) &&
    rest[1] === ":" &&
    (rest[2] === "\\" || rest[2] === "/")
  ) {
    return true;
  }
  if (rest.startsWith("\\\\") || rest.startsWith("//")) {
    return true;
  }
  if (rest.length >= 2 && rest[0] === "/" && !/\s/.test(rest[1])) {
    return true;
  }
  return false;
}

function sliceUntilOrgHardDelimiter(rest) {
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    if ("\r\n\"'<>|".includes(ch)) return rest.slice(0, i);
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") {
      if (parenDepth === 0) return rest.slice(0, i);
      parenDepth -= 1;
    } else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") {
      if (bracketDepth === 0) return rest.slice(0, i);
      bracketDepth -= 1;
    } else if (
      ch === ":" &&
      (i + 1 === rest.length || /\s/.test(rest[i + 1]))
    ) {
      return rest.slice(0, i);
    } else if (
      (ch === ";" || ch === ",") &&
      i + 1 < rest.length &&
      /\s/.test(rest[i + 1])
    ) {
      return rest.slice(0, i);
    }
  }
  return rest;
}

function lastOrgSegmentBeforeWs(seg) {
  const slash = Math.max(seg.lastIndexOf("/"), seg.lastIndexOf("\\"));
  return slash >= 0 ? seg.slice(slash + 1) : seg;
}

function restContinuesOrgPath(segSoFar, rest, afterExt) {
  const chunk = sliceUntilOrgHardDelimiter(rest);
  if (segSoFar.includes("\\")) {
    return chunk.includes("\\");
  }
  let unspacedSlashes = 0;
  let firstSlashIdx = -1;
  for (let i = 1; i + 1 < chunk.length; i += 1) {
    if (
      chunk[i] === "/" &&
      !/\s/.test(chunk[i - 1]) &&
      !/\s/.test(chunk[i + 1])
    ) {
      unspacedSlashes += 1;
      if (firstSlashIdx === -1) firstSlashIdx = i;
    }
  }
  if (!afterExt) {
    return unspacedSlashes > 0;
  }
  if (unspacedSlashes >= 2) {
    return true;
  }
  if (unspacedSlashes === 1 && firstSlashIdx >= 0) {
    const afterSlash = chunk.slice(firstSlashIdx + 1).trim();
    const fields = afterSlash ? afterSlash.split(/\s+/) : [];
    if (
      fields.length > 0 &&
      hasGeneralOrgFileExtension(fields[fields.length - 1])
    ) {
      return true;
    }
  }
  return false;
}

function shouldBreakOrgPathAtDot(s, start, dotIdx) {
  if (dotIdx <= start) return false;
  if (dotIdx + 1 === s.length) return true;
  if (!/\s/.test(s[dotIdx + 1])) return false;
  const tail = lastOrgSegmentBeforeWs(s.slice(start, dotIdx));
  if (hasGeneralOrgFileExtension(tail)) return true;
  const rest = s.slice(dotIdx + 1).trimStart();
  const chunk = sliceUntilOrgHardDelimiter(rest);
  if (chunk.includes("\\")) return false;
  const fields = chunk.trim() ? chunk.trim().split(/\s+/) : [];
  if (
    fields.length > 0 &&
    hasGeneralOrgFileExtension(fields[fields.length - 1])
  ) {
    return false;
  }
  if (ORG_HONORIFIC_SEGMENTS.has(tail.toLowerCase()) && !chunk.includes("/")) {
    return false;
  }
  return true;
}

function findOrgPathEnd(s, start) {
  const n = s.length;
  let i = start;
  let parenDepth = 0;
  let bracketDepth = 0;
  while (i < n) {
    const ch = s[i];
    if ("\r\n\"'<>|".includes(ch)) break;
    if (ch === "(") {
      parenDepth += 1;
    } else if (ch === ")") {
      if (parenDepth === 0) break;
      parenDepth -= 1;
    } else if (ch === "[") {
      bracketDepth += 1;
    } else if (ch === "]") {
      if (bracketDepth === 0) break;
      bracketDepth -= 1;
    } else if (
      ch === ":" &&
      i > start + 1 &&
      (i + 1 === n || /\s/.test(s[i + 1]))
    ) {
      break;
    } else if ((ch === ";" || ch === ",") && i + 1 < n && /\s/.test(s[i + 1])) {
      break;
    } else if (ch === "." && shouldBreakOrgPathAtDot(s, start, i)) {
      break;
    } else if (/\s/.test(ch) && i + 1 < n) {
      const rest = s.slice(i).trimStart();
      if (startsWithEmbeddedOrgPath(rest)) break;
      const seg = s.slice(start, i);
      const tail = lastOrgSegmentBeforeWs(seg);
      const extDone = hasGeneralOrgFileExtension(tail);
      const lowRest = rest.toLowerCase();
      if (
        rest.startsWith("/ ") ||
        rest.startsWith("-> ") ||
        rest.startsWith("=> ")
      ) {
        break;
      }
      if (ORG_PROSE_CONNECTORS.some((conn) => lowRest.startsWith(conn))) {
        const parts = rest.split(/\s+/);
        const afterConn =
          parts.length > 1 ? rest.slice(rest.indexOf(parts[1])) : "";
        if (
          startsWithEmbeddedOrgPath(afterConn) ||
          extDone ||
          !restContinuesOrgPath(seg, rest, extDone)
        ) {
          break;
        }
      }
      if (ORG_STATUS_PROSE_PREFIXES.some((pref) => lowRest.startsWith(pref))) {
        if (extDone || !restContinuesOrgPath(seg, rest, extDone)) {
          break;
        }
      }
      if (extDone && !restContinuesOrgPath(seg, rest, true)) {
        break;
      }
    }
    i += 1;
  }
  return i;
}

function ensureSentencePunctuation(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (/[.!?]$/.test(text)) return text;
  if (/\.\s+\([^)]+\)$/.test(text)) return text;
  return `${text}.`;
}

function orgFailureOriginalFile(result) {
  const rawPath =
    result?.rollbackFailures?.[0]?.sourcePath ||
    result?.recoveryFailures?.[0]?.sourcePath ||
    "";
  const clean = String(rawPath).trim();
  if (!clean) return undefined;
  const base = clean.split(/[\\/]/).pop() || "";
  if (!base || isTempTxFilename(base)) return undefined;
  return base;
}

export function sanitizeLibraryOrganizationError(error) {
  const rawInput =
    error && typeof error === "object" && "message" in error
      ? error.message
      : error;
  const raw = String(rawInput ?? "")
    .trim()
    .replace(/^(?:error:\s*)+/i, "")
    .trim();
  if (!raw) return "";

  let out = "";
  let i = 0;
  const n = raw.length;
  while (i < n) {
    if (
      i + 2 < n &&
      isAsciiLetter(raw[i]) &&
      raw[i + 1] === ":" &&
      (raw[i + 2] === "\\" || raw[i + 2] === "/") &&
      (i === 0 || !isAsciiAlphaNum(raw[i - 1]))
    ) {
      const end = findOrgPathEnd(raw, i);
      const seg = raw.slice(i, end);
      const trimmed = seg.trimEnd();
      out += sanitizeOrgPathLabel(trimmed) + seg.slice(trimmed.length);
      i = end;
      continue;
    }
    if (
      i + 2 < n &&
      (raw.slice(i, i + 2) === "\\\\" || raw.slice(i, i + 2) === "//") &&
      raw[i + 2] !== "\\" &&
      raw[i + 2] !== "/" &&
      !/\s/.test(raw[i + 2]) &&
      (i === 0 || (raw[i - 1] !== ":" && !isAsciiAlphaNum(raw[i - 1])))
    ) {
      const end = findOrgPathEnd(raw, i);
      const seg = raw.slice(i, end);
      const trimmed = seg.trimEnd();
      out += sanitizeOrgPathLabel(trimmed) + seg.slice(trimmed.length);
      i = end;
      continue;
    }
    if (
      raw[i] === "/" &&
      i + 1 < n &&
      raw[i + 1] !== "/" &&
      !/[\s"'<>|:]/.test(raw[i + 1]) &&
      (i === 0 || " \t\r\n(\"'[=,;:".includes(raw[i - 1]))
    ) {
      if (!(i >= 2 && raw.slice(i - 2, i) === ":/")) {
        const end = findOrgPathEnd(raw, i);
        const seg = raw.slice(i, end);
        const trimmed = seg.trimEnd();
        const firstTok = trimmed.split(/\s+/)[0] || trimmed;
        const slashCount = (firstTok.match(/\//g) || []).length;
        if (
          firstTok.toLowerCase().startsWith("/.aniloom-transaction-") ||
          slashCount >= 2 ||
          (firstTok.includes(".") && !firstTok.endsWith("."))
        ) {
          out += sanitizeOrgPathLabel(trimmed) + seg.slice(trimmed.length);
          i = end;
          continue;
        }
      }
    }
    out += raw[i];
    i += 1;
  }

  return out
    .replace(
      /\.aniloom-transaction-[^\s/\\:*?"<>|]+\.tmp/gi,
      "temporary staging file",
    )
    .trim();
}

const ORG_ALREADY_RESTORED_RE =
  /\b(?:all (?:original|staged) files were restored|your organized files (?:were restored|remain unchanged)|no files were (?:moved|changed|modified)|remains? unchanged|remain in place)\b/i;

export function formatLibraryOrganizationFailureMessage(result, error = null) {
  if (error !== null && error !== undefined) {
    const clean = sanitizeLibraryOrganizationError(error).replace(
      /^(?:could not apply file changes|organization failed)\s*:\s*/i,
      "",
    );
    if (!clean) return "Could not apply file changes.";
    if (
      /^(?:could not apply file changes\b|organization (?:was |did not |could not |completed ))/i.test(
        clean,
      )
    ) {
      return ensureSentencePunctuation(clean);
    }
    return `Could not apply file changes: ${ensureSentencePunctuation(clean)}`;
  }

  const clean = ensureSentencePunctuation(
    sanitizeLibraryOrganizationError(result?.message || ""),
  );
  if (result?.rollbackComplete) {
    if (!clean) {
      return "Could not apply file changes. All original files were restored.";
    }
    if (ORG_ALREADY_RESTORED_RE.test(clean)) {
      return clean;
    }
    if (Array.isArray(result?.rolledBack) && result.rolledBack.length > 0) {
      return `${clean} All original files were restored.`;
    }
    return `${clean} No files were changed.`;
  }

  return (
    clean ||
    "Could not apply file changes, and automatic recovery was incomplete."
  );
}

export function formatLibraryOrganizationRecoveryWarning(result) {
  const failures = Array.isArray(result?.rollbackFailures)
    ? result.rollbackFailures.length
    : 0;
  const leftovers = Array.isArray(result?.leftoverTemporaryPaths)
    ? result.leftoverTemporaryPaths.length
    : 0;
  const parts = [];
  if (failures > 0) {
    parts.push(
      `${failures} file${failures === 1 ? "" : "s"} could not be restored`,
    );
  }
  if (leftovers > 0) {
    parts.push(
      `${leftovers} temporary recovery file${leftovers === 1 ? "" : "s"} remain${leftovers === 1 ? "s" : ""}`,
    );
  }
  const detail = parts.length ? ` (${parts.join(", ")})` : "";
  return `Automatic recovery did not finish${detail}. Do not start another organization operation.`;
}

export function formatLibraryOrganizationUndoFailureMessage(
  result,
  error = null,
) {
  if (error !== null && error !== undefined) {
    const clean = sanitizeLibraryOrganizationError(error).replace(
      /^(?:could not undo file changes|undo failed)\s*:\s*/i,
      "",
    );
    if (!clean) return "Could not undo file changes.";
    if (
      /^(?:could not undo file changes\b|undo (?:was |did not |could not ))/i.test(
        clean,
      )
    ) {
      return ensureSentencePunctuation(clean);
    }
    return `Could not undo file changes: ${ensureSentencePunctuation(clean)}`;
  }

  const clean = ensureSentencePunctuation(
    sanitizeLibraryOrganizationError(result?.message || ""),
  );
  if (result?.recoveryComplete) {
    if (!clean) {
      return "Could not undo file changes. Your organized files were restored.";
    }
    if (ORG_ALREADY_RESTORED_RE.test(clean)) {
      return clean;
    }
    return `${clean} Your organized files remain unchanged.`;
  }

  return (
    clean ||
    "Could not undo file changes, and automatic recovery was incomplete."
  );
}

export function formatLibraryOrganizationUndoSuccessMessage(result) {
  const clean = sanitizeLibraryOrganizationError(result?.message || "");
  if (!clean) {
    return "Organization was undone successfully.";
  }
  return ensureSentencePunctuation(clean);
}

export function formatLibraryOrganizationUndoRecoveryWarning(result) {
  const failures = Array.isArray(result?.recoveryFailures)
    ? result.recoveryFailures.length
    : 0;
  const leftovers = Array.isArray(result?.leftoverTemporaryPaths)
    ? result.leftoverTemporaryPaths.length
    : 0;
  const parts = [];
  if (failures > 0) {
    parts.push(
      `${failures} file${failures === 1 ? "" : "s"} could not be recovered`,
    );
  }
  if (leftovers > 0) {
    parts.push(
      `${leftovers} temporary recovery file${leftovers === 1 ? "" : "s"} remain${leftovers === 1 ? "s" : ""}`,
    );
  }
  const detail = parts.length ? ` (${parts.join(", ")})` : "";
  return `Automatic Undo recovery did not finish${detail}. Do not start another organization operation.`;
}

export function buildLibraryOrganizationDiagnosticEntry({
  operation,
  result = null,
  error = null,
  conflictBehavior = "",
}) {
  const originalFile = orgFailureOriginalFile(result);
  const reason =
    error !== null && error !== undefined
      ? sanitizeLibraryOrganizationError(error) || "Operation failed."
      : sanitizeLibraryOrganizationError(result?.message || "") ||
        "Operation did not complete.";
  return {
    operation: String(operation || "Organize library files"),
    ...(originalFile ? { originalFile } : {}),
    ...(conflictBehavior ? { conflictBehavior } : {}),
    reason,
  };
}

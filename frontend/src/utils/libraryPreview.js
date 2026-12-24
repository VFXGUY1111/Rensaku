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

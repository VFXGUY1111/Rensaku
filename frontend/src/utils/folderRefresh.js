export function normalizeFolderPath(value) {
  return String(value ?? "")
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .toLowerCase();
}

const VALID_SUBTITLE_LANG_RX = /^[a-z]{2,3}(?:-[a-z]{2})?$/i;

function isConfirmedSubtitleLanguage(value) {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  return (
    Boolean(normalized) &&
    normalized !== "und" &&
    VALID_SUBTITLE_LANG_RX.test(normalized)
  );
}

function normalizeMediaKey(value) {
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

function sameDirectory(leftDir, rightDir) {
  const left = splitVolumeAndSegments(leftDir);
  const right = splitVolumeAndSegments(rightDir);
  if (left.volume.toLowerCase() !== right.volume.toLowerCase()) return false;
  if (left.segments.length !== right.segments.length) return false;
  const leftPosixRoot =
    !left.volume &&
    String(leftDir ?? "")
      .trim()
      .replace(/\\/g, "/")
      .startsWith("/");
  const rightPosixRoot =
    !right.volume &&
    String(rightDir ?? "")
      .trim()
      .replace(/\\/g, "/")
      .startsWith("/");
  if (leftPosixRoot !== rightPosixRoot) return false;
  return left.segments.every(
    (segment, index) =>
      segment.toLowerCase() === right.segments[index].toLowerCase(),
  );
}

function formatSubtitleSidecarName(videoName, language, flags, originalName) {
  const base = String(videoName ?? "").replace(/\.[^.]+$/, "");
  const extMatch = String(originalName ?? "").match(/(\.[^.]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : ".srt";
  const flagSuffix = flags ? `.${flags}` : "";
  return `${base}.${language}${flagSuffix}${ext}`;
}

export function mergeRowSubtitleSidecars(
  existingRow,
  scannedRow,
  options = {},
) {
  const fallbackRaw = String(options?.fallbackLanguage ?? "")
    .trim()
    .toLowerCase();
  const fallbackLanguage = isConfirmedSubtitleLanguage(fallbackRaw)
    ? fallbackRaw
    : "";
  const targetVideoName =
    options?.videoName ||
    existingRow?.newName ||
    scannedRow?.newName ||
    scannedRow?.original ||
    "";
  const videoDir = directoryFromFullPath(
    scannedRow?.fullPath || existingRow?.fullPath || "",
  );
  const existingSidecars = Array.isArray(existingRow?.subtitleSidecars)
    ? existingRow.subtitleSidecars
    : [];
  const existingByPath = new Map(
    existingSidecars.map((sidecar) => [
      normalizeMediaKey(sidecar.fullPath),
      sidecar,
    ]),
  );
  const scannedSidecars = Array.isArray(scannedRow?.subtitleSidecars)
    ? scannedRow.subtitleSidecars
    : [];
  const seen = new Set();
  const merged = [];

  for (const scanned of scannedSidecars) {
    const key = normalizeMediaKey(scanned.fullPath);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const existing = existingByPath.get(key);
    const diskLang = String(scanned.language ?? "")
      .trim()
      .toLowerCase();
    const existingLang = String(existing?.language ?? "")
      .trim()
      .toLowerCase();
    const resolvedLanguage = isConfirmedSubtitleLanguage(diskLang)
      ? diskLang
      : isConfirmedSubtitleLanguage(existingLang)
        ? existingLang
        : fallbackLanguage || "und";
    const flags = scanned.flags ?? existing?.flags ?? "";
    const original = scanned.original || existing?.original || "";
    merged.push({
      ...scanned,
      original,
      language: resolvedLanguage,
      flags,
      newName: targetVideoName
        ? formatSubtitleSidecarName(
            targetVideoName,
            resolvedLanguage,
            flags,
            original,
          )
        : scanned.newName,
    });
  }

  for (const existing of existingSidecars) {
    const key = normalizeMediaKey(existing.fullPath);
    if (!key || seen.has(key)) continue;
    const sidecarDir = directoryFromFullPath(existing.fullPath);
    if (!videoDir || !sidecarDir) continue;
    if (sameDirectory(sidecarDir, videoDir)) {
      continue;
    }
    seen.add(key);
    const existingLang = String(existing.language ?? "")
      .trim()
      .toLowerCase();
    const resolvedLanguage = isConfirmedSubtitleLanguage(existingLang)
      ? existingLang
      : fallbackLanguage || "und";
    const flags = existing.flags ?? "";
    merged.push({
      ...existing,
      language: resolvedLanguage,
      newName: targetVideoName
        ? formatSubtitleSidecarName(
            targetVideoName,
            resolvedLanguage,
            flags,
            existing.original,
          )
        : existing.newName,
    });
  }

  return merged;
}

function folderContentSignatures(rows) {
  const signatures = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    const videoKey = normalizeMediaKey(row?.fullPath);
    signatures.add(`v::${videoKey}::${row?.original ?? ""}`);
    for (const sidecar of Array.isArray(row?.subtitleSidecars)
      ? row.subtitleSidecars
      : []) {
      const subKey = normalizeMediaKey(sidecar?.fullPath);
      const lang = String(sidecar?.language ?? "und")
        .trim()
        .toLowerCase();
      const flags = String(sidecar?.flags ?? "")
        .trim()
        .toLowerCase();
      signatures.add(
        `s::${videoKey}::${subKey}::${sidecar?.original ?? ""}::${lang}::${flags}`,
      );
    }
  }
  return signatures;
}

export function hasWatchedFolderContentsChanged(currentRows, nextRows) {
  const current = folderContentSignatures(currentRows);
  const next = folderContentSignatures(nextRows);
  if (current.size !== next.size) return true;
  for (const entry of next) {
    if (!current.has(entry)) return true;
  }
  return false;
}

export function mergeFolderRows(currentRows, scannedRows, options = {}) {
  const currentByPath = new Map(
    (Array.isArray(currentRows) ? currentRows : []).map((row) => [
      normalizeMediaKey(row.fullPath),
      row,
    ]),
  );

  return (Array.isArray(scannedRows) ? scannedRows : []).map((scanned) => {
    const existing = currentByPath.get(normalizeMediaKey(scanned.fullPath));

    if (!existing) {
      return {
        ...scanned,
        included: scanned.included !== false,
        episodeTitle: scanned.episodeTitle || `Episode ${scanned.episode || 1}`,
        newName: scanned.original,
        subtitleSidecars: mergeRowSubtitleSidecars(null, scanned, {
          fallbackLanguage: options?.fallbackLanguage,
          videoName: scanned.original,
        }),
      };
    }

    const nextVideoName = existing.newName || scanned.original;
    return {
      ...scanned,
      included: existing.included,
      episodeTitle:
        existing.episodeTitle ||
        scanned.episodeTitle ||
        `Episode ${scanned.episode || 1}`,
      newName: nextVideoName,
      subtitleSidecars: mergeRowSubtitleSidecars(existing, scanned, {
        fallbackLanguage: options?.fallbackLanguage,
        videoName: nextVideoName,
      }),
    };
  });
}

export function applyDetectedSubtitlePreference(rows, ignored) {
  const source = Array.isArray(rows) ? rows : [];
  if (!ignored) return source;
  return source.map((row) => ({ ...row, subtitleSidecars: [] }));
}

export function folderOrganizationTemplateError(template) {
  const value = String(template || "").trim();
  if (!value) return "Enter a folder template.";
  if (/^(?:[\\/]|[A-Za-z]:)/.test(value)) {
    return "Use a path relative to the selected folder.";
  }
  if (value.replaceAll("\\", "/").split("/").includes("..")) {
    return "The folder template cannot leave the selected folder.";
  }
  const supported = new Set([
    "series_title",
    "title",
    "season",
    "year",
    "provider",
    "type",
    "language",
  ]);
  for (const match of value.matchAll(
    /\{([A-Za-z_][A-Za-z0-9_]*)(?::\d+)?\}/g,
  )) {
    if (!supported.has(match[1])) {
      return "Unsupported folder token: {" + match[1] + "}";
    }
  }
  return "";
}

export const EMPTY_SUBTITLE_FOLDER_ERROR =
  "the selected folder does not contain supported subtitle files";

export function isEmptySubtitleFolderError(error) {
  const message = String(error ?? "")
    .replace(/^error:\s*/i, "")
    .trim()
    .toLowerCase();
  return message === EMPTY_SUBTITLE_FOLDER_ERROR;
}

export const DIRECT_UNDO_WATCHER_RESTART_ERROR_PREFIX =
  "all files were restored, but failed to restore original folder watcher:";

function normalizeDirectOpErrorMessage(error) {
  const raw =
    error && typeof error === "object" && "message" in error
      ? error.message
      : error;
  return String(raw ?? "")
    .trim()
    .replace(/^error:\s*/i, "")
    .trim();
}

export function isDirectUndoWatcherRestartError(error) {
  return normalizeDirectOpErrorMessage(error)
    .toLowerCase()
    .startsWith(DIRECT_UNDO_WATCHER_RESTART_ERROR_PREFIX);
}

export const DIRECT_RENAME_WATCH_DEST_ERROR_PREFIX =
  "watch organized destination:";

export const DIRECT_RENAME_INCOMPLETE_RECOVERY_PREFIX =
  "rename failed and recovery is incomplete:";

export const DIRECT_UNDO_INCOMPLETE_RECOVERY_PREFIX =
  "undo failed and recovery is incomplete:";

export const DIRECT_INCOMPLETE_RECOVERY_SUFFIX =
  " | further direct rename and undo operations are blocked until resolved";

export const DIRECT_RENAME_WATCHER_RESTORE_MARKER =
  " (and failed to restore original folder watcher: ";

function causeHasWatcherRestoreFailure(causeLower) {
  const markerIndex = causeLower.indexOf(DIRECT_RENAME_WATCHER_RESTORE_MARKER);
  return markerIndex > 0 && causeLower.endsWith(")");
}

export function isDirectIncompleteRecoveryError(error) {
  const lower = normalizeDirectOpErrorMessage(error).toLowerCase();
  return (
    (lower.startsWith(DIRECT_RENAME_INCOMPLETE_RECOVERY_PREFIX) ||
      lower.startsWith(DIRECT_UNDO_INCOMPLETE_RECOVERY_PREFIX)) &&
    lower.endsWith(DIRECT_INCOMPLETE_RECOVERY_SUFFIX)
  );
}

export function classifyDirectRenameWatcherRollbackError(error) {
  const lower = normalizeDirectOpErrorMessage(error).toLowerCase();
  if (lower.startsWith(DIRECT_RENAME_WATCH_DEST_ERROR_PREFIX)) {
    return causeHasWatcherRestoreFailure(lower)
      ? "rolled-back-watcher-stopped"
      : "rolled-back-watcher-ok";
  }
  if (
    lower.startsWith(DIRECT_RENAME_INCOMPLETE_RECOVERY_PREFIX) &&
    lower.endsWith(DIRECT_INCOMPLETE_RECOVERY_SUFFIX)
  ) {
    const body = lower
      .slice(DIRECT_RENAME_INCOMPLETE_RECOVERY_PREFIX.length)
      .trim();
    if (body.startsWith(DIRECT_RENAME_WATCH_DEST_ERROR_PREFIX)) {
      const cause = body.split(" | ")[0];
      return causeHasWatcherRestoreFailure(cause)
        ? "incomplete-recovery-watcher-stopped"
        : "incomplete-recovery-watcher-ok";
    }
  }
  return "none";
}

export function directRenameWatcherRollbackStatus(error, kind) {
  const details = normalizeDirectOpErrorMessage(error);
  switch (kind) {
    case "rolled-back-watcher-ok":
      return `Organization failed, and all files were restored to the original folder: ${details}`;
    case "rolled-back-watcher-stopped":
      return `Organization failed, and all files were restored to the original folder, but automatic folder monitoring stopped. Select the folder again to resume monitoring. Details: ${details}`;
    case "incomplete-recovery-watcher-ok":
      return `Organization failed and filesystem recovery is incomplete. Review the remaining paths before changing files: ${details}`;
    case "incomplete-recovery-watcher-stopped":
      return `Organization failed and filesystem recovery is incomplete, and automatic folder monitoring stopped. Review the remaining paths before changing files, then select the folder again after resolving: ${details}`;
    default:
      return `Rename failed: ${details}`;
  }
}

export function shouldRunWatchedFolderRefresh(state = {}) {
  if (!state?.folderWatchActive) return false;
  if (
    state.suppressedSession !== null &&
    state.suppressedSession !== undefined &&
    state.suppressedSession === state.currentSession
  ) {
    return false;
  }
  if (state.activeRunId) return false;
  if (state.blocked) return false;
  return true;
}

export function isWatchedFolderRefreshStale(state = {}) {
  if (state.requestSession !== state.currentSession) return true;
  if (state.requestRunId !== state.latestRunId) return true;
  if (
    state.suppressedSession !== null &&
    state.suppressedSession !== undefined &&
    state.suppressedSession === state.requestSession
  ) {
    return true;
  }
  return false;
}

export function directUndoRestoredStatus(previousStatus, options = {}) {
  const prior = String(previousStatus ?? "");
  const base = prior.startsWith("Renamed and organized ")
    ? "Last rename and organization undone"
    : prior.startsWith("Organized ")
      ? "Last organization undone"
      : "Last rename undone";
  if (!options?.watcherRestartFailed) {
    return `${base}.`;
  }
  return `${base}, but automatic folder monitoring could not be restarted. Select the folder again to resume monitoring.`;
}

function splitVolumeAndSegments(dirPath) {
  const normalized = String(dirPath ?? "")
    .trim()
    .replace(/\\/g, "/");
  if (!normalized || normalized === ".") return { volume: "", segments: [] };
  let volume = "";
  let rest = normalized;
  const uncMatch = normalized.match(/^(\/\/[^/]+\/[^/]+)(.*)$/);
  if (uncMatch) {
    volume = uncMatch[1];
    rest = uncMatch[2];
  } else {
    const driveMatch = normalized.match(/^([A-Za-z]:)(.*)$/);
    if (driveMatch) {
      volume = driveMatch[1];
      rest = driveMatch[2];
    }
  }
  const segments = rest
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part && part !== ".");
  return { volume, segments };
}

function sanitizeFolderSegment(segment) {
  return String(segment ?? "")
    .replace(/[<>:"/\\|?*]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[ .-]+|[ .-]+$/g, "");
}

function directoryFromFullPath(fullPath) {
  const normalized = String(fullPath ?? "").replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash < 0) return "";
  if (lastSlash === 0) return "/";
  if (lastSlash === 2 && /^[A-Za-z]:\//.test(normalized)) {
    return normalized.slice(0, 3);
  }
  return normalized.slice(0, lastSlash);
}

function renderFolderTemplateText(
  template,
  { title, season, provider },
  firstRow,
) {
  const safeTitle =
    sanitizeFolderSegment(title || "Series Title") || "Series Title";
  const safeSeason = Math.max(1, Number(season) || 1);
  const templateYear = sanitizeFolderSegment(firstRow?.templateYear || "");
  const safeProvider =
    sanitizeFolderSegment(provider || "Provider") || "Provider";
  const templateType = sanitizeFolderSegment(firstRow?.templateType || "");
  const templateLanguage = sanitizeFolderSegment(
    firstRow?.templateLanguage || "",
  );
  return String(template || "{series_title}/Season {season:02}")
    .replaceAll("{series_title}", safeTitle)
    .replaceAll("{title}", safeTitle)
    .replace(/\{season(?::(\d+))?\}/g, (_, width) =>
      String(safeSeason).padStart(Number(width || 2), "0"),
    )
    .replaceAll("{year}", templateYear)
    .replaceAll("{provider}", safeProvider)
    .replaceAll("{type}", templateType)
    .replaceAll("{language}", templateLanguage)
    .replaceAll("\\", "/")
    .replace(/^\/+|\/+$/g, "");
}

export function folderSegmentOverlap(baseSegments, targetSegments) {
  const maxOverlap = Math.min(baseSegments.length, targetSegments.length);
  for (let overlap = maxOverlap; overlap > 0; overlap -= 1) {
    const baseOffset = baseSegments.length - overlap;
    let matched = true;
    for (let i = 0; i < overlap; i += 1) {
      if (
        baseSegments[baseOffset + i].toLowerCase() !==
        targetSegments[i].toLowerCase()
      ) {
        matched = false;
        break;
      }
    }
    if (matched) return overlap;
  }
  return 0;
}

export function resolveOrganizedRelativeSegments(
  baseDirectory,
  renderedRelative,
) {
  const { segments: baseSegments } = splitVolumeAndSegments(baseDirectory);
  const targetSegments = String(renderedRelative ?? "")
    .replace(/\\/g, "/")
    .split("/")
    .map((part) => sanitizeFolderSegment(part))
    .filter((part) => part && part !== "." && part !== "..");
  const overlap = folderSegmentOverlap(baseSegments, targetSegments);
  return {
    baseSegments,
    targetSegments,
    overlap,
    remainingSegments: targetSegments.slice(overlap),
  };
}

export function renderOrganizedDestination(
  template,
  { title, season, provider, rows },
) {
  const includedRows = (Array.isArray(rows) ? rows : []).filter(
    (row) => row?.included !== false && row?.fullPath,
  );
  if (!includedRows.length) {
    const rendered = renderFolderTemplateText(
      template,
      { title, season, provider },
      undefined,
    );
    const { targetSegments } = resolveOrganizedRelativeSegments("", rendered);
    return targetSegments.join("/") || rendered;
  }
  const fallbackSeason = Math.max(1, Number(season) || 1);
  const unique = [];
  const seen = new Set();
  for (const row of includedRows) {
    const rowSeason =
      Number(row?.detectedSeason || 0) > 0
        ? Number(row.detectedSeason)
        : fallbackSeason;
    const rendered = renderFolderTemplateText(
      template,
      { title, season: rowSeason, provider },
      row,
    );
    const sourceDir = directoryFromFullPath(row?.fullPath);
    const { baseSegments, targetSegments, overlap, remainingSegments } =
      resolveOrganizedRelativeSegments(sourceDir, rendered);
    const formatted = baseSegments.length
      ? [
          ...baseSegments.slice(-Math.max(1, overlap)),
          ...remainingSegments,
        ].join("/") || rendered
      : targetSegments.join("/") || rendered;
    const key = formatted.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(formatted);
    }
  }
  if (unique.length <= 1) {
    return unique[0] || "";
  }
  const splitAll = unique.map((item) => item.split("/"));
  const minLen = Math.min(...splitAll.map((parts) => parts.length));
  let commonLen = 0;
  while (commonLen < minLen - 1) {
    const segment = splitAll[0][commonLen];
    if (
      splitAll.every(
        (parts) => parts[commonLen].toLowerCase() === segment.toLowerCase(),
      )
    ) {
      commonLen += 1;
    } else {
      break;
    }
  }
  if (commonLen > 0) {
    const prefix = splitAll[0].slice(0, commonLen).join("/");
    const leaves = splitAll.map((parts) => parts.slice(commonLen).join("/"));
    if (leaves.length <= 3) {
      return `${prefix} (${leaves.join(", ")})`;
    }
    return `${prefix} (${leaves.slice(0, 2).join(", ")}, +${leaves.length - 2} more)`;
  }
  if (unique.length <= 3) {
    return unique.join(", ");
  }
  return `${unique.slice(0, 2).join(", ")}, +${unique.length - 2} more`;
}

export function hasPendingFolderOrganization(template, values) {
  if (folderOrganizationTemplateError(template)) return false;
  const includedRows = (Array.isArray(values?.rows) ? values.rows : []).filter(
    (row) => row?.included !== false && row?.fullPath,
  );
  if (!includedRows.length) return false;
  for (const row of includedRows) {
    const videoDir = directoryFromFullPath(row.fullPath);
    if (!videoDir) continue;
    const rowSeason =
      Number(row?.detectedSeason || 0) > 0
        ? Number(row.detectedSeason)
        : values.season;
    const rendered = renderFolderTemplateText(
      template,
      { ...values, season: rowSeason },
      row,
    );
    const { baseSegments, targetSegments, remainingSegments } =
      resolveOrganizedRelativeSegments(videoDir, rendered);
    if (!targetSegments.length) continue;
    if (remainingSegments.length > 0) return true;
    const videoInfo = splitVolumeAndSegments(videoDir);
    for (const sidecar of Array.isArray(row?.subtitleSidecars)
      ? row.subtitleSidecars
      : []) {
      if (!sidecar?.matched || !String(sidecar?.newName || "").trim()) continue;
      if (!sidecar?.fullPath) continue;
      const sidecarInfo = splitVolumeAndSegments(
        directoryFromFullPath(sidecar.fullPath),
      );
      if (
        sidecarInfo.volume.toLowerCase() !== videoInfo.volume.toLowerCase() ||
        sidecarInfo.segments.length !== baseSegments.length ||
        sidecarInfo.segments.some(
          (segment, index) =>
            segment.toLowerCase() !== baseSegments[index].toLowerCase(),
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

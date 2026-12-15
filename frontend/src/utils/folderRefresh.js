export function normalizeFolderPath(value) {
  return String(value ?? "")
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .toLowerCase();
}

export function mergeFolderRows(currentRows, scannedRows) {
  const currentByPath = new Map(
    (Array.isArray(currentRows) ? currentRows : []).map((row) => [
      normalizeFolderPath(row.fullPath),
      row,
    ]),
  );

  return (Array.isArray(scannedRows) ? scannedRows : []).map((scanned) => {
    const existing = currentByPath.get(normalizeFolderPath(scanned.fullPath));

    if (!existing) {
      return {
        ...scanned,
        included: scanned.included !== false,
        episodeTitle: scanned.episodeTitle || `Episode ${scanned.episode || 1}`,
        newName: scanned.original,
      };
    }

    return {
      ...scanned,
      included: existing.included,
      episodeTitle:
        existing.episodeTitle ||
        scanned.episodeTitle ||
        `Episode ${scanned.episode || 1}`,
      newName: existing.newName || scanned.original,
      subtitleSidecars:
        scanned.subtitleSidecars || existing.subtitleSidecars || [],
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
  const safeTitle = String(title || "Series Title");
  const safeSeason = Math.max(1, Number(season) || 1);
  const templateYear = String(firstRow?.templateYear || "");
  const templateType = String(firstRow?.templateType || "");
  const templateLanguage = String(firstRow?.templateLanguage || "");
  return String(template || "{series_title}/Season {season:02}")
    .replaceAll("{series_title}", safeTitle)
    .replaceAll("{title}", safeTitle)
    .replace(/\{season(?::(\d+))?\}/g, (_, width) =>
      String(safeSeason).padStart(Number(width || 2), "0"),
    )
    .replaceAll("{year}", templateYear)
    .replaceAll("{provider}", String(provider || "Provider"))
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
  const included = (Array.isArray(rows) ? rows : []).find(
    (row) => row?.included !== false && row?.fullPath,
  );
  const rendered = renderFolderTemplateText(
    template,
    { title, season, provider },
    included,
  );
  const sourceDir = directoryFromFullPath(included?.fullPath);
  const { baseSegments, targetSegments, overlap, remainingSegments } =
    resolveOrganizedRelativeSegments(sourceDir, rendered);
  if (!baseSegments.length) {
    return targetSegments.join("/") || rendered;
  }
  const contextSegments = baseSegments.slice(-Math.max(1, overlap));
  return [...contextSegments, ...remainingSegments].join("/") || rendered;
}

export function hasPendingFolderOrganization(template, values) {
  if (folderOrganizationTemplateError(template)) return false;
  const includedRows = (Array.isArray(values?.rows) ? values.rows : []).filter(
    (row) => row?.included !== false && row?.fullPath,
  );
  const firstVideo = includedRows[0];
  if (!firstVideo) return false;
  const videoDir = directoryFromFullPath(firstVideo.fullPath);
  if (!videoDir) return false;
  const rendered = renderFolderTemplateText(template, values, firstVideo);
  const { baseSegments, targetSegments, remainingSegments } =
    resolveOrganizedRelativeSegments(videoDir, rendered);
  if (!targetSegments.length) return false;
  if (remainingSegments.length > 0) return true;
  const videoInfo = splitVolumeAndSegments(videoDir);
  for (const row of includedRows) {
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

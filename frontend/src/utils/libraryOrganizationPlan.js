import { renderTemplatePreview } from "./filenameTemplate.js";
import {
  folderOrganizationTemplateError,
  resolveOrganizedRelativeSegments,
} from "./folderRefresh.js";

export function normalizeOrganizationPath(value) {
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

function sourceDirectory(path) {
  const normalized = String(path ?? "").replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  return index >= 0 ? normalized.slice(0, index) : "";
}

function extensionOf(name) {
  const match = String(name ?? "").match(/\.([^.]+)$/);
  return match ? match[1] : "";
}

function stemOf(name) {
  const extension = extensionOf(name);
  return extension
    ? String(name).slice(0, -(extension.length + 1))
    : String(name ?? "");
}

const INVALID_FILENAME_CHARS_RX = /[\x00-\x1f<>:"/\\|?*]/g;

function sanitizeFilenamePart(value) {
  return String(value ?? "")
    .replace(INVALID_FILENAME_CHARS_RX, "")
    .replace(/\s+/g, " ")
    .replace(/^[ .-]+|[ .-]+$/g, "");
}

function dottedFilenamePart(value) {
  return sanitizeFilenamePart(value)
    .replace(/[^\p{L}\p{N}]+/gu, ".")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+|\.+$/g, "");
}

function normalizeEpisodeTitleForFilename(value) {
  const title = String(value ?? "")
    .trim()
    .replace(/[\s\-–—]+$/g, "")
    .replace(/\s*-\s*([IVXLCDM]+|\d+)\s*-?$/i, " $1")
    .replace(/[\s\-–—]+$/g, "");
  return sanitizeFilenamePart(title);
}

function templateHasExplicitExtension(template, extension) {
  const trimmed = String(template ?? "").trim();
  if (!trimmed) return false;
  if (trimmed.includes("{extension}")) return true;
  const ext = String(extension ?? "")
    .replace(/^\./, "")
    .trim();
  if (ext && trimmed.toLowerCase().endsWith(`.${ext.toLowerCase()}`)) {
    return true;
  }
  return /\.(?:mkv|mp4|avi|mov|wmv|m4v|webm|ts|m2ts|flv|srt|ass|ssa|vtt|sub)$/i.test(
    trimmed,
  );
}

function cleanRenderedFilenameStem(stem) {
  const normalizedStem = String(stem ?? "")
    .trim()
    .replace(/[ .\-_–—]+$/g, "")
    .replace(/\s*-\s*([IVXLCDM]+|\d+)\s*-?\s*$/i, " $1");
  return sanitizeFilenamePart(normalizedStem.replace(/[ ._–—-]+$/g, ""));
}

function cleanRenderedFilename(name, knownExtension = "") {
  const rendered = String(name ?? "").trim();
  const normalizedExt = String(knownExtension ?? "")
    .replace(/^\./, "")
    .trim();
  let extension = "";
  if (
    normalizedExt &&
    rendered.toLowerCase().endsWith(`.${normalizedExt.toLowerCase()}`)
  ) {
    extension = rendered.slice(rendered.length - normalizedExt.length);
  } else if (!normalizedExt) {
    const matched = extensionOf(rendered);
    if (/^[a-z0-9]{1,8}$/i.test(matched)) {
      extension = matched;
    }
  }
  const suffix = extension ? `.${extension}` : "";
  const stem = suffix ? rendered.slice(0, -suffix.length) : rendered;
  const cleanedStem = cleanRenderedFilenameStem(stem);
  return cleanedStem
    ? `${cleanedStem}${suffix}`
    : sanitizeFilenamePart(rendered);
}

function ensureFilenameExtension(name, extension, filenameTemplate = "") {
  const rendered = String(name ?? "").trim();
  const normalizedExtension = String(extension ?? "")
    .replace(/^\./, "")
    .trim();
  if (!rendered) return "";
  if (!normalizedExtension) return cleanRenderedFilename(rendered);
  const explicit = templateHasExplicitExtension(
    filenameTemplate,
    normalizedExtension,
  );
  if (explicit) {
    if (
      rendered.toLowerCase().endsWith(`.${normalizedExtension.toLowerCase()}`)
    ) {
      return cleanRenderedFilename(rendered, normalizedExtension);
    }
    const matchedExt = extensionOf(rendered);
    if (matchedExt && /^[a-z0-9]{1,8}$/i.test(matchedExt)) {
      return cleanRenderedFilename(rendered, matchedExt);
    }
  }
  const cleanedStem = cleanRenderedFilenameStem(rendered);
  const fallbackStem = cleanedStem || sanitizeFilenamePart(rendered);
  return fallbackStem ? `${fallbackStem}.${normalizedExtension}` : "";
}

function joinPath(...parts) {
  const values = parts
    .map((part) => String(part ?? "").replace(/\\/g, "/"))
    .filter(Boolean);
  if (!values.length) return "";
  if (values.length === 1) {
    if (/^\/+$/.test(values[0])) return "/";
    if (/^[A-Za-z]:\/+$/.test(values[0])) return `${values[0].slice(0, 2)}/`;
  }
  return values
    .map((value, index) => {
      if (index === 0) {
        if (/^\/+$/.test(value)) return "";
        return value.replace(/\/+$/g, "");
      }
      return value.replace(/^\/+|\/+$/g, "");
    })
    .filter((value, index) => index === 0 || Boolean(value))
    .join("/");
}

function renderFolderTemplate(template, values) {
  const safeSeriesTitle = sanitizeFilenamePart(values.series_title);
  const safeYear = sanitizeFilenamePart(values.year);
  const safeProvider = sanitizeFilenamePart(values.provider);
  const safeType = sanitizeFilenamePart(values.type);
  const safeLanguage = sanitizeFilenamePart(values.language);
  return String(template ?? "")
    .replaceAll("{series_title}", safeSeriesTitle)
    .replaceAll("{title}", safeSeriesTitle)
    .replace(/\{season(?::(\d+))?\}/g, (_, width) =>
      String(values.season).padStart(Number(width || 2), "0"),
    )
    .replaceAll("{year}", safeYear)
    .replaceAll("{provider}", safeProvider)
    .replaceAll("{type}", safeType)
    .replaceAll("{language}", safeLanguage)
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
}

export function resolveOrganizationSeason(row) {
  const filenameSeason = Number(row?.detectedSeason || 0);
  const folderSeason = Number(row?.detectedFolderSeason || 0);
  if (filenameSeason > 0 && folderSeason > 0) {
    if (filenameSeason !== folderSeason) {
      return {
        season: undefined,
        source: "unresolved",
        conflict: `Filename season ${filenameSeason} conflicts with folder season ${folderSeason}.`,
      };
    }
    return { season: filenameSeason, source: "both", conflict: "" };
  }
  if (filenameSeason > 0) {
    return { season: filenameSeason, source: "filename", conflict: "" };
  }
  if (folderSeason > 0) {
    return { season: folderSeason, source: "folder", conflict: "" };
  }
  return {
    season: undefined,
    source: "unresolved",
    conflict:
      "Season could not be determined from the filename or source folder.",
  };
}

const SUBTITLE_FLAG_SUFFIX_RX = /\.(forced|default|sdh)$/i;
const SUBTITLE_LANG_SUFFIX_RX = /\.[a-z]{2,3}(?:-[a-z]{2})?$/i;
const TARGET_COLLISION_CONFLICT_CODES = new Set([
  "target-exists",
  "duplicate-target",
  "skipped-target",
  "suffix-target",
  "target-unavailable",
]);

function splitSubtitlePathParts(filePath) {
  const normalized = String(filePath ?? "").replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  const directory = slash >= 0 ? normalized.slice(0, slash + 1) : "";
  const filename = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  const extension = extensionOf(filename);
  const extSuffix = extension ? `.${extension}` : "";
  let remaining = extension ? filename.slice(0, -extSuffix.length) : filename;
  let tail = "";
  while (true) {
    const flagMatch = remaining.match(SUBTITLE_FLAG_SUFFIX_RX);
    if (!flagMatch) break;
    tail = flagMatch[0] + tail;
    remaining = remaining.slice(0, -flagMatch[0].length);
  }
  const langMatch = remaining.match(SUBTITLE_LANG_SUFFIX_RX);
  if (langMatch) {
    tail = langMatch[0] + tail;
    remaining = remaining.slice(0, -langMatch[0].length);
  }
  if (!remaining.trim()) {
    const stem = extension ? filename.slice(0, -extSuffix.length) : filename;
    return { directory, base: stem, tail: extSuffix };
  }
  return { directory, base: remaining, tail: `${tail}${extSuffix}` };
}

function subtitleNameForVideo(videoName, subtitle) {
  const videoStem = stemOf(videoName);
  const extension = extensionOf(subtitle.sourceName || subtitle.sourcePath);
  const language = String(subtitle.language || "und").trim() || "und";
  const flags = String(subtitle.flags || "").trim();
  const suffix = [language, flags].filter(Boolean).join(".");
  return extension
    ? `${videoStem}.${suffix}.${extension}`
    : `${videoStem}.${suffix}`;
}

function syncSubtitlesToVideoTarget(row) {
  const destination = sourceDirectory(row.proposedPath);
  for (const subtitle of row.subtitlePlans) {
    const nextName = subtitleNameForVideo(row.proposedName, subtitle);
    const nextPath = joinPath(destination, nextName);
    subtitle.proposedName = nextName;
    subtitle.proposedPath = nextPath;
    subtitle.action = classifyOrganizationPlanAction(
      subtitle.sourcePath,
      subtitle.proposedPath,
      subtitle.sourceName,
      subtitle.proposedName,
    );
  }
}

function subtitlePlans(row, destination, proposedName) {
  return (Array.isArray(row?.subtitleSidecars) ? row.subtitleSidecars : []).map(
    (subtitle) => {
      const language = String(subtitle.language || "und").trim() || "und";
      const flags = String(subtitle.flags || "").trim();
      const proposedSubtitleName = subtitleNameForVideo(proposedName, {
        sourceName: subtitle.original,
        sourcePath: subtitle.fullPath,
        language,
        flags,
      });
      const proposedPath = joinPath(destination, proposedSubtitleName);
      return {
        sourcePath: subtitle.fullPath,
        sourceName: subtitle.original,
        proposedName: proposedSubtitleName,
        proposedPath,
        language,
        flags,
        action: classifyOrganizationPlanAction(
          subtitle.fullPath,
          proposedPath,
          subtitle.original,
          proposedSubtitleName,
        ),
        conflicts: [],
      };
    },
  );
}

function suffixedOrganizationPath(path, index, kind = "video") {
  if (kind === "subtitle") {
    const { directory, base, tail } = splitSubtitlePathParts(path);
    return `${directory}${base} (${index})${tail}`;
  }
  const normalized = String(path ?? "").replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  const directory = slash >= 0 ? normalized.slice(0, slash + 1) : "";
  const filename = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  const extension = extensionOf(filename);
  const stem = extension
    ? filename.slice(0, -(extension.length + 1))
    : filename;
  return `${directory}${stem} (${index})${extension ? `.${extension}` : ""}`;
}

function nextAvailableSuffixedPath(filePath, reserved, kind = "video") {
  for (let index = 2; index < 10000; index += 1) {
    const candidate = suffixedOrganizationPath(filePath, index, kind);
    if (!reserved.has(normalizeOrganizationPath(candidate))) {
      return candidate;
    }
  }
  return suffixedOrganizationPath(filePath, 10000, kind);
}

function recomputeOrganizationPlanCounts(planRows, extraBlocking = false) {
  for (const row of planRows) {
    if (row.action === "blocked" || row.action === "skipped") {
      for (const subtitle of row.subtitlePlans) {
        subtitle.action = row.action;
      }
    }
  }
  const subtitleItems = planRows.flatMap((row) => row.subtitlePlans);
  const subtitleCount = (action) =>
    subtitleItems.filter((subtitle) => subtitle.action === action).length;
  const counts = {
    total: planRows.length,
    rename: planRows.filter((row) => row.action === "rename").length,
    move: planRows.filter((row) => row.action === "move").length,
    renameAndMove: planRows.filter((row) => row.action === "rename-and-move")
      .length,
    unchanged: planRows.filter((row) => row.action === "unchanged").length,
    skipped: planRows.filter((row) => row.action === "skipped").length,
    blocked: planRows.filter((row) => row.action === "blocked").length,
    subtitleRename: subtitleCount("rename"),
    subtitleMove: subtitleCount("move"),
    subtitleRenameAndMove: subtitleCount("rename-and-move"),
    subtitleUnchanged: subtitleCount("unchanged"),
    actionable: 0,
  };
  counts.actionable =
    counts.rename +
    counts.move +
    counts.renameAndMove +
    counts.subtitleRename +
    counts.subtitleMove +
    counts.subtitleRenameAndMove;
  return {
    rows: planRows,
    counts,
    hasBlockingConflicts: counts.blocked > 0 || Boolean(extraBlocking),
  };
}

function setRowTarget(row, target) {
  row.proposedPath = target;
  row.proposedName =
    String(target).replace(/\\/g, "/").split("/").pop() || row.proposedName;
}

export function classifyOrganizationPlanAction(
  sourcePath,
  proposedPath,
  sourceName,
  proposedName,
) {
  const sameDirectory =
    normalizeOrganizationPath(sourceDirectory(sourcePath)) ===
    normalizeOrganizationPath(sourceDirectory(proposedPath));
  const sameName =
    String(sourceName).toLowerCase() === String(proposedName).toLowerCase();
  if (sameDirectory && sameName) return "unchanged";
  if (sameDirectory) return "rename";
  if (sameName) return "move";
  return "rename-and-move";
}

export function buildLibraryOrganizationPlan(options) {
  const rows = Array.isArray(options?.rows) ? options.rows : [];
  const root = String(options?.root || "");
  const rawTitle = String(options?.title ?? "").trim();
  const provider = String(options?.provider || "Provider");
  const filenameTemplate = String(options?.filenameTemplate || "");
  const folderOrganizationEnabled =
    options?.folderOrganizationEnabled !== false;
  const folderTemplate = String(
    options?.folderTemplate || "{series_title}/Season {season:02}",
  );
  const filenameUsesTitle =
    filenameTemplate.includes("{series_title}") ||
    filenameTemplate.includes("{title}");
  const folderUsesTitle =
    folderOrganizationEnabled &&
    (folderTemplate.includes("{series_title}") ||
      folderTemplate.includes("{title}"));
  const titleError =
    !rawTitle && (filenameUsesTitle || folderUsesTitle)
      ? "Enter a series or movie title before reviewing or organizing files."
      : "";
  const title = rawTitle || "Series Title";
  const folderError = folderOrganizationEnabled
    ? folderOrganizationTemplateError(folderTemplate)
    : "";
  const conflictBehavior = ["stop", "skip", "suffix"].includes(
    options?.conflictBehavior,
  )
    ? options.conflictBehavior
    : "stop";
  const planRows = rows
    .filter((row) => row?.included !== false)
    .map((row) => {
      const resolution = resolveOrganizationSeason(row);
      const conflicts = [];
      if (row.scanWarning) conflicts.push(String(row.scanWarning));
      if (resolution.conflict) conflicts.push(resolution.conflict);
      if (titleError) conflicts.push(titleError);
      if (folderError) conflicts.push(folderError);

      const season = resolution.season;
      const extension = extensionOf(row.original);
      const dottedFormat =
        filenameTemplate.trim() ===
        "{title}.S{season}E{episode}.{episodeTitle}";
      const rawEpisodeTitle = String(
        row.episodeTitle || `Episode ${row.episode || 1}`,
      );
      const normalizedEpisodeTitle =
        normalizeEpisodeTitleForFilename(rawEpisodeTitle);
      const formattedEpisodeTitle = dottedFormat
        ? dottedFilenamePart(normalizedEpisodeTitle)
        : normalizedEpisodeTitle;
      const episodeTitle =
        options?.quotes && formattedEpisodeTitle
          ? `“${formattedEpisodeTitle}”`
          : formattedEpisodeTitle;
      const sanitizedTitle = sanitizeFilenamePart(title);
      const safeSeriesTitle = dottedFormat
        ? dottedFilenamePart(title)
        : sanitizedTitle;
      const values = {
        series_title: safeSeriesTitle,
        season: season || 0,
        episode: Number(row.detectedEpisode || row.episode || 0),
        absolute_episode: Number(row.absoluteEpisode || 0),
        absolute_episode_end: Number(row.absoluteEpisodeEnd || 0),
        episode_end: Number(row.episodeEnd || 0),
        episode_part: String(row.episodePart || ""),
        version: row.releaseVersion ? `v${row.releaseVersion}` : "",
        episode_title: episodeTitle,
        year: sanitizeFilenamePart(row.templateYear || ""),
        provider: sanitizeFilenamePart(row.templateProvider || provider),
        type: sanitizeFilenamePart(row.templateType || ""),
        language: sanitizeFilenamePart(row.templateLanguage || ""),
        extension,
      };
      const effectiveFilenameTemplate = filenameTemplate.replace(
        /\{(season|episode|episode_end)\}/g,
        "{$1:02}",
      );
      const renderedName = season
        ? renderTemplatePreview(effectiveFilenameTemplate, values).trim()
        : row.original;
      const proposedName = season
        ? ensureFilenameExtension(
            renderedName || row.original,
            extension,
            filenameTemplate,
          )
        : row.original;
      const renderedFolder = season
        ? renderFolderTemplate(folderTemplate, {
            ...values,
            series_title: sanitizedTitle,
          })
        : "";
      const resolvedFolder =
        folderOrganizationEnabled && season
          ? resolveOrganizedRelativeSegments(root, renderedFolder)
          : null;
      const relativeDestination = folderOrganizationEnabled
        ? season
          ? resolvedFolder.targetSegments.length
            ? resolvedFolder.remainingSegments.join("/") || "."
            : renderedFolder || "."
          : String(row.relativeDirectory || "")
        : String(row.relativeDirectory || ".");
      const destination = folderOrganizationEnabled
        ? resolvedFolder && resolvedFolder.targetSegments.length
          ? joinPath(root, ...resolvedFolder.remainingSegments)
          : joinPath(root, relativeDestination)
        : sourceDirectory(row.fullPath);
      const proposedPath = joinPath(destination, proposedName);
      const action = conflicts.length
        ? "blocked"
        : classifyOrganizationPlanAction(
            row.fullPath,
            proposedPath,
            row.original,
            proposedName,
          );
      return {
        sourcePath: row.fullPath,
        sourceName: row.original,
        effectiveSeason: season,
        seasonSource: resolution.source,
        proposedName,
        relativeDestination,
        proposedPath,
        action,
        conflicts,
        subtitlePlans: subtitlePlans(row, destination, proposedName),
      };
    });

  const collisionMessage =
    "Multiple selected files resolve to the same complete target path.";
  if (conflictBehavior === "suffix") {
    const reserved = new Set();
    const videosByTarget = new Map();
    for (const row of planRows) {
      if (row.action === "blocked") continue;
      const videoKey = normalizeOrganizationPath(row.proposedPath);
      if (videoKey) reserved.add(videoKey);
      if (!videosByTarget.has(videoKey)) videosByTarget.set(videoKey, []);
      videosByTarget.get(videoKey).push(row);
      for (const subtitle of row.subtitlePlans) {
        const subKey = normalizeOrganizationPath(subtitle.proposedPath);
        if (subKey) reserved.add(subKey);
      }
    }
    for (const entries of videosByTarget.values()) {
      if (entries.length < 2) continue;
      entries.forEach((row, index) => {
        if (index === 0) return;
        const target = nextAvailableSuffixedPath(
          row.proposedPath,
          reserved,
          "video",
        );
        reserved.add(normalizeOrganizationPath(target));
        setRowTarget(row, target);
        row.action = classifyOrganizationPlanAction(
          row.sourcePath,
          row.proposedPath,
          row.sourceName,
          row.proposedName,
        );
        syncSubtitlesToVideoTarget(row);
      });
    }
    const subtitleReserved = new Set();
    const subtitlesByTarget = new Map();
    for (const row of planRows) {
      if (row.action === "blocked") continue;
      const videoKey = normalizeOrganizationPath(row.proposedPath);
      if (videoKey) subtitleReserved.add(videoKey);
      for (const subtitle of row.subtitlePlans) {
        const subKey = normalizeOrganizationPath(subtitle.proposedPath);
        if (subKey) subtitleReserved.add(subKey);
        if (!subtitlesByTarget.has(subKey)) subtitlesByTarget.set(subKey, []);
        subtitlesByTarget.get(subKey).push({ row, subtitle });
      }
    }
    for (const entries of subtitlesByTarget.values()) {
      if (entries.length < 2) continue;
      entries.forEach((entry, index) => {
        if (index === 0) return;
        const target = nextAvailableSuffixedPath(
          entry.subtitle.proposedPath,
          subtitleReserved,
          "subtitle",
        );
        subtitleReserved.add(normalizeOrganizationPath(target));
        entry.subtitle.proposedPath = target;
        entry.subtitle.proposedName =
          String(target).replace(/\\/g, "/").split("/").pop() ||
          entry.subtitle.proposedName;
        entry.subtitle.action = classifyOrganizationPlanAction(
          entry.subtitle.sourcePath,
          entry.subtitle.proposedPath,
          entry.subtitle.sourceName,
          entry.subtitle.proposedName,
        );
      });
    }
  } else {
    const byTarget = new Map();
    for (const row of planRows) {
      if (row.action === "blocked") continue;
      const key = normalizeOrganizationPath(row.proposedPath);
      if (!byTarget.has(key)) byTarget.set(key, []);
      byTarget.get(key).push(row);
      for (const subtitle of row.subtitlePlans) {
        const subtitleKey = normalizeOrganizationPath(subtitle.proposedPath);
        if (!byTarget.has(subtitleKey)) byTarget.set(subtitleKey, []);
        byTarget.get(subtitleKey).push({ row, subtitle });
      }
    }
    for (const entries of byTarget.values()) {
      if (entries.length < 2) continue;
      entries.forEach((entry, index) => {
        const row = entry.row || entry;
        if (conflictBehavior === "stop") {
          if (!row.conflicts.includes(collisionMessage)) {
            row.conflicts.push(collisionMessage);
          }
          row.action = "blocked";
          if (
            entry.subtitle &&
            !entry.subtitle.conflicts.includes(collisionMessage)
          ) {
            entry.subtitle.conflicts.push(collisionMessage);
          }
          return;
        }
        if (index === 0) return;
        if (row.action !== "blocked") {
          row.action = "skipped";
        }
        const skipMessage = `${collisionMessage} This file will be skipped.`;
        if (!row.conflicts.includes(skipMessage)) {
          row.conflicts.push(skipMessage);
        }
      });
    }
  }

  return recomputeOrganizationPlanCounts(planRows);
}

export function collectInspectableOrganizationCandidates(plan) {
  const rows = Array.isArray(plan?.rows) ? plan.rows : [];
  const validPath = (value) => {
    const trimmed = String(value ?? "").trim();
    return Boolean(trimmed && trimmed !== ".");
  };
  return rows.flatMap((row) => {
    if (!row || row.action === "blocked" || row.action === "skipped") {
      return [];
    }
    const candidates = [];
    if (validPath(row.sourcePath) && validPath(row.proposedPath)) {
      candidates.push({
        sourcePath: row.sourcePath,
        targetPath: row.proposedPath,
        kind: "video",
      });
    }
    for (const subtitle of Array.isArray(row.subtitlePlans)
      ? row.subtitlePlans
      : []) {
      if (
        !subtitle ||
        subtitle.action === "blocked" ||
        subtitle.action === "skipped"
      ) {
        continue;
      }
      if (validPath(subtitle.sourcePath) && validPath(subtitle.proposedPath)) {
        candidates.push({
          sourcePath: subtitle.sourcePath,
          targetPath: subtitle.proposedPath,
          kind: "subtitle",
        });
      }
    }
    return candidates;
  });
}

export function applyOrganizationPlanInspection(
  plan,
  inspection,
  options = {},
) {
  const isReinspection = Boolean(options?.isReinspection);
  const nextRows = (Array.isArray(plan?.rows) ? plan.rows : []).map((row) => ({
    ...row,
    conflicts: Array.isArray(row.conflicts) ? [...row.conflicts] : [],
    subtitlePlans: (Array.isArray(row.subtitlePlans)
      ? row.subtitlePlans
      : []
    ).map((subtitle) => ({
      ...subtitle,
      conflicts: Array.isArray(subtitle.conflicts)
        ? [...subtitle.conflicts]
        : [],
    })),
  }));

  const conflictsBySource = new Map();
  for (const conflict of Array.isArray(inspection?.conflicts)
    ? inspection.conflicts
    : []) {
    const key = normalizeOrganizationPath(conflict?.sourcePath);
    if (!key) continue;
    const list = conflictsBySource.get(key) || [];
    list.push(conflict);
    conflictsBySource.set(key, list);
  }

  let needsReinspection = false;
  let incompleteReinspection = false;

  for (const row of nextRows) {
    let hasBlocking =
      row.action === "blocked" ||
      row.subtitlePlans.some((subtitle) => subtitle.action === "blocked");
    let hasSkip = row.action === "skipped";
    let videoRetargeted = false;

    const rowKey = normalizeOrganizationPath(row.sourcePath);
    for (const conflict of conflictsBySource.get(rowKey) || []) {
      if (conflict.code === "suffix-target" && conflict.suggestedTarget) {
        if (!hasBlocking) {
          setRowTarget(row, conflict.suggestedTarget);
          row.action = classifyOrganizationPlanAction(
            row.sourcePath,
            row.proposedPath,
            row.sourceName,
            row.proposedName,
          );
          videoRetargeted = true;
          if (isReinspection) {
            incompleteReinspection = true;
            hasBlocking = true;
            const msg =
              "Final destination safety could not be verified after suffix adjustment; review and resolve conflicts manually.";
            if (!row.conflicts.includes(msg)) row.conflicts.push(msg);
          }
        }
      } else if (conflict.code === "skipped-target") {
        hasSkip = true;
        if (!row.conflicts.includes(conflict.message)) {
          row.conflicts.push(conflict.message);
        }
      } else {
        hasBlocking = true;
        if (!row.conflicts.includes(conflict.message)) {
          row.conflicts.push(conflict.message);
        }
      }
    }

    if (videoRetargeted && row.subtitlePlans.length > 0) {
      syncSubtitlesToVideoTarget(row);
      if (!hasBlocking) {
        const obsoleteMessages = new Set();
        for (const subtitle of row.subtitlePlans) {
          const subKey = normalizeOrganizationPath(subtitle.sourcePath);
          for (const conflict of conflictsBySource.get(subKey) || []) {
            if (TARGET_COLLISION_CONFLICT_CODES.has(conflict.code)) {
              obsoleteMessages.add(conflict.message);
            }
          }
        }
        if (obsoleteMessages.size > 0) {
          row.conflicts = row.conflicts.filter(
            (msg) => !obsoleteMessages.has(msg),
          );
        }
      }
    }

    for (const subtitle of row.subtitlePlans) {
      const subtitleKey = normalizeOrganizationPath(subtitle.sourcePath);
      const subtitleConflicts = conflictsBySource.get(subtitleKey) || [];
      if (videoRetargeted) {
        subtitle.conflicts = subtitle.conflicts.filter(
          (msg) =>
            !subtitleConflicts.some(
              (conflict) =>
                TARGET_COLLISION_CONFLICT_CODES.has(conflict.code) &&
                conflict.message === msg,
            ),
        );
      }
      for (const conflict of subtitleConflicts) {
        if (
          videoRetargeted &&
          TARGET_COLLISION_CONFLICT_CODES.has(conflict.code)
        ) {
          continue;
        }
        if (conflict.code === "suffix-target" && conflict.suggestedTarget) {
          if (!hasBlocking) {
            subtitle.proposedPath = conflict.suggestedTarget;
            subtitle.proposedName =
              String(conflict.suggestedTarget)
                .replace(/\\/g, "/")
                .split("/")
                .pop() || subtitle.proposedName;
            subtitle.action = classifyOrganizationPlanAction(
              subtitle.sourcePath,
              subtitle.proposedPath,
              subtitle.sourceName,
              subtitle.proposedName,
            );
            if (isReinspection) {
              incompleteReinspection = true;
              hasBlocking = true;
              const msg =
                "Final destination safety could not be verified after suffix adjustment; review and resolve conflicts manually.";
              if (!subtitle.conflicts.includes(msg)) {
                subtitle.conflicts.push(msg);
              }
              if (!row.conflicts.includes(msg)) {
                row.conflicts.push(msg);
              }
            }
          }
        } else if (conflict.code === "skipped-target") {
          hasSkip = true;
          if (!subtitle.conflicts.includes(conflict.message)) {
            subtitle.conflicts.push(conflict.message);
          }
          if (!row.conflicts.includes(conflict.message)) {
            row.conflicts.push(conflict.message);
          }
        } else {
          hasBlocking = true;
          if (!subtitle.conflicts.includes(conflict.message)) {
            subtitle.conflicts.push(conflict.message);
          }
          if (!row.conflicts.includes(conflict.message)) {
            row.conflicts.push(conflict.message);
          }
        }
      }
    }

    if (
      !hasBlocking &&
      !isReinspection &&
      videoRetargeted &&
      row.subtitlePlans.length > 0
    ) {
      needsReinspection = true;
    }

    if (hasBlocking) {
      row.action = "blocked";
    } else if (hasSkip) {
      row.action = "skipped";
    }
  }

  const nextPlan = recomputeOrganizationPlanCounts(
    nextRows,
    inspection?.safe === false || (isReinspection && incompleteReinspection),
  );
  return {
    plan: nextPlan,
    needsReinspection: !isReinspection && needsReinspection,
  };
}

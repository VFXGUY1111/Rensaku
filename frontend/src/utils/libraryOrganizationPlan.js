import { renderTemplatePreview } from "./filenameTemplate.js";
import {
  folderOrganizationTemplateError,
  resolveOrganizedRelativeSegments,
} from "./folderRefresh.js";

export function normalizeOrganizationPath(value) {
  return String(value ?? "")
    .replace(/\\/g, "/")
    .replace(/\/+$/g, "")
    .toLowerCase();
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

function cleanRenderedFilename(name) {
  const rendered = String(name ?? "").trim();
  const extension = extensionOf(rendered);
  const suffix = extension ? `.${extension}` : "";
  const stem = extension ? rendered.slice(0, -suffix.length) : rendered;
  const normalizedStem = stem.replace(
    /\s*-\s*([IVXLCDM]+|\d+)\s*-?\s*$/i,
    " $1",
  );
  const cleanedStem = normalizedStem.replace(/[ ._–—-]+$/g, "").trim();
  return cleanedStem ? `${cleanedStem}${suffix}` : rendered;
}

function ensureFilenameExtension(name, extension) {
  const rendered = String(name ?? "").trim();
  const normalizedExtension = String(extension ?? "").replace(/^\./, "");
  if (!normalizedExtension || !rendered) return cleanRenderedFilename(rendered);
  return cleanRenderedFilename(
    extensionOf(rendered) ? rendered : `${rendered}.${normalizedExtension}`,
  );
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
  return String(template ?? "")
    .replaceAll("{series_title}", values.series_title)
    .replaceAll("{title}", values.series_title)
    .replace(/\{season(?::(\d+))?\}/g, (_, width) =>
      String(values.season).padStart(Number(width || 2), "0"),
    )
    .replaceAll("{year}", values.year)
    .replaceAll("{provider}", values.provider)
    .replaceAll("{type}", values.type)
    .replaceAll("{language}", values.language)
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

function subtitlePlans(row, destination, proposedName) {
  const videoStem = stemOf(proposedName);
  return (Array.isArray(row?.subtitleSidecars) ? row.subtitleSidecars : []).map(
    (subtitle) => {
      const extension = extensionOf(subtitle.original || subtitle.fullPath);
      const language = String(subtitle.language || "und").trim() || "und";
      const flags = String(subtitle.flags || "").trim();
      const suffix = [language, flags].filter(Boolean).join(".");
      const proposedSubtitleName = `${videoStem}.${suffix}.${extension}`;
      const proposedPath = joinPath(destination, proposedSubtitleName);
      return {
        sourcePath: subtitle.fullPath,
        sourceName: subtitle.original,
        proposedName: proposedSubtitleName,
        proposedPath,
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

function suffixedOrganizationPath(path, index) {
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
  const title = String(options?.title || "Series Title");
  const provider = String(options?.provider || "Provider");
  const filenameTemplate = String(options?.filenameTemplate || "");
  const folderOrganizationEnabled =
    options?.folderOrganizationEnabled !== false;
  const folderTemplate = String(
    options?.folderTemplate || "{series_title}/Season {season:02}",
  );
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
      if (folderError) conflicts.push(folderError);

      const season = resolution.season;
      const extension = extensionOf(row.original);
      const episodeTitleValue = String(
        row.episodeTitle || `Episode ${row.episode || 1}`,
      );
      const episodeTitle = options?.quotes
        ? `“${episodeTitleValue}”`
        : episodeTitleValue;
      const values = {
        series_title: title,
        season: season || 0,
        episode: Number(row.detectedEpisode || row.episode || 0),
        absolute_episode: Number(row.absoluteEpisode || 0),
        absolute_episode_end: Number(row.absoluteEpisodeEnd || 0),
        episode_end: Number(row.episodeEnd || 0),
        episode_part: String(row.episodePart || ""),
        version: row.releaseVersion ? `v${row.releaseVersion}` : "",
        episode_title: episodeTitle,
        year: String(row.templateYear || ""),
        provider: String(row.templateProvider || provider),
        type: String(row.templateType || ""),
        language: String(row.templateLanguage || ""),
        extension,
      };
      const renderedName = season
        ? renderTemplatePreview(filenameTemplate, values).trim()
        : row.original;
      const proposedName = season
        ? ensureFilenameExtension(renderedName || row.original, extension)
        : row.original;
      const renderedFolder = season
        ? renderFolderTemplate(folderTemplate, values)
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
      const message =
        "Multiple selected files resolve to the same complete target path.";
      if (conflictBehavior === "stop") {
        if (!row.conflicts.includes(message)) row.conflicts.push(message);
        row.action = "blocked";
        if (entry.subtitle && !entry.subtitle.conflicts.includes(message))
          entry.subtitle.conflicts.push(message);
        return;
      }
      if (index === 0) return;
      if (conflictBehavior === "skip") {
        row.action = "skipped";
        if (!row.conflicts.includes(`${message} This file will be skipped.`))
          row.conflicts.push(`${message} This file will be skipped.`);
        return;
      }
      if (conflictBehavior === "suffix") {
        const target = suffixedOrganizationPath(
          entry.subtitle?.proposedPath || row.proposedPath,
          index + 1,
        );
        if (entry.subtitle) {
          entry.subtitle.proposedPath = target;
          entry.subtitle.proposedName = target
            .replace(/\\/g, "/")
            .split("/")
            .pop();
        } else {
          setRowTarget(row, target);
          row.action = classifyOrganizationPlanAction(
            row.sourcePath,
            row.proposedPath,
            row.sourceName,
            row.proposedName,
          );
        }
        return;
      }
    });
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
  return { rows: planRows, counts, hasBlockingConflicts: counts.blocked > 0 };
}

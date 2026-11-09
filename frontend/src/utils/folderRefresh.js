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

export function renderOrganizedDestination(
  template,
  { title, season, provider, rows },
) {
  const safeTitle = String(title || "Series Title");
  const safeSeason = Math.max(1, Number(season) || 1);
  const included = (Array.isArray(rows) ? rows : []).find(
    (row) => row?.included !== false && row?.fullPath,
  );
  const templateYear = String(included?.templateYear || "");
  const templateType = String(included?.templateType || "");
  const templateLanguage = String(included?.templateLanguage || "");
  const rendered = String(template || "{series_title}/Season {season:02}")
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
  const sourcePath = included?.fullPath;
  const sourceParts = String(sourcePath || "")
    .replaceAll("\\", "/")
    .split("/")
    .filter(Boolean);
  const sourceFolder = sourceParts.length > 1 ? sourceParts.at(-2) : "";
  const destinationParts = rendered.split("/").filter(Boolean);
  if (
    sourceFolder &&
    destinationParts.length &&
    sourceFolder.toLowerCase() === destinationParts[0].toLowerCase()
  ) {
    destinationParts.shift();
  }
  return (
    [sourceFolder, ...destinationParts].filter(Boolean).join("/") || rendered
  );
}

export function hasPendingFolderOrganization(template, values) {
  if (folderOrganizationTemplateError(template)) return false;
  const included = (Array.isArray(values?.rows) ? values.rows : []).find(
    (row) => row?.included !== false && row?.fullPath,
  );
  if (!included) return false;
  const normalizePath = (value) => {
    let normalized = String(value || "")
      .replaceAll(String.fromCharCode(92), "/")
      .toLowerCase();
    while (normalized.endsWith("/")) normalized = normalized.slice(0, -1);
    while (normalized.startsWith("/")) normalized = normalized.slice(1);
    return normalized;
  };
  const normalizedFullPath = normalizePath(included.fullPath);
  const lastSeparator = normalizedFullPath.lastIndexOf("/");
  if (lastSeparator < 0) return false;
  const sourceFolderPath = normalizedFullPath.slice(0, lastSeparator);
  const destinationParts = normalizePath(
    renderOrganizedDestination(template, values),
  )
    .split("/")
    .filter(Boolean);
  const sourceFolder = sourceFolderPath.split("/").at(-1) || "";
  if (destinationParts[0] === sourceFolder) destinationParts.shift();
  const normalizedDestination = destinationParts.join("/");
  if (!normalizedDestination) return false;
  return !(
    sourceFolderPath === normalizedDestination ||
    sourceFolderPath.endsWith("/" + normalizedDestination)
  );
}

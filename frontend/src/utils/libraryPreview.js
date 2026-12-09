export function normalizeLibraryPath(value) {
  return String(value ?? "")
    .replace(/\\/g, "/")
    .toLowerCase();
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
  return {
    ...preview,
    evidence,
    summary: { ...preview.summary, videosFound: rows.length },
    scanResult: {
      ...preview.scanResult,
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
  if (restoredTargets.length) return restoredTargets;
  const retainedSavedPaths = (
    Array.isArray(savedPaths) ? savedPaths : []
  ).filter((path) => videoPathKeys.has(normalizeLibraryPath(path)));
  return retainedSavedPaths.length ? retainedSavedPaths : videoPaths;
}
export function subtitleStateAfterLibraryRefresh(
  preserveDecision,
  subtitlesIgnored,
  matchedCount,
) {
  if (preserveDecision && subtitlesIgnored) return "ignored";
  return Number(matchedCount) > 0 ? "pending" : "none";
}

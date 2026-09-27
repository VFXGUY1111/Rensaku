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

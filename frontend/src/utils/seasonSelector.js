export function formatSidebarSeasonUnit(partLabelMode = "season") {
  return partLabelMode === "part" ? "Part" : "Season";
}

export function resolveDisplayedSidebarSeason(
  rawSeason,
  seasonDetails = [],
  mappingSummary = null,
) {
  const baseSeason = Math.max(1, Number(rawSeason) || 1);
  if (
    mappingSummary?.verified &&
    mappingSummary?.hidePhantomSeasons &&
    Array.isArray(seasonDetails) &&
    seasonDetails.length > 0 &&
    !seasonDetails.some((item) => item?.season === baseSeason)
  ) {
    return Math.max(1, Number(seasonDetails[0]?.season) || 1);
  }
  return baseSeason;
}

export function resolveMappedImportedCount(
  importedSeasonTotals = {},
  mappedSeasonHasFiles,
) {
  const rawCount = Object.keys(importedSeasonTotals || {}).length;
  const mappedCount = mappedSeasonHasFiles
    ? Object.values(mappedSeasonHasFiles).filter(Boolean).length
    : 0;
  const useMappedCount = rawCount <= 1 && mappedCount > 1;
  return {
    rawCount,
    mappedCount,
    isMultiSeason: rawCount > 1 || mappedCount > 1,
    useMappedCount,
    displayCount: useMappedCount ? mappedCount : rawCount,
  };
}

export function resolveTablistKeyNavigation(key, currentIndex, count) {
  if (!Number.isInteger(count) || count <= 0) return null;
  const safeIndex =
    Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < count
      ? currentIndex
      : 0;
  switch (key) {
    case "ArrowRight":
      return (safeIndex + 1) % count;
    case "ArrowLeft":
      return (safeIndex - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export const SEASON_SEARCH_THRESHOLD = 10;
export const SEASON_QUICK_JUMP_THRESHOLD = 10;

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

export function shouldEnableSeasonSearch(seasonCount) {
  return Number.isFinite(seasonCount) && seasonCount >= SEASON_SEARCH_THRESHOLD;
}

export function shouldShowSeasonQuickJump(seasonCount) {
  return (
    Number.isFinite(seasonCount) && seasonCount >= SEASON_QUICK_JUMP_THRESHOLD
  );
}

export function shouldShowImportedOnlyFilter(seasons = [], hasFilesForSeason) {
  if (!Array.isArray(seasons) || typeof hasFilesForSeason !== "function") {
    return false;
  }
  let hasImported = false;
  let hasUnimported = false;
  for (const item of seasons) {
    if (!item) continue;
    if (hasFilesForSeason(item.season)) hasImported = true;
    else hasUnimported = true;
    if (hasImported && hasUnimported) return true;
  }
  return false;
}

function normalizeCompactSeasonName(name, showTitle, season) {
  if (!name) return `Season ${season}`;
  if (!showTitle) return name;
  const prefix = `${showTitle}:`;
  return name.toLowerCase().startsWith(prefix.toLowerCase())
    ? name.slice(prefix.length).trim()
    : name;
}

export function filterSeasonOptions(seasons = [], options = {}) {
  if (!Array.isArray(seasons)) return [];
  const {
    query = "",
    importedOnly = false,
    showTitle = "",
    unitLabel = "Season",
    hasFilesForSeason = null,
    mappedSeasonLabels = null,
  } = options;

  const baseList =
    importedOnly && typeof hasFilesForSeason === "function"
      ? seasons.filter((item) =>
          Boolean(item && hasFilesForSeason(item.season)),
        )
      : seasons;

  const cleanQuery = String(query || "")
    .trim()
    .toLowerCase();
  if (!cleanQuery) return baseList;

  const tokens = cleanQuery.split(/\s+/).filter(Boolean);
  const unitLower = String(unitLabel || "Season").toLowerCase();

  return baseList.filter((item) => {
    if (!item) return false;
    const seasonNum = Number(item.season) || 0;
    const numStr = String(seasonNum);
    const padded = numStr.padStart(2, "0");
    const compactName = normalizeCompactSeasonName(
      item.name,
      showTitle,
      seasonNum,
    );
    const mappedLabel =
      mappedSeasonLabels &&
      Object.prototype.hasOwnProperty.call(mappedSeasonLabels, seasonNum)
        ? mappedSeasonLabels[seasonNum]
        : "";
    const haystack = [
      numStr,
      padded,
      `s${numStr}`,
      `s${padded}`,
      `p${numStr}`,
      `p${padded}`,
      `season ${numStr}`,
      `season ${padded}`,
      `part ${numStr}`,
      `part ${padded}`,
      `${unitLower} ${numStr}`,
      item.name || "",
      compactName,
      item.year || "",
      item.premiered || "",
      item.ended || "",
      mappedLabel || "",
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

export function resolveComboboxActiveSeason(
  filteredSeasons = [],
  currentHighlightedSeason = null,
  committedSeason = null,
) {
  if (!Array.isArray(filteredSeasons) || filteredSeasons.length === 0) {
    return null;
  }
  if (
    currentHighlightedSeason !== null &&
    currentHighlightedSeason !== undefined &&
    filteredSeasons.some((item) => item?.season === currentHighlightedSeason)
  ) {
    return currentHighlightedSeason;
  }
  if (
    committedSeason !== null &&
    committedSeason !== undefined &&
    filteredSeasons.some((item) => item?.season === committedSeason)
  ) {
    return committedSeason;
  }
  return filteredSeasons[0].season;
}

export function resolveListboxKeyNavigation(key, currentIndex, count) {
  if (!Number.isInteger(count) || count <= 0) return null;
  const safeIndex =
    Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < count
      ? currentIndex
      : 0;
  switch (key) {
    case "ArrowDown":
      return (safeIndex + 1) % count;
    case "ArrowUp":
      return (safeIndex - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function resolveHorizontalScrollMetrics({
  scrollLeft = 0,
  clientWidth = 0,
  scrollWidth = 0,
} = {}) {
  const safeClient = Math.max(0, Number(clientWidth) || 0);
  const safeScrollWidth = Math.max(0, Number(scrollWidth) || 0);
  const maxScroll = Math.max(0, safeScrollWidth - safeClient);
  const safeLeft = Math.max(0, Math.min(maxScroll, Number(scrollLeft) || 0));
  const isOverflowing = maxScroll > 1;
  return {
    isOverflowing,
    canScrollLeft: isOverflowing && safeLeft > 1,
    canScrollRight: isOverflowing && safeLeft < maxScroll - 1,
    maxScroll,
  };
}

export function resolveHorizontalStepScrollLeft({
  scrollLeft = 0,
  clientWidth = 0,
  scrollWidth = 0,
  direction = "right",
} = {}) {
  const safeClient = Math.max(0, Number(clientWidth) || 0);
  const safeScrollWidth = Math.max(0, Number(scrollWidth) || 0);
  const maxScroll = Math.max(0, safeScrollWidth - safeClient);
  const safeLeft = Math.max(0, Math.min(maxScroll, Number(scrollLeft) || 0));
  const step = Math.max(120, Math.round(safeClient * 0.65));
  const delta = direction === "left" ? -step : step;
  return Math.max(0, Math.min(maxScroll, safeLeft + delta));
}

export function resolveRevealScrollPosition({
  scrollOffset = 0,
  viewportSize = 0,
  contentSize = 0,
  itemStart = 0,
  itemSize = 0,
  padding = 8,
} = {}) {
  const safeViewport = Math.max(0, Number(viewportSize) || 0);
  const safeContent = Math.max(0, Number(contentSize) || 0);
  const safeItemStart = Number(itemStart) || 0;
  const safeItemSize = Number(itemSize) || 0;
  const maxScroll = Math.max(0, safeContent - safeViewport);
  if (maxScroll <= 0 || safeViewport <= 0 || safeItemSize <= 0) return null;

  const safeOffset = Math.max(
    0,
    Math.min(maxScroll, Number(scrollOffset) || 0),
  );
  const desiredStart = Math.max(0, safeItemStart - padding);
  const desiredEnd = Math.min(
    safeContent,
    safeItemStart + safeItemSize + padding,
  );

  if (desiredStart >= safeOffset && desiredEnd <= safeOffset + safeViewport) {
    return null;
  }
  if (safeItemSize + padding * 2 > safeViewport) {
    return Math.max(0, Math.min(maxScroll, safeItemStart));
  }
  if (desiredStart < safeOffset) {
    return Math.max(0, Math.min(maxScroll, desiredStart));
  }
  return Math.max(0, Math.min(maxScroll, desiredEnd - safeViewport));
}

export function resolveTablistWheelScrollLeft({
  scrollLeft = 0,
  clientWidth = 0,
  scrollWidth = 0,
  deltaX = 0,
  deltaY = 0,
} = {}) {
  const safeClient = Math.max(0, Number(clientWidth) || 0);
  const safeScrollWidth = Math.max(0, Number(scrollWidth) || 0);
  const maxScroll = Math.max(0, safeScrollWidth - safeClient);
  if (maxScroll <= 1) return null;

  const dx = Number(deltaX) || 0;
  const dy = Number(deltaY) || 0;
  if (dy === 0 || Math.abs(dy) <= Math.abs(dx)) return null;

  const safeLeft = Math.max(0, Math.min(maxScroll, Number(scrollLeft) || 0));
  if ((dy < 0 && safeLeft <= 1) || (dy > 0 && safeLeft >= maxScroll - 1)) {
    return null;
  }
  return Math.max(0, Math.min(maxScroll, safeLeft + dy));
}

export function formatQuickJumpSeasonLabel(
  item,
  { isTVDB = false, hasActiveEpisodeGroup = false, badgeLabel = "" } = {},
) {
  const baseLabel =
    isTVDB && !hasActiveEpisodeGroup && item?.season === 0
      ? item?.name?.trim() || "Specials"
      : hasActiveEpisodeGroup && item?.name?.trim()
        ? item.name.trim()
        : `Season ${item?.season ?? 0}`;
  return badgeLabel ? `${baseLabel} (${badgeLabel})` : baseLabel;
}

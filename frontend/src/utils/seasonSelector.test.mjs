import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SEASON_QUICK_JUMP_THRESHOLD,
  SEASON_SEARCH_THRESHOLD,
  filterSeasonOptions,
  formatQuickJumpSeasonLabel,
  formatSidebarSeasonUnit,
  resolveComboboxActiveSeason,
  resolveDisplayedSidebarSeason,
  resolveHorizontalScrollMetrics,
  resolveHorizontalStepScrollLeft,
  resolveListboxKeyNavigation,
  resolveMappedImportedCount,
  resolveRevealScrollPosition,
  resolveTablistKeyNavigation,
  resolveTablistWheelScrollLeft,
  shouldEnableSeasonSearch,
  shouldShowImportedOnlyFilter,
  shouldShowSeasonQuickJump,
} from "./seasonSelector.js";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("resolveTablistKeyNavigation handles ArrowLeft, ArrowRight, Home, End, wrap, and bounds", () => {
  assert.equal(resolveTablistKeyNavigation("ArrowRight", 0, 4), 1);
  assert.equal(resolveTablistKeyNavigation("ArrowRight", 3, 4), 0);
  assert.equal(resolveTablistKeyNavigation("ArrowLeft", 0, 4), 3);
  assert.equal(resolveTablistKeyNavigation("ArrowLeft", 2, 4), 1);
  assert.equal(resolveTablistKeyNavigation("Home", 3, 4), 0);
  assert.equal(resolveTablistKeyNavigation("End", 0, 4), 3);
  assert.equal(resolveTablistKeyNavigation("ArrowRight", 0, 1), 0);
  assert.equal(resolveTablistKeyNavigation("ArrowLeft", 0, 1), 0);
  assert.equal(resolveTablistKeyNavigation("Enter", 1, 4), null);
  assert.equal(resolveTablistKeyNavigation(" ", 1, 4), null);
  assert.equal(resolveTablistKeyNavigation("Tab", 1, 4), null);
  assert.equal(resolveTablistKeyNavigation("ArrowRight", 0, 0), null);
  assert.equal(resolveTablistKeyNavigation("Home", -1, 3), 0);
  assert.equal(resolveTablistKeyNavigation("ArrowRight", 99, 3), 1);
});

test("formatSidebarSeasonUnit, resolveDisplayedSidebarSeason, and resolveMappedImportedCount handle Season/Part semantics", () => {
  assert.equal(formatSidebarSeasonUnit("part"), "Part");
  assert.equal(formatSidebarSeasonUnit("season"), "Season");
  assert.equal(formatSidebarSeasonUnit(undefined), "Season");

  const storyArcs = [{ season: 5 }, { season: 6 }, { season: 7 }];
  assert.equal(
    resolveDisplayedSidebarSeason(2, storyArcs, {
      verified: true,
      hidePhantomSeasons: true,
    }),
    5,
  );
  assert.equal(
    resolveDisplayedSidebarSeason(6, storyArcs, {
      verified: true,
      hidePhantomSeasons: true,
    }),
    6,
  );
  assert.equal(
    resolveDisplayedSidebarSeason(2, storyArcs, {
      verified: false,
      hidePhantomSeasons: true,
    }),
    2,
  );
  assert.equal(
    resolveDisplayedSidebarSeason(2, [], {
      verified: true,
      hidePhantomSeasons: true,
    }),
    2,
  );
  assert.equal(resolveDisplayedSidebarSeason(0, storyArcs, null), 1);

  assert.deepEqual(
    resolveMappedImportedCount({ 2: 23 }, { 5: true, 6: true, 7: false }),
    {
      rawCount: 1,
      mappedCount: 2,
      isMultiSeason: true,
      useMappedCount: true,
      displayCount: 2,
    },
  );
  assert.deepEqual(
    resolveMappedImportedCount({ 1: 12, 2: 12 }, { 1: true, 2: true }),
    {
      rawCount: 2,
      mappedCount: 2,
      isMultiSeason: true,
      useMappedCount: false,
      displayCount: 2,
    },
  );
  assert.deepEqual(resolveMappedImportedCount({ 1: 12 }, undefined), {
    rawCount: 1,
    mappedCount: 0,
    isMultiSeason: false,
    useMappedCount: false,
    displayCount: 1,
  });
  assert.deepEqual(resolveMappedImportedCount({}, undefined), {
    rawCount: 0,
    mappedCount: 0,
    isMultiSeason: false,
    useMappedCount: false,
    displayCount: 0,
  });
});

test("season selector thresholds, season/part filtering, imported-only toggle, and selection preservation", () => {
  assert.equal(SEASON_SEARCH_THRESHOLD, 10);
  assert.equal(SEASON_QUICK_JUMP_THRESHOLD, 10);
  assert.equal(shouldEnableSeasonSearch(9), false);
  assert.equal(shouldEnableSeasonSearch(10), true);
  assert.equal(shouldShowSeasonQuickJump(9), false);
  assert.equal(shouldShowSeasonQuickJump(10), true);

  const seasons = [
    { season: 1, name: "One Piece: East Blue", year: "1999" },
    { season: 4, name: "One Piece: Alabasta", year: "2001" },
    { season: 15, name: "One Piece: Fish-Man Island", year: "2011" },
    { season: 21, name: "One Piece: Wano Kuni", year: "2019" },
  ];
  const hasFiles = (s) => s === 4 || s === 21;

  assert.equal(shouldShowImportedOnlyFilter(seasons, hasFiles), true);
  assert.equal(
    shouldShowImportedOnlyFilter(seasons, () => true),
    false,
  );
  assert.equal(
    shouldShowImportedOnlyFilter(seasons, () => false),
    false,
  );
  assert.equal(shouldShowImportedOnlyFilter([], hasFiles), false);

  assert.deepEqual(
    filterSeasonOptions(seasons, { query: "S04" }).map((s) => s.season),
    [4],
  );
  assert.deepEqual(
    filterSeasonOptions(seasons, { query: "p15", unitLabel: "Part" }).map(
      (s) => s.season,
    ),
    [15],
  );
  assert.deepEqual(
    filterSeasonOptions(seasons, {
      query: "alabasta 2001",
      showTitle: "One Piece",
    }).map((s) => s.season),
    [4],
  );
  assert.deepEqual(
    filterSeasonOptions(seasons, {
      query: "wano",
      importedOnly: true,
      hasFilesForSeason: hasFiles,
    }).map((s) => s.season),
    [21],
  );
  assert.deepEqual(
    filterSeasonOptions(seasons, {
      query: "mapped-arc",
      mappedSeasonLabels: { 15: "mapped-arc (23)" },
    }).map((s) => s.season),
    [15],
  );
  assert.deepEqual(filterSeasonOptions(seasons, { query: "zzzz" }), []);

  assert.equal(resolveComboboxActiveSeason(seasons, null, 15), 15);
  assert.equal(
    resolveComboboxActiveSeason(
      seasons.filter((s) => s.season !== 15),
      null,
      15,
    ),
    1,
  );
  assert.equal(resolveComboboxActiveSeason(seasons, 21, 15), 21);
  assert.equal(resolveComboboxActiveSeason([], 15, 15), null);

  assert.equal(resolveListboxKeyNavigation("ArrowDown", 0, 4), 1);
  assert.equal(resolveListboxKeyNavigation("ArrowDown", 3, 4), 0);
  assert.equal(resolveListboxKeyNavigation("ArrowUp", 0, 4), 3);
  assert.equal(resolveListboxKeyNavigation("Home", 2, 4), 0);
  assert.equal(resolveListboxKeyNavigation("End", 1, 4), 3);
  assert.equal(resolveListboxKeyNavigation("Enter", 1, 4), null);
  assert.equal(resolveListboxKeyNavigation("ArrowDown", 0, 0), null);
});

test("season selector horizontal scroll boundary, reveal, wheel, and quick-jump label helpers", () => {
  assert.deepEqual(
    resolveHorizontalScrollMetrics({
      scrollLeft: 0,
      clientWidth: 500,
      scrollWidth: 500,
    }),
    {
      isOverflowing: false,
      canScrollLeft: false,
      canScrollRight: false,
      maxScroll: 0,
    },
  );
  assert.deepEqual(
    resolveHorizontalScrollMetrics({
      scrollLeft: 0,
      clientWidth: 400,
      scrollWidth: 900,
    }),
    {
      isOverflowing: true,
      canScrollLeft: false,
      canScrollRight: true,
      maxScroll: 500,
    },
  );
  assert.deepEqual(
    resolveHorizontalScrollMetrics({
      scrollLeft: 500,
      clientWidth: 400,
      scrollWidth: 900,
    }),
    {
      isOverflowing: true,
      canScrollLeft: true,
      canScrollRight: false,
      maxScroll: 500,
    },
  );
  assert.equal(
    resolveHorizontalStepScrollLeft({
      scrollLeft: 0,
      clientWidth: 400,
      scrollWidth: 900,
      direction: "right",
    }),
    260,
  );
  assert.equal(
    resolveHorizontalStepScrollLeft({
      scrollLeft: 100,
      clientWidth: 400,
      scrollWidth: 900,
      direction: "left",
    }),
    0,
  );

  assert.equal(
    resolveRevealScrollPosition({
      scrollOffset: 0,
      viewportSize: 400,
      contentSize: 900,
      itemStart: 60,
      itemSize: 80,
      padding: 10,
    }),
    null,
  );
  assert.equal(
    resolveRevealScrollPosition({
      scrollOffset: 0,
      viewportSize: 400,
      contentSize: 900,
      itemStart: 420,
      itemSize: 80,
      padding: 10,
    }),
    110,
  );
  assert.equal(
    resolveRevealScrollPosition({
      scrollOffset: 300,
      viewportSize: 400,
      contentSize: 900,
      itemStart: 120,
      itemSize: 80,
      padding: 10,
    }),
    110,
  );

  assert.equal(
    resolveTablistWheelScrollLeft({
      scrollLeft: 0,
      clientWidth: 400,
      scrollWidth: 900,
      deltaX: 0,
      deltaY: -60,
    }),
    null,
  );
  assert.equal(
    resolveTablistWheelScrollLeft({
      scrollLeft: 500,
      clientWidth: 400,
      scrollWidth: 900,
      deltaX: 0,
      deltaY: 60,
    }),
    null,
  );
  assert.equal(
    resolveTablistWheelScrollLeft({
      scrollLeft: 100,
      clientWidth: 400,
      scrollWidth: 900,
      deltaX: 80,
      deltaY: 20,
    }),
    null,
  );
  assert.equal(
    resolveTablistWheelScrollLeft({
      scrollLeft: 100,
      clientWidth: 400,
      scrollWidth: 900,
      deltaX: 0,
      deltaY: 60,
    }),
    160,
  );

  assert.equal(
    formatQuickJumpSeasonLabel(
      { season: 1, name: "East Blue" },
      { hasActiveEpisodeGroup: false, badgeLabel: "61" },
    ),
    "Season 1 (61)",
  );
  assert.equal(
    formatQuickJumpSeasonLabel(
      { season: 5, name: "Hidden Inventory" },
      { hasActiveEpisodeGroup: true, badgeLabel: "5" },
    ),
    "Hidden Inventory (5)",
  );
  assert.equal(
    formatQuickJumpSeasonLabel(
      { season: 0, name: "" },
      { isTVDB: true, hasActiveEpisodeGroup: false, badgeLabel: "10" },
    ),
    "Specials (10)",
  );
});

test("SeasonSelect and polished-select.css layout, ARIA combobox, preview, and dismissal contracts", () => {
  const ss = read("../components/SeasonSelect.tsx");
  assert.doesNotMatch(ss, /@radix-ui\/react-select/);
  assert.match(ss, /aria-label=\{unitLabel\}/);
  assert.match(ss, /aria-haspopup=\{isSearchEnabled \? "dialog" : "listbox"\}/);
  assert.match(ss, /aria-expanded=\{selectOpen\}/);
  assert.match(
    ss,
    /aria-controls=\{\s*selectOpen \? \(isSearchEnabled \? popupId : listboxId\) : undefined\s*\}/,
  );
  assert.match(ss, /role="combobox"/);
  assert.match(ss, /aria-autocomplete="list"/);
  assert.match(ss, /aria-activedescendant=\{activeOptionId\}/);
  assert.match(ss, /role="listbox"/);
  assert.match(ss, /role="option"/);
  assert.match(ss, /aria-selected=\{isSelected\}/);
  assert.match(ss, /aria-pressed=\{importedOnly\}/);
  assert.match(ss, /Clear filters/);
  assert.match(
    ss,
    /if\s*\(\s*target\s*&&\s*popupRef\.current\?\.contains\(target\)\s*\)\s*\{\s*return;\s*\}/,
  );
  assert.match(ss, /window\.addEventListener\("keydown", onKeyDown, true\)/);
  assert.match(ss, /window\.removeEventListener\("keydown", onKeyDown, true\)/);
  assert.match(ss, /closePopup\(\{\s*restoreFocus:\s*true\s*\}\)/);
  assert.match(ss, /window\.addEventListener\("focusin", onFocusIn\)/);
  assert.match(ss, /data-side=\{popupPos\.side\}/);
  assert.match(ss, /grid-cols-\[27px_minmax\(0,1fr\)\]!/);
  assert.doesNotMatch(ss, /grid-cols-\[27px_minmax\(0,1fr\)_14px\]!/);
  assert.match(
    ss,
    /grid! grid-cols-\[28px_minmax\(0,1fr\)\]! items-center! gap-\[9px\]! py-\[6px\]! pl-2! pr-\[32px\]!/,
  );
  assert.match(
    ss,
    /grid! grid-cols-\[minmax\(0,1fr\)\]! items-center! py-\[7px\]! pl-\[9px\]! pr-\[32px\]!/,
  );
  assert.match(ss, /const PREVIEW_WIDTH = 365;/);
  assert.match(
    ss,
    /Math\.max\(\s*12,\s*Math\.min\(\s*rect\.top - 24,\s*window\.innerHeight - PREVIEW_HEIGHT_ESTIMATE,?\s*\),?\s*\)/,
  );
  assert.match(ss, /window\.innerWidth <= PREVIEW_NARROW_BREAKPOINT/);
  assert.match(ss, /max-\[900px\]:hidden!/);
  assert.match(ss, /window\.addEventListener\("pointerdown",/);
  assert.match(
    ss,
    /window\.addEventListener\("scroll", positionPreview, true\)/,
  );
  assert.match(ss, /new ResizeObserver\(onResize\)/);
  assert.match(ss, /sidebarObserver\.observe\(sidebarEl\)/);
  assert.match(ss, /sidebarObserver\?\.disconnect\(\)/);
  assert.match(ss, /infoButtonRef\.current\?\.focus\(\)/);
  assert.doesNotMatch(ss, /onFocusCapture=\{scheduleOpen\}/);

  const psCss = read("../styles/polished-select.css");
  assert.match(
    psCss,
    /\.season-select-content\s*\{[\s\S]*?--season-select-trigger-width[\s\S]*?--season-select-available-height/,
  );
  assert.match(
    psCss,
    /\.season-select-content\s+\.polished-select-viewport\s*\{[\s\S]*?--season-select-available-height/,
  );
});

test("SidebarEpisodeControls, App, useResizableSidebar, and ShowDetailsEpisodesTab layout and keyboard contracts", () => {
  const sc = read("../components/SidebarEpisodeControls.tsx");
  assert.match(
    sc,
    /const unitLabel = formatSidebarSeasonUnit\(seasonPartLabelMode\);/,
  );
  assert.match(
    sc,
    /const seasonCounts = resolveMappedImportedCount\(\s*importedSeasonTotals,\s*mappedSeasonHasFiles,\s*\);/,
  );
  assert.match(
    sc,
    /const seasonControlDisabled = disabled \|\| episodeGroupLoading;/,
  );
  assert.equal(
    (sc.match(/disabled=\{seasonControlDisabled\}/g) || []).length,
    2,
  );
  assert.equal((sc.match(/disabled=\{disabled\}/g) || []).length, 1);
  assert.match(
    sc,
    /\{seasonCounts\.displayCount\} \{unitLabel\.toLowerCase\(\)\}s mapped/,
  );
  assert.match(sc, /\{unitLabel\} \{season\} starts at episode/);
  assert.match(sc, /No imported files for \{unitLabel\} \{season\}/);

  const hook = read("../hooks/useResizableSidebar.ts");
  assert.match(hook, /return clampSidebarWidth\(initialWidth\);/);

  const app = read("../App.tsx");
  assert.match(app, /const importedSeasonTotals = useMemo\(/);
  assert.match(app, /const importedSeasonSelected = useMemo\(/);
  assert.match(app, /const displayedSidebarSeason = useMemo\(/);
  assert.match(app, /season=\{displayedSidebarSeason\}/);
  assert.match(
    app,
    /resolveFocusedSeasonHasFiles\(\s*displayedSidebarSeason,\s*seasonPartMappingSummary,\s*importedSeasonTotals,\s*\)/,
  );

  const sd = read("../components/show-details/ShowDetailsEpisodesTab.tsx");
  assert.match(
    sd,
    /\[\s*shouldScheduleSpinner,\s*selectedSeason,\s*activeEpisodeGroupIdClean,\s*details\.provider,\s*details\.id,?\s*\]/,
  );
  assert.match(
    sd,
    /const \[showDelayedGroupSpinner, setShowDelayedGroupSpinner\] =\s*useState\(false\);/,
  );
  assert.match(
    sd,
    /\[\s*episodeGroupLoading,\s*activeEpisodeGroupIdClean,\s*details\.provider,\s*details\.id,?\s*\]/,
  );
  assert.match(sd, /\{showDelayedGroupSpinner \? \(/);
  assert.match(sd, /aria-busy=\{episodeGroupLoading \|\| undefined\}/);
  assert.match(sd, /resolveTablistKeyNavigation\(/);
  assert.match(sd, /tabIndex=\{idx === anidbActiveIndex \? 0 : -1\}/);
  assert.match(sd, /tabIndex=\{idx === seasonActiveIndex \? 0 : -1\}/);
  assert.match(sd, /aria-controls=\{tabPanelId\}/);
  assert.match(sd, /role=\{hasTablist \? "tabpanel" : undefined\}/);
  assert.match(sd, /aria-labelledby=\{activeTabId\}/);
  assert.match(sd, /max-w-\[240px\] truncate/);
  assert.match(sd, /sd-season-tab/);
  assert.match(
    sd,
    /sd-season-tablist flex min-w-0 flex-1 flex-nowrap items-center gap-1\.5 overflow-x-auto/,
  );
  assert.match(sd, /aria-label="Scroll seasons left"/);
  assert.match(sd, /aria-label="Scroll seasons right"/);
  assert.match(sd, /aria-label="Jump to season"/);
  assert.match(sd, /shouldShowSeasonQuickJump\(seasons\.length\)/);
  assert.match(sd, /resolveRevealScrollPosition\(/);
  assert.match(sd, /resolveTablistWheelScrollLeft\(/);
  assert.match(
    sd,
    /rail\.addEventListener\("wheel", onWheel, \{\s*passive:\s*false\s*\}\)/,
  );
  assert.match(sd, /rail\.removeEventListener\("wheel", onWheel\)/);
  assert.doesNotMatch(sd, /onWheel=\{\(event\) =>/);
  assert.match(sd, /preventScroll:\s*true/);
  assert.ok(
    !sd.includes("scrollIntoView"),
    "ShowDetailsEpisodesTab must not call scrollIntoView",
  );
  assert.ok(
    sd.indexOf("revealSeasonTabAtIndex") < sd.indexOf("if (!isAniList)"),
    "All new hooks/helpers must precede conditional return",
  );

  const sdCss = read("../components/show-details/showDetails.css");
  assert.match(
    sdCss,
    /\.rensaku-sd \.sd-season-tab:focus-visible\s*\{[^}]*--sd-focus-ring:\s*color-mix\(in srgb,\s*var\(--accent\) 50%,\s*var\(--text\)\);/,
  );
  assert.match(sdCss, /\.rensaku-sd \.sd-season-tablist\s*\{/);
  assert.match(sdCss, /\.rensaku-sd \.sd-season-scroll-btn\s*\{/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  formatSidebarSeasonUnit,
  resolveDisplayedSidebarSeason,
  resolveMappedImportedCount,
  resolveTablistKeyNavigation,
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

test("SeasonSelect and polished-select.css Phase 1 layout, preview, and a11y contracts", () => {
  const ss = read("../components/SeasonSelect.tsx");
  assert.match(ss, /aria-label=\{unitLabel\}/);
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
  assert.match(ss, /textValue=\{compactName\}/);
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
    /\.season-select-content\s*\{[\s\S]*?var\(--radix-select-content-available-height\)/,
  );
  assert.match(
    psCss,
    /\.season-select-content\s+\.polished-select-viewport\s*\{[\s\S]*?var\(--radix-select-content-available-height\)/,
  );
});

test("SidebarEpisodeControls, App, useResizableSidebar, and ShowDetailsEpisodesTab Phase 1 contracts", () => {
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

  const sdCss = read("../components/show-details/showDetails.css");
  assert.match(
    sdCss,
    /\.rensaku-sd \.sd-season-tab:focus-visible\s*\{[^}]*--sd-focus-ring:\s*color-mix\(in srgb,\s*var\(--accent\) 50%,\s*var\(--text\)\);/,
  );
});

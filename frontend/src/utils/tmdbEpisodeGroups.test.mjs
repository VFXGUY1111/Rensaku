import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EMPTY_EPISODE_GROUP_STATE,
  ORIGINAL_SEASONS_VALUE,
  activeEpisodeGroupIdForHit,
  buildEpisodeGroupSelectOptions,
  buildEpisodeGroupWarningDetails,
  buildImportedRowBaseline,
  buildSeasonPartMappingSummary,
  buildActiveGroupDetailsRequestKey,
  classifyEpisodeGroupPartLabelMode,
  createActiveGroupDetailsCoordinator,
  isVerifiedMappedSeasonTarget,
  resolveFocusedSeasonHasFiles,
  resolvePreferredMappedSeason,
  shouldDeferTMDBSeasonMismatchForEpisodeGroups,
  buildCanonicalEpisodeDisplayMap,
  formatSeasonSecondaryLine,
  resolveEpisodeGroupCardBadges,
  clearAllTMDBEpisodeGroupsCache,
  clearAllTMDBShowEntries,
  clampSeasonToProviderDetails,
  mergeBaselinesForRows,
  migrateBaselinesAfterRename,
  clearEpisodeGroupsCacheForShow,
  episodeGroupCategoryLabel,
  evaluateEpisodeGroupTitleLoadSafety,
  executeTMDBEpisodeGroupTitleLoad,
  runTMDBTitleLoadBranch,
  normalizeComparableTitle,
  titlesMatchForVerification,
  episodeGroupSelectValue,
  formatEpisodeGroupOptionLabel,
  formatEpisodeGroupOptionParts,
  normalizeEpisodeGroupSelection,
  populateGroupEpisodesIntoEntry,
  resetRowToImportedBaseline,
  resolveAbsoluteCandidateWithGroupSafety,
  resolveEffectiveShowDetailsForGroup,
  resolveGroupEpisodesTabState,
  showEpisodesSeasonCacheKey,
} from "./tmdbEpisodeGroups.js";
import { deriveSeriesAbsoluteEpisode } from "./multiSeasonEpisodes.js";
import { multiSeasonEpisodeRangeIssue } from "./seasonMetadata.js";

test("separates Production, Digital, Story arc, and other group types, disambiguates JJK collisions, and preserves canonical Original Seasons count", () => {
  const jjkGroups = [
    {
      id: "6a6495cf8020f8fcaabac062",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 4,
      episodeCount: 69,
    },
    {
      id: "64a3fc4fe9da6900ae2fa807",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 4,
      episodeCount: 64,
    },
    {
      id: "69be1c7638042a2e610e2852",
      name: "Italian Parts",
      type: 4,
      typeLabel: "Digital",
      groupCount: 3,
      episodeCount: 59,
    },
    {
      id: "5fd7a2d1b2c3d4e5f6071829",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 6,
      episodeCount: 59,
    },
  ];
  const opts = buildEpisodeGroupSelectOptions(
    jjkGroups,
    [{ season: 1, episodes: 59 }],
    10,
  );
  assert.equal(opts[0].value, ORIGINAL_SEASONS_VALUE);
  assert.equal(opts[0].group, "Canonical");
  assert.equal(
    opts[0].label,
    "Original Seasons · 1 season · 59 regular · 10 specials",
  );
  assert.equal(opts[1].group, "Production orders");
  assert.equal(opts[3].group, "Digital orders");
  assert.equal(opts[4].group, "Story arc orders");
  assert.equal(episodeGroupCategoryLabel(99), "Other supported orders");
  assert.notEqual(opts[1].label, opts[2].label);
  assert.match(opts[1].label, /69 total eps/);

  const optsResolved = buildEpisodeGroupSelectOptions(
    jjkGroups,
    [{ season: 1, episodes: 59 }],
    10,
    {
      "6a6495cf8020f8fcaabac062": {
        groupId: "6a6495cf8020f8fcaabac062",
        seasons: [
          { summary: { season: 1, episodeCount: 24 } },
          { summary: { season: 2, episodeCount: 23 } },
          { summary: { season: 3, episodeCount: 12 } },
        ],
        specials: new Array(10).fill({ id: "sp" }),
      },
    },
  );
  assert.match(optsResolved[1].label, /3 parts · 59 regular · 10 specials/);

  const identical = [
    {
      id: "aaaaaa111111111111111111",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 4,
      episodeCount: 59,
    },
    {
      id: "bbbbbb222222222222222222",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 4,
      episodeCount: 59,
    },
  ];
  assert.notEqual(
    formatEpisodeGroupOptionLabel(identical[0], identical),
    formatEpisodeGroupOptionLabel(identical[1], identical),
  );
  assert.match(
    formatEpisodeGroupOptionLabel(identical[0], identical),
    /#aaaaaa/,
  );
});

test("switching verified Group A -> unverified Group B -> Original Seasons resets stale season, episode, absolute, and title fields while preserving baseline", () => {
  const rawImported = {
    original: "Jujutsu Kaisen - 25.mkv",
    newName: "Jujutsu Kaisen - 25.mkv",
    fullPath: "/shows/JJK/Jujutsu Kaisen - 25.mkv",
    included: true,
    episode: 25,
    detectedEpisode: 25,
    absoluteCandidate: 25,
    numberingKind: "absolute-candidate",
    numberingConfidence: "metadata-required",
    numberingSource: "filename",
    episodeTitle: "Episode 25",
  };
  const baseline = buildImportedRowBaseline(rawImported);
  const jjkGroupA = [
    { season: 1, episodes: 24, absoluteVerified: true },
    { season: 2, episodes: 23, absoluteVerified: true },
    { season: 3, episodes: 12, absoluteVerified: true },
  ];
  const withGroupATitle = {
    ...resolveAbsoluteCandidateWithGroupSafety(
      resetRowToImportedBaseline(rawImported, baseline),
      jjkGroupA,
      true,
    ),
    episodeTitle: "Hidden Inventory",
  };
  assert.equal(withGroupATitle.detectedSeason, 2);
  assert.equal(withGroupATitle.episode, 1);

  const afterSwitchB = resolveAbsoluteCandidateWithGroupSafety(
    resetRowToImportedBaseline(withGroupATitle, baseline),
    [{ season: 1, episodes: 24, absoluteVerified: false }],
    true,
  );
  assert.equal(afterSwitchB.detectedSeason, undefined);
  assert.equal(afterSwitchB.episode, 25);
  assert.equal(afterSwitchB.absoluteEpisode, undefined);
  assert.equal(afterSwitchB.episodeTitle, "Episode 25");

  const afterOriginal = resolveAbsoluteCandidateWithGroupSafety(
    resetRowToImportedBaseline(withGroupATitle, baseline),
    [{ season: 1, episodes: 59 }],
    false,
  );
  assert.equal(afterOriginal.detectedSeason, 1);
  assert.equal(afterOriginal.episode, 25);
  assert.equal(afterOriginal.episodeTitle, "Episode 25");
});

test("scopes episodeGroupId strictly to selected TMDB show and preserves it across search provider dropdown changes", () => {
  const jjkHit = {
    id: "95479",
    provider: "TheMovieDB",
    title: "JUJUTSU KAISEN",
  };
  const aotHit = {
    id: "1429",
    provider: "TheMovieDB",
    title: "Attack on Titan",
  };
  const state = {
    ...EMPTY_EPISODE_GROUP_STATE,
    showKey: "TheMovieDB:95479",
    selectedGroupId: "6a6495cf8020f8fcaabac062",
    originalSeasons: [{ season: 1, episodes: 59 }],
    originalSpecialsCount: 10,
  };
  assert.equal(
    activeEpisodeGroupIdForHit(state, jjkHit),
    "6a6495cf8020f8fcaabac062",
  );
  assert.equal(activeEpisodeGroupIdForHit(state, aotHit), "");
  assert.equal(
    activeEpisodeGroupIdForHit(state, {
      id: "113415",
      provider: "AniList",
      title: "JUJUTSU KAISEN",
    }),
    "",
  );
  assert.equal(normalizeEpisodeGroupSelection(ORIGINAL_SEASONS_VALUE), "");
  assert.equal(episodeGroupSelectValue(""), ORIGINAL_SEASONS_VALUE);
});

test("Show Details cache keys, restoration, empty-group non-spinner, refresh eviction, and rotation clearing", () => {
  assert.equal(showEpisodesSeasonCacheKey("", 1), "canonical:s1");
  assert.equal(
    showEpisodesSeasonCacheKey("6a6495cf8020f8fcaabac062", 1),
    "eg:6a6495cf8020f8fcaabac062:s1",
  );
  const baseEntry = {
    id: "95479",
    provider: "TheMovieDB",
    detailsStatus: "ready",
    details: { seasons: [{ season: 1, episodeCount: 59 }] },
    detailsError: "",
    detailsRequestId: 1,
    characters: {},
    staff: {},
    episodesBySeason: {
      "canonical:s1": {
        status: "ready",
        items: [{ number: 1, title: "Orig" }],
        error: "",
        requestId: 1,
      },
    },
  };
  const populated = populateGroupEpisodesIntoEntry(
    baseEntry,
    "6a6495cf8020f8fcaabac062",
    {
      groupId: "6a6495cf8020f8fcaabac062",
      seasons: [
        {
          summary: { season: 1, episodeCount: 24 },
          episodes: [{ season: 1, number: 1, title: "Grp1" }],
        },
        {
          summary: { season: 2, episodeCount: 23 },
          episodes: [{ season: 2, number: 1, title: "Hidden Inventory" }],
        },
      ],
    },
  );
  assert.equal(
    populated.episodesBySeason["canonical:s1"].items[0].title,
    "Orig",
  );
  assert.equal(
    populated.episodesBySeason["eg:6a6495cf8020f8fcaabac062:s2"].items[0].title,
    "Hidden Inventory",
  );
  assert.equal(
    resolveGroupEpisodesTabState(undefined, {
      selectedEpisodeGroupId: "333333333333333333333333",
      episodeGroupStatus: "ready",
      activeDetailsSeasonsCount: 0,
    }).status,
    "ready",
  );
  const cache = {
    "themoviedb:95479:eg:g1": { groupId: "g1" },
    "themoviedb:1429:eg:a1": { groupId: "a1" },
  };
  assert.deepEqual(
    Object.keys(clearEpisodeGroupsCacheForShow(cache, "themoviedb:95479")),
    ["themoviedb:1429:eg:a1"],
  );
  assert.deepEqual(clearAllTMDBEpisodeGroupsCache(cache), {});
});

test("AOT promoted Specials & wrong-season range guard preserve safety without false absolute numbering", () => {
  const aotWithPromotedSpecials = [
    { season: 1, episodes: 25, absoluteVerified: true },
    { season: 2, episodes: 12, absoluteVerified: true },
    { season: 3, episodes: 22, absoluteVerified: true },
    { season: 4, episodes: 30, absoluteVerified: false },
  ];
  assert.equal(
    deriveSeriesAbsoluteEpisode(4, 29, aotWithPromotedSpecials),
    null,
  );
  const jjkGroupSeasons = [
    { season: 1, episodes: 24, absoluteVerified: true },
    { season: 2, episodes: 23, absoluteVerified: true },
    { season: 3, episodes: 12, absoluteVerified: true },
  ];
  assert.match(
    String(
      multiSeasonEpisodeRangeIssue(
        [{ detectedSeason: 1, episode: 25 }],
        jjkGroupSeasons,
        1,
      ) || "",
    ),
    /exceed Season 1's 24/,
  );
  const jjkBase = {
    provider: "TheMovieDB",
    id: "95479",
    status: "Returning Series",
    episodes: 0,
    seasons: [{ season: 1, episodeCount: 59, episodeCountProvisional: true }],
  };
  const jjkGroup = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "6a6495cf8020f8fcaabac062",
    seasons: [
      {
        summary: {
          season: 1,
          episodeCount: 24,
          episodeCountProvisional: false,
        },
        episodes: [],
      },
      {
        summary: {
          season: 2,
          episodeCount: 23,
          episodeCountProvisional: false,
        },
        episodes: [],
      },
      {
        summary: { season: 3, episodeCount: 12, episodeCountProvisional: true },
        episodes: [],
      },
    ],
  };
  assert.equal(
    resolveEffectiveShowDetailsForGroup(jjkBase, jjkGroup).episodes,
    0,
  );
});

test("TMDB cache clearing leaves AniList and TVmaze untouched, clamps season on group reset, and preserves baselines across refresh/rename/undo", () => {
  const entries = {
    "themoviedb:95479": { id: "95479" },
    "anilist:113415": { id: "113415" },
    "tvmaze:48450": { id: "48450" },
  };
  assert.deepEqual(Object.keys(clearAllTMDBShowEntries(entries)).sort(), [
    "anilist:113415",
    "tvmaze:48450",
  ]);
  const grpCache = {
    "themoviedb:95479:eg:g1": {},
    "anilist:113415:eg:x": {},
    "tvmaze:48450:eg:y": {},
  };
  assert.deepEqual(
    Object.keys(clearAllTMDBEpisodeGroupsCache(grpCache)).sort(),
    ["anilist:113415:eg:x", "tvmaze:48450:eg:y"],
  );

  assert.equal(
    clampSeasonToProviderDetails(2, [{ season: 1, episodes: 59 }]),
    1,
  );
  assert.equal(
    clampSeasonToProviderDetails(2, [
      { season: 1, episodes: 24 },
      { season: 2, episodes: 23 },
    ]),
    2,
  );

  // Missing baseline still preserves explicit S02E01 season marker from filename!
  const recovered = resetRowToImportedBaseline(
    { original: "Jujutsu Kaisen - S02E01.mkv", episode: 1, detectedEpisode: 1 },
    undefined,
  );
  assert.equal(recovered.detectedSeason, 2);

  // mergeBaselinesForRows keeps unchanged baseline, adds newly discovered/moved rows, and prunes deleted rows.
  const b1 = buildImportedRowBaseline({
    fullPath: "/shows/JJK/S01E01.mkv",
    episode: 1,
    detectedSeason: 1,
    episodeTitle: "Original Title",
  });
  const initial = new Map([["/shows/jjk/s01e01.mkv", b1]]);
  const merged = mergeBaselinesForRows(initial, [
    {
      fullPath: "/shows/JJK/S01E01.mkv",
      episode: 1,
      detectedSeason: 1,
      episodeTitle: "Provider Override",
    },
    {
      fullPath: "/shows/JJK/S02E01.mkv",
      episode: 1,
      detectedSeason: 2,
      episodeTitle: "Imported S2",
    },
  ]);
  assert.equal(merged.size, 2);
  assert.equal(
    merged.get("/shows/jjk/s01e01.mkv").episodeTitle,
    "Original Title",
  );
  assert.equal(merged.get("/shows/jjk/s02e01.mkv").detectedSeason, 2);

  // migrateBaselinesAfterRename preserves original numbering baseline under renamed path.
  const migrated = migrateBaselinesAfterRename(initial, [
    { old: "/shows/JJK/S01E01.mkv", new: "/shows/JJK/Renamed - S01 E01.mkv" },
  ]);
  assert.equal(migrated.has("/shows/jjk/s01e01.mkv"), false);
  assert.equal(
    migrated.get("/shows/jjk/renamed - s01 e01.mkv").episodeTitle,
    "Original Title",
  );
});

test("blocks JJK 59-file / 7-arc Story Arcs title mismatch, subset conflicts, and ambiguous untitled imports without fabricating absolutes", () => {
  const storyArcsGroup = {
    id: "5fd7a2d1b2c3d4e5f6071829",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    groupCount: 7,
    episodeCount: 59,
  };
  const sevenArcSeasons = [
    { season: 1, name: "Fearsome Womb", episodes: 8, absoluteVerified: false },
    { season: 2, name: "Vs. Mahito", episodes: 5, absoluteVerified: false },
    {
      season: 3,
      name: "Kyoto Sister School Exchange Event",
      episodes: 8,
      absoluteVerified: false,
    },
    { season: 4, name: "Death Painting", episodes: 3, absoluteVerified: false },
    {
      season: 5,
      name: "Hidden Inventory / Premature Death",
      episodes: 5,
      absoluteVerified: false,
    },
    {
      season: 6,
      name: "Shibuya Incident",
      episodes: 18,
      absoluteVerified: false,
    },
    { season: 7, name: "Culling Game", episodes: 12, absoluteVerified: false },
  ];
  const arcFetched = [
    {
      season: 1,
      episodes: Array.from({ length: 8 }, (_, i) => ({
        number: i + 1,
        title: `Arc1 Ep ${i + 1}`,
        absoluteEpisode: 0,
      })),
    },
    {
      season: 2,
      episodes: Array.from({ length: 5 }, (_, i) => ({
        number: i + 1,
        title: `Arc2 Ep ${i + 1}`,
        absoluteEpisode: 0,
      })),
    },
    {
      season: 3,
      episodes: [
        { number: 1, title: "Kyoto Sister School Exchange Event" },
        { number: 2, title: "Kyoto Sister School Exchange Event" },
        { number: 3, title: "Kyoto Sister School Exchange Event" },
        { number: 4, title: "Kyoto Sister School Exchange Event" },
        { number: 5, title: "Sage" },
        { number: 6, title: "Black Flash" },
        { number: 7, title: "Nonstandard" },
        { number: 8, title: "The Origin of Blind Obedience" },
      ],
    },
  ];
  const s3Examples = new Map([
    [1, "Execution"],
    [2, "One More Time"],
    [5, "Passion"],
    [6, "Cog"],
    [7, "Tokyo Colony No. 1"],
  ]);
  const makeRow = (s, e, title, folder = `Season ${s}`, ext = "mkv") => ({
    original: `Jujutsu Kaisen - S0${s}E${String(e).padStart(2, "0")}${title ? ` - ${title}` : ""}.${ext}`,
    fullPath: `/shows/JJK/${folder}/Jujutsu Kaisen - S0${s}E${String(e).padStart(2, "0")}${title ? ` - ${title}` : ""}.${ext}`,
    detectedSeason: s,
    detectedFolderSeason: s,
    episode: e,
    detectedEpisode: e,
    included: true,
    episodeTitle: title || `Episode ${e}`,
  });

  // Full 59-file canonical import (S1=24, S2=23, S3=12) MUST be blocked with range overflow + warning.
  const rows59 = [
    ...Array.from({ length: 24 }, (_, i) =>
      makeRow(1, i + 1, i === 0 ? "Ryomen Sukuna" : ""),
    ),
    ...Array.from({ length: 23 }, (_, i) =>
      makeRow(2, i + 1, i === 0 ? "Hidden Inventory" : ""),
    ),
    ...Array.from({ length: 12 }, (_, i) =>
      makeRow(3, i + 1, s3Examples.get(i + 1) || ""),
    ),
  ];
  const base59 = new Map(
    rows59.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );
  const res59 = evaluateEpisodeGroupTitleLoadSafety({
    rows: rows59,
    selectedGroup: storyArcsGroup,
    groupSeasons: sevenArcSeasons,
    fetchedResults: arcFetched,
    baselineTitlesByPath: base59,
    fallbackSeason: 1,
  });
  assert.equal(res59.safe, false);
  assert.equal(res59.mode, "blocked-story-arc");
  assert.equal(res59.rangeOverflowSeasons.length, 3);
  assert.match(res59.reason, /Season 1 \(ep 24 > 8\)/);
  assert.match(res59.reason, /Season 3 \(ep 12 > 8\)/);
  assert.equal(deriveSeriesAbsoluteEpisode(3, 1, sevenArcSeasons), null);

  // 5-file canonical S03 subset (no range overflow: max 7 <= 8) MUST still be blocked by title conflicts!
  const subsetRows = [1, 2, 5, 6, 7].map((e) =>
    makeRow(3, e, s3Examples.get(e)),
  );
  const subsetBase = new Map(
    subsetRows.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );
  const resSub = evaluateEpisodeGroupTitleLoadSafety({
    rows: subsetRows,
    selectedGroup: storyArcsGroup,
    groupSeasons: sevenArcSeasons,
    fetchedResults: [arcFetched[2]],
    baselineTitlesByPath: subsetBase,
    fallbackSeason: 3,
  });
  assert.equal(resSub.safe, false);
  assert.equal(resSub.mode, "blocked-story-arc");
  assert.equal(resSub.titleConflictCount, 5);
  assert.match(resSub.reason, /Execution/);

  // Untitled canonical S03 subset MUST be blocked as ambiguous.
  const untitledRows = [1, 2, 5, 6, 7].map((e) => makeRow(3, e, ""));
  const resUntitled = evaluateEpisodeGroupTitleLoadSafety({
    rows: untitledRows,
    selectedGroup: storyArcsGroup,
    groupSeasons: sevenArcSeasons,
    fetchedResults: [arcFetched[2]],
    fallbackSeason: 3,
  });
  assert.equal(resUntitled.safe, false);
  assert.equal(resUntitled.mode, "blocked-story-arc");
  assert.match(resUntitled.reason, /Ambiguous mapping/);

  // Explicit Story Arc folder/part naming with no conflicts IS permitted.
  const arcNamedRows = [1, 5, 6, 7].map((e) =>
    makeRow(3, e, "", "Kyoto Sister School Exchange Event"),
  );
  const resArcNamed = evaluateEpisodeGroupTitleLoadSafety({
    rows: arcNamedRows,
    selectedGroup: storyArcsGroup,
    groupSeasons: sevenArcSeasons,
    fetchedResults: [arcFetched[2]],
    fallbackSeason: 3,
  });
  assert.equal(resArcNamed.safe, true);
  assert.equal(resArcNamed.mode, "group-verified");

  // Title-verified Story Arc files ARE permitted.
  const verifiedArcRows = [
    makeRow(3, 1, "Kyoto Sister School Exchange Event"),
    makeRow(3, 5, "Sage"),
    makeRow(3, 6, "Black Flash"),
    makeRow(3, 7, "Nonstandard"),
  ];
  const verifiedBase = new Map(
    verifiedArcRows.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );
  const resVerified = evaluateEpisodeGroupTitleLoadSafety({
    rows: verifiedArcRows,
    selectedGroup: storyArcsGroup,
    groupSeasons: sevenArcSeasons,
    fetchedResults: [arcFetched[2]],
    baselineTitlesByPath: verifiedBase,
    fallbackSeason: 3,
  });
  assert.equal(resVerified.safe, true);
  assert.equal(resVerified.mode, "group-verified");

  // Explicit Story Arc folder with conflicting canonical title MUST stay blocked.
  const conflictInArcFolder = [
    makeRow(3, 1, "Execution", "Kyoto Sister School Exchange Event"),
  ];
  const conflictBase = new Map(
    conflictInArcFolder.map((r) => [
      r.fullPath.toLowerCase(),
      conflictInArcFolder[0].episodeTitle,
    ]),
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: conflictInArcFolder,
      selectedGroup: storyArcsGroup,
      groupSeasons: sevenArcSeasons,
      fetchedResults: [arcFetched[2]],
      baselineTitlesByPath: conflictBase,
      fallbackSeason: 3,
    }).safe,
    false,
  );

  // Production, Digital, Original Seasons remain compatible; Saga Española verified by titles passes; non-Story-Arc range overflow blocks.
  const prodGroup = {
    id: "6a6495cf8020f8fcaabac062",
    name: "Seasons",
    type: 6,
    typeLabel: "Production",
    groupCount: 3,
    episodeCount: 59,
  };
  const prodSeasons = [
    { season: 1, episodes: 24 },
    { season: 2, episodes: 23 },
    { season: 3, episodes: 12 },
  ];
  const prodFetched = prodSeasons.map((s) => ({
    season: s.season,
    episodes: Array.from({ length: s.episodes }, (_, i) => ({
      number: i + 1,
      title: `S${s.season}E${i + 1}`,
    })),
  }));
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: rows59,
      selectedGroup: null,
      groupSeasons: prodSeasons,
      fetchedResults: prodFetched,
    }).mode,
    "canonical",
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: rows59,
      selectedGroup: prodGroup,
      groupSeasons: prodSeasons,
      fetchedResults: prodFetched,
    }).safe,
    true,
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: rows59,
      selectedGroup: { ...prodGroup, type: 4, typeLabel: "Digital" },
      groupSeasons: prodSeasons,
      fetchedResults: prodFetched,
    }).safe,
    true,
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: rows59,
      selectedGroup: prodGroup,
      groupSeasons: sevenArcSeasons,
      fetchedResults: arcFetched,
    }).mode,
    "blocked-range",
  );

  const sagaGroup = {
    id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    name: "Saga Española",
    type: 5,
    typeLabel: "Story arc",
    groupCount: 3,
    episodeCount: 59,
  };
  const sagaRows = [
    makeRow(1, 1, "Ryomen Sukuna"),
    makeRow(2, 1, "Hidden Inventory"),
    makeRow(3, 1, "Execution"),
  ];
  const sagaBase = new Map(
    sagaRows.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );
  const sagaFetched = [
    {
      season: 1,
      episodes: [
        { number: 1, title: "Ryomen Sukuna" },
        ...Array.from({ length: 23 }, (_, i) => ({
          number: i + 2,
          title: `E${i + 2}`,
        })),
      ],
    },
    {
      season: 2,
      episodes: [
        { number: 1, title: "Hidden Inventory" },
        ...Array.from({ length: 22 }, (_, i) => ({
          number: i + 2,
          title: `E${i + 2}`,
        })),
      ],
    },
    {
      season: 3,
      episodes: [
        { number: 1, title: "Execution" },
        ...Array.from({ length: 11 }, (_, i) => ({
          number: i + 2,
          title: `E${i + 2}`,
        })),
      ],
    },
  ];
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: sagaRows,
      selectedGroup: sagaGroup,
      groupSeasons: prodSeasons,
      fetchedResults: sagaFetched,
      baselineTitlesByPath: sagaBase,
    }).safe,
    true,
  );
});

test("produces concise short status-bar warning, full dynamic More details explanation, zero stale details, and preserves narrow-window/a11y contracts", () => {
  const storyArcsGroup = {
    id: "5fd7a2d1b2c3d4e5f6071829",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    groupCount: 7,
    episodeCount: 59,
  };
  const sevenArcSeasons = [
    { season: 1, name: "Fearsome Womb", episodes: 8, absoluteVerified: false },
    { season: 2, name: "Vs. Mahito", episodes: 5, absoluteVerified: false },
    {
      season: 3,
      name: "Kyoto Sister School Exchange Event",
      episodes: 8,
      absoluteVerified: false,
    },
    { season: 4, name: "Death Painting", episodes: 3, absoluteVerified: false },
    {
      season: 5,
      name: "Hidden Inventory / Premature Death",
      episodes: 5,
      absoluteVerified: false,
    },
    {
      season: 6,
      name: "Shibuya Incident",
      episodes: 18,
      absoluteVerified: false,
    },
    { season: 7, name: "Culling Game", episodes: 12, absoluteVerified: false },
  ];
  const mk = (s, e) => ({
    original: `Show - S0${s}E${String(e).padStart(2, "0")}.mkv`,
    fullPath: `/shows/Sample/Season ${s}/Show - S0${s}E${String(e).padStart(2, "0")}.mkv`,
    detectedSeason: s,
    detectedFolderSeason: s,
    episode: e,
    detectedEpisode: e,
    included: true,
    episodeTitle: `Episode ${e}`,
  });
  const rows3 = [mk(1, 24), mk(2, 23), mk(3, 12)];
  const blocked = evaluateEpisodeGroupTitleLoadSafety({
    rows: rows3,
    selectedGroup: storyArcsGroup,
    groupSeasons: sevenArcSeasons,
    fetchedResults: [],
    fallbackSeason: 1,
  });
  assert.equal(blocked.safe, false);
  const wd = blocked.warningDetails;
  assert.ok(wd);
  assert.equal(
    wd.shortStatus,
    "Episode titles not applied. Story Arcs numbering mismatch.",
  );
  assert.equal(wd.selectedGroupName, "Story Arcs");
  assert.equal(wd.importedSeasonCount, 3);
  assert.equal(wd.selectedGroupPartCount, 7);
  assert.deepEqual(
    wd.overflows.map((o) => o.text),
    [
      "Season 1: Episode 24 exceeds 8 available",
      "Season 2: Episode 23 exceeds 5 available",
      "Season 3: Episode 12 exceeds 8 available",
    ],
  );
  assert.match(wd.explanation, /Canonical TV season numbering.*Story arc/i);
  assert.match(wd.preservedMessage, /Existing filenames were preserved/i);
  assert.match(
    wd.recommendations.join(" "),
    /Original Seasons or a compatible order/i,
  );
  assert.match(
    wd.diagnosticText,
    /Selected Episode Group: Story Arcs \(Story arc\)/,
  );
  assert.match(wd.diagnosticText, /Imported seasons: 3/);
  assert.match(wd.diagnosticText, /Selected group parts: 7/);
  assert.match(wd.diagnosticText, /Season 2: Episode 23 exceeds 5 available/);
  // Existing full reason remains intact for backwards compatibility.
  assert.match(blocked.reason, /Season 1 \(ep 24 > 8\)/);

  // Dynamic non-JJK counts verify zero hardcoding.
  const other = buildEpisodeGroupWarningDetails({
    selectedGroup: {
      id: "g-other",
      name: "Arc Grouping",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 6,
      episodeCount: 40,
    },
    groupSeasons: [
      { season: 1, episodes: 4 },
      { season: 2, episodes: 6 },
      { season: 3, episodes: 5 },
      { season: 4, episodes: 9 },
    ],
    importedSeasons: [2, 4],
    rangeOverflowSeasons: [
      { season: 2, maxEpisode: 15, available: 6 },
      { season: 4, maxEpisode: 19, available: 9 },
    ],
    context: "switch",
  });
  assert.equal(
    other.shortStatus,
    "Switched to Arc Grouping. Numbering mismatch.",
  );
  assert.equal(other.importedSeasonCount, 2);
  assert.equal(other.selectedGroupPartCount, 4);
  assert.deepEqual(
    other.overflows.map((o) => o.text),
    [
      "Season 2: Episode 15 exceeds 6 available",
      "Season 4: Episode 19 exceeds 9 available",
    ],
  );
  assert.doesNotMatch(other.diagnosticText, /Story Arcs|24|23|12/);

  // Compatible/canonical operations return warningDetails: null (no stale details).
  const ok = evaluateEpisodeGroupTitleLoadSafety({
    rows: rows3,
    selectedGroup: null,
  });
  assert.equal(ok.safe, true);
  assert.equal(ok.warningDetails, null);

  // Narrow-window & accessibility contracts in existing AppFooter + SeasonOverrideDetailsDialog.
  const footerSrc = readFileSync(
    new URL("../components/AppFooter.tsx", import.meta.url),
    "utf8",
  );
  assert.match(footerSrc, /normalized\.includes\("numbering mismatch"\)/);
  assert.match(
    footerSrc,
    /normalized\.includes\("episode titles not applied"\)/,
  );
  assert.match(footerSrc, /title=\{status\}/);
  assert.match(footerSrc, /min-w-0 truncate/);
  assert.match(
    footerSrc,
    /flex-none! shrink-0! appearance-none! whitespace-nowrap!/,
  );
  assert.match(footerSrc, /aria-label=\{`More details: \$\{status\}`\}/);
  const dialogSrc = readFileSync(
    new URL("../components/SeasonOverrideDetailsDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(dialogSrc, /warningDetails\.selectedGroupName/);
  assert.match(dialogSrc, /warningDetails\.importedSeasonCount/);
  assert.match(dialogSrc, /warningDetails\.selectedGroupPartCount/);
  assert.match(dialogSrc, /Dialog\.Title/);
  assert.match(dialogSrc, /Dialog\.Description/);
  assert.match(dialogSrc, /aria-label="Close warning details"/);
  assert.match(dialogSrc, /Season override details/);
});

test("canonical-identity verification resolves JJK 59-file Story Arcs, Saga Española 24/23/12, subsets, and AOT promoted Specials while blocking missing/duplicate canonical identities", () => {
  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const jjkTitleFor = (n) => {
    if (n === 1) return "Ryomen Sukuna";
    if (n === 14) return "Kyoto Sister School Exchange Event";
    if (n === 15) return "Kyoto Sister School Exchange Event";
    if (n === 18) return "Sage";
    if (n === 19) return "Black Flash";
    if (n === 20) return "Nonstandard";
    if (n === 25) return "Hidden Inventory";
    if (n === 48) return "Execution";
    if (n === 49) return "One More Time";
    if (n === 52) return "Passion";
    if (n === 53) return "Cog";
    if (n === 54) return "Tokyo Colony No. 1";
    return `Canon Episode ${n}`;
  };
  const arcSizes = [
    [1, "Fearsome Womb", 8],
    [2, "Vs. Mahito", 5],
    [3, "Kyoto Sister School Exchange Event", 8],
    [4, "Death Painting", 3],
    [5, "Hidden Inventory / Premature Death", 5],
    [6, "Shibuya Incident", 18],
    [7, "Culling Game", 12],
  ];
  let cur = 1;
  const sevenArcGroupDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    seasons: arcSizes.map(([s, name, count]) => {
      const eps = [];
      for (let i = 1; i <= count; i += 1) {
        eps.push(mkEp(1000 + cur, s, i, 1, cur, jjkTitleFor(cur)));
        cur += 1;
      }
      return {
        summary: { season: s, name, episodeCount: count },
        episodes: eps,
      };
    }),
  };
  const storyArcsSummary = {
    id: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    groupCount: 7,
    episodeCount: 59,
  };
  const sagaGroupDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "saga",
    name: "Saga Española",
    type: 5,
    typeLabel: "Story arc",
    seasons: [
      {
        summary: { season: 1, name: "Temporada 1", episodeCount: 24 },
        episodes: Array.from({ length: 24 }, (_, i) =>
          mkEp(2001 + i, 1, i + 1, 1, i + 1, jjkTitleFor(i + 1)),
        ),
      },
      {
        summary: { season: 2, name: "Temporada 2", episodeCount: 23 },
        episodes: Array.from({ length: 23 }, (_, i) =>
          mkEp(2025 + i, 2, i + 1, 1, 25 + i, jjkTitleFor(25 + i)),
        ),
      },
      {
        summary: { season: 3, name: "Temporada 3", episodeCount: 12 },
        episodes: Array.from({ length: 12 }, (_, i) =>
          mkEp(2048 + i, 3, i + 1, 1, 48 + i, jjkTitleFor(48 + i)),
        ),
      },
    ],
  };
  const sagaSummary = {
    id: "saga",
    name: "Saga Española",
    type: 5,
    typeLabel: "Story arc",
    groupCount: 3,
    episodeCount: 59,
  };
  const makeRow = (s, e, title = "", folder = `Season ${s}`) => ({
    original: `Jujutsu Kaisen - S0${s}E${String(e).padStart(2, "0")}${title ? ` - ${title}` : ""}.mkv`,
    fullPath: `/shows/JJK/${folder}/Jujutsu Kaisen - S0${s}E${String(e).padStart(2, "0")}${title ? ` - ${title}` : ""}.mkv`,
    detectedSeason: s,
    detectedFolderSeason: s,
    episode: e,
    detectedEpisode: e,
    included: true,
    episodeTitle: title || `Episode ${e}`,
  });
  const rows59 = [
    ...Array.from({ length: 24 }, (_, i) =>
      makeRow(1, i + 1, i === 0 ? "Ryomen Sukuna" : ""),
    ),
    ...Array.from({ length: 23 }, (_, i) =>
      makeRow(2, i + 1, i === 0 ? "Hidden Inventory" : ""),
    ),
    ...Array.from({ length: 12 }, (_, i) =>
      makeRow(
        3,
        i + 1,
        jjkTitleFor(48 + i).startsWith("Canon") ? "" : jjkTitleFor(48 + i),
      ),
    ),
  ];
  const base59 = new Map(
    rows59.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );

  // 1. JJK 59-file canonical S01/S02/S03 + 7-part Story Arcs maps cleanly via canonical-sequence (NO Kyoto titles on S03!).
  const rArc59 = evaluateEpisodeGroupTitleLoadSafety({
    rows: rows59,
    selectedGroup: storyArcsSummary,
    groupDetails: sevenArcGroupDetails,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.equal(rArc59.safe, true);
  assert.equal(rArc59.strategy, "canonical-sequence");
  assert.equal(rArc59.warningDetails, null);
  assert.equal(rArc59.matchedCount, 59);
  assert.equal(
    rArc59.titleByPath.get(rows59[0].fullPath.toLowerCase()),
    "Ryomen Sukuna",
  );
  assert.equal(
    rArc59.titleByPath.get(rows59[24].fullPath.toLowerCase()),
    "Hidden Inventory",
  );
  assert.equal(
    rArc59.titleByPath.get(rows59[47].fullPath.toLowerCase()),
    "Execution",
  );
  assert.equal(
    rArc59.titleByPath.get(rows59[51].fullPath.toLowerCase()),
    "Passion",
  );
  assert.equal(
    rArc59.titleByPath.get(rows59[53].fullPath.toLowerCase()),
    "Tokyo Colony No. 1",
  );

  // 2. Saga Española (type=5, 24/23/12) verifies cleanly by canonical identity — BOTH titled & untitled, ZERO warning!
  const untitled59 = [
    ...Array.from({ length: 24 }, (_, i) => makeRow(1, i + 1)),
    ...Array.from({ length: 23 }, (_, i) => makeRow(2, i + 1)),
    ...Array.from({ length: 12 }, (_, i) => makeRow(3, i + 1)),
  ];
  for (const rset of [rows59, untitled59]) {
    const rSaga = evaluateEpisodeGroupTitleLoadSafety({
      rows: rset,
      selectedGroup: sagaSummary,
      groupDetails: sagaGroupDetails,
      originalSeasons: jjkOrig,
    });
    assert.equal(rSaga.safe, true);
    assert.equal(rSaga.strategy, "group-relative");
    assert.equal(rSaga.mode, "group-verified");
    assert.equal(rSaga.warningDetails, null);
  }

  // 3. Small canonical-season subsets:
  // (a) Single-season TMDB canonical S01E14..E21 maps directly to Story Arcs Part 3.
  const canonSub = Array.from({ length: 8 }, (_, i) => makeRow(1, 14 + i));
  const rCanonSub = evaluateEpisodeGroupTitleLoadSafety({
    rows: canonSub,
    selectedGroup: storyArcsSummary,
    groupDetails: sevenArcGroupDetails,
    originalSeasons: jjkOrig,
  });
  assert.equal(rCanonSub.safe, true);
  assert.equal(rCanonSub.strategy, "direct-canonical");
  assert.equal(
    rCanonSub.titleByPath.get(canonSub[0].fullPath.toLowerCase()),
    "Kyoto Sister School Exchange Event",
  );
  assert.equal(
    rCanonSub.titleByPath.get(canonSub[4].fullPath.toLowerCase()),
    "Sage",
  );

  // (b) Titled 5-file S03 subset maps uniquely to offset 47 (Part 7: Execution..Tokyo Colony No. 1).
  const s3Sub = [
    makeRow(3, 1, "Execution"),
    makeRow(3, 2, "One More Time"),
    makeRow(3, 5, "Passion"),
    makeRow(3, 6, "Cog"),
    makeRow(3, 7, "Tokyo Colony No. 1"),
  ];
  const s3SubBase = new Map(
    s3Sub.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );
  const rS3Sub = evaluateEpisodeGroupTitleLoadSafety({
    rows: s3Sub,
    selectedGroup: storyArcsSummary,
    groupDetails: sevenArcGroupDetails,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: s3SubBase,
  });
  assert.equal(rS3Sub.safe, true);
  assert.equal(rS3Sub.strategy, "canonical-sequence");
  assert.equal(
    rS3Sub.titleByPath.get(s3Sub[0].fullPath.toLowerCase()),
    "Execution",
  );
  assert.equal(
    rS3Sub.titleByPath.get(s3Sub[4].fullPath.toLowerCase()),
    "Tokyo Colony No. 1",
  );

  // (c) Untitled 5-file S03 subset remains blocked as genuinely ambiguous.
  const s3Untitled = [1, 2, 5, 6, 7].map((e) => makeRow(3, e));
  const rAmb = evaluateEpisodeGroupTitleLoadSafety({
    rows: s3Untitled,
    selectedGroup: storyArcsSummary,
    groupDetails: sevenArcGroupDetails,
    originalSeasons: jjkOrig,
  });
  assert.equal(rAmb.safe, false);
  assert.ok(rAmb.warningDetails);

  // 4. Missing canonical identity MUST block safely.
  const missingCanon = structuredClone(sagaGroupDetails);
  delete missingCanon.seasons[1].episodes[0].originalSeason;
  delete missingCanon.seasons[1].episodes[0].originalEpisode;
  const rMiss = evaluateEpisodeGroupTitleLoadSafety({
    rows: untitled59,
    selectedGroup: sagaSummary,
    groupDetails: missingCanon,
    originalSeasons: jjkOrig,
  });
  assert.equal(rMiss.safe, false);
  assert.equal(rMiss.mode, "blocked-identity");
  assert.ok(rMiss.warningDetails);

  // 5. Duplicate canonical identity MUST block safely.
  const dupCanon = structuredClone(sagaGroupDetails);
  dupCanon.seasons[1].episodes[0].originalSeason = 1;
  dupCanon.seasons[1].episodes[0].originalEpisode = 1;
  const rDup = evaluateEpisodeGroupTitleLoadSafety({
    rows: untitled59,
    selectedGroup: sagaSummary,
    groupDetails: dupCanon,
    originalSeasons: jjkOrig,
  });
  assert.equal(rDup.safe, false);
  assert.equal(rDup.mode, "blocked-identity");

  // 6. AOT promoted Specials (originalSeason: 0, originalEpisode: 36..37) match cleanly via direct-canonical.
  const aotGroupDetails = {
    provider: "TheMovieDB",
    id: "1429",
    groupId: "aot",
    name: "Original Production + OVAs",
    type: 6,
    typeLabel: "Production",
    seasons: [
      {
        summary: { season: 1, name: "Season 1", episodeCount: 1 },
        episodes: [mkEp(65480, 1, 1, 1, 1, "To You, in 2000 Years")],
      },
      {
        summary: {
          season: 7,
          name: "Final Season THE FINAL CHAPTERS",
          episodeCount: 2,
        },
        episodes: [
          mkEp(4271770, 7, 1, 0, 36, "The Final Chapters Special (1)"),
          mkEp(4271771, 7, 2, 0, 37, "The Final Chapters Special (2)"),
        ],
      },
    ],
  };
  const aotSpecialRow = {
    original: "Attack on Titan - S00E36.mkv",
    fullPath: "/shows/AOT/Specials/Attack on Titan - S00E36.mkv",
    detectedSeason: 0,
    detectedFolderSeason: 0,
    episode: 36,
    detectedEpisode: 36,
    included: true,
    episodeTitle: "Episode 36",
  };
  const rAot = evaluateEpisodeGroupTitleLoadSafety({
    rows: [aotSpecialRow],
    selectedGroup: {
      id: "aot",
      name: "Original Production + OVAs",
      type: 6,
      typeLabel: "Production",
      groupCount: 2,
      episodeCount: 3,
    },
    groupDetails: aotGroupDetails,
    originalSeasons: [
      { season: 1, episodes: 25 },
      { season: 2, episodes: 12 },
    ],
  });
  assert.equal(rAot.safe, true);
  assert.equal(rAot.strategy, "direct-canonical");
  assert.equal(
    rAot.titleByPath.get(aotSpecialRow.fullPath.toLowerCase()),
    "The Final Chapters Special (1)",
  );

  // 7. Original Seasons, Production, and Digital remain clean with zero warnings.
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({ rows: rows59, selectedGroup: null })
      .safe,
    true,
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: rows59,
      selectedGroup: { ...sagaSummary, type: 6, typeLabel: "Production" },
      groupDetails: { ...sagaGroupDetails, type: 6 },
      originalSeasons: jjkOrig,
    }).warningDetails,
    null,
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: rows59,
      selectedGroup: { ...sagaSummary, type: 4, typeLabel: "Digital" },
      groupDetails: { ...sagaGroupDetails, type: 4 },
      originalSeasons: jjkOrig,
    }).warningDetails,
    null,
  );
});

test("App title-loading integration succeeds on live JJK 59-file variants across Production, Digital, Saga Española, and Story Arcs while preserving safety and stale guards", async () => {
  // Real JJK variant pairs reported by live Debug logs!
  assert.equal(
    titlesMatchForVerification(
      "The Origin of Blind Obedience - 2",
      "The Origin of Blind Obedience -II-",
    ),
    true,
  );
  assert.equal(
    titlesMatchForVerification(
      "Hidden Inventory, Part 2",
      "Hidden Inventory 2",
    ),
    true,
  );
  assert.equal(titlesMatchForVerification("Part 1", "Part 2"), false);
  assert.equal(normalizeComparableTitle("A v B") === "a v b", true);
  assert.equal(
    titlesMatchForVerification(
      "Execution",
      "Kyoto Sister School Exchange Event",
    ),
    false,
  );

  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const tmdbTitle = (n) => {
    if (n === 1) return "Ryomen Sukuna";
    if (n === 23) return "The Origin of Blind Obedience -II-";
    if (n === 25) return "Hidden Inventory";
    if (n === 26) return "Hidden Inventory 2";
    if (n === 48) return "Execution";
    if (n === 49) return "One More Time";
    if (n === 52) return "Passion";
    if (n === 53) return "Cog";
    if (n === 54) return "Tokyo Colony No. 1";
    return `Episode Name ${n}`;
  };
  // Reproduce the exact 43/59 exact + 16/59 variant mix seen in live testing!
  const importedTitle = (n) => {
    if (n === 23) return "The Origin of Blind Obedience - 2";
    if (n === 26) return "Hidden Inventory, Part 2";
    if (n >= 5 && n <= 18) return `Fansub Alt ${n}`; // 14 additional non-matching variants -> 43/59 exact before variant norm, 45/59 after
    return tmdbTitle(n);
  };
  const makeRow = (s, e, canonN) => {
    const t = importedTitle(canonN);
    return {
      original: `Jujutsu Kaisen - S0${s}E${String(e).padStart(2, "0")} - ${t}.mkv`,
      fullPath: `/shows/JJK/Season ${s}/Jujutsu Kaisen - S0${s}E${String(e).padStart(2, "0")} - ${t}.mkv`,
      detectedSeason: s,
      detectedFolderSeason: s,
      episode: e,
      detectedEpisode: e,
      included: true,
      episodeTitle: t,
      newName: `Jujutsu Kaisen - S0${s}E${String(e).padStart(2, "0")} - ${t}.mkv`,
    };
  };
  const rows59 = [
    ...Array.from({ length: 24 }, (_, i) => makeRow(1, i + 1, i + 1)),
    ...Array.from({ length: 23 }, (_, i) => makeRow(2, i + 1, 25 + i)),
    ...Array.from({ length: 12 }, (_, i) => makeRow(3, i + 1, 48 + i)),
  ];
  const base59 = new Map(
    rows59.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );
  const seasonPartsGroup = (groupId, name, type, typeLabel) => ({
    provider: "TheMovieDB",
    id: "95479",
    groupId,
    name,
    type,
    typeLabel,
    seasons: [
      {
        summary: {
          season: 1,
          name: type === 5 ? "Temporada 1" : "Season 1",
          episodeCount: 24,
        },
        episodes: Array.from({ length: 24 }, (_, i) =>
          mkEp(1001 + i, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
      {
        summary: {
          season: 2,
          name: type === 5 ? "Temporada 2" : "Season 2",
          episodeCount: 23,
        },
        episodes: Array.from({ length: 23 }, (_, i) =>
          mkEp(1025 + i, 2, i + 1, 1, 25 + i, tmdbTitle(25 + i)),
        ),
      },
      {
        summary: {
          season: 3,
          name: type === 5 ? "Temporada 3" : "Season 3",
          episodeCount: 12,
        },
        episodes: Array.from({ length: 12 }, (_, i) =>
          mkEp(1048 + i, 3, i + 1, 1, 48 + i, tmdbTitle(48 + i)),
        ),
      },
    ],
  });
  const arcSizes = [
    [1, "Fearsome Womb", 8],
    [2, "Vs. Mahito", 5],
    [3, "Kyoto Sister School Exchange Event", 8],
    [4, "Death Painting", 3],
    [5, "Hidden Inventory / Premature Death", 5],
    [6, "Shibuya Incident", 18],
    [7, "Culling Game", 12],
  ];
  let cur = 1;
  const sevenArcGroup = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    seasons: arcSizes.map(([s, name, count]) => {
      const eps = [];
      for (let i = 1; i <= count; i += 1) {
        eps.push(
          mkEp(
            2000 + cur,
            s,
            i,
            1,
            cur,
            cur === 14 ? "Kyoto Sister School Exchange Event" : tmdbTitle(cur),
          ),
        );
        cur += 1;
      }
      return {
        summary: { season: s, name, episodeCount: count },
        episodes: eps,
      };
    }),
  };
  const previewFn = async (nextRows) =>
    nextRows.map((r) => ({
      ...r,
      newName: `Jujutsu Kaisen - S0${r.detectedSeason}E${String(r.episode).padStart(2, "0")} - ${r.episodeTitle}.mkv`,
    }));

  // 1. Production (type=6), Digital (type=4), Saga Española (type=5), AND Story Arcs (7 parts) ALL succeed!
  for (const [sum, det, expectCanonical] of [
    [
      {
        id: "p",
        name: "Seasons",
        type: 6,
        typeLabel: "Production",
        groupCount: 3,
        episodeCount: 59,
      },
      seasonPartsGroup("p", "Seasons", 6, "Production"),
      false,
    ],
    [
      {
        id: "d",
        name: "Italian Parts",
        type: 4,
        typeLabel: "Digital",
        groupCount: 3,
        episodeCount: 59,
      },
      seasonPartsGroup("d", "Italian Parts", 4, "Digital"),
      false,
    ],
    [
      {
        id: "s",
        name: "Saga Española",
        type: 5,
        typeLabel: "Story arc",
        groupCount: 3,
        episodeCount: 59,
      },
      seasonPartsGroup("s", "Saga Española", 5, "Story arc"),
      false,
    ],
    [
      {
        id: "a",
        name: "Story Arcs",
        type: 5,
        typeLabel: "Story arc",
        groupCount: 7,
        episodeCount: 59,
      },
      sevenArcGroup,
      true,
    ],
  ]) {
    const res = await executeTMDBEpisodeGroupTitleLoad({
      rows: rows59,
      providerName: "TheMovieDB",
      selectedGroup: sum,
      groupSeasons: det.seasons.map((x) => ({
        season: x.summary.season,
        name: x.summary.name,
        episodes: x.episodes.length,
      })),
      originalSeasons: jjkOrig,
      baselineTitlesByPath: base59,
      fallbackSeason: 1,
      fetchGroup: async () => det,
      buildPreview: previewFn,
      isCurrent: () => true,
    });
    assert.equal(res.handled, true);
    assert.equal(res.cancelled, false);
    assert.equal(res.safe, true, `${sum.name} failed unexpectedly`);
    assert.equal(res.matched, 59);
    assert.equal(res.isCanonicalRemap, expectCanonical);
    const s03e01 = res.previewByPath.get(rows59[47].fullPath);
    const s03e05 = res.previewByPath.get(rows59[51].fullPath);
    const s03e07 = res.previewByPath.get(rows59[53].fullPath);
    assert.equal(s03e01.episodeTitle, "Execution");
    assert.equal(s03e01.detectedSeason, 3);
    assert.equal(s03e01.episode, 1);
    assert.equal(s03e05.episodeTitle, "Passion");
    assert.equal(s03e07.episodeTitle, "Tokyo Colony No. 1");
    assert.equal(s03e01.absoluteEpisode, undefined);
    assert.doesNotMatch(res.status, /mismatch|Verify Story arc/i);
  }

  // 2. Production still succeeds even if ALL local filenames use alternate/Romaji titles!
  const altRows = rows59.map((r) => ({
    ...r,
    episodeTitle: `Alt ${r.episode}`,
  }));
  const prodAlt = await executeTMDBEpisodeGroupTitleLoad({
    rows: altRows,
    providerName: "TheMovieDB",
    selectedGroup: {
      id: "p",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 3,
      episodeCount: 59,
    },
    groupSeasons: [
      { season: 1, episodes: 24 },
      { season: 2, episodes: 23 },
      { season: 3, episodes: 12 },
    ],
    originalSeasons: jjkOrig,
    baselineTitlesByPath: new Map(
      altRows.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
    ),
    fetchGroup: async () => seasonPartsGroup("p", "Seasons", 6, "Production"),
    buildPreview: previewFn,
  });
  assert.equal(prodAlt.safe, true);
  assert.equal(prodAlt.matched, 59);

  // 3. Stale request after fetchGroup OR after buildPreview cancels cleanly with zero commit!
  let current = true;
  const staleAfterFetch = await executeTMDBEpisodeGroupTitleLoad({
    rows: rows59,
    providerName: "TheMovieDB",
    selectedGroup: {
      id: "p",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 3,
      episodeCount: 59,
    },
    originalSeasons: jjkOrig,
    fetchGroup: async () => {
      current = false;
      return seasonPartsGroup("p", "Seasons", 6, "Production");
    },
    buildPreview: previewFn,
    isCurrent: () => current,
  });
  assert.equal(staleAfterFetch.cancelled, true);

  current = true;
  const staleAfterPreview = await executeTMDBEpisodeGroupTitleLoad({
    rows: rows59,
    providerName: "TheMovieDB",
    selectedGroup: {
      id: "p",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 3,
      episodeCount: 59,
    },
    originalSeasons: jjkOrig,
    fetchGroup: async () => seasonPartsGroup("p", "Seasons", 6, "Production"),
    buildPreview: async (nr) => {
      current = false;
      return previewFn(nr);
    },
    isCurrent: () => current,
  });
  assert.equal(staleAfterPreview.cancelled, true);

  // 4. Non-TMDB / Original Seasons passes through untouched (no regression to other providers).
  assert.equal(
    (
      await executeTMDBEpisodeGroupTitleLoad({
        rows: rows59,
        providerName: "AniList",
        selectedGroup: null,
        fetchGroup: async () => {
          throw new Error("should not call");
        },
        buildPreview: previewFn,
      })
    ).handled,
    false,
  );
  assert.equal(
    (
      await executeTMDBEpisodeGroupTitleLoad({
        rows: rows59,
        providerName: "TheMovieDB",
        selectedGroup: null,
        fetchGroup: async () => {
          throw new Error("should not call");
        },
        buildPreview: previewFn,
      })
    ).handled,
    false,
  );

  // 5. Accurate warning wording when non-Story-Arc group blocks on title conflict without overflow!
  const nonOverflowWarn = buildEpisodeGroupWarningDetails({
    selectedGroup: {
      id: "p",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 3,
      episodeCount: 59,
    },
    groupSeasons: [
      { season: 1, episodes: 24 },
      { season: 2, episodes: 23 },
      { season: 3, episodes: 12 },
    ],
    importedSeasons: [1, 2, 3],
    rangeOverflowSeasons: [],
    comparableCount: 10,
    titleMatchCount: 2,
    titleConflictCount: 8,
    context: "load",
  });
  assert.doesNotMatch(
    nonOverflowWarn.explanation,
    /exceed the available episode counts/i,
  );
  assert.match(
    nonOverflowWarn.explanation,
    /2 of 10 comparable imported titles matched/i,
  );
});

test("handles abbreviated JJK filenames on Original Seasons, Saga Española, and Story Arcs, fixes green/amber footer tones, and keeps balanced warning modal ratio", async () => {
  // Real abbreviated live filename pairs!
  assert.equal(titlesMatchForVerification("For My", "For Myself"), true);
  assert.equal(titlesMatchForVerification("Girl of St", "Girl of Steel"), true);
  assert.equal(titlesMatchForVerification("After Rai", "After Rain"), true);
  assert.equal(
    titlesMatchForVerification("Idle Trans", "Idle Transfiguration"),
    true,
  );
  assert.equal(
    titlesMatchForVerification("Sendai Colo", "Sendai Colony"),
    true,
  );
  assert.equal(
    titlesMatchForVerification("About the Culli Gam", "About the Culling Game"),
    true,
  );
  assert.equal(titlesMatchForVerification("Ryomen", "Ryomen Sukuna"), true);
  assert.equal(
    titlesMatchForVerification(
      "Execution",
      "Kyoto Sister School Exchange Event",
    ),
    false,
  );
  assert.equal(titlesMatchForVerification("Passion", "Sage"), false);

  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const tmdbTitle = (n) =>
    ({
      1: "Ryomen Sukuna",
      2: "For Myself",
      3: "Girl of Steel",
      4: "Curse Womb Must Die",
      5: "Curse Womb Must Die -II-",
      6: "After Rain",
      9: "Small Fry and Reverse Retribution",
      10: "Idle Transfiguration",
      23: "The Origin of Blind Obedience -II-",
      24: "Accomplices",
      25: "Hidden Inventory",
      26: "Hidden Inventory 2",
      47: "The Shibuya Incident - Gate, Closed",
      48: "Execution",
      49: "One More Time",
      50: "About the Culling Game",
      52: "Passion",
      53: "Cog",
      54: "Tokyo Colony No. 1",
      59: "Sendai Colony",
    })[n] || `Episode ${n} Title`;
  const localTitle = (n) =>
    ({
      1: "Ryomen",
      2: "For My",
      3: "Girl of St",
      4: "Curse We",
      5: "CurII-",
      6: "After Rai",
      9: "Stion",
      10: "Idle Trans",
      23: "The Oe - 2 -",
      24: "Accomps",
      25: "Hidden Iny",
      26: "Hidden Inv Part 2",
      47: "The Shibuya IClosed",
      50: "About the Culli Gam",
      59: "Sendai Colo",
    })[n] || tmdbTitle(n);
  const rows59 = [
    ...Array.from({ length: 24 }, (_, i) => ({ s: 1, e: i + 1, n: i + 1 })),
    ...Array.from({ length: 23 }, (_, i) => ({ s: 2, e: i + 1, n: 25 + i })),
    ...Array.from({ length: 12 }, (_, i) => ({ s: 3, e: i + 1, n: 48 + i })),
  ].map(({ s, e, n }) => ({
    original: `S0${s}E${String(e).padStart(2, "0")} - ${localTitle(n)}.mkv`,
    fullPath: `/shows/JJK/Season ${s}/S0${s}E${String(e).padStart(2, "0")} - ${localTitle(n)}.mkv`,
    detectedSeason: s,
    detectedFolderSeason: s,
    episode: e,
    detectedEpisode: e,
    included: true,
    episodeTitle: localTitle(n),
  }));
  const base59 = new Map(
    rows59.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );
  const previewFn = async (nr) =>
    nr.map((r) => ({
      ...r,
      newName: `JUJUTSU KAISEN S0${r.detectedSeason} E${String(r.episode).padStart(2, "0")} - ${r.episodeTitle}.mkv`,
    }));

  // 1. Original Seasons (single canonical Season 1 = 59) resolves all 59 S01/S02/S03 files cleanly!
  const origGroup = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "original",
    name: "Original Seasons",
    type: 1,
    typeLabel: "Original air date",
    seasons: [
      {
        summary: { season: 1, name: "Season 1", episodeCount: 59 },
        episodes: Array.from({ length: 59 }, (_, i) =>
          mkEp(i + 1, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
    ],
  };
  const rOrig = await executeTMDBEpisodeGroupTitleLoad({
    rows: rows59,
    providerName: "TheMovieDB",
    selectedGroup: {
      id: "original",
      name: "Original Seasons",
      type: 1,
      typeLabel: "Original air date",
      groupCount: 1,
      episodeCount: 59,
    },
    groupSeasons: jjkOrig,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
    fetchGroup: async () => origGroup,
    buildPreview: previewFn,
  });
  assert.equal(rOrig.safe, true);
  assert.equal(rOrig.matched, 59);
  assert.equal(
    rOrig.previewByPath.get(rows59[47].fullPath).episodeTitle,
    "Execution",
  );
  assert.equal(
    rOrig.previewByPath.get(rows59[58].fullPath).episodeTitle,
    "Sendai Colony",
  );
  assert.match(rOrig.status, /^Loaded 59 titles /);

  // 2. Saga Española (type=5, 24/23/12) resolves cleanly even with abbreviated filenames!
  const sagaGroup = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "saga",
    name: "Saga Española",
    type: 5,
    typeLabel: "Story arc",
    seasons: [
      {
        summary: { season: 1, name: "Temporada 1", episodeCount: 24 },
        episodes: Array.from({ length: 24 }, (_, i) =>
          mkEp(100 + i, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
      {
        summary: { season: 2, name: "Temporada 2", episodeCount: 23 },
        episodes: Array.from({ length: 23 }, (_, i) =>
          mkEp(200 + i, 2, i + 1, 1, 25 + i, tmdbTitle(25 + i)),
        ),
      },
      {
        summary: { season: 3, name: "Temporada 3", episodeCount: 12 },
        episodes: Array.from({ length: 12 }, (_, i) =>
          mkEp(300 + i, 3, i + 1, 1, 48 + i, tmdbTitle(48 + i)),
        ),
      },
    ],
  };
  const rSaga = await executeTMDBEpisodeGroupTitleLoad({
    rows: rows59,
    providerName: "TheMovieDB",
    selectedGroup: {
      id: "saga",
      name: "Saga Española",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 3,
      episodeCount: 59,
    },
    groupSeasons: [
      { season: 1, name: "Temporada 1", episodes: 24 },
      { season: 2, name: "Temporada 2", episodes: 23 },
      { season: 3, name: "Temporada 3", episodes: 12 },
    ],
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
    fetchGroup: async () => sagaGroup,
    buildPreview: previewFn,
  });
  assert.equal(rSaga.safe, true);
  assert.equal(rSaga.matched, 59);

  // 3. Story Arcs (7 parts) resolves all 59 abbreviated files via canonical-sequence!
  const arcSizes = [
    [1, "Fearsome Womb", 8],
    [2, "Vs. Mahito", 5],
    [3, "Kyoto Sister School Exchange Event", 8],
    [4, "Death Painting", 3],
    [5, "Hidden Inventory / Premature Death", 5],
    [6, "Shibuya Incident", 18],
    [7, "Culling Game", 12],
  ];
  let cur = 1;
  const arcGroup = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    seasons: arcSizes.map(([s, name, count]) => {
      const eps = [];
      for (let i = 1; i <= count; i += 1) {
        eps.push(mkEp(1000 + cur, s, i, 1, cur, tmdbTitle(cur)));
        cur += 1;
      }
      return {
        summary: { season: s, name, episodeCount: count },
        episodes: eps,
      };
    }),
  };
  const rArc = await executeTMDBEpisodeGroupTitleLoad({
    rows: rows59,
    providerName: "TheMovieDB",
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    groupSeasons: arcSizes.map(([season, name, episodes]) => ({
      season,
      name,
      episodes,
    })),
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
    fetchGroup: async () => arcGroup,
    buildPreview: previewFn,
  });
  assert.equal(rArc.safe, true);
  assert.equal(rArc.isCanonicalRemap, true);
  assert.equal(
    rArc.previewByPath.get(rows59[47].fullPath).episodeTitle,
    "Execution",
  );
  assert.equal(
    rArc.previewByPath.get(rows59[47].fullPath).absoluteEpisode,
    undefined,
  );

  // 4. Season-aligned type=5 warning wording does NOT claim "do not map 1-to-1".
  const sagaWarn = buildEpisodeGroupWarningDetails({
    selectedGroup: {
      id: "saga",
      name: "Saga Española",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 3,
      episodeCount: 59,
    },
    groupSeasons: [
      { season: 1, episodes: 24 },
      { season: 2, episodes: 23 },
      { season: 3, episodes: 12 },
    ],
    importedSeasons: [1, 2, 3],
    rangeOverflowSeasons: [],
    comparableCount: 59,
    titleMatchCount: 10,
    titleConflictCount: 49,
  });
  assert.doesNotMatch(sagaWarn.explanation, /do not map 1-to-1/i);
  assert.match(sagaWarn.explanation, /aligns with your 3 imported seasons/i);

  // 5. AppFooter green success / amber partial warning + balanced 640px modal ratio contracts.
  const footerSrc = readFileSync(
    new URL("../components/AppFooter.tsx", import.meta.url),
    "utf8",
  );
  assert.match(footerSrc, /normalized\.includes\("returned no titles"\)/);
  assert.match(footerSrc, /normalized\.includes\("titles"\)/);
  const dialogSrc = readFileSync(
    new URL("../components/SeasonOverrideDetailsDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(dialogSrc, /w-\[min\(640px,calc\(100vw-32px\)\)\]!/);
  assert.match(dialogSrc, /max-h-\[min\(76vh,560px\)\]!/);
  assert.match(
    dialogSrc,
    /sm:grid-cols-\[minmax\(0,1\.6fr\)_minmax\(0,0\.7fr\)_minmax\(0,0\.7fr\)\]!/,
  );
  assert.match(dialogSrc, /sm:grid-cols-2!/);
});

test("buildSeasonPartMappingSummary shows accurate mapped counts for Original Seasons and 7-part Story Arcs, hides phantom seasons, and preserves imported counts separately", () => {
  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const tmdbTitle = (n) =>
    n === 1
      ? "Ryomen Sukuna"
      : n === 25
        ? "Hidden Inventory"
        : n === 48
          ? "Execution"
          : `Episode ${n} Title`;
  const rows59 = [
    ...Array.from({ length: 24 }, (_, i) => ({ s: 1, e: i + 1, n: i + 1 })),
    ...Array.from({ length: 23 }, (_, i) => ({ s: 2, e: i + 1, n: 25 + i })),
    ...Array.from({ length: 12 }, (_, i) => ({ s: 3, e: i + 1, n: 48 + i })),
  ].map(({ s, e, n }) => ({
    original: `S0${s}E${String(e).padStart(2, "0")} - ${tmdbTitle(n)}.mkv`,
    fullPath: `/shows/JJK/Season ${s}/S0${s}E${String(e).padStart(2, "0")} - ${tmdbTitle(n)}.mkv`,
    detectedSeason: s,
    detectedFolderSeason: s,
    episode: e,
    detectedEpisode: e,
    included: true,
    episodeTitle: tmdbTitle(n),
  }));
  const base59 = new Map(
    rows59.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );

  // 1. Original Seasons (single Season 1 = 59): hides phantom S02/S03 and labels Season 1 "59 files mapped (S01–S03)".
  const origDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "original",
    name: "Original Seasons",
    type: 1,
    typeLabel: "Original air date",
    seasons: [
      {
        summary: { season: 1, name: "Season 1", episodeCount: 59 },
        episodes: Array.from({ length: 59 }, (_, i) =>
          mkEp(i + 1, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
    ],
  };
  const origSum = buildSeasonPartMappingSummary({
    rows: rows59,
    selectedGroup: {
      id: "original",
      name: "Original Seasons",
      type: 1,
      typeLabel: "Original air date",
      groupCount: 1,
      episodeCount: 59,
    },
    groupDetails: origDetails,
    groupSeasons: jjkOrig,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.equal(origSum.verified, true);
  assert.equal(origSum.hidePhantomSeasons, true);
  assert.deepEqual(origSum.labels, { 1: "59 files mapped (S01–S03)" });
  assert.deepEqual(origSum.hasFiles, { 1: true });

  // 2. Story Arcs (7 parts: 8, 5, 8, 3, 5, 18, 12): exact per-arc mapped counts & source season tags!
  const arcSizes = [
    [1, "Fearsome Womb", 8],
    [2, "Vs. Mahito", 5],
    [3, "Kyoto Goodwill Event", 8],
    [4, "Death Painting", 3],
    [5, "Hidden Inventory / Premature Death", 5],
    [6, "Shibuya Incident", 18],
    [7, "Culling Game", 12],
  ];
  let cur = 1;
  const arcDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    seasons: arcSizes.map(([s, name, count]) => {
      const eps = [];
      for (let i = 1; i <= count; i += 1) {
        eps.push(mkEp(1000 + cur, s, i, 1, cur, tmdbTitle(cur)));
        cur += 1;
      }
      return {
        summary: { season: s, name, episodeCount: count },
        episodes: eps,
      };
    }),
  };
  const arcSum = buildSeasonPartMappingSummary({
    rows: rows59,
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    groupDetails: arcDetails,
    groupSeasons: arcSizes.map(([season, name, episodes]) => ({
      season,
      name,
      episodes,
    })),
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.equal(arcSum.verified, true);
  assert.deepEqual(arcSum.labels, {
    1: "8 files mapped (S01)",
    2: "5 files mapped (S01)",
    3: "8 files mapped (S01)",
    4: "3 files mapped (S01)",
    5: "5 files mapped (S02)",
    6: "18 files mapped (S02)",
    7: "12 files mapped (S03)",
  });

  // 3. Deselecting 1 file in S01E01 reflects "58 of 59" (Original) and "7 of 8" (Fearsome Womb) accurately!
  const withUnchecked = rows59.map((r, idx) =>
    idx === 0 ? { ...r, included: false } : r,
  );
  const origUnchecked = buildSeasonPartMappingSummary({
    rows: withUnchecked,
    selectedGroup: {
      id: "original",
      name: "Original Seasons",
      type: 1,
      typeLabel: "Original air date",
      groupCount: 1,
      episodeCount: 59,
    },
    groupDetails: origDetails,
    groupSeasons: jjkOrig,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.equal(origUnchecked.labels[1], "58 of 59 files mapped (S01–S03)");
  const arcUnchecked = buildSeasonPartMappingSummary({
    rows: withUnchecked,
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    groupDetails: arcDetails,
    groupSeasons: arcSizes.map(([season, name, episodes]) => ({
      season,
      name,
      episodes,
    })),
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.equal(arcUnchecked.labels[1], "7 of 8 files mapped (S01)");
  assert.equal(arcUnchecked.labels[7], "12 files mapped (S03)");

  // 4. Production / Digital / Saga Española (1-to-1 24/23/12) preserve exact "X files selected" wording!
  const sagaDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "saga",
    name: "Saga Española",
    type: 5,
    typeLabel: "Story arc",
    seasons: [
      {
        summary: { season: 1, name: "Temporada 1", episodeCount: 24 },
        episodes: Array.from({ length: 24 }, (_, i) =>
          mkEp(200 + i, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
      {
        summary: { season: 2, name: "Temporada 2", episodeCount: 23 },
        episodes: Array.from({ length: 23 }, (_, i) =>
          mkEp(300 + i, 2, i + 1, 1, 25 + i, tmdbTitle(25 + i)),
        ),
      },
      {
        summary: { season: 3, name: "Temporada 3", episodeCount: 12 },
        episodes: Array.from({ length: 12 }, (_, i) =>
          mkEp(400 + i, 3, i + 1, 1, 48 + i, tmdbTitle(48 + i)),
        ),
      },
    ],
  };
  const sagaSum = buildSeasonPartMappingSummary({
    rows: rows59,
    selectedGroup: {
      id: "saga",
      name: "Saga Española",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 3,
      episodeCount: 59,
    },
    groupDetails: sagaDetails,
    groupSeasons: [
      { season: 1, name: "Temporada 1", episodes: 24 },
      { season: 2, name: "Temporada 2", episodes: 23 },
      { season: 3, name: "Temporada 3", episodes: 12 },
    ],
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.deepEqual(sagaSum.labels, {
    1: "24 files selected",
    2: "23 files selected",
    3: "12 files selected",
  });

  // 5. Ambiguous/unverified subset returns verified: false, hidePhantomSeasons: false (never hides imported evidence).
  const ambRows = [1, 2, 5, 6, 7].map((e) => ({
    original: `S03E0${e}.mkv`,
    fullPath: `/shows/JJK/Season 3/S03E0${e}.mkv`,
    detectedSeason: 3,
    detectedFolderSeason: 3,
    episode: e,
    detectedEpisode: e,
    included: true,
    episodeTitle: `Episode ${e}`,
  }));
  const ambSum = buildSeasonPartMappingSummary({
    rows: ambRows,
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    groupDetails: arcDetails,
    groupSeasons: arcSizes.map(([season, name, episodes]) => ({
      season,
      name,
      episodes,
    })),
    originalSeasons: jjkOrig,
  });
  assert.equal(ambSum.verified, false);
  assert.equal(ambSum.hidePhantomSeasons, false);
  assert.equal(ambSum.partLabelMode, "part");
  assert.ok(Object.values(ambSum.hasFiles).every((v) => v === false));
  assert.ok(
    Object.values(ambSum.labels).every((v) => v === "Unverified mapping"),
  );

  // 6. Accessibility & separate imported-badge contracts in SeasonSelect + SidebarEpisodeControls.
  const ssSrc = readFileSync(
    new URL("../components/SeasonSelect.tsx", import.meta.url),
    "utf8",
  );
  assert.match(ssSrc, /mappedSeasonLabels\?: Record<number, string>/);
  assert.match(ssSrc, /mappedSeasonHasFiles\?: Record<number, boolean>/);
  assert.match(ssSrc, /aria-label=\{unitLabel\}/);
  assert.match(ssSrc, /data-imported=\{imported \? "true" : "false"\}/);
  const scSrc = readFileSync(
    new URL("../components/SidebarEpisodeControls.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    scSrc,
    /\{Object\.keys\(importedSeasonTotals\)\.length\} seasons imported/,
  );
  assert.match(scSrc, /mappedSeasonLabels=\{mappedSeasonLabels\}/);
});

test("Season dropdown label polish removes duplicated Season 1 prefix, displays Part 1..7 for narrative arcs without relying on type alone, preserves season labels for aligned orders, and adds bottom spacing", () => {
  // 1. Secondary line deduplication & formatting.
  assert.equal(
    formatSeasonSecondaryLine({
      displayName: "Season 1",
      unitLabel: "Season",
      number: 1,
      year: "2020",
      episodesText: "59 episodes",
    }),
    "2020 · 59 episodes",
  );
  assert.equal(
    formatSeasonSecondaryLine({
      displayName: "Season 1",
      unitLabel: "Season",
      number: 1,
      year: "2020",
      episodesText: "59 eps",
    }),
    "2020 · 59 eps",
  );
  assert.equal(
    formatSeasonSecondaryLine({
      displayName: "Fearsome Womb",
      unitLabel: "Part",
      number: 1,
      year: "2020",
      episodesText: "8 episodes",
    }),
    "Part 1 · 2020 · 8 episodes",
  );
  assert.equal(
    formatSeasonSecondaryLine({
      displayName: "Temporada 1",
      unitLabel: "Season",
      number: 1,
      year: "2020",
      episodesText: "24 episodes",
    }),
    "Season 1 · 2020 · 24 episodes",
  );
  assert.equal(
    formatSeasonSecondaryLine({
      displayName: "Part 1",
      unitLabel: "Part",
      number: 1,
      year: "2020",
      episodesText: "8 episodes",
    }),
    "2020 · 8 episodes",
  );
  assert.equal(
    formatSeasonSecondaryLine({
      displayName: "Season 1",
      unitLabel: "Season",
      number: 1,
      year: "",
      episodesText: "59 episodes",
    }),
    "59 episodes",
  );

  // 2. Real mapping summaries across Original Seasons, Story Arcs, Saga Española, Production, Digital, and mis-typed groups.
  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const tmdbTitle = (n) =>
    n === 1
      ? "Ryomen Sukuna"
      : n === 25
        ? "Hidden Inventory"
        : n === 48
          ? "Execution"
          : `Episode ${n} Title`;
  const rows59 = [
    ...Array.from({ length: 24 }, (_, i) => ({ s: 1, e: i + 1, n: i + 1 })),
    ...Array.from({ length: 23 }, (_, i) => ({ s: 2, e: i + 1, n: 25 + i })),
    ...Array.from({ length: 12 }, (_, i) => ({ s: 3, e: i + 1, n: 48 + i })),
  ].map(({ s, e, n }) => ({
    original: `S0${s}E${String(e).padStart(2, "0")} - ${tmdbTitle(n)}.mkv`,
    fullPath: `/shows/JJK/Season ${s}/S0${s}E${String(e).padStart(2, "0")} - ${tmdbTitle(n)}.mkv`,
    detectedSeason: s,
    detectedFolderSeason: s,
    episode: e,
    detectedEpisode: e,
    included: true,
    episodeTitle: tmdbTitle(n),
  }));
  const base59 = new Map(
    rows59.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );

  // Original Seasons -> "season", keeps "59 files mapped (S01–S03)".
  const origDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "original",
    name: "Original Seasons",
    type: 1,
    typeLabel: "Original air date",
    seasons: [
      {
        summary: { season: 1, name: "Season 1", episodeCount: 59 },
        episodes: Array.from({ length: 59 }, (_, i) =>
          mkEp(i + 1, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
    ],
  };
  const origSum = buildSeasonPartMappingSummary({
    rows: rows59,
    selectedGroup: {
      id: "original",
      name: "Original Seasons",
      type: 1,
      typeLabel: "Original air date",
      groupCount: 1,
      episodeCount: 59,
    },
    groupDetails: origDetails,
    groupSeasons: jjkOrig,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.equal(origSum.partLabelMode, "season");
  assert.deepEqual(origSum.labels, { 1: "59 files mapped (S01–S03)" });

  // Story Arcs (7 arcs) -> "part", even if mislabeled as type=6 (Production)!
  const arcSizes = [
    [1, "Fearsome Womb", 8],
    [2, "Vs. Mahito", 5],
    [3, "Kyoto Goodwill Event", 8],
    [4, "Death Painting", 3],
    [5, "Hidden Inventory / Premature Death", 5],
    [6, "Shibuya Incident", 18],
    [7, "Culling Game", 12],
  ];
  let cur = 1;
  const arcDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    seasons: arcSizes.map(([s, name, count]) => {
      const eps = [];
      for (let i = 1; i <= count; i += 1) {
        eps.push(mkEp(1000 + cur, s, i, 1, cur, tmdbTitle(cur)));
        cur += 1;
      }
      return {
        summary: { season: s, name, episodeCount: count },
        episodes: eps,
      };
    }),
  };
  const arcSum = buildSeasonPartMappingSummary({
    rows: rows59,
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    groupDetails: arcDetails,
    groupSeasons: arcSizes.map(([season, name, episodes]) => ({
      season,
      name,
      episodes,
    })),
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.equal(arcSum.partLabelMode, "part");
  assert.equal(arcSum.labels[1], "8 files mapped (S01)");
  assert.equal(arcSum.labels[4], "3 files mapped (S01)");
  assert.equal(arcSum.labels[5], "5 files mapped (S02)");
  assert.equal(arcSum.labels[6], "18 files mapped (S02)");
  assert.equal(arcSum.labels[7], "12 files mapped (S03)");

  // Same 7 descriptive arcs labeled type=6 (Production) MUST still return "part" (never type alone!).
  const mistypedArcSum = buildSeasonPartMappingSummary({
    rows: rows59,
    selectedGroup: {
      id: "arc7-prod",
      name: "Story Arcs",
      type: 6,
      typeLabel: "Production",
      groupCount: 7,
      episodeCount: 59,
    },
    groupDetails: { ...arcDetails, groupId: "arc7-prod", type: 6 },
    groupSeasons: arcSizes.map(([season, name, episodes]) => ({
      season,
      name,
      episodes,
    })),
    originalSeasons: jjkOrig,
    baselineTitlesByPath: base59,
  });
  assert.equal(mistypedArcSum.partLabelMode, "part");

  // Small canonical subsets on Story Arcs (S01E01..08 & S01E14..21) -> "part".
  const subFirst8 = rows59.slice(0, 8);
  assert.equal(
    buildSeasonPartMappingSummary({
      rows: subFirst8,
      selectedGroup: {
        id: "arc7",
        name: "Story Arcs",
        type: 5,
        typeLabel: "Story arc",
        groupCount: 7,
        episodeCount: 59,
      },
      groupDetails: arcDetails,
      groupSeasons: arcSizes.map(([season, name, episodes]) => ({
        season,
        name,
        episodes,
      })),
      originalSeasons: jjkOrig,
      baselineTitlesByPath: base59,
    }).partLabelMode,
    "part",
  );

  // Explicit 7-arc folder import -> "part".
  assert.equal(
    classifyEpisodeGroupPartLabelMode({
      selectedGroup: { id: "arc7", name: "Story Arcs", type: 5 },
      groupDetails: arcDetails,
      originalSeasons: jjkOrig,
      mappingStrategy: "group-relative",
      buckets: new Map(
        [1, 2, 3, 4, 5, 6, 7].map((n) => [
          n,
          { total: 1, selected: 1, sources: new Set([n]) },
        ]),
      ),
      explicitArcScheme: true,
    }),
    "part",
  );

  // Saga Española (type=5, Temporada 1..3), Production, Digital, renamed 3-part 1-to-1, and mixed AOT MUST stay "season".
  const threePartGroup = (groupId, name, type, typeLabel, partNames) => ({
    provider: "TheMovieDB",
    id: "95479",
    groupId,
    name,
    type,
    typeLabel,
    seasons: [
      {
        summary: { season: 1, name: partNames[0], episodeCount: 24 },
        episodes: Array.from({ length: 24 }, (_, i) =>
          mkEp(200 + i, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
      {
        summary: { season: 2, name: partNames[1], episodeCount: 23 },
        episodes: Array.from({ length: 23 }, (_, i) =>
          mkEp(300 + i, 2, i + 1, 1, 25 + i, tmdbTitle(25 + i)),
        ),
      },
      {
        summary: { season: 3, name: partNames[2], episodeCount: 12 },
        episodes: Array.from({ length: 12 }, (_, i) =>
          mkEp(400 + i, 3, i + 1, 1, 48 + i, tmdbTitle(48 + i)),
        ),
      },
    ],
  });
  for (const [gid, gname, gtype, gtypeLabel, pnames] of [
    [
      "saga",
      "Saga Española",
      5,
      "Story arc",
      ["Temporada 1", "Temporada 2", "Temporada 3"],
    ],
    ["prod", "Seasons", 6, "Production", ["Season 1", "Season 2", "Season 3"]],
    ["dig", "Italian Parts", 4, "Digital", ["Parte 1", "Parte 2", "Parte 3"]],
    [
      "aligned-custom",
      "Sagas",
      5,
      "Story arc",
      ["Primera Saga", "Segunda Saga", "Tercera Saga"],
    ],
  ]) {
    const det = threePartGroup(gid, gname, gtype, gtypeLabel, pnames);
    const sum = buildSeasonPartMappingSummary({
      rows: rows59,
      selectedGroup: {
        id: gid,
        name: gname,
        type: gtype,
        typeLabel: gtypeLabel,
        groupCount: 3,
        episodeCount: 59,
      },
      groupDetails: det,
      groupSeasons: det.seasons.map((s) => ({
        season: s.summary.season,
        name: s.summary.name,
        episodes: s.episodes.length,
      })),
      originalSeasons: jjkOrig,
      baselineTitlesByPath: base59,
    });
    assert.equal(sum.partLabelMode, "season", `${gname} should stay season`);
    assert.deepEqual(sum.labels, {
      1: "24 files selected",
      2: "23 files selected",
      3: "12 files selected",
    });
  }

  // Attack on Titan mixed Season + Final Season stays "season".
  assert.equal(
    classifyEpisodeGroupPartLabelMode({
      selectedGroup: { id: "aot", name: "Original Production", type: 6 },
      groupDetails: {
        seasons: [
          { summary: { season: 1, name: "Season 1" } },
          { summary: { season: 2, name: "Season 2" } },
          { summary: { season: 3, name: "Season 3" } },
          {
            summary: {
              season: 4,
              name: "Final Season THE FINAL CHAPTERS",
            },
          },
        ],
      },
      originalSeasons: [
        { season: 1, episodes: 25 },
        { season: 2, episodes: 12 },
        { season: 3, episodes: 22 },
        { season: 4, episodes: 30 },
      ],
      mappingStrategy: "direct-canonical",
      buckets: new Map([[4, { total: 2, selected: 2, sources: new Set([0]) }]]),
    }),
    "season",
  );

  // Ambiguous/unverified 7-part Story Arcs retains structural "part" labels with NO fabricated mapped counts.
  const ambArcStruct = buildSeasonPartMappingSummary({
    rows: [1, 2, 5, 6, 7].map((e) => ({
      original: `S03E0${e}.mkv`,
      fullPath: `/shows/JJK/Season 3/S03E0${e}.mkv`,
      detectedSeason: 3,
      detectedFolderSeason: 3,
      episode: e,
      detectedEpisode: e,
      included: true,
      episodeTitle: `Episode ${e}`,
    })),
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    groupDetails: arcDetails,
    groupSeasons: arcSizes.map(([season, name, episodes]) => ({
      season,
      name,
      episodes,
    })),
    originalSeasons: jjkOrig,
  });
  assert.equal(ambArcStruct.verified, false);
  assert.equal(ambArcStruct.partLabelMode, "part");
  assert.ok(Object.values(ambArcStruct.hasFiles).every((v) => v === false));

  // Rendered dropdown spacing & forwarding contracts.
  const ssSrc = readFileSync(
    new URL("../components/SeasonSelect.tsx", import.meta.url),
    "utf8",
  );
  assert.match(ssSrc, /formatSeasonSecondaryLine/);
  assert.match(ssSrc, /partLabelMode\?: SeasonPartLabelMode/);
  assert.match(ssSrc, /max-h-\[min\(272px,calc\(100vh-36px\)\)\]!/);
  assert.match(
    ssSrc,
    /polished-select-viewport max-h-\[min\(272px,calc\(100vh-36px\)\)\]! overflow-x-hidden! overflow-y-auto!/,
  );
  assert.doesNotMatch(ssSrc, /\b(?:scroll-pb-2!|pb-(?:0|2)!)/);
  const scSrc = readFileSync(
    new URL("../components/SidebarEpisodeControls.tsx", import.meta.url),
    "utf8",
  );
  assert.match(scSrc, /seasonPartLabelMode\?: SeasonPartLabelMode/);
  assert.match(scSrc, /partLabelMode=\{seasonPartLabelMode\}/);
});

test("Priority 1: unchecked files calculate canonical identity across complete inventory while updating only included rows across Original Seasons, Story Arcs, Production, Digital, Saga Española, and AOT", async () => {
  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const tmdbTitle = (n) =>
    ({
      1: "Ryomen Sukuna",
      2: "For Myself",
      15: "Kyoto Sister School Exchange Event",
      25: "Hidden Inventory",
      48: "Execution",
      52: "Passion",
      59: "Sendai Colony",
    })[n] || `Canon Title ${n}`;

  const makeRows59 = (uncheckedIndices = []) => {
    const unch = new Set(uncheckedIndices);
    return [
      ...Array.from({ length: 24 }, (_, i) => ({ s: 1, e: i + 1, n: i + 1 })),
      ...Array.from({ length: 23 }, (_, i) => ({ s: 2, e: i + 1, n: 25 + i })),
      ...Array.from({ length: 12 }, (_, i) => ({ s: 3, e: i + 1, n: 48 + i })),
    ].map(({ s, e, n }, idx) => ({
      original: `S0${s}E${String(e).padStart(2, "0")}.mkv`,
      fullPath: `/shows/JJK/Season ${s}/S0${s}E${String(e).padStart(2, "0")}.mkv`,
      detectedSeason: s,
      detectedFolderSeason: s,
      episode: e,
      detectedEpisode: e,
      included: !unch.has(idx),
      episodeTitle: `Orig ${n}`,
      newName: `S0${s}E${String(e).padStart(2, "0")}.mkv`,
    }));
  };
  const arcSizes = [
    [1, "Fearsome Womb", 8],
    [2, "Vs. Mahito", 5],
    [3, "Kyoto Goodwill Event", 8],
    [4, "Death Painting", 3],
    [5, "Hidden Inventory / Premature Death", 5],
    [6, "Shibuya Incident", 18],
    [7, "Culling Game", 12],
  ];
  let cur = 1;
  const arcGroup = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    seasons: arcSizes.map(([s, name, count]) => {
      const eps = [];
      for (let i = 1; i <= count; i += 1) {
        eps.push(mkEp(1000 + cur, s, i, 1, cur, tmdbTitle(cur)));
        cur += 1;
      }
      return {
        summary: { season: s, name, episodeCount: count },
        episodes: eps,
      };
    }),
  };
  const origGroup = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "original",
    name: "Original Seasons",
    type: 1,
    typeLabel: "Original air date",
    seasons: [
      {
        summary: { season: 1, name: "Season 1", episodeCount: 59 },
        episodes: Array.from({ length: 59 }, (_, i) =>
          mkEp(i + 1, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
    ],
  };
  const sagaGroup = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "saga",
    name: "Saga Española",
    type: 5,
    typeLabel: "Story arc",
    seasons: [
      {
        summary: { season: 1, name: "Temporada 1", episodeCount: 24 },
        episodes: Array.from({ length: 24 }, (_, i) =>
          mkEp(200 + i, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
      {
        summary: { season: 2, name: "Temporada 2", episodeCount: 23 },
        episodes: Array.from({ length: 23 }, (_, i) =>
          mkEp(300 + i, 2, i + 1, 1, 25 + i, tmdbTitle(25 + i)),
        ),
      },
      {
        summary: { season: 3, name: "Temporada 3", episodeCount: 12 },
        episodes: Array.from({ length: 12 }, (_, i) =>
          mkEp(400 + i, 3, i + 1, 1, 48 + i, tmdbTitle(48 + i)),
        ),
      },
    ],
  };
  const groupsUnderTest = [
    [
      {
        id: "original",
        name: "Original Seasons",
        type: 1,
        typeLabel: "Original air date",
        groupCount: 1,
        episodeCount: 59,
      },
      origGroup,
    ],
    [
      {
        id: "arc7",
        name: "Story Arcs",
        type: 5,
        typeLabel: "Story arc",
        groupCount: 7,
        episodeCount: 59,
      },
      arcGroup,
    ],
    [
      {
        id: "saga",
        name: "Saga Española",
        type: 5,
        typeLabel: "Story arc",
        groupCount: 3,
        episodeCount: 59,
      },
      sagaGroup,
    ],
    [
      {
        id: "prod",
        name: "Seasons",
        type: 6,
        typeLabel: "Production",
        groupCount: 3,
        episodeCount: 59,
      },
      { ...sagaGroup, groupId: "prod", name: "Seasons", type: 6 },
    ],
    [
      {
        id: "dig",
        name: "Italian Parts",
        type: 4,
        typeLabel: "Digital",
        groupCount: 3,
        episodeCount: 59,
      },
      { ...sagaGroup, groupId: "dig", name: "Italian Parts", type: 4 },
    ],
  ];
  const previewFn = async (nr) =>
    nr.map((r) => ({
      ...r,
      newName: `JJK S0${r.detectedSeason}E${String(r.episode).padStart(2, "0")} - ${r.episodeTitle}.mkv`,
    }));

  for (const [sum, det] of groupsUnderTest) {
    // (1) All 59 selected
    const allSel = makeRows59([]);
    const rAll = await executeTMDBEpisodeGroupTitleLoad({
      rows: allSel,
      providerName: "TheMovieDB",
      selectedGroup: sum,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: new Map(
        allSel.map((r) => [r.fullPath.toLowerCase(), ""]),
      ),
      fetchGroup: async () => det,
      buildPreview: previewFn,
    });
    assert.equal(rAll.safe, true, `${sum.name} all selected`);
    assert.equal(rAll.matched, 59);
    assert.equal(
      rAll.previewByPath.get(allSel[0].fullPath).episodeTitle,
      "Ryomen Sukuna",
    );
    assert.equal(
      rAll.previewByPath.get(allSel[58].fullPath).episodeTitle,
      "Sendai Colony",
    );

    // (2) S01E01 unchecked -> remaining 58 receive TMDB titles, S01E01 stays untouched!
    const unchFirst = makeRows59([0]);
    const rFirst = await executeTMDBEpisodeGroupTitleLoad({
      rows: unchFirst,
      providerName: "TheMovieDB",
      selectedGroup: sum,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: new Map(
        unchFirst.map((r) => [r.fullPath.toLowerCase(), ""]),
      ),
      fetchGroup: async () => det,
      buildPreview: previewFn,
    });
    assert.equal(rFirst.safe, true, `${sum.name} S01E01 unchecked`);
    assert.equal(rFirst.matched, 58);
    assert.equal(
      rFirst.previewByPath.get(unchFirst[0].fullPath).episodeTitle,
      "Orig 1",
    );
    assert.equal(
      rFirst.previewByPath.get(unchFirst[0].fullPath).newName,
      unchFirst[0].original,
    );
    assert.equal(
      rFirst.previewByPath.get(unchFirst[0].fullPath).absoluteEpisode,
      undefined,
    );
    assert.equal(
      rFirst.previewByPath.get(unchFirst[1].fullPath).episodeTitle,
      "For Myself",
    );
    assert.equal(
      rFirst.previewByPath.get(unchFirst[24].fullPath).episodeTitle,
      "Hidden Inventory",
    );
    assert.equal(
      rFirst.previewByPath.get(unchFirst[47].fullPath).episodeTitle,
      "Execution",
    );
    assert.equal(
      rFirst.previewByPath.get(unchFirst[47].fullPath).detectedSeason,
      3,
    );
    assert.equal(
      rFirst.previewByPath.get(unchFirst[47].fullPath).absoluteEpisode,
      undefined,
    );

    // (3) S03E12 unchecked -> remaining 58 update, S03E12 stays untouched!
    const unchLast = makeRows59([58]);
    const rLast = await executeTMDBEpisodeGroupTitleLoad({
      rows: unchLast,
      providerName: "TheMovieDB",
      selectedGroup: sum,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: new Map(
        unchLast.map((r) => [r.fullPath.toLowerCase(), ""]),
      ),
      fetchGroup: async () => det,
      buildPreview: previewFn,
    });
    assert.equal(rLast.safe, true, `${sum.name} S03E12 unchecked`);
    assert.equal(rLast.matched, 58);
    assert.equal(
      rLast.previewByPath.get(unchLast[58].fullPath).episodeTitle,
      "Orig 59",
    );
    assert.equal(
      rLast.previewByPath.get(unchLast[58].fullPath).newName,
      unchLast[58].original,
    );
    assert.equal(
      rLast.previewByPath.get(unchLast[0].fullPath).episodeTitle,
      "Ryomen Sukuna",
    );

    // (4) Multiple unchecked files across S01, S02, S03
    const unchMulti = makeRows59([0, 14, 30, 47, 58]);
    const rMulti = await executeTMDBEpisodeGroupTitleLoad({
      rows: unchMulti,
      providerName: "TheMovieDB",
      selectedGroup: sum,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: new Map(
        unchMulti.map((r) => [r.fullPath.toLowerCase(), ""]),
      ),
      fetchGroup: async () => det,
      buildPreview: previewFn,
    });
    assert.equal(rMulti.safe, true, `${sum.name} multiple unchecked`);
    assert.equal(rMulti.matched, 54);
    for (const idx of [0, 14, 30, 47, 58]) {
      assert.equal(
        rMulti.previewByPath.get(unchMulti[idx].fullPath).episodeTitle,
        `Orig ${idx + 1}`,
      );
      assert.equal(
        rMulti.previewByPath.get(unchMulti[idx].fullPath).newName,
        unchMulti[idx].original,
      );
    }
    assert.equal(
      rMulti.previewByPath.get(unchMulti[51].fullPath).episodeTitle,
      "Passion",
    );

    // (5) All 59 files unchecked -> verified safe, 0 updated, all 59 preserve original title & filename!
    const allUnchecked = makeRows59(Array.from({ length: 59 }, (_, i) => i));
    const rNone = await executeTMDBEpisodeGroupTitleLoad({
      rows: allUnchecked,
      providerName: "TheMovieDB",
      selectedGroup: sum,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: new Map(
        allUnchecked.map((r) => [r.fullPath.toLowerCase(), ""]),
      ),
      fetchGroup: async () => det,
      buildPreview: previewFn,
    });
    assert.equal(rNone.safe, true, `${sum.name} all unchecked`);
    assert.equal(rNone.matched, 0);
    for (let i = 0; i < 59; i += 1) {
      assert.equal(
        rNone.previewByPath.get(allUnchecked[i].fullPath).episodeTitle,
        `Orig ${i + 1}`,
      );
      assert.equal(
        rNone.previewByPath.get(allUnchecked[i].fullPath).newName,
        allUnchecked[i].original,
      );
    }
  }

  // (6) Genuine incomplete untitled import (e.g., S01E01 missing on disk -> 58 files, not unchecked) MUST still block!
  const genuineMissing = makeRows59([]).slice(1);
  const rGenuineMissing = await executeTMDBEpisodeGroupTitleLoad({
    rows: genuineMissing,
    providerName: "TheMovieDB",
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    originalSeasons: jjkOrig,
    baselineTitlesByPath: new Map(
      genuineMissing.map((r) => [r.fullPath.toLowerCase(), ""]),
    ),
    fetchGroup: async () => arcGroup,
    buildPreview: previewFn,
  });
  assert.equal(rGenuineMissing.safe, false);
  assert.ok(rGenuineMissing.warningDetails);

  // (7) Ambiguous untitled subset (even if unchecked!) MUST still block!
  const ambSub = makeRows59([0]).slice(47, 52);
  const rAmb = evaluateEpisodeGroupTitleLoadSafety({
    rows: ambSub,
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    groupDetails: arcGroup,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: new Map(
      ambSub.map((r) => [r.fullPath.toLowerCase(), ""]),
    ),
  });
  assert.equal(rAmb.safe, false);

  // (8) Missing / duplicate canonical identities still block, and AOT promoted Specials respect unchecked rows!
  const dupSaga = structuredClone(sagaGroup);
  dupSaga.seasons[1].episodes[0].originalSeason = 1;
  dupSaga.seasons[1].episodes[0].originalEpisode = 1;
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: makeRows59([0]),
      selectedGroup: groupsUnderTest[2][0],
      groupDetails: dupSaga,
      originalSeasons: jjkOrig,
    }).safe,
    false,
  );
  const aotDetails = {
    provider: "TheMovieDB",
    id: "1429",
    groupId: "aot",
    name: "Production",
    type: 6,
    typeLabel: "Production",
    seasons: [
      {
        summary: { season: 7, name: "Final Chapters", episodeCount: 2 },
        episodes: [
          mkEp(4271770, 7, 1, 0, 36, "The Final Chapters Special (1)"),
          mkEp(4271771, 7, 2, 0, 37, "The Final Chapters Special (2)"),
        ],
      },
    ],
  };
  const aotRows = [
    {
      original: "AOT - S00E36.mkv",
      fullPath: "/shows/AOT/Specials/AOT - S00E36.mkv",
      detectedSeason: 0,
      detectedFolderSeason: 0,
      episode: 36,
      detectedEpisode: 36,
      included: false,
      episodeTitle: "Orig 36",
      newName: "AOT - S00E36.mkv",
    },
    {
      original: "AOT - S00E37.mkv",
      fullPath: "/shows/AOT/Specials/AOT - S00E37.mkv",
      detectedSeason: 0,
      detectedFolderSeason: 0,
      episode: 37,
      detectedEpisode: 37,
      included: true,
      episodeTitle: "Orig 37",
      newName: "AOT - S00E37.mkv",
    },
  ];
  const aotRes = await executeTMDBEpisodeGroupTitleLoad({
    rows: aotRows,
    providerName: "TheMovieDB",
    selectedGroup: {
      id: "aot",
      name: "Production",
      type: 6,
      typeLabel: "Production",
      groupCount: 1,
      episodeCount: 2,
    },
    groupDetails: aotDetails,
    originalSeasons: [{ season: 1, episodes: 25 }],
    fetchGroup: async () => aotDetails,
    buildPreview: async (nr) => nr,
  });
  assert.equal(aotRes.safe, true);
  assert.equal(aotRes.matched, 1);
  assert.equal(
    aotRes.previewByPath.get(aotRows[0].fullPath).episodeTitle,
    "Orig 36",
  );
  assert.equal(
    aotRes.previewByPath.get(aotRows[1].fullPath).episodeTitle,
    "The Final Chapters Special (2)",
  );
});

test("Priority 2 & Priority 3: activeGroupDetails coordinator deduplicates in-flight fetches, prevents retries on empty/401/429/network failures across edits, handles rapid group switches, supports credential recovery & explicit refresh, and resolves focusedHasImportedFiles", async () => {
  const states = [];
  const coord = createActiveGroupDetailsCoordinator((s) => states.push(s));

  // 1. Successful fetch + duplicate in-flight deduplication
  let resolveSlow;
  let calls = 0;
  const slowFetch = () => {
    calls += 1;
    return new Promise((resolve) => {
      resolveSlow = resolve;
    });
  };
  const baseTarget = {
    provider: "TheMovieDB",
    showId: "95479",
    showKey: "TheMovieDB:95479",
    groupId: "arc7",
    credentialEpoch: 1,
    refreshNonce: 0,
  };
  const p1 = coord.ensure({ ...baseTarget, fetcher: slowFetch });
  assert.equal(coord.getState().status, "loading");
  const p2 = coord.ensure({ ...baseTarget, fetcher: slowFetch });
  assert.equal(calls, 1, "in-flight request MUST deduplicate");
  resolveSlow({ groupId: "arc7", seasons: [{ summary: { season: 1 } }] });
  const [s1, s2] = await Promise.all([p1, p2]);
  assert.equal(s1.status, "ready");
  assert.equal(s2.status, "ready");
  // Re-running after ready (checkbox toggle/render) does 0 fetches
  await coord.ensure({ ...baseTarget, fetcher: slowFetch });
  assert.equal(calls, 1);

  // 2. Empty successful response -> ready with details: null, NO retries on subsequent calls!
  let emptyCalls = 0;
  await coord.ensure({
    ...baseTarget,
    groupId: "emptyGrp",
    fetcher: async () => {
      emptyCalls += 1;
      return null;
    },
  });
  assert.equal(coord.getState().status, "ready");
  assert.equal(coord.getState().details, null);
  await coord.ensure({
    ...baseTarget,
    groupId: "emptyGrp",
    fetcher: async () => {
      emptyCalls += 1;
      return null;
    },
  });
  assert.equal(emptyCalls, 1, "empty ready result MUST NOT refetch");

  // 3. 401 credential failure, 429 rate-limit, and network failure -> error, NO retries on checkbox edits!
  for (const [gid, errMsg] of [
    ["err401", "HTTP 401 Unauthorized"],
    ["err429", "HTTP 429 Too Many Requests"],
    ["errNet", "Network timeout"],
  ]) {
    let failCalls = 0;
    const run = () =>
      coord.ensure({
        ...baseTarget,
        groupId: gid,
        fetcher: async () => {
          failCalls += 1;
          throw new Error(errMsg);
        },
      });
    await run();
    assert.equal(coord.getState().status, "error");
    assert.match(coord.getState().error, new RegExp(errMsg));
    // Simulate repeated checkbox edits / row updates triggering ensure with same identity
    await run();
    await run();
    assert.equal(failCalls, 1, `${gid} MUST NOT auto-retry`);
  }

  // 4. Rapid group switching: slow earlier group A settles AFTER fast group B -> A MUST NOT overwrite B!
  let resolveA;
  let resolveB;
  const pA = coord.ensure({
    ...baseTarget,
    groupId: "grpA",
    fetcher: () =>
      new Promise((r) => {
        resolveA = r;
      }),
  });
  const pB = coord.ensure({
    ...baseTarget,
    groupId: "grpB",
    fetcher: () =>
      new Promise((r) => {
        resolveB = r;
      }),
  });
  resolveB({ groupId: "grpB", seasons: [] });
  await pB;
  assert.equal(coord.getState().groupId, "grpB");
  assert.equal(coord.getState().status, "ready");
  resolveA({ groupId: "grpA", seasons: [{ summary: { season: 1 } }] });
  await pA;
  assert.equal(coord.getState().groupId, "grpB");
  assert.equal(coord.getState().details.groupId, "grpB");

  // 5. Credential recovery (credentialEpoch 1 -> 2) recovers cleanly from 401!
  let credCalls = 0;
  await coord.ensure({
    ...baseTarget,
    groupId: "credTest",
    credentialEpoch: 1,
    fetcher: async () => {
      credCalls += 1;
      throw new Error("401 Unauthorized");
    },
  });
  assert.equal(coord.getState().status, "error");
  await coord.ensure({
    ...baseTarget,
    groupId: "credTest",
    credentialEpoch: 2,
    fetcher: async () => {
      credCalls += 1;
      return { groupId: "credTest", seasons: [] };
    },
  });
  assert.equal(credCalls, 2);
  assert.equal(coord.getState().status, "ready");

  // 6. Explicit refresh (refreshNonce 0 -> 1) refetches even after error!
  let refCalls = 0;
  await coord.ensure({
    ...baseTarget,
    groupId: "refTest",
    refreshNonce: 0,
    fetcher: async () => {
      refCalls += 1;
      throw new Error("429 Too Many Requests");
    },
  });
  assert.equal(coord.getState().status, "error");
  await coord.ensure({
    ...baseTarget,
    groupId: "refTest",
    refreshNonce: 1,
    fetcher: async () => {
      refCalls += 1;
      return { groupId: "refTest", seasons: [] };
    },
  });
  assert.equal(refCalls, 2);
  assert.equal(coord.getState().status, "ready");
  assert.notEqual(
    buildActiveGroupDetailsRequestKey({
      provider: "TheMovieDB",
      showId: "95479",
      groupId: "arc7",
      credentialEpoch: 1,
      refreshNonce: 0,
    }),
    buildActiveGroupDetailsRequestKey({
      provider: "TheMovieDB",
      showId: "95479",
      groupId: "arc7",
      credentialEpoch: 2,
      refreshNonce: 0,
    }),
  );

  // 7. Priority 3: focusedHasImportedFiles uses verified hasFiles[season] when available, falls back otherwise.
  const verifiedSummary = {
    verified: true,
    hidePhantomSeasons: true,
    strategy: "canonical-sequence",
    partLabelMode: "part",
    labels: { 7: "12 files mapped (S03)" },
    hasFiles: { 1: true, 4: true, 7: true, 8: false },
  };
  const detected3 = { 1: 24, 2: 23, 3: 12 };
  assert.equal(
    resolveFocusedSeasonHasFiles(7, verifiedSummary, detected3),
    true,
  );
  assert.equal(
    resolveFocusedSeasonHasFiles(8, verifiedSummary, detected3),
    false,
  );
  assert.equal(
    resolveFocusedSeasonHasFiles(
      7,
      { verified: false, hasFiles: null },
      detected3,
    ),
    false,
  );
  assert.equal(
    resolveFocusedSeasonHasFiles(
      3,
      { verified: false, hasFiles: null },
      detected3,
    ),
    true,
  );

  // 8. Verify App.tsx effect does NOT depend on raw `rows` array and preserves imported badge.
  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(appSrc, /createActiveGroupDetailsCoordinator/);
  assert.match(appSrc, /resolveFocusedSeasonHasFiles\(/);
  assert.match(appSrc, /allImportedSeasons,\s*baselineTitlesByPath/);
  assert.doesNotMatch(
    appSrc,
    /desiredGroupDetailsKey,\s*desiredGroupId,\s*selectedHitProvider,\s*selectedHitId,\s*selectedHitKey,\s*tmdbCredentialEpoch,\s*groupDetailsRefreshNonce,\s*rows\b/,
  );
});

test("loadTitles Original Seasons branch blocks genuinely incomplete 58-file JJK import without falling through to /season/2 or /season/3 and propagates canonical fetch failures to catch", async () => {
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const tmdbTitle = (n) =>
    ({
      1: "Ryomen Sukuna",
      2: "For Myself",
      25: "Hidden Inventory",
      48: "Execution",
      59: "Sendai Colony",
    })[n] || `Canon Title ${n}`;
  const canonical59Eps = Array.from({ length: 59 }, (_, i) => ({
    id: String(i + 1),
    number: i + 1,
    title: tmdbTitle(i + 1),
  }));
  const make59 = () =>
    [
      ...Array.from({ length: 24 }, (_, i) => ({ s: 1, e: i + 1, n: i + 1 })),
      ...Array.from({ length: 23 }, (_, i) => ({ s: 2, e: i + 1, n: 25 + i })),
      ...Array.from({ length: 12 }, (_, i) => ({ s: 3, e: i + 1, n: 48 + i })),
    ].map(({ s, e, n }) => ({
      original: `S0${s}E${String(e).padStart(2, "0")}.mkv`,
      fullPath: `/shows/JJK/Season ${s}/S0${s}E${String(e).padStart(2, "0")}.mkv`,
      detectedSeason: s,
      detectedFolderSeason: s,
      episode: e,
      detectedEpisode: e,
      included: true,
      episodeTitle: `Episode ${e}`,
      newName: `S0${s}E${String(e).padStart(2, "0")}.mkv`,
    }));

  // 1. Genuinely incomplete 58-file JJK import (S01E01 missing on disk!) under Original Seasons:
  // MUST block cleanly, preserve rows, record diagnostic, play error sound, and NEVER call fallback seasons 2/3!
  const incomplete58 = make59().slice(1);
  let season1Calls = 0;
  const fallbackSeasonsRequested = [];
  let appliedRowsCount = 0;
  const diagnostics = [];
  let errSounds = 0;
  let okSounds = 0;

  const blockedRes = await runTMDBTitleLoadBranch({
    rows: incomplete58,
    episodeProvider: "TheMovieDB",
    episodeShowId: "95479",
    activeGroupSummary: null,
    canonicalOriginalSeasons: jjkOrig,
    baselineTitlesByPath: new Map(
      incomplete58.map((r) => [r.fullPath.toLowerCase(), ""]),
    ),
    fallbackSeason: 1,
    loadCanonicalSeason1Episodes: async () => {
      season1Calls += 1;
      return canonical59Eps;
    },
    loadShowEpisodeGroup: async () => {
      throw new Error("should not fetch group");
    },
    buildPreview: async (nr) => nr,
    loadStandardSeasons: async () => {
      fallbackSeasonsRequested.push(1, 2, 3);
    },
    onApplyRows: () => {
      appliedRowsCount += 1;
    },
    onDiagnostic: (reason) => diagnostics.push(reason),
    onSuccessSound: () => {
      okSounds += 1;
    },
    onErrorSound: () => {
      errSounds += 1;
    },
  });

  assert.equal(blockedRes.action, "blocked");
  assert.equal(season1Calls, 1);
  assert.deepEqual(
    fallbackSeasonsRequested,
    [],
    "MUST NOT fall through to nonexistent seasons 2 and 3",
  );
  assert.equal(
    appliedRowsCount,
    0,
    "MUST preserve every existing row and filename",
  );
  assert.equal(
    blockedRes.completionStatus,
    "Episode titles not applied. Original Seasons numbering mismatch.",
  );
  assert.ok(blockedRes.completionWarningDetails);
  assert.equal(
    blockedRes.completionWarningDetails.selectedGroupName,
    "Original Seasons",
  );
  assert.equal(blockedRes.completionWarningDetails.importedSeasonCount, 3);
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0], /Original Seasons/);
  assert.equal(errSounds, 1);
  assert.equal(okSounds, 0);

  // 2. Unexpected canonical /season/1 fetch failure propagates directly to existing error handler without falling through!
  let catchReached = false;
  let caughtMsg = "";
  const fallbackOnFetchErr = [];
  let appliedOnErr = 0;
  try {
    await runTMDBTitleLoadBranch({
      rows: make59(),
      episodeProvider: "TheMovieDB",
      episodeShowId: "95479",
      activeGroupSummary: null,
      canonicalOriginalSeasons: jjkOrig,
      loadCanonicalSeason1Episodes: async () => {
        throw new Error("HTTP 401 Unauthorized");
      },
      loadShowEpisodeGroup: async () => {
        throw new Error("should not fetch group");
      },
      buildPreview: async (nr) => nr,
      loadStandardSeasons: async () => {
        fallbackOnFetchErr.push(1, 2, 3);
      },
      onApplyRows: () => {
        appliedOnErr += 1;
      },
    });
  } catch (err) {
    catchReached = true;
    caughtMsg = err.message;
  }
  assert.equal(catchReached, true);
  assert.match(caughtMsg, /401 Unauthorized/);
  assert.deepEqual(fallbackOnFetchErr, []);
  assert.equal(appliedOnErr, 0);

  // 3. Complete 59-file JJK import with S01E01 unchecked succeeds via Original Seasons without falling through!
  const rowsWithUnchecked = make59();
  rowsWithUnchecked[0] = { ...rowsWithUnchecked[0], included: false };
  let appliedMap = null;
  const fallbackOnOk = [];
  let okCount = 0;
  const okRes = await runTMDBTitleLoadBranch({
    rows: rowsWithUnchecked,
    episodeProvider: "TheMovieDB",
    episodeShowId: "95479",
    activeGroupSummary: null,
    canonicalOriginalSeasons: jjkOrig,
    baselineTitlesByPath: new Map(
      rowsWithUnchecked.map((r) => [r.fullPath.toLowerCase(), ""]),
    ),
    loadCanonicalSeason1Episodes: async () => canonical59Eps,
    loadShowEpisodeGroup: async () => {
      throw new Error("should not fetch group");
    },
    buildPreview: async (nr) =>
      nr.map((r) => ({
        ...r,
        newName: `JJK S0${r.detectedSeason}E${String(r.episode).padStart(2, "0")} - ${r.episodeTitle}.mkv`,
      })),
    loadStandardSeasons: async () => {
      fallbackOnOk.push(1, 2, 3);
    },
    onApplyRows: (map) => {
      appliedMap = map;
    },
    onSuccessSound: () => {
      okCount += 1;
    },
  });
  assert.equal(okRes.action, "applied");
  assert.deepEqual(fallbackOnOk, []);
  assert.equal(okCount, 1);
  assert.equal(appliedMap.get(rowsWithUnchecked[0].fullPath).included, false);
  assert.equal(
    appliedMap.get(rowsWithUnchecked[0].fullPath).episodeTitle,
    "Episode 1",
  );
  assert.equal(
    appliedMap.get(rowsWithUnchecked[47].fullPath).episodeTitle,
    "Execution",
  );
  assert.equal(
    appliedMap.get(rowsWithUnchecked[58].fullPath).episodeTitle,
    "Sendai Colony",
  );

  // 4. App.tsx uses runTMDBTitleLoadBranch and handles blocked/applied before standard Promise.all fallback.
  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(
    appSrc,
    /const tmdbBranchResult = await runTMDBTitleLoadBranch\(/,
  );
  assert.match(
    appSrc,
    /tmdbBranchResult\.action === "blocked" \|\|\s*tmdbBranchResult\.action === "applied"/,
  );
  assert.doesNotMatch(appSrc, /origResult\.handled && origResult\.safe/);
});

test("mismatch deferral allows exploring TMDB Episode Groups for S02-only and S02+S03 without auto-approving mapping, resolves S02-only in runTMDBTitleLoadBranch, and gives accurate wrong-show vs Original Seasons recommendations", async () => {
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const jjkGroups = [
    {
      id: "p",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 4,
      episodeCount: 69,
    },
    {
      id: "a",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
  ];

  // 1. Mismatch deferral matrix
  assert.equal(
    shouldDeferTMDBSeasonMismatchForEpisodeGroups({
      provider: "TheMovieDB",
      originalSeasons: jjkOrig,
      groups: jjkGroups,
      seasonNumbers: [2],
      hasExplicitEvidence: true,
      nextSeason: 1,
    }),
    true,
  );
  assert.equal(
    shouldDeferTMDBSeasonMismatchForEpisodeGroups({
      provider: "TheMovieDB",
      originalSeasons: jjkOrig,
      groups: jjkGroups,
      seasonNumbers: [2, 3],
      hasExplicitEvidence: true,
      nextSeason: 1,
    }),
    true,
  );
  // Multi-season canonical show (e.g., Attack on Titan S05 with 8-part OVA group) MUST still block!
  assert.equal(
    shouldDeferTMDBSeasonMismatchForEpisodeGroups({
      provider: "TheMovieDB",
      originalSeasons: [
        { season: 1, episodes: 25 },
        { season: 2, episodes: 12 },
        { season: 3, episodes: 22 },
        { season: 4, episodes: 28 },
      ],
      groups: [
        {
          id: "aot",
          name: "Original Production + OVAs",
          type: 6,
          typeLabel: "Production",
          groupCount: 8,
          episodeCount: 136,
        },
      ],
      seasonNumbers: [5],
      hasExplicitEvidence: true,
      nextSeason: 1,
    }),
    false,
  );
  // Out-of-range S99, 0 groups, empty episodeCount, non-TMDB, and S01-only MUST NOT defer!
  assert.equal(
    shouldDeferTMDBSeasonMismatchForEpisodeGroups({
      provider: "TheMovieDB",
      originalSeasons: jjkOrig,
      groups: jjkGroups,
      seasonNumbers: [99],
      hasExplicitEvidence: true,
      nextSeason: 1,
    }),
    false,
  );
  assert.equal(
    shouldDeferTMDBSeasonMismatchForEpisodeGroups({
      provider: "TheMovieDB",
      originalSeasons: jjkOrig,
      groups: [],
      seasonNumbers: [2],
      hasExplicitEvidence: true,
      nextSeason: 1,
    }),
    false,
  );
  assert.equal(
    shouldDeferTMDBSeasonMismatchForEpisodeGroups({
      provider: "TheMovieDB",
      originalSeasons: jjkOrig,
      groups: [
        {
          id: "e",
          name: "Empty",
          type: 6,
          typeLabel: "Production",
          groupCount: 4,
          episodeCount: 0,
        },
      ],
      seasonNumbers: [2],
      hasExplicitEvidence: true,
      nextSeason: 1,
    }),
    false,
  );
  assert.equal(
    shouldDeferTMDBSeasonMismatchForEpisodeGroups({
      provider: "TVmaze",
      originalSeasons: jjkOrig,
      groups: jjkGroups,
      seasonNumbers: [2],
      hasExplicitEvidence: true,
      nextSeason: 1,
    }),
    false,
  );
  assert.equal(
    shouldDeferTMDBSeasonMismatchForEpisodeGroups({
      provider: "TheMovieDB",
      originalSeasons: jjkOrig,
      groups: jjkGroups,
      seasonNumbers: [1],
      hasExplicitEvidence: true,
      nextSeason: 1,
    }),
    false,
  );

  // 2. Real JJK S02-only (23 titled files) & S02+S03 (35 titled files) resolve via runTMDBTitleLoadBranch without /season/2 or /season/3 calls!
  const tmdbTitle = (n) =>
    ({
      25: "Hidden Inventory",
      26: "Hidden Inventory 2",
      29: "Premature Death",
      30: "It's Like That",
      31: "Evening Festival",
      32: "The Shibuya Incident",
      34: "Pandemonium",
      35: "Summon",
      36: "Dull Knife",
      37: "Red Scale",
      38: "Fluctuations",
      39: "Fluctuations, Part 2",
      40: "Thunderclap",
      41: "Thunderclap, Part 2",
      42: "Right and Wrong",
      47: "The Shibuya Incident - Gate, Closed",
      48: "Execution",
      49: "One More Time",
      50: "About the Culling Game",
      52: "Passion",
      53: "Cog",
      54: "Tokyo Colony No. 1",
      59: "Sendai Colony",
    })[n] || `Episode ${n} Title`;
  const localTitle = (n) =>
    ({
      25: "Hidden Iny",
      26: "Hidden Inv Part 2",
      39: "Fluctuations II",
      41: "Thunderclap II",
      47: "The Shibuya IClosed",
      50: "About the Culli Gam",
      59: "Sendai Colo",
    })[n] || tmdbTitle(n);
  const canonical59Eps = Array.from({ length: 59 }, (_, i) => ({
    id: String(i + 1),
    number: i + 1,
    title: tmdbTitle(i + 1),
  }));
  const s2Rows = Array.from({ length: 23 }, (_, i) => {
    const t = localTitle(25 + i);
    return {
      original: `S02E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
      fullPath: `/shows/JJK/Season 2/S02E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
      detectedSeason: 2,
      detectedFolderSeason: 2,
      episode: i + 1,
      detectedEpisode: i + 1,
      included: true,
      episodeTitle: t,
      newName: `S02E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
    };
  });
  const s3Rows = Array.from({ length: 12 }, (_, i) => {
    const t = localTitle(48 + i);
    return {
      original: `S03E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
      fullPath: `/shows/JJK/Season 3/S03E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
      detectedSeason: 3,
      detectedFolderSeason: 3,
      episode: i + 1,
      detectedEpisode: i + 1,
      included: true,
      episodeTitle: t,
      newName: `S03E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
    };
  });
  const origGroupDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "original",
    name: "Original Seasons",
    type: 1,
    typeLabel: "Original air date",
    seasons: [
      {
        summary: { season: 1, name: "Season 1", episodeCount: 59 },
        episodes: canonical59Eps.map((ep) => ({
          ...ep,
          season: 1,
          originalSeason: 1,
          originalEpisode: ep.number,
        })),
      },
    ],
  };

  for (const [label, subsetRows, expectedBadge] of [
    ["S02 only", s2Rows, "23 files mapped (S02)"],
    ["S02 + S03", [...s2Rows, ...s3Rows], "35 files mapped (S02–S03)"],
  ]) {
    const fallbackCalled = [];
    let appliedMap = null;
    const baseMap = new Map(
      subsetRows.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
    );
    const branchRes = await runTMDBTitleLoadBranch({
      rows: subsetRows,
      episodeProvider: "TheMovieDB",
      episodeShowId: "95479",
      activeGroupSummary: null,
      canonicalOriginalSeasons: jjkOrig,
      baselineTitlesByPath: baseMap,
      loadCanonicalSeason1Episodes: async () => canonical59Eps,
      loadShowEpisodeGroup: async () => {
        throw new Error("should not call");
      },
      buildPreview: async (nr) => nr,
      loadStandardSeasons: async () => {
        fallbackCalled.push(true);
      },
      onApplyRows: (m) => {
        appliedMap = m;
      },
    });
    assert.equal(branchRes.action, "applied", label);
    assert.deepEqual(
      fallbackCalled,
      [],
      `${label} must not call /season/2 or /season/3`,
    );
    assert.equal(
      appliedMap.get(s2Rows[0].fullPath).episodeTitle,
      "Hidden Inventory",
    );
    assert.equal(
      appliedMap.get(s2Rows[22].fullPath).episodeTitle,
      "The Shibuya Incident - Gate, Closed",
    );

    const sum = buildSeasonPartMappingSummary({
      rows: subsetRows,
      selectedGroup: {
        id: "original",
        name: "Original Seasons",
        type: 1,
        typeLabel: "Original air date",
        groupCount: 1,
        episodeCount: 59,
      },
      groupDetails: origGroupDetails,
      groupSeasons: jjkOrig,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: baseMap,
    });
    assert.equal(sum.verified, true);
    assert.equal(sum.labels[1], expectedBadge);
  }

  // 3. Untitled S02-only MUST block safely with Original Seasons-aware recommendation (NO "Switch to Original Seasons" and NO /season/2 404!).
  const untitledS2 = s2Rows.map((r) => ({
    ...r,
    original: `S02E${String(r.episode).padStart(2, "0")}.mkv`,
    episodeTitle: `Episode ${r.episode}`,
  }));
  const fallbackUntitled = [];
  const untitledRes = await runTMDBTitleLoadBranch({
    rows: untitledS2,
    episodeProvider: "TheMovieDB",
    episodeShowId: "95479",
    activeGroupSummary: null,
    canonicalOriginalSeasons: jjkOrig,
    baselineTitlesByPath: new Map(
      untitledS2.map((r) => [r.fullPath.toLowerCase(), ""]),
    ),
    loadCanonicalSeason1Episodes: async () => canonical59Eps,
    loadShowEpisodeGroup: async () => {
      throw new Error("should not call");
    },
    buildPreview: async (nr) => nr,
    loadStandardSeasons: async () => {
      fallbackUntitled.push(2);
    },
  });
  assert.equal(untitledRes.action, "blocked");
  assert.deepEqual(fallbackUntitled, []);
  const untitledRecs =
    untitledRes.completionWarningDetails.recommendations.join(" ");
  assert.doesNotMatch(untitledRecs, /Switch to Original Seasons/i);
  assert.match(untitledRecs, /Choose a compatible Season order/i);

  // 4. Wrong TMDB show (e.g., Surviving Escobar with JJK files -> 0/24 matched on Original Seasons) gives wrong-show guidance!
  const escobarEps = Array.from({ length: 59 }, (_, i) => ({
    id: String(9000 + i),
    number: i + 1,
    title: `Escobar Episode ${i + 1}`,
  }));
  const jjkS1To3 = [
    ...Array.from({ length: 24 }, (_, i) => ({
      original: `S01E${String(i + 1).padStart(2, "0")} - JJK Title ${i + 1}.mkv`,
      fullPath: `/shows/JJK/Season 1/S01E${String(i + 1).padStart(2, "0")} - JJK Title ${i + 1}.mkv`,
      detectedSeason: 1,
      detectedFolderSeason: 1,
      episode: i + 1,
      detectedEpisode: i + 1,
      included: true,
      episodeTitle: `JJK Title ${i + 1}`,
    })),
    ...s2Rows,
    ...s3Rows,
  ];
  let wrongApplied = 0;
  const wrongRes = await runTMDBTitleLoadBranch({
    rows: jjkS1To3,
    episodeProvider: "TheMovieDB",
    episodeShowId: "77777",
    activeGroupSummary: null,
    canonicalOriginalSeasons: [{ season: 1, episodes: 59 }],
    baselineTitlesByPath: new Map(
      jjkS1To3.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
    ),
    loadCanonicalSeason1Episodes: async () => escobarEps,
    loadShowEpisodeGroup: async () => {
      throw new Error("should not call");
    },
    buildPreview: async (nr) => nr,
    onApplyRows: () => {
      wrongApplied += 1;
    },
  });
  assert.equal(wrongRes.action, "blocked");
  assert.equal(wrongApplied, 0);
  assert.equal(wrongRes.completionWarningDetails.titleMatchCount, 0);
  assert.deepEqual(wrongRes.completionWarningDetails.recommendations, [
    "The selected show's episode titles do not match your imported files. Select the correct show before loading episode titles.",
  ]);
  assert.doesNotMatch(
    wrongRes.completionWarningDetails.diagnosticText,
    /Switch to Original Seasons/i,
  );

  // 5. Alternative Episode Group mismatch preserves existing "Switch to Original Seasons..." recommendation!
  const altWarn = buildEpisodeGroupWarningDetails({
    selectedGroup: {
      id: "arc7",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 7,
      episodeCount: 59,
    },
    groupSeasons: [{ season: 1, episodes: 8 }],
    importedSeasons: [1],
    rangeOverflowSeasons: [{ season: 1, maxEpisode: 24, available: 8 }],
  });
  assert.match(
    altWarn.recommendations[0],
    /Switch to Original Seasons or a compatible order/i,
  );

  // 6. Verify App.tsx preserves mismatchOverrideKey reset & selectedGroupId: "" when deferring!
  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(appSrc, /shouldDeferTMDBSeasonMismatchForEpisodeGroups\(/);
  assert.match(appSrc, /!deferMismatchForEpisodeGroups &&/);
  assert.match(appSrc, /hasCanonicalSequenceImport/);
});

test("Fix A-D: real JJK 15/23 S02-only and S02+S03 subsets succeed across Original Seasons, Saga Española, and Story Arcs while blocking competing, small, untitled, wrong-show, and corrupt mappings with truthful diagnostics and independent Part 1..7 labels", async () => {
  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const jjkOrig = [{ season: 1, episodes: 59 }];
  const tmdbTitle = (n) =>
    ({
      1: "Ryomen Sukuna",
      25: "Hidden Inventory",
      26: "Hidden Inventory 2",
      27: "Hidden Inventory 3",
      28: "Hidden Inventory 4",
      29: "Premature Death",
      30: "It's Like That",
      31: "Evening Festival",
      32: "The Shibuya Incident",
      33: "The Shibuya Incident - Gate, Open",
      34: "Pandemonium",
      35: "Summon",
      36: "Dull Knife",
      37: "Red Scale",
      38: "Fluctuations",
      39: "Fluctuations, Part 2",
      40: "Thunderclap",
      41: "Thunderclap, Part 2",
      42: "Right and Wrong",
      43: "Right and Wrong, Part 2",
      44: "Right and Wrong, Part 3",
      45: "Metamorphosis",
      46: "Metamorphosis, Part 2",
      47: "The Shibuya Incident - Gate, Closed",
      48: "Execution",
      49: "One More Time",
      50: "About the Culling Game",
      51: "Ash",
      52: "Passion",
      53: "Cog",
      54: "Tokyo Colony No. 1",
      59: "Sendai Colony",
    })[n] || `Episode ${n} Title`;

  // Exact live Season 2 profile: 15 of 23 match (65.2%), 8 fail normalization/typos (S02E01, E04, E09, E14, E19, E20, E21, E23)!
  const s2Local = (n) =>
    ({
      25: "Hidden Iny",
      26: "Hidden Inv Part 2",
      27: "Hidden Inv, Part 3",
      28: "Hidden Invenrt 4",
      33: "The Shiben",
      38: "Fluczz",
      39: "Fluctuations II",
      41: "Thunderclap II",
      43: "Rgt Wrng B",
      44: "Rgt Wrng C",
      45: "MetamX",
      47: "The Shibuya IClosed",
    })[n] || tmdbTitle(n);
  // Confirm exact 15/23 live score!
  const s2MatchesCount = Array.from({ length: 23 }, (_, i) =>
    titlesMatchForVerification(s2Local(25 + i), tmdbTitle(25 + i)),
  ).filter(Boolean).length;
  assert.equal(s2MatchesCount, 15, "fixture must match exact 15/23 live score");

  const s2Rows = Array.from({ length: 23 }, (_, i) => {
    const t = s2Local(25 + i);
    return {
      original: `S02E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
      fullPath: `/shows/JJK/Season 2/S02E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
      detectedSeason: 2,
      detectedFolderSeason: 2,
      episode: i + 1,
      detectedEpisode: i + 1,
      included: true,
      episodeTitle: t,
      newName: `S02E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
    };
  });
  const s3Rows = Array.from({ length: 12 }, (_, i) => {
    const t = tmdbTitle(48 + i);
    return {
      original: `S03E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
      fullPath: `/shows/JJK/Season 3/S03E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
      detectedSeason: 3,
      detectedFolderSeason: 3,
      episode: i + 1,
      detectedEpisode: i + 1,
      included: true,
      episodeTitle: t,
      newName: `S03E${String(i + 1).padStart(2, "0")} - ${t}.mkv`,
    };
  });
  const baseOf = (rs) =>
    new Map(rs.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]));
  const canonical59Eps = Array.from({ length: 59 }, (_, i) => ({
    id: String(i + 1),
    number: i + 1,
    title: tmdbTitle(i + 1),
  }));
  const origDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "original",
    name: "Original Seasons",
    type: 1,
    typeLabel: "Original air date",
    seasons: [
      {
        summary: { season: 1, name: "Season 1", episodeCount: 59 },
        episodes: canonical59Eps.map((ep) => ({
          ...ep,
          season: 1,
          originalSeason: 1,
          originalEpisode: ep.number,
        })),
      },
    ],
  };
  // Actual live Saga Española part names (only Part 1 matches SEASON_NAMED_PART_RX!)
  const sagaDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "saga",
    name: "Saga Española",
    type: 5,
    typeLabel: "Story arc",
    seasons: [
      {
        summary: { season: 1, name: "Temporada 1", episodeCount: 24 },
        episodes: Array.from({ length: 24 }, (_, i) =>
          mkEp(200 + i, 1, i + 1, 1, i + 1, tmdbTitle(i + 1)),
        ),
      },
      {
        summary: {
          season: 2,
          name: "Inventario oculto - Muerte prematura / Incidente de Shibuya",
          episodeCount: 23,
        },
        episodes: Array.from({ length: 23 }, (_, i) =>
          mkEp(300 + i, 2, i + 1, 1, 25 + i, tmdbTitle(25 + i)),
        ),
      },
      {
        summary: {
          season: 3,
          name: "El Juego de la Matanza",
          episodeCount: 12,
        },
        episodes: Array.from({ length: 12 }, (_, i) =>
          mkEp(400 + i, 3, i + 1, 1, 48 + i, tmdbTitle(48 + i)),
        ),
      },
    ],
  };
  const arcSizes = [
    [1, "Fearsome Womb", 8],
    [2, "Vs. Mahito", 5],
    [3, "Kyoto Goodwill Event", 8],
    [4, "Death Painting", 3],
    [5, "Hidden Inventory / Premature Death", 5],
    [6, "Shibuya Incident", 18],
    [7, "Culling Game", 12],
  ];
  let cur = 1;
  const arcDetails = {
    provider: "TheMovieDB",
    id: "95479",
    groupId: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    seasons: arcSizes.map(([s, name, count]) => {
      const eps = [];
      for (let i = 1; i <= count; i += 1) {
        eps.push(mkEp(1000 + cur, s, i, 1, cur, tmdbTitle(cur)));
        cur += 1;
      }
      return {
        summary: { season: s, name, episodeCount: count },
        episodes: eps,
      };
    }),
  };
  const origSumMeta = {
    id: "original",
    name: "Original Seasons",
    type: 1,
    typeLabel: "Original air date",
    groupCount: 1,
    episodeCount: 59,
  };
  const sagaSumMeta = {
    id: "saga",
    name: "Saga Española",
    type: 5,
    typeLabel: "Story arc",
    groupCount: 3,
    episodeCount: 59,
  };
  const arcSumMeta = {
    id: "arc7",
    name: "Story Arcs",
    type: 5,
    typeLabel: "Story arc",
    groupCount: 7,
    episodeCount: 59,
  };

  // 1 & 2. Original Seasons, Saga Española, AND Story Arcs ALL succeed for 15/23 S02-only AND S02+S03!
  for (const [label, subsetRows] of [
    ["S02-only", s2Rows],
    ["S02+S03", [...s2Rows, ...s3Rows]],
  ]) {
    const bMap = baseOf(subsetRows);
    // Original Seasons
    const origRes = await runTMDBTitleLoadBranch({
      rows: subsetRows,
      episodeProvider: "TheMovieDB",
      episodeShowId: "95479",
      activeGroupSummary: null,
      canonicalOriginalSeasons: jjkOrig,
      baselineTitlesByPath: bMap,
      loadCanonicalSeason1Episodes: async () => canonical59Eps,
      loadShowEpisodeGroup: async () => {
        throw new Error("should not fetch group");
      },
      buildPreview: async (nr) => nr,
    });
    assert.equal(origRes.action, "applied", `Original Seasons ${label}`);
    const origUi = buildSeasonPartMappingSummary({
      rows: subsetRows,
      selectedGroup: origSumMeta,
      groupDetails: origDetails,
      groupSeasons: jjkOrig,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: bMap,
    });
    assert.equal(origUi.verified, true);
    assert.equal(origUi.hidePhantomSeasons, true);
    assert.equal(
      origUi.labels[1],
      label === "S02-only"
        ? "23 files mapped (S02)"
        : "35 files mapped (S02–S03)",
    );

    // Saga Española (Fix A)
    const sagaRes = evaluateEpisodeGroupTitleLoadSafety({
      rows: subsetRows,
      selectedGroup: sagaSumMeta,
      groupDetails: sagaDetails,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: bMap,
    });
    assert.equal(sagaRes.safe, true, `Saga Española ${label}`);
    assert.equal(sagaRes.strategy, "group-relative");
    assert.equal(
      sagaRes.titleByPath.get(s2Rows[0].fullPath.toLowerCase()),
      "Hidden Inventory",
    );
    const sagaUi = buildSeasonPartMappingSummary({
      rows: subsetRows,
      selectedGroup: sagaSumMeta,
      groupDetails: sagaDetails,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: bMap,
    });
    assert.equal(sagaUi.verified, true);
    assert.equal(sagaUi.partLabelMode, "season");
    assert.equal(sagaUi.labels[2], "23 files selected");

    // Story Arcs (Fix B — dominant offset 24 passes BOTH stages consistently!)
    const arcRes = evaluateEpisodeGroupTitleLoadSafety({
      rows: subsetRows,
      selectedGroup: arcSumMeta,
      groupDetails: arcDetails,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: bMap,
    });
    assert.equal(arcRes.safe, true, `Story Arcs ${label}`);
    assert.equal(arcRes.strategy, "canonical-sequence");
    assert.equal(
      arcRes.titleByPath.get(s2Rows[0].fullPath.toLowerCase()),
      "Hidden Inventory",
    );
    assert.equal(
      arcRes.titleByPath.get(s2Rows[22].fullPath.toLowerCase()),
      "The Shibuya Incident - Gate, Closed",
    );
    const arcUi = buildSeasonPartMappingSummary({
      rows: subsetRows,
      selectedGroup: arcSumMeta,
      groupDetails: arcDetails,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: bMap,
    });
    assert.equal(arcUi.verified, true);
    assert.equal(arcUi.partLabelMode, "part");
    assert.equal(arcUi.labels[5], "5 files mapped (S02)");
    assert.equal(arcUi.labels[6], "18 files mapped (S02)");
    assert.equal(arcUi.hasFiles[2], false);
    if (label === "S02+S03") {
      assert.equal(arcUi.labels[7], "12 files mapped (S03)");
    }
  }

  // 3. Unchecked S02E01 inside 15/23 S02-only preserves S02E01 while updating 22 files!
  const s2Unch = s2Rows.map((r, i) =>
    i === 0 ? { ...r, included: false } : r,
  );
  const s2UnchRes = evaluateEpisodeGroupTitleLoadSafety({
    rows: s2Unch,
    selectedGroup: arcSumMeta,
    groupDetails: arcDetails,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: baseOf(s2Unch),
  });
  assert.equal(s2UnchRes.safe, true);
  assert.equal(s2UnchRes.matchedCount, 22);
  assert.equal(
    s2UnchRes.titleByPath.has(s2Unch[0].fullPath.toLowerCase()),
    false,
  );

  // 4. Fix C truthful diagnostics when low-confidence (12/23 < 13) -> reports 12 of 23, NOT "0 of 5" vs Vs. Mahito!
  const weakS2 = s2Rows.map((r, i) => {
    if (i === 5 || i === 6 || i === 7) {
      return {
        ...r,
        episodeTitle: `Unrelated Weak ${i}`,
        original: `S02E${String(i + 1).padStart(2, "0")} - Unrelated Weak ${i}.mkv`,
      };
    }
    return r;
  });
  const weakRes = evaluateEpisodeGroupTitleLoadSafety({
    rows: weakS2,
    selectedGroup: arcSumMeta,
    groupDetails: arcDetails,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: baseOf(weakS2),
  });
  assert.equal(weakRes.safe, false);
  assert.match(
    weakRes.warningDetails.explanation,
    /Found a possible canonical mapping for Season 2: 12 of 23 episode titles matched/i,
  );
  assert.doesNotMatch(weakRes.warningDetails.diagnosticText, /0 of 5/);
  assert.equal(weakRes.warningDetails.overflows.length, 0);

  // 5. Two competing offsets with similar match scores MUST block with competing-mapping diagnostic!
  const dupTitleDetails = structuredClone(arcDetails);
  // Make offset 0..22 match 10 titles identically to offset 24..46 (runnerUp = 10 > floor(15 * 0.4) = 6!)
  for (let i = 0; i < 10; i += 1) {
    const srcIdx = 24 + i;
    const targetEp = dupTitleDetails.seasons
      .flatMap((sb) => sb.episodes)
      .find((ep) => ep.originalEpisode === i + 1);
    targetEp.title = tmdbTitle(srcIdx + 1);
  }
  const compRes = evaluateEpisodeGroupTitleLoadSafety({
    rows: s2Rows,
    selectedGroup: arcSumMeta,
    groupDetails: dupTitleDetails,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: baseOf(s2Rows),
  });
  assert.equal(compRes.safe, false);
  assert.match(
    compRes.warningDetails.explanation,
    /competing canonical mappings/i,
  );

  // 6. Wrong show (0 matches) blocked on Original Seasons, Saga Española (no "do not map 1-to-1"!), AND Story Arcs!
  const wrongRows = s2Rows.map((r, i) => ({
    ...r,
    episodeTitle: `Other Show ${i + 1}`,
    original: `S02E${String(i + 1).padStart(2, "0")} - Other Show ${i + 1}.mkv`,
  }));
  const wrongSaga = evaluateEpisodeGroupTitleLoadSafety({
    rows: wrongRows,
    selectedGroup: sagaSumMeta,
    groupDetails: sagaDetails,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: baseOf(wrongRows),
  });
  assert.equal(wrongSaga.safe, false);
  assert.doesNotMatch(
    wrongSaga.warningDetails.explanation,
    /do not map 1-to-1/i,
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: wrongRows,
      selectedGroup: arcSumMeta,
      groupDetails: arcDetails,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: baseOf(wrongRows),
    }).safe,
    false,
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: wrongRows,
      selectedGroup: origSumMeta,
      groupDetails: origDetails,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: baseOf(wrongRows),
    }).safe,
    false,
  );

  // 7. Small ambiguous subsets (5 files @ 3/5 = 60%, 7 files @ 5/7 = 71%) MUST stay blocked!
  const small5 = s2Rows.slice(0, 5); // matches E26, E27, E29 = 3/5 (60%)
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: small5,
      selectedGroup: arcSumMeta,
      groupDetails: arcDetails,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: baseOf(small5),
    }).safe,
    false,
  );

  // 8. Untitled subset on Story Arcs blocks AND retains structural Part 1..7 labels with NO fabricated counts (Fix D)!
  const untitledS2 = s2Rows.map((r) => ({
    ...r,
    original: `S02E${String(r.episode).padStart(2, "0")}.mkv`,
    episodeTitle: `Episode ${r.episode}`,
  }));
  const untitledUi = buildSeasonPartMappingSummary({
    rows: untitledS2,
    selectedGroup: arcSumMeta,
    groupDetails: arcDetails,
    originalSeasons: jjkOrig,
    baselineTitlesByPath: new Map(
      untitledS2.map((r) => [r.fullPath.toLowerCase(), ""]),
    ),
  });
  assert.equal(untitledUi.verified, false);
  assert.equal(untitledUi.partLabelMode, "part");
  assert.deepEqual(
    Object.keys(untitledUi.hasFiles)
      .map(Number)
      .sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.ok(Object.values(untitledUi.hasFiles).every((v) => v === false));
  assert.ok(
    Object.values(untitledUi.labels).every((v) => v === "Unverified mapping"),
  );

  // 9. Missing / duplicate canonical identities still block on subset!
  const missingSaga = structuredClone(sagaDetails);
  delete missingSaga.seasons[1].episodes[0].originalEpisode;
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: s2Rows,
      selectedGroup: sagaSumMeta,
      groupDetails: missingSaga,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: baseOf(s2Rows),
    }).safe,
    false,
  );
  const dupArc = structuredClone(arcDetails);
  dupArc.seasons[4].episodes[0].originalEpisode = 1;
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: s2Rows,
      selectedGroup: arcSumMeta,
      groupDetails: dupArc,
      originalSeasons: jjkOrig,
      baselineTitlesByPath: baseOf(s2Rows),
    }).safe,
    false,
  );
});

test("auto-focuses first verified mapped part (Part 5 for JJK S02 on Story Arcs), accepts Part 5/6 without false mismatch or Rename block, and warns with Part wording on unmapped Part 2", () => {
  const arcS2Summary = {
    verified: true,
    hidePhantomSeasons: true,
    strategy: "canonical-sequence",
    partLabelMode: "part",
    labels: {
      1: "No local files",
      2: "No local files",
      3: "No local files",
      4: "No local files",
      5: "5 files mapped (S02)",
      6: "18 files mapped (S02)",
      7: "No local files",
    },
    hasFiles: {
      1: false,
      2: false,
      3: false,
      4: false,
      5: true,
      6: true,
      7: false,
    },
  };
  const arcDetails7 = [1, 2, 3, 4, 5, 6, 7].map((season) => ({
    season,
    episodes: 5,
  }));

  // Raw local S02 (2) resolves to Part 5 (first verified mapped part)!
  assert.equal(resolvePreferredMappedSeason(2, arcS2Summary, arcDetails7), 5);
  // Already on mapped Part 5 or Part 6 stays put!
  assert.equal(resolvePreferredMappedSeason(5, arcS2Summary, arcDetails7), 5);
  assert.equal(resolvePreferredMappedSeason(6, arcS2Summary, arcDetails7), 6);

  // Verified mapped target predicate allows Parts 5 & 6, rejects unmapped Parts 1-4 (incl. Part 2!) and 7!
  assert.equal(isVerifiedMappedSeasonTarget(5, arcS2Summary), true);
  assert.equal(isVerifiedMappedSeasonTarget(6, arcS2Summary), true);
  for (const unmapped of [1, 2, 3, 4, 7]) {
    assert.equal(isVerifiedMappedSeasonTarget(unmapped, arcS2Summary), false);
  }

  // Original Seasons (S02 mapped to Season 1) resolves 2 -> 1 and verifies 1.
  const origS2Summary = {
    verified: true,
    hidePhantomSeasons: true,
    strategy: "canonical-sequence",
    partLabelMode: "season",
    labels: { 1: "23 files mapped (S02)" },
    hasFiles: { 1: true },
  };
  assert.equal(
    resolvePreferredMappedSeason(2, origS2Summary, [
      { season: 1, episodes: 59 },
    ]),
    1,
  );
  assert.equal(isVerifiedMappedSeasonTarget(1, origS2Summary), true);
  assert.equal(isVerifiedMappedSeasonTarget(2, origS2Summary), false);

  // Full 59-file Story Arcs keeps Part 1; Saga Española/Production/Digital keep Season 2; unverified keeps raw 2.
  const fullArcSummary = {
    ...arcS2Summary,
    hasFiles: { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true },
  };
  assert.equal(resolvePreferredMappedSeason(1, fullArcSummary, arcDetails7), 1);
  const sagaS2Summary = {
    verified: true,
    hidePhantomSeasons: true,
    strategy: "group-relative",
    partLabelMode: "season",
    labels: {
      1: "No local files",
      2: "23 files selected",
      3: "No local files",
    },
    hasFiles: { 1: false, 2: true, 3: false },
  };
  assert.equal(
    resolvePreferredMappedSeason(2, sagaS2Summary, [
      { season: 1 },
      { season: 2 },
      { season: 3 },
    ]),
    2,
  );
  assert.equal(
    resolvePreferredMappedSeason(
      2,
      { verified: false, hidePhantomSeasons: false, hasFiles: null },
      arcDetails7,
    ),
    2,
  );
  assert.equal(
    isVerifiedMappedSeasonTarget(5, { verified: false, hasFiles: null }),
    false,
  );

  // Verify App.tsx and MetadataMismatchDialog.tsx integration contracts.
  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(
    appSrc,
    /!isVerifiedMappedSeasonTarget\(season, seasonPartMappingSummary\)/,
  );
  assert.match(appSrc, /resolvePreferredMappedSeason\(/);
  assert.match(
    appSrc,
    /requestedHasVerifiedMapping\s*\?\s*!requestedSeasonImported/,
  );
  assert.match(appSrc, /selectedUnitLabel=\{/);
  const mmSrc = readFileSync(
    new URL("../components/MetadataMismatchDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(mmSrc, /selectedUnitLabel\?: "Season" \| "Part"/);
  assert.match(mmSrc, /stableSelectedUnitLabel/);
  assert.match(mmSrc, /Focus \{stableSelectedUnitLabel\} \{selectedSeason\}/);
  // Imported files card keeps canonical "Season" wording untouched.
  assert.match(mmSrc, /Season \{item\.season\}: Episodes/);
});

test("two-line Season order dropdown separates name, stats, and native tooltip while keeping Show Details single-line labels and PolishedSelect compatibility", () => {
  const aotGroups = [
    {
      id: "61dc7c554da3d400192ee3ff",
      name: "Original Production + OVAs",
      description: "Includes all OVAs in production broadcast order.",
      type: 6,
      typeLabel: "Production",
      network: "NHK",
      groupCount: 8,
      episodeCount: 136,
    },
    {
      id: "645589ac5b4fed0185ce7d2b",
      name: "Original Production by Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 5,
      episodeCount: 124,
    },
    {
      id: "aaaaaa111111111111111111",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 5,
      episodeCount: 124,
    },
    {
      id: "bbbbbb222222222222222222",
      name: "Seasons",
      type: 6,
      typeLabel: "Production",
      groupCount: 5,
      episodeCount: 124,
    },
  ];
  const opts = buildEpisodeGroupSelectOptions(
    aotGroups,
    [
      { season: 1, episodes: 25 },
      { season: 2, episodes: 12 },
      { season: 3, episodes: 22 },
      { season: 4, episodes: 28 },
    ],
    37,
  );
  // Original Seasons: compact name on line 1, counts on line 2, full single-line label kept for native <select>, tooltip includes description.
  assert.equal(opts[0].displayName, "Original Seasons");
  assert.equal(opts[0].metaDetail, "4 seasons · 87 regular · 37 specials");
  assert.equal(
    opts[0].label,
    "Original Seasons · 4 seasons · 87 regular · 37 specials",
  );
  assert.equal(
    opts[0].title,
    "Original Seasons · 4 seasons · 87 regular · 37 specials\nDefault TMDB canonical season structure",
  );
  assert.equal(opts[0].itemTitle, "");

  // Empty Original Seasons falls back cleanly so line 2 is never blank.
  const emptyOrig = buildEpisodeGroupSelectOptions([], [], 0)[0];
  assert.equal(emptyOrig.displayName, "Original Seasons");
  assert.equal(emptyOrig.metaDetail, "Default TMDB canonical season structure");

  // Long AoT production group keeps full name on line 1, stats + network on line 2, and description inside tooltip.
  assert.equal(opts[1].displayName, "Original Production + OVAs");
  assert.equal(
    opts[1].metaDetail,
    "Production · NHK · 8 parts · 136 total eps",
  );
  assert.equal(
    opts[1].title,
    "Original Production + OVAs · Production · NHK · 8 parts · 136 total eps\nIncludes all OVAs in production broadcast order.",
  );
  assert.equal(
    opts[1].itemTitle,
    "Includes all OVAs in production broadcast order.",
  );
  assert.equal(opts[2].itemTitle, "");
  assert.equal(
    formatEpisodeGroupOptionParts(
      { ...aotGroups[1], description: "   " },
      aotGroups,
    ).itemTitle,
    "",
  );

  // Exact collision keeps #id disambiguator in metaDetail, label, and tooltip.
  assert.equal(opts[3].displayName, "Seasons");
  assert.match(
    opts[3].metaDetail,
    /Production · 5 parts · 124 total eps · #aaaaaa/,
  );
  assert.match(
    opts[4].metaDetail,
    /Production · 5 parts · 124 total eps · #bbbbbb/,
  );
  assert.notEqual(opts[3].title, opts[4].title);
  assert.equal(opts[3].itemTitle, "");
  assert.equal(opts[4].itemTitle, "");
  assert.equal(
    formatEpisodeGroupOptionParts(aotGroups[1], aotGroups).displayName,
    "Original Production by Seasons",
  );

  // Shared PolishedSelect keeps optional title & ariaLabel without forcing changes on existing consumers.
  const psSrc = readFileSync(
    new URL("../components/PolishedSelect.tsx", import.meta.url),
    "utf8",
  );
  assert.match(psSrc, /title\?: string;/);
  assert.match(psSrc, /itemTitle\?: string;/);
  assert.match(psSrc, /ariaLabel\?: string;/);
  assert.match(psSrc, /option\.itemTitle !== undefined/);
  assert.match(psSrc, /option\.itemTitle \|\| undefined/);
  assert.match(psSrc, /option\.title \|\| undefined/);
  assert.match(psSrc, /title=\{selectedOption\?\.title \|\| undefined\}/);
  assert.match(psSrc, /aria-label=\{ariaLabel \|\| placeholder\}/);

  // SidebarEpisodeControls maps displayName / metaDetail / title into PolishedSelect.
  const scSrc = readFileSync(
    new URL("../components/SidebarEpisodeControls.tsx", import.meta.url),
    "utf8",
  );
  assert.match(scSrc, /ariaLabel="Season order"/);
  assert.match(scSrc, /label: opt\.displayName/);
  assert.match(scSrc, /detail: opt\.metaDetail/);
  assert.match(scSrc, /title: opt\.title/);
  assert.match(scSrc, /itemTitle: opt\.itemTitle/);

  // ShowDetailsEpisodesTab native <select> continues using full single-line opt.label!
  const sdSrc = readFileSync(
    new URL(
      "../components/show-details/ShowDetailsEpisodesTab.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(sdSrc, /\{opt\.label\}/);
});

test("Attack on Titan 89-file S01..S04E30 (S04E29/30 -> promoted S00E36/37) succeeds across Original Production + OVAs, Story Arcs, and All Episodes, fixes 2,000 normalization, suppresses fake split counts when unverified, and blocks wrong shows & German DVD overflow", async () => {
  assert.equal(
    titlesMatchForVerification(
      "To You, in 2000 Years - The Fall of Shiganshina (1)",
      "To You, in 2,000 Years: The Fall of Shiganshina (1)",
    ),
    true,
  );
  assert.equal(normalizeComparableTitle("Part 1, 2"), "1 2");
  assert.equal(normalizeComparableTitle("Part 1, 200"), "1 200");

  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const aotOrig = [
    { season: 1, episodes: 25 },
    { season: 2, episodes: 12 },
    { season: 3, episodes: 22 },
    { season: 4, episodes: 28 },
  ];
  const tmdbTitle = (s, e) => {
    if (s === 1 && e === 1)
      return "To You, in 2,000 Years: The Fall of Shiganshina (1)";
    if (s === 1 && e === 14)
      return "Can't Look into His Eyes Yet: Eve of the Counterattack (1)";
    if (s === 1 && e === 25) return "Wall: Assault on Stohess (3)";
    if (s === 4 && e === 28) return "The Dawn of Humanity";
    if (s === 0 && e === 36) return "The Final Chapters Special (1)";
    if (s === 0 && e === 37) return "The Final Chapters Special (2)";
    return `AoT S${s} E${e}`;
  };
  const localTitle = (s, e) => {
    if (s === 1 && e === 1)
      return "To You, in 2000 Years - The Fall of Shiganshina (1)";
    if (s === 1 && e === 14)
      return "Can't Look Into His Eyes - Eve of the Counterattack (1)";
    if (s === 1 && e === 25) return "Wall Raid on Stohess District (3)";
    if (s === 4 && e === 29) return "The Final Chapters - Part 1";
    if (s === 4 && e === 30) return "The Final Chapters - Part 2";
    return tmdbTitle(s, e);
  };
  const aotRows89 = [
    ...Array.from({ length: 25 }, (_, i) => ({ s: 1, e: i + 1 })),
    ...Array.from({ length: 12 }, (_, i) => ({ s: 2, e: i + 1 })),
    ...Array.from({ length: 22 }, (_, i) => ({ s: 3, e: i + 1 })),
    ...Array.from({ length: 30 }, (_, i) => ({ s: 4, e: i + 1 })),
  ].map(({ s, e }) => {
    const title = localTitle(s, e);
    return {
      original: `S0${s}E${String(e).padStart(2, "0")} - ${title}.mkv`,
      fullPath: `/shows/AoT/Season 0${s}/S0${s}E${String(e).padStart(2, "0")} - ${title}.mkv`,
      detectedSeason: s,
      detectedFolderSeason: s,
      episode: e,
      detectedEpisode: e,
      included: true,
      episodeTitle: title,
      newName: `S0${s}E${String(e).padStart(2, "0")} - ${title}.mkv`,
    };
  });
  const base89 = new Map(
    aotRows89.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );

  // Build 87 canonical + 2 promoted S00E36/37 sequence helper.
  const all89CanonPairs = [
    ...Array.from({ length: 25 }, (_, i) => [1, i + 1]),
    ...Array.from({ length: 12 }, (_, i) => [2, i + 1]),
    ...Array.from({ length: 22 }, (_, i) => [3, i + 1]),
    ...Array.from({ length: 28 }, (_, i) => [4, i + 1]),
    [0, 36],
    [0, 37],
  ];
  const splitParts = (groupId, name, type, typeLabel, specs) => {
    let cursor = 0;
    let idCounter = 100;
    return {
      provider: "TheMovieDB",
      id: "1429",
      groupId,
      name,
      type,
      typeLabel,
      seasons: specs.map(([partNum, partName, count]) => {
        const eps = [];
        for (let i = 1; i <= count; i += 1) {
          const [os, oe] = all89CanonPairs[cursor];
          eps.push(mkEp(idCounter++, partNum, i, os, oe, tmdbTitle(os, oe)));
          cursor += 1;
        }
        return {
          summary: { season: partNum, name: partName, episodeCount: count },
          episodes: eps,
        };
      }),
    };
  };

  // 1. Original Production + OVAs (7 parts: 25/12/12/10/16/12/2) maps ALL 89/89 cleanly!
  const prodOvaDetails = splitParts(
    "61dc7c554da3d400192ee3ff",
    "Original Production + OVAs",
    6,
    "Production",
    [
      [1, "Season 1", 25],
      [2, "Season 2", 12],
      [3, "Season 3 Part 1", 12],
      [4, "Season 3 Part 2", 10],
      [5, "Final Season Part 1", 16],
      [6, "Final Season Part 2", 12],
      [7, "Final Season THE FINAL CHAPTERS", 2],
    ],
  );
  const prodOvaSum = {
    id: "61dc7c554da3d400192ee3ff",
    name: "Original Production + OVAs",
    type: 6,
    typeLabel: "Production",
    groupCount: 7,
    episodeCount: 89,
  };
  const rProdOva = evaluateEpisodeGroupTitleLoadSafety({
    rows: aotRows89,
    selectedGroup: prodOvaSum,
    groupDetails: prodOvaDetails,
    originalSeasons: aotOrig,
    baselineTitlesByPath: base89,
  });
  assert.equal(rProdOva.safe, true);
  assert.equal(rProdOva.strategy, "direct-canonical");
  assert.equal(rProdOva.matchedCount, 89);
  assert.equal(
    rProdOva.titleByPath.get(aotRows89[0].fullPath.toLowerCase()),
    "To You, in 2,000 Years: The Fall of Shiganshina (1)",
  );
  assert.equal(
    rProdOva.titleByPath.get(aotRows89[87].fullPath.toLowerCase()),
    "The Final Chapters Special (1)",
  );
  assert.equal(
    rProdOva.titleByPath.get(aotRows89[88].fullPath.toLowerCase()),
    "The Final Chapters Special (2)",
  );

  const uiProdOva = buildSeasonPartMappingSummary({
    rows: aotRows89,
    selectedGroup: prodOvaSum,
    groupDetails: prodOvaDetails,
    originalSeasons: aotOrig,
    baselineTitlesByPath: base89,
  });
  assert.equal(uiProdOva.verified, true);
  assert.equal(uiProdOva.hidePhantomSeasons, true);
  assert.equal(uiProdOva.labels[1], "25 files mapped (S01)");
  assert.equal(uiProdOva.labels[2], "12 files mapped (S02)");
  assert.equal(uiProdOva.labels[3], "12 files mapped (S03)");
  assert.equal(uiProdOva.labels[4], "10 files mapped (S03)");
  assert.equal(uiProdOva.labels[5], "16 files mapped (S04)");
  assert.equal(uiProdOva.labels[6], "12 files mapped (S04)");
  assert.equal(uiProdOva.labels[7], "2 files mapped (S04)");
  assert.equal(isVerifiedMappedSeasonTarget(7, uiProdOva), true);

  // 2. Story Arcs (11 arcs, 89 eps) & All Episodes (Absolute, 1 part, 89 eps) ALSO map ALL 89/89 cleanly!
  const arcDetails11 = splitParts(
    "63469b5dd34eb3007e7bce8a",
    "Story Arcs",
    5,
    "Story arc",
    [
      [1, "The Fall of Shiganshina", 2],
      [2, "Humanity's Comeback", 2],
      [3, "The Struggle for Trost", 9],
      [4, "Eve of the Counterattack", 3],
      [5, "The 57th Exterior Scouting Mission", 6],
      [6, "Assault on Stohess", 3],
      [7, "Clash of the Titans", 12],
      [8, "Royal Government", 12],
      [9, "Return to Shiganshina", 10],
      [10, "Marley", 9],
      [11, "War for Paradis", 21],
    ],
  );
  const rArc11 = buildSeasonPartMappingSummary({
    rows: aotRows89,
    selectedGroup: {
      id: "63469b5dd34eb3007e7bce8a",
      name: "Story Arcs",
      type: 5,
      typeLabel: "Story arc",
      groupCount: 11,
      episodeCount: 89,
    },
    groupDetails: arcDetails11,
    originalSeasons: aotOrig,
    baselineTitlesByPath: base89,
  });
  assert.equal(rArc11.verified, true);
  assert.equal(rArc11.partLabelMode, "part");
  assert.equal(rArc11.labels[11], "21 files mapped (S04)");

  const absDetails = splitParts(
    "5fd0acbc798c940040c180b0",
    "All Episodes",
    2,
    "Absolute",
    [[1, "All Episodes", 89]],
  );
  const rAbs = evaluateEpisodeGroupTitleLoadSafety({
    rows: aotRows89,
    selectedGroup: {
      id: "5fd0acbc798c940040c180b0",
      name: "All Episodes",
      type: 2,
      typeLabel: "Absolute",
      groupCount: 1,
      episodeCount: 89,
    },
    groupDetails: absDetails,
    originalSeasons: aotOrig,
    baselineTitlesByPath: base89,
  });
  assert.equal(rAbs.safe, true);
  assert.equal(rAbs.matchedCount, 89);

  // 3. Tail hard-stop: adding non-contiguous OADs (S00E07) AFTER S00E37 MUST NOT allow S04E31!
  const withOadAfter = structuredClone(prodOvaDetails);
  withOadAfter.seasons.push({
    summary: { season: 8, name: "OAD", episodeCount: 1 },
    episodes: [mkEp(9999, 8, 1, 0, 7, "Ilse's Notebook")],
  });
  const rows90 = [
    ...aotRows89,
    {
      original: "S04E31 - Extra.mkv",
      fullPath: "/shows/AoT/Season 04/S04E31 - Extra.mkv",
      detectedSeason: 4,
      detectedFolderSeason: 4,
      episode: 31,
      detectedEpisode: 31,
      included: true,
      episodeTitle: "Ilse's Notebook",
    },
  ];
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: rows90,
      selectedGroup: prodOvaSum,
      groupDetails: withOadAfter,
      originalSeasons: aotOrig,
      baselineTitlesByPath: new Map(
        rows90.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
      ),
    }).safe,
    false,
  );

  // 4. German DVD (stops at 4:28, NO S00E36/37) blocks S04E29/30 cleanly!
  const dvdDetails = splitParts(
    "61dc75fc12197e0041bbe70b",
    "German DVD",
    3,
    "DVD",
    [
      [1, "Vol 1", 25],
      [2, "Vol 2", 12],
      [3, "Vol 3", 22],
      [4, "Vol 4", 28],
    ],
  );
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: aotRows89,
      selectedGroup: {
        id: "61dc75fc12197e0041bbe70b",
        name: "German DVD",
        type: 3,
        typeLabel: "DVD",
        groupCount: 4,
        episodeCount: 87,
      },
      groupDetails: dvdDetails,
      originalSeasons: aotOrig,
      baselineTitlesByPath: base89,
    }).safe,
    false,
  );

  // 5. Wrong show (0/89 matches) blocks cleanly without bogus "Season 3: 22 > 12" overflow AND suppresses fake raw Season 3/4 dots!
  const wrongAoT = aotRows89.map((r) => ({
    ...r,
    episodeTitle: `Other Anime ${r.detectedSeason}x${r.episode}`,
    original: `S0${r.detectedSeason}E${String(r.episode).padStart(2, "0")} - Other Anime ${r.detectedSeason}x${r.episode}.mkv`,
  }));
  const wrongBase = new Map(
    wrongAoT.map((r) => [r.fullPath.toLowerCase(), r.episodeTitle]),
  );
  const wrongRes = evaluateEpisodeGroupTitleLoadSafety({
    rows: wrongAoT,
    selectedGroup: prodOvaSum,
    groupDetails: prodOvaDetails,
    originalSeasons: aotOrig,
    baselineTitlesByPath: wrongBase,
  });
  assert.equal(wrongRes.safe, false);
  assert.equal(wrongRes.warningDetails.overflows.length, 0);
  assert.match(
    wrongRes.warningDetails.explanation,
    /0 of 89 comparable imported titles matched/,
  );

  const wrongUi = buildSeasonPartMappingSummary({
    rows: wrongAoT,
    selectedGroup: prodOvaSum,
    groupDetails: prodOvaDetails,
    originalSeasons: aotOrig,
    baselineTitlesByPath: wrongBase,
  });
  assert.equal(wrongUi.verified, false);
  assert.ok(Object.values(wrongUi.hasFiles).every((v) => v === false));
  assert.ok(
    Object.values(wrongUi.labels).every((v) => v === "Unverified mapping"),
  );

  // 6. Untitled S04E29-only (2 files without S04E01..28 or titles) stays blocked safely!
  const untitledFinalsOnly = aotRows89.slice(87).map((r) => ({
    ...r,
    original: `S04E${r.episode}.mkv`,
    episodeTitle: `Episode ${r.episode}`,
  }));
  assert.equal(
    evaluateEpisodeGroupTitleLoadSafety({
      rows: untitledFinalsOnly,
      selectedGroup: prodOvaSum,
      groupDetails: prodOvaDetails,
      originalSeasons: aotOrig,
      baselineTitlesByPath: new Map(
        untitledFinalsOnly.map((r) => [r.fullPath.toLowerCase(), ""]),
      ),
    }).safe,
    false,
  );

  // 7. Verify App.tsx skips selectedSeasonRangeIssue only when canonical remap is verified (preserves group-relative & unverified guards).
  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(
    appSrc,
    /seasonPartMappingSummary\.verified\s*&&\s*seasonPartMappingSummary\.strategy !== "group-relative"/,
  );
});

test("Season dropdown uses symmetric 4px viewport padding and Episode Group tabs show release-segment names while Original Seasons preserves Season 4", () => {
  const ssSrc = readFileSync(
    new URL("../components/SeasonSelect.tsx", import.meta.url),
    "utf8",
  );
  assert.match(ssSrc, /isSplitReleaseSegment/);
  assert.match(ssSrc, /secondaryLine\(\s*selected,/);
  assert.match(ssSrc, /secondaryLine\(\s*item,/);
  assert.match(ssSrc, /formatSeasonSecondaryLine\(/);
  assert.doesNotMatch(ssSrc, /\b(?:scroll-pb-2!|pb-(?:0|2)!)/);

  const isSplit = (label) =>
    /(?:\b(?:season\s+\d+|final\s+season)\b.*\bpart\s+\d+\b|\bthe\s+final\s+chapters\b)/i.test(
      label,
    );
  // Canonical Original Seasons keeps "Season 4" on "The Final Season".
  assert.equal(isSplit("The Final Season"), false);
  assert.equal(isSplit("Season 1"), false);
  assert.equal(isSplit("Temporada 1"), false);
  // Split release segments omit mismatched sequential Season 3..7 prefix.
  assert.equal(isSplit("Season 3 Part 1"), true);
  assert.equal(isSplit("Season 3 Part 2"), true);
  assert.equal(isSplit("Final Season Part 1"), true);
  assert.equal(isSplit("Final Season Part 2"), true);
  assert.equal(isSplit("Final Season THE FINAL CHAPTERS"), true);

  const sdSrc = readFileSync(
    new URL(
      "../components/show-details/ShowDetailsEpisodesTab.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(
    sdSrc,
    /const hasActiveEpisodeGroup = Boolean\(\s*normalizeEpisodeGroupSelection\(selectedEpisodeGroupId\),?\s*\)/,
  );
  assert.match(
    sdSrc,
    /hasActiveEpisodeGroup && item\.name\?\.trim\(\)\s*\?\s*item\.name\.trim\(\)\s*:\s*`Season \$\{item\.season\}`/,
  );
});

test("Show Details multi-season Episode Group cards display canonical SxxExx numbering with contiguous tail S04E29/S04E30 continuation while preserving JJK and safety guards", () => {
  const mkEp = (id, partSeason, num, origS, origE, title) => ({
    id: String(id),
    season: partSeason,
    number: num,
    originalSeason: origS,
    originalEpisode: origE,
    title,
  });
  const aotOrigSummaries = [
    { season: 1, episodeCount: 25 },
    { season: 2, episodeCount: 12 },
    { season: 3, episodeCount: 22 },
    { season: 4, episodeCount: 28 },
  ];
  const all89Canon = [
    ...Array.from({ length: 25 }, (_, i) => [1, i + 1]),
    ...Array.from({ length: 12 }, (_, i) => [2, i + 1]),
    ...Array.from({ length: 22 }, (_, i) => [3, i + 1]),
    ...Array.from({ length: 28 }, (_, i) => [4, i + 1]),
    [0, 36],
    [0, 37],
  ];
  let cursor = 0;
  let idCounter = 1;
  const specs = [
    [1, "Season 1", 25],
    [2, "Season 2", 12],
    [3, "Season 3 Part 1", 12],
    [4, "Season 3 Part 2", 10],
    [5, "Final Season Part 1", 16],
    [6, "Final Season Part 2", 12],
    [7, "Final Season THE FINAL CHAPTERS", 2],
  ];
  const prodOva = {
    provider: "TheMovieDB",
    id: "1429",
    groupId: "61dc7c554da3d400192ee3ff",
    name: "Original Production + OVAs",
    type: 6,
    typeLabel: "Production",
    seasons: specs.map(([partNum, partName, count]) => {
      const eps = [];
      for (let i = 1; i <= count; i += 1) {
        const [os, oe] = all89Canon[cursor++];
        eps.push(mkEp(idCounter++, partNum, i, os, oe, `Ep ${os}:${oe}`));
      }
      return {
        summary: { season: partNum, name: partName, episodeCount: count },
        episodes: eps,
      };
    }),
  };

  const displayMap = buildCanonicalEpisodeDisplayMap(prodOva, aotOrigSummaries);
  const badgeFor = (partIdx, epIdx, map = displayMap, active = true) =>
    resolveEpisodeGroupCardBadges({
      episode: prodOva.seasons[partIdx].episodes[epIdx],
      selectedSeason: partIdx + 1,
      hasActiveEpisodeGroup: active,
      originalSeasons: aotOrigSummaries,
      canonicalDisplayMap: map,
    });

  // Exact Attack on Titan numbering across all 7 tabs:
  assert.deepEqual(badgeFor(0, 0), { badge: "S01E01", canonicalLabel: "" });
  assert.deepEqual(badgeFor(1, 0), { badge: "S02E01", canonicalLabel: "" });
  assert.deepEqual(badgeFor(2, 0), { badge: "S03E01", canonicalLabel: "" });
  assert.deepEqual(badgeFor(3, 0), { badge: "S03E13", canonicalLabel: "" });
  assert.deepEqual(badgeFor(3, 9), { badge: "S03E22", canonicalLabel: "" });
  assert.deepEqual(badgeFor(4, 0), { badge: "S04E01", canonicalLabel: "" });
  assert.deepEqual(badgeFor(4, 15), { badge: "S04E16", canonicalLabel: "" });
  assert.deepEqual(badgeFor(5, 0), { badge: "S04E17", canonicalLabel: "" });
  assert.deepEqual(badgeFor(5, 11), { badge: "S04E28", canonicalLabel: "" });
  assert.deepEqual(badgeFor(6, 0), {
    badge: "S04E29",
    canonicalLabel: "TMDB S00E36",
  });
  assert.deepEqual(badgeFor(6, 1), {
    badge: "S04E30",
    canonicalLabel: "TMDB S00E37",
  });

  // Non-contiguous OAD (S00E07) after S00E37 MUST NOT become S04E31.
  const withOad = structuredClone(prodOva);
  withOad.seasons.push({
    summary: { season: 8, name: "OAD", episodeCount: 1 },
    episodes: [mkEp(999, 8, 1, 0, 7, "Ilse's Notebook")],
  });
  const oadMap = buildCanonicalEpisodeDisplayMap(withOad, aotOrigSummaries);
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: withOad.seasons[7].episodes[0],
      selectedSeason: 8,
      hasActiveEpisodeGroup: true,
      originalSeasons: aotOrigSummaries,
      canonicalDisplayMap: oadMap,
    }),
    { badge: "S08E01", canonicalLabel: "TMDB S00E07" },
  );

  // Single-season canonical show (JJK) keeps group-relative badges (S02E01 + TMDB S01E25).
  const jjkOrig = [{ season: 1, episodeCount: 59 }];
  const jjkGrp = {
    seasons: [
      {
        summary: { season: 2, name: "Season 2", episodeCount: 1 },
        episodes: [mkEp(500, 2, 1, 1, 25, "Hidden Inventory")],
      },
    ],
  };
  const jjkMap = buildCanonicalEpisodeDisplayMap(jjkGrp, jjkOrig);
  assert.equal(jjkMap.size, 0);
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: jjkGrp.seasons[0].episodes[0],
      selectedSeason: 2,
      hasActiveEpisodeGroup: true,
      originalSeasons: jjkOrig,
      canonicalDisplayMap: jjkMap,
    }),
    { badge: "S02E01", canonicalLabel: "TMDB S01E25" },
  );

  // Corrupt group (duplicate canonical key) returns empty map and MUST NOT remap via fallback.
  const dupGrp = structuredClone(prodOva);
  dupGrp.seasons[4].episodes[0].originalSeason = 1;
  dupGrp.seasons[4].episodes[0].originalEpisode = 1;
  const dupMap = buildCanonicalEpisodeDisplayMap(dupGrp, aotOrigSummaries);
  assert.equal(dupMap.size, 0);
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: dupGrp.seasons[4].episodes[1],
      selectedSeason: 5,
      hasActiveEpisodeGroup: true,
      originalSeasons: aotOrigSummaries,
      canonicalDisplayMap: dupMap,
    }),
    { badge: "S05E02", canonicalLabel: "TMDB S04E02" },
  );

  // Original Seasons (hasActiveEpisodeGroup: false) leaves badge untouched.
  assert.deepEqual(badgeFor(4, 0, null, false), {
    badge: "S05E01",
    canonicalLabel: "TMDB S04E01",
  });

  // Fallback when canonicalDisplayMap is null still maps canonical origSeason > 0 on multi-season shows.
  assert.deepEqual(badgeFor(3, 0, null, true), {
    badge: "S03E13",
    canonicalLabel: "",
  });

  // ShowDetailsEpisodesTab wiring contract.
  const sdSrc = readFileSync(
    new URL(
      "../components/show-details/ShowDetailsEpisodesTab.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(sdSrc, /buildCanonicalEpisodeDisplayMap\(/);
  assert.match(sdSrc, /resolveEpisodeGroupCardBadges\(/);
});

test("resolveEpisodeGroupCardBadges preserves season 0 for Specials with nullish semantics", () => {
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: { id: "sp1", season: 0, number: 1, title: "New Year Special" },
      selectedSeason: 0,
      hasActiveEpisodeGroup: false,
    }),
    { badge: "S00E01", canonicalLabel: "" },
  );
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: { id: "sp2", season: 0, number: 2, title: "Special 2" },
      selectedSeason: 1,
      hasActiveEpisodeGroup: false,
    }),
    { badge: "S00E02", canonicalLabel: "" },
  );
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: { id: "sp3", number: 3, title: "Special 3" },
      selectedSeason: 0,
      hasActiveEpisodeGroup: false,
    }),
    { badge: "S00E03", canonicalLabel: "" },
  );
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: { id: "ep4", season: null, number: 4, title: "Ep 4" },
      selectedSeason: 2,
      hasActiveEpisodeGroup: false,
    }),
    { badge: "S02E04", canonicalLabel: "" },
  );
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: { id: "ep5", number: 5, title: "Ep 5" },
      hasActiveEpisodeGroup: false,
    }),
    { badge: "S01E05", canonicalLabel: "" },
  );
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: { id: "sp0", season: 0, number: 0, title: "Unnumbered Special" },
      selectedSeason: 0,
      hasActiveEpisodeGroup: false,
    }),
    { badge: "Special", canonicalLabel: "" },
  );
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: {
        id: "sp-canon",
        season: 0,
        number: 1,
        originalSeason: 0,
        originalEpisode: 1,
      },
      selectedSeason: 0,
      hasActiveEpisodeGroup: false,
    }),
    { badge: "S00E01", canonicalLabel: "" },
  );
  assert.deepEqual(
    resolveEpisodeGroupCardBadges({
      episode: {
        id: "sp-mismatch",
        season: 0,
        number: 1,
        originalSeason: 1,
        originalEpisode: 25,
      },
      selectedSeason: 0,
      hasActiveEpisodeGroup: false,
    }),
    { badge: "S00E01", canonicalLabel: "TMDB S01E25" },
  );
});

test("Batch 4 (B5 + defaults parity): clamps invalid season when returning to Original Seasons and aligns system/sky fallbacks", () => {
  // JJK S02-only returning to Original Seasons ([S1: 59]) clamps 2 -> 1 immediately.
  assert.equal(
    clampSeasonToProviderDetails(2, [{ season: 1, episodes: 59 }]),
    1,
  );
  // AoT S02 remains valid when Original Seasons includes Seasons 1..4.
  assert.equal(
    clampSeasonToProviderDetails(2, [
      { season: 1, episodes: 25 },
      { season: 2, episodes: 12 },
      { season: 3, episodes: 22 },
      { season: 4, episodes: 28 },
    ]),
    2,
  );
  // Non-contiguous and year-based season membership.
  assert.equal(
    clampSeasonToProviderDetails(3, [
      { season: 1, episodes: 12 },
      { season: 3, episodes: 12 },
    ]),
    3,
  );
  assert.equal(
    clampSeasonToProviderDetails(2, [
      { season: 1, episodes: 12 },
      { season: 3, episodes: 12 },
    ]),
    1,
  );
  assert.equal(
    clampSeasonToProviderDetails(2021, [
      { season: 2019, episodes: 12 },
      { season: 2021, episodes: 12 },
    ]),
    2021,
  );
  assert.equal(
    clampSeasonToProviderDetails(2020, [
      { season: 2019, episodes: 12 },
      { season: 2021, episodes: 12 },
    ]),
    2019,
  );

  // Source contracts in App.tsx: clamp runs strictly when !nextGroupId && validNextDetails.length > 0.
  const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(
    appSrc,
    /const nextSeason = switchMappingSummary\?\.verified\s*\?\s*resolvePreferredMappedSeason\(\s*rawNextSeason,\s*switchMappingSummary,\s*validNextDetails,?\s*\)\s*:\s*!nextGroupId && validNextDetails\.length > 0\s*\?\s*clampSeasonToProviderDetails\(rawNextSeason, validNextDetails\)\s*:\s*rawNextSeason;/,
  );
  assert.match(
    appSrc,
    /document\.documentElement\.dataset\.theme = active\.theme \|\| "system";/,
  );
  assert.match(
    appSrc,
    /document\.documentElement\.dataset\.accent = active\.accent \|\| "sky";/,
  );
  assert.doesNotMatch(
    appSrc,
    /document\.documentElement\.dataset\.theme = active\.theme \|\| "dark";/,
  );
  assert.doesNotMatch(
    appSrc,
    /document\.documentElement\.dataset\.accent = active\.accent \|\| "blue";/,
  );
});

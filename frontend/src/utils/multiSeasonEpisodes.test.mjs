import test from "node:test";
import assert from "node:assert/strict";
import {
  applyEpisodeTitlesBySeason,
  buildImportedSeasonInventory,
  defaultImportedSeason,
  deriveSeriesAbsoluteEpisode,
  detectedSeasonCounts,
  effectiveRowSeason,
  episodeMapsBySeason,
  evaluateMetadataSeasonMismatch,
  extractImportedEpisodeTitle,
  formatImportedSeasonsPhrase,
  importedSeasonNumbers,
  mismatchDialogEpisodeRangeConflict,
  seasonFocusKind,
  selectPreferredMetadataSeason,
} from "./multiSeasonEpisodes.js";

test("defaults to the lowest explicitly imported selected season", () => {
  assert.equal(
    defaultImportedSeason([
      { detectedSeason: 2, included: true },
      { detectedSeason: 1, included: true },
    ]),
    1,
  );
  assert.equal(
    defaultImportedSeason([
      { detectedSeason: 3, included: true },
      { detectedSeason: 2, included: true },
    ]),
    2,
  );
  assert.equal(defaultImportedSeason([{ detectedSeason: 2 }]), 2);
  assert.equal(defaultImportedSeason([{ detectedSeason: 0 }]), null);
});

test("classifies imported, provider-only, and ambiguous season focus", () => {
  const explicitRows = [{ detectedSeason: 1 }, { detectedSeason: 2 }];
  assert.equal(seasonFocusKind(explicitRows, 1), "imported");
  assert.equal(seasonFocusKind(explicitRows, 2), "imported");
  assert.equal(seasonFocusKind(explicitRows, 3), "provider-only");
  assert.equal(seasonFocusKind([{ detectedSeason: 0 }], 1), "ambiguous");
});

test("lists only selected imported season numbers", () => {
  const rows = [
    { detectedSeason: 2, included: true },
    { detectedSeason: 1, included: true },
    { detectedSeason: 2, included: true },
    { detectedSeason: 3, included: false },
  ];
  assert.deepEqual(importedSeasonNumbers(rows, 3), [1, 2]);
  assert.deepEqual(detectedSeasonCounts(rows), { 1: 1, 2: 2, 3: 1 });
  assert.deepEqual(detectedSeasonCounts(rows, true), { 1: 1, 2: 2 });
});

test("does not assign undetected rows to the focused season", () => {
  const rows = [
    { detectedSeason: 1, included: true },
    { detectedSeason: 0, included: true },
  ];
  assert.deepEqual(detectedSeasonCounts(rows), { 1: 1 });
});

test("keeps an imported season visible when every row is deselected", () => {
  const rows = [
    { detectedSeason: 2, included: false },
    { detectedSeason: 2, included: false },
  ];
  assert.deepEqual(detectedSeasonCounts(rows), { 2: 2 });
  assert.deepEqual(detectedSeasonCounts(rows, true), {});
});
test("matches titles by both season and episode", () => {
  const maps = episodeMapsBySeason([
    { season: 1, episodes: [{ number: 1, title: "Ryomen Sukuna" }] },
    { season: 2, episodes: [{ number: 1, title: "Hidden Inventory" }] },
  ]);
  const rows = applyEpisodeTitlesBySeason(
    [
      { episode: 1, detectedSeason: 1 },
      { episode: 1, detectedSeason: 2 },
    ],
    maps,
    1,
  );
  assert.equal(rows[0].episodeTitle, "Ryomen Sukuna");
  assert.equal(rows[1].episodeTitle, "Hidden Inventory");
});
test("preserves imported titles after a partial provider failure", () => {
  const maps = episodeMapsBySeason([
    { season: 1, episodes: [{ number: 1, title: "Season One" }] },
    { season: 2, episodes: [] },
  ]);
  const [row] = applyEpisodeTitlesBySeason(
    [{ episode: 1, detectedSeason: 2, episodeTitle: "Imported title" }],
    maps,
    1,
  );
  assert.equal(row.episodeTitle, "Imported title");
});
test("effectiveRowSeason prefers filename season and falls back to folder season", () => {
  assert.equal(
    effectiveRowSeason({ detectedSeason: 2, detectedFolderSeason: 1 }),
    2,
  );
  assert.equal(
    effectiveRowSeason({ detectedSeason: 0, detectedFolderSeason: 3 }),
    3,
  );
  assert.equal(
    effectiveRowSeason({ detectedSeason: 0, detectedFolderSeason: 0 }),
    0,
  );
});

test("folder-only multi-season rows participate in counts, focus, and episode title mapping", () => {
  const rows = [
    {
      original: "E01.mkv",
      episode: 1,
      detectedEpisode: 1,
      detectedSeason: 0,
      detectedFolderSeason: 1,
      included: true,
    },
    {
      original: "E01.mkv",
      episode: 1,
      detectedEpisode: 1,
      detectedSeason: 0,
      detectedFolderSeason: 2,
      included: true,
    },
    {
      original: "E01.mkv",
      episode: 1,
      detectedEpisode: 1,
      detectedSeason: 0,
      detectedFolderSeason: 3,
      included: true,
    },
  ];
  assert.deepEqual(detectedSeasonCounts(rows), { 1: 1, 2: 1, 3: 1 });
  assert.deepEqual(importedSeasonNumbers(rows, 1), [1, 2, 3]);
  assert.equal(defaultImportedSeason(rows), 1);
  assert.equal(seasonFocusKind(rows, 2), "imported");
  assert.equal(seasonFocusKind(rows, 3), "imported");
  assert.equal(seasonFocusKind(rows, 4), "provider-only");
  const maps = episodeMapsBySeason([
    { season: 1, episodes: [{ number: 1, title: "Ryomen Sukuna" }] },
    { season: 2, episodes: [{ number: 1, title: "Hidden Inventory" }] },
    { season: 3, episodes: [{ number: 1, title: "Execution" }] },
  ]);
  const applied = applyEpisodeTitlesBySeason(rows, maps, 1);
  assert.deepEqual(
    applied.map((r) => r.episodeTitle),
    ["Ryomen Sukuna", "Hidden Inventory", "Execution"],
  );
});

test("metadata season mismatch matrix covers single, multi-season, absent, folder-only, and ambiguous imports", () => {
  const mk = (
    season,
    ep,
    folderSeason = 0,
    name = `S0${season}E0${ep} - Title.mkv`,
  ) => ({
    original: name,
    included: true,
    episode: ep,
    detectedEpisode: ep,
    detectedSeason: season,
    detectedFolderSeason: folderSeason,
  });
  const s1Only = buildImportedSeasonInventory(
    [mk(1, 1), mk(1, 2)],
    "Jujutsu Kaisen",
  );
  assert.equal(evaluateMetadataSeasonMismatch(s1Only, 1), false);
  assert.equal(evaluateMetadataSeasonMismatch(s1Only, 2), true);

  const s12 = buildImportedSeasonInventory(
    [mk(1, 1), mk(2, 1)],
    "Jujutsu Kaisen",
  );
  assert.equal(evaluateMetadataSeasonMismatch(s12, 2), false);
  assert.equal(selectPreferredMetadataSeason([{ season: 2 }], s12), 2);

  const s123 = buildImportedSeasonInventory(
    [mk(1, 1), mk(2, 1), mk(3, 1)],
    "Jujutsu Kaisen",
  );
  assert.equal(evaluateMetadataSeasonMismatch(s123, 2), false);
  assert.equal(evaluateMetadataSeasonMismatch(s123, 3), false);
  assert.equal(evaluateMetadataSeasonMismatch(s123, 4), true);
  assert.equal(selectPreferredMetadataSeason([{ season: 3 }], s123), 3);
  assert.equal(selectPreferredMetadataSeason([{ season: 4 }], s123), null);
  assert.equal(
    formatImportedSeasonsPhrase(s123.seasonNumbers),
    "Seasons 1, 2, 3",
  );

  const folderOnly = buildImportedSeasonInventory(
    [mk(0, 1, 1, "E01.mkv"), mk(0, 1, 2, "E01.mkv"), mk(0, 1, 3, "E01.mkv")],
    "Jujutsu Kaisen",
  );
  assert.equal(folderOnly.evidenceLabel, "folder season markers");
  assert.equal(evaluateMetadataSeasonMismatch(folderOnly, 2), false);
  assert.equal(evaluateMetadataSeasonMismatch(folderOnly, 4), true);

  const ambiguous = buildImportedSeasonInventory(
    [
      {
        original: "01.mkv",
        included: true,
        episode: 1,
        detectedSeason: 0,
        detectedFolderSeason: 0,
      },
      {
        original: "02.mkv",
        included: true,
        episode: 2,
        detectedSeason: 0,
        detectedFolderSeason: 0,
      },
    ],
    "Jujutsu Kaisen",
  );
  assert.equal(ambiguous.hasExplicitEvidence, false);
  assert.equal(evaluateMetadataSeasonMismatch(ambiguous, 2), false);
  assert.equal(
    selectPreferredMetadataSeason([{ season: 1 }, { season: 2 }], ambiguous),
    null,
  );

  const sparse = buildImportedSeasonInventory(
    [
      mk(1, 2, 0, "S01E02.mkv"),
      ...Array.from({ length: 10 }, (_, i) => ({
        original: `0${i + 1}.mkv`,
        included: true,
        episode: i + 1,
        detectedSeason: 0,
        detectedFolderSeason: 0,
      })),
    ],
    "Jujutsu Kaisen",
  );
  assert.equal(sparse.hasExplicitEvidence, false);
});
test("extractImportedEpisodeTitle extracts titles from compact SxxExx and year-season filenames while stripping release noise", () => {
  assert.equal(
    extractImportedEpisodeTitle("S01E01 - Ryomen Sukuna.mkv", 1),
    "Ryomen Sukuna",
  );
  assert.equal(
    extractImportedEpisodeTitle(
      "S01E01 - To You, in 2000 Years - The Fall of Shiganshina (1).mkv",
      1,
    ),
    "To You, in 2000 Years - The Fall of Shiganshina (1)",
  );
  assert.equal(
    extractImportedEpisodeTitle("S2002E01 - Enter Naruto Uzumaki!.mkv", 1),
    "Enter Naruto Uzumaki!",
  );
  assert.equal(
    extractImportedEpisodeTitle(
      "S1999E01 - I'm Luffy! The Man Who Will Become the Pirate King!.mkv",
      1,
    ),
    "I'm Luffy! The Man Who Will Become the Pirate King!",
  );
  assert.equal(
    extractImportedEpisodeTitle("Show 1x02 - Pilot.mkv", 2),
    "Pilot",
  );
  assert.equal(
    extractImportedEpisodeTitle("S01E01 - Ryomen Sukuna [1080p][HEVC].mkv", 1),
    "Ryomen Sukuna",
  );
  assert.equal(
    extractImportedEpisodeTitle(
      "[EMBER] Show.Name.S01E02.1080p.WEB-DL.x265.[17D04E6A].mkv",
      2,
    ),
    "Episode 2",
  );
  assert.equal(extractImportedEpisodeTitle("S01E03.mkv", 3), "Episode 3");
});

test("buildImportedSeasonInventory handles 4-digit year-based seasons accurately", () => {
  const rows = [
    {
      original: "S2002E01 - Enter Naruto Uzumaki!.mkv",
      included: true,
      episode: 1,
      detectedEpisode: 1,
      detectedSeason: 2002,
      detectedFolderSeason: 2002,
    },
    {
      original: "S2003E01 - Episode.mkv",
      included: true,
      episode: 1,
      detectedEpisode: 1,
      detectedSeason: 2003,
      detectedFolderSeason: 2003,
    },
  ];
  const inv = buildImportedSeasonInventory(rows, "Naruto");
  assert.deepEqual(inv.seasonNumbers, [2002, 2003]);
  assert.equal(evaluateMetadataSeasonMismatch(inv, 2003), false);
  assert.equal(evaluateMetadataSeasonMismatch(inv, 2008), true);
  assert.equal(
    selectPreferredMetadataSeason([{ season: 2002 }, { season: 2003 }], inv),
    2002,
  );
});
test("deriveSeriesAbsoluteEpisode verifies year-based series completeness and rejects incomplete metadata", () => {
  const seq = [
    { season: 1, episodes: 25 },
    { season: 2, episodes: 12 },
    { season: 3, episodes: 22 },
    { season: 4, episodes: 30 },
  ];
  assert.equal(deriveSeriesAbsoluteEpisode(4, 1, seq, null), 60);

  const naruto = [
    { season: 2002, episodes: 13 },
    { season: 2003, episodes: 51 },
    { season: 2004, episodes: 51 },
    { season: 2005, episodes: 50 },
    { season: 2006, episodes: 45 },
    { season: 2007, episodes: 10 },
  ];
  const narutoHit = {
    year: "2002",
    premiered: "2002-10-03",
    seasonCount: 6,
    episodeCount: 220,
  };
  // Complete year-based series & partial local import (Season 2004 only) with complete provider metadata
  assert.equal(deriveSeriesAbsoluteEpisode(2002, 1, naruto, narutoHit), 1);
  assert.equal(deriveSeriesAbsoluteEpisode(2003, 1, naruto, narutoHit), 14);
  assert.equal(deriveSeriesAbsoluteEpisode(2004, 1, naruto, narutoHit), 65);
  assert.equal(deriveSeriesAbsoluteEpisode(2007, 10, naruto, narutoHit), 220);

  // Missing initial year-season (starts at 2004, series premiered in 2002 OR no series context)
  const missingInitial = [
    { season: 2004, episodes: 51 },
    { season: 2005, episodes: 52 },
  ];
  assert.equal(
    deriveSeriesAbsoluteEpisode(2004, 1, missingInitial, narutoHit),
    null,
  );
  assert.equal(
    deriveSeriesAbsoluteEpisode(2005, 1, missingInitial, narutoHit),
    null,
  );
  assert.equal(
    deriveSeriesAbsoluteEpisode(2004, 1, missingInitial, null),
    null,
  );

  // Missing intermediate year-season (2003 omitted, unverified gap)
  const missingMiddle = [
    { season: 2002, episodes: 13 },
    { season: 2004, episodes: 51 },
  ];
  assert.equal(
    deriveSeriesAbsoluteEpisode(2004, 1, missingMiddle, narutoHit),
    null,
  );
  assert.equal(
    deriveSeriesAbsoluteEpisode(2004, 1, missingMiddle, { year: "2002" }),
    null,
  );

  // Legitimate hiatus year proven complete by exact series seasonCount + episodeCount
  assert.equal(
    deriveSeriesAbsoluteEpisode(2004, 1, missingMiddle, {
      year: "2002",
      seasonCount: 2,
      episodeCount: 64,
    }),
    14,
  );

  // Zero or missing episode count in a preceding season
  assert.equal(
    deriveSeriesAbsoluteEpisode(
      2003,
      1,
      [
        { season: 2002, episodes: 0 },
        { season: 2003, episodes: 51 },
      ],
      { year: "2002", seasonCount: 2 },
    ),
    null,
  );
  assert.equal(
    deriveSeriesAbsoluteEpisode(
      2003,
      1,
      [{ season: 2002 }, { season: 2003, episodes: 51 }],
      { year: "2002", seasonCount: 2 },
    ),
    null,
  );

  // Selected season absent from provider details
  assert.equal(deriveSeriesAbsoluteEpisode(2008, 1, naruto, narutoHit), null);

  // Incomplete provider metadata for an otherwise valid imported season
  assert.equal(
    deriveSeriesAbsoluteEpisode(2004, 1, [{ season: 2004, episodes: 51 }], {
      year: "2004",
      seasonCount: 6,
      episodeCount: 220,
    }),
    null,
  );
});

test("mismatchDialogEpisodeRangeConflict avoids cross-season false warnings while preserving genuine conflicts", () => {
  const jjkSeasons = [
    { season: 1, firstEpisode: 1, lastEpisode: 24, fileCount: 24 },
    { season: 2, firstEpisode: 1, lastEpisode: 23, fileCount: 23 },
    { season: 3, firstEpisode: 1, lastEpisode: 12, fileCount: 12 },
  ];
  // S01+S02+S03 with valid S03 (12 eps): MUST NOT compare S01's 24 against S03's 12
  assert.equal(
    mismatchDialogEpisodeRangeConflict({
      focusOnly: false,
      displaySeasons: jjkSeasons,
      imported: jjkSeasons[0],
      selectedSeason: 3,
      selectedEpisodeCount: 12,
    }),
    null,
  );
  // Absent S04 (12 eps) on multi-season library: omit unverified cross-season range warning (season mismatch remains)
  assert.equal(
    mismatchDialogEpisodeRangeConflict({
      focusOnly: false,
      displaySeasons: jjkSeasons,
      imported: jjkSeasons[0],
      selectedSeason: 4,
      selectedEpisodeCount: 12,
    }),
    null,
  );
  // Matching imported season exceeding its OWN provider limit: genuine conflict
  const s3Overflow = [
    jjkSeasons[0],
    jjkSeasons[1],
    { season: 3, firstEpisode: 1, lastEpisode: 15, fileCount: 15 },
  ];
  assert.deepEqual(
    mismatchDialogEpisodeRangeConflict({
      focusOnly: false,
      displaySeasons: s3Overflow,
      imported: s3Overflow[0],
      selectedSeason: 3,
      selectedEpisodeCount: 12,
    }),
    { lastEpisode: 15, season: 3 },
  );
  // Single-season import exceeding selected season limit: genuine conflict preserved
  assert.deepEqual(
    mismatchDialogEpisodeRangeConflict({
      focusOnly: false,
      displaySeasons: [jjkSeasons[0]],
      imported: jjkSeasons[0],
      selectedSeason: 3,
      selectedEpisodeCount: 12,
    }),
    { lastEpisode: 24, season: 1 },
  );
  // Focus-only mode never raises episode-range conflict
  assert.equal(
    mismatchDialogEpisodeRangeConflict({
      focusOnly: true,
      displaySeasons: [jjkSeasons[0]],
      imported: jjkSeasons[0],
      selectedSeason: 3,
      selectedEpisodeCount: 12,
    }),
    null,
  );
  // Year-based multi-season library selecting absent year season: no bogus cross-season warning
  const narutoSeasons = [
    { season: 2002, firstEpisode: 1, lastEpisode: 13, fileCount: 13 },
    { season: 2003, firstEpisode: 1, lastEpisode: 51, fileCount: 51 },
  ];
  assert.equal(
    mismatchDialogEpisodeRangeConflict({
      focusOnly: false,
      displaySeasons: narutoSeasons,
      imported: narutoSeasons[0],
      selectedSeason: 2007,
      selectedEpisodeCount: 10,
    }),
    null,
  );
});

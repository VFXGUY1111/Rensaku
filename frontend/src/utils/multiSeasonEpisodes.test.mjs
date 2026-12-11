import test from "node:test";
import assert from "node:assert/strict";
import {
  applyEpisodeTitlesBySeason,
  episodeMapsBySeason,
  defaultImportedSeason,
  detectedSeasonCounts,
  importedSeasonNumbers,
  seasonFocusKind,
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

import test from "node:test";
import assert from "node:assert/strict";
import { buildSeasonOverrideDetails } from "./seasonOverrideDetails.js";

test("builds invalid override details", () => {
  assert.deepEqual(
    buildSeasonOverrideDetails(
      [
        { included: true, episode: 10 },
        { included: true, episode: 13 },
      ],
      2,
      3,
      12,
    ),
    {
      importedSeason: 2,
      selectedSeason: 3,
      firstEpisode: 10,
      lastEpisode: 13,
      episodeCount: 12,
      selectedFileCount: 2,
      excessFileCount: 0,
      unavailableFirstEpisode: 13,
      unavailableLastEpisode: 13,
      maximumFirstEpisode: 9,
    },
  );
});

test("uses multi-episode ranges", () => {
  const value = buildSeasonOverrideDetails(
    [{ included: true, episode: 10, episodeEnd: 14 }],
    2,
    3,
    12,
  );
  assert.equal(value?.lastEpisode, 14);
  assert.equal(value?.maximumFirstEpisode, 8);
});

test("ignores excluded rows", () => {
  assert.equal(
    buildSeasonOverrideDetails(
      [
        { included: true, episode: 1 },
        { included: false, episode: 99 },
      ],
      2,
      3,
      12,
    ),
    null,
  );
});

test("reports excess selected files", () => {
  const rows = Array.from({ length: 14 }, (_, index) => ({
    included: true,
    episode: index + 1,
  }));
  const value = buildSeasonOverrideDetails(rows, 2, 3, 12);
  assert.equal(value?.selectedFileCount, 14);
  assert.equal(value?.excessFileCount, 2);
});

test("returns null without an invalid override", () => {
  const rows = [{ included: true, episode: 12 }];
  assert.equal(buildSeasonOverrideDetails(rows, 2, 2, 12), null);
  assert.equal(buildSeasonOverrideDetails(rows, 2, 3, 12), null);
  assert.equal(buildSeasonOverrideDetails([], 2, 3, 12), null);
  assert.equal(buildSeasonOverrideDetails(rows, 2, 3, 0), null);
});

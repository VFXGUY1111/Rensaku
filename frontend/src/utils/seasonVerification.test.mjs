import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEpisodeTitle,
  verifySeasonTitles,
} from "./seasonVerification.js";

test("normalizes punctuation and spacing", () => {
  assert.equal(
    normalizeEpisodeTitle("Hidden Inventory, Part 2"),
    "hidden inventory part 2",
  );
});

test("recommends a season only with strong evidence", () => {
  const imported = [1, 2, 3, 4, 5].map((number) => ({
    number,
    title: `Season Two Title ${number}`,
  }));
  const result = verifySeasonTitles(imported, [
    {
      season: 1,
      episodes: imported.map((episode) => ({
        ...episode,
        title: `Different ${episode.number}`,
      })),
    },
    { season: 2, episodes: imported },
  ]);
  assert.equal(result.recommendedSeason, 2);
  assert.equal(result.strongEvidence, true);
  assert.equal(result.confidence, 100);
});

test("does not recommend weak or tied evidence", () => {
  const weak = verifySeasonTitles(
    [{ number: 1, title: "Only One Title" }],
    [{ season: 2, episodes: [{ number: 1, title: "Only One Title" }] }],
  );
  assert.equal(weak.recommendedSeason, null);
  const imported = [1, 2, 3, 4].map((number) => ({
    number,
    title: `Shared Title ${number}`,
  }));
  const tied = verifySeasonTitles(imported, [
    { season: 1, episodes: imported },
    { season: 2, episodes: imported },
  ]);
  assert.equal(tied.recommendedSeason, null);
});

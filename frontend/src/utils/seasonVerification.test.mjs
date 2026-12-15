import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveAbsoluteEpisode,
  detectSeasonFromFilename,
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

test("derives absolute episode from complete prior regular seasons", () => {
  const details = [
    { season: 0, episodes: 8 },
    { season: 1, episodes: 25 },
    { season: 2, episodes: 12 },
    { season: 3, episodes: 22 },
    { season: 4, episodes: 30 },
  ];
  assert.equal(deriveAbsoluteEpisode(4, 1, details), 60);
  assert.equal(deriveAbsoluteEpisode(4, 27, details), 86);
});
test("does not derive from incomplete prior season counts", () => {
  assert.equal(
    deriveAbsoluteEpisode(4, 1, [
      { season: 1, episodes: 25 },
      { season: 3, episodes: 22 },
    ]),
    null,
  );
});

test("detects compact S04E01 and separated season filenames", () => {
  assert.equal(detectSeasonFromFilename("Attack on Titan - S04E01.mkv"), 4);
  assert.equal(detectSeasonFromFilename("Attack on Titan S04 E01.mkv"), 4);
  assert.equal(
    detectSeasonFromFilename("Attack on Titan Season 04 Episode 01.mkv"),
    4,
  );
});

test("does not mistake unrelated numbers for a season", () => {
  assert.equal(detectSeasonFromFilename("Attack on Titan - 60.mkv"), null);
});
test("detects 4-digit year-based season markers", () => {
  assert.equal(detectSeasonFromFilename("S1999E01 - I'm Luffy!.mkv"), 1999);
  assert.equal(
    detectSeasonFromFilename("S2002E01 - Enter Naruto Uzumaki!.mkv"),
    2002,
  );
  assert.equal(detectSeasonFromFilename("S2007E01 - Homecoming.mkv"), 2007);
});
test("does not fabricate absolute episodes from unverified year-based seasonDetails alone", () => {
  assert.equal(
    deriveAbsoluteEpisode(2004, 1, [
      { season: 2004, episodes: 51 },
      { season: 2005, episodes: 52 },
    ]),
    null,
  );
  assert.equal(
    deriveAbsoluteEpisode(2002, 1, [
      { season: 2002, episodes: 13 },
      { season: 2003, episodes: 51 },
    ]),
    null,
  );
});

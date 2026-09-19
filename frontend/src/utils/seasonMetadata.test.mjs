import test from "node:test";
import assert from "node:assert/strict";
import { buildSeasonMetadata } from "./seasonMetadata.js";

const show = {
  id: "42",
  title: "Jujutsu Kaisen",
  year: "2020",
  provider: "TVmaze",
  poster: "show.jpg",
  episodeCount: 47,
};

test("uses exact detected-season metadata without changing show identity", () => {
  const result = buildSeasonMetadata(show, {
    season: 2,
    year: "2023",
    episodes: 23,
    poster: "season-2.jpg",
  });
  assert.equal(result.title, "Jujutsu Kaisen");
  assert.equal(result.poster, "season-2.jpg");
  assert.equal(result.year, "2023");
  assert.equal(result.episodeCount, 23);
});

test("falls back to stable show artwork when seasonal artwork is absent", () => {
  const result = buildSeasonMetadata(show, {
    season: 3,
    year: "2026",
    episodes: 12,
  });
  assert.equal(result.poster, "show.jpg");
  assert.equal(result.year, "2026");
  assert.equal(result.episodeCount, 12);
});

test("returns null without a show", () => {
  assert.equal(buildSeasonMetadata(null, undefined), null);
});

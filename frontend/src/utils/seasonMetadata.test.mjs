import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSeasonMetadata,
  buildVerifiedSeasonMetadata,
  chooseVerifiedSeason,
  multiSeasonEpisodeRangeIssue,
  seasonEpisodeRangeIssue,
  seasonSelectionState,
} from "./seasonMetadata.js";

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

test("keeps full season list after mismatch decisions", () => {
  const seasons = [
    { season: 1, year: "2020", episodes: 24, poster: "s1.jpg" },
    { season: 2, year: "2023", episodes: 23, poster: "s2.jpg" },
    { season: 3, year: "2026", episodes: 12, poster: "s3.jpg" },
  ];
  const result = seasonSelectionState(show, seasons, 2);
  assert.equal(result.seasons.length, 3);
  assert.equal(result.selectedSeason, 2);
  assert.equal(result.selectedShow.poster, "s2.jpg");
  assert.equal(result.selectedShow.year, "2023");
  assert.equal(result.selectedShow.episodeCount, 23);
});

test("automatically selects a strongly verified season without explicit filename season", () => {
  const seasons = [
    { season: 1, episodes: 24 },
    { season: 2, episodes: 23 },
  ];
  assert.equal(
    chooseVerifiedSeason(seasons, null, {
      strongEvidence: true,
      recommendedSeason: 2,
    }),
    2,
  );
  assert.equal(
    chooseVerifiedSeason(
      seasons,
      { season: 1 },
      {
        strongEvidence: true,
        recommendedSeason: 2,
      },
    ),
    null,
  );
  assert.equal(
    chooseVerifiedSeason(seasons, null, {
      strongEvidence: false,
      recommendedSeason: 2,
    }),
    null,
  );
});

test("keeps main search identity while using verified season artwork", () => {
  const result = buildVerifiedSeasonMetadata(show, {
    season: 2,
    year: "2023",
    episodes: 23,
    poster: "season-2.jpg",
  });
  assert.equal(result.title, "Jujutsu Kaisen");
  assert.equal(result.year, "2023");
  assert.equal(result.episodeCount, 23);
  assert.equal(result.poster, "season-2.jpg");
});

test("uses stable show poster only when a season has no poster", () => {
  const withPoster = buildVerifiedSeasonMetadata(show, {
    season: 3,
    poster: "season-3.jpg",
  });
  const withoutPoster = buildVerifiedSeasonMetadata(show, { season: 3 });
  assert.equal(withPoster.poster, "season-3.jpg");
  assert.equal(withoutPoster.poster, "show.jpg");
});

test("blocks ranges beyond the selected season", () => {
  assert.equal(
    seasonEpisodeRangeIssue([{ episode: 15 }, { episode: 24 }], 12, 3),
    "The selected files exceed Season 3's 12 available episodes. Choose a valid first episode or another season.",
  );
  assert.equal(
    seasonEpisodeRangeIssue([{ episode: 1 }, { episode: 12 }], 12, 3),
    null,
  );
  assert.equal(
    seasonEpisodeRangeIssue([{ episode: 10, episodeEnd: 13 }], 12, 3),
    "The selected files exceed Season 3's 12 available episodes. Choose a valid first episode or another season.",
  );
  assert.equal(seasonEpisodeRangeIssue([{ episode: 99 }], 0, 3), null);
});

test("validates each detected season against its own provider limit", () => {
  assert.equal(
    multiSeasonEpisodeRangeIssue(
      [
        { episode: 24, detectedSeason: 1 },
        { episode: 23, detectedSeason: 2 },
      ],
      [
        { season: 1, episodes: 24 },
        { season: 2, episodes: 23 },
      ],
      2,
    ),
    null,
  );
});
test("validates folder-only season rows against their own provider episode limit", () => {
  assert.equal(
    multiSeasonEpisodeRangeIssue(
      [{ episode: 23, detectedSeason: 0, detectedFolderSeason: 2 }],
      [
        { season: 1, episodes: 12 },
        { season: 2, episodes: 23 },
      ],
      1,
    ),
    null,
  );
  assert.match(
    multiSeasonEpisodeRangeIssue(
      [{ episode: 13, detectedSeason: 0, detectedFolderSeason: 3 }],
      [
        { season: 1, episodes: 24 },
        { season: 3, episodes: 12 },
      ],
      1,
    ) || "",
    /Season 3/,
  );
});

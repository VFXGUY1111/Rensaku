import test from "node:test";
import assert from "node:assert/strict";
import {
  kitsuBaseTitle,
  kitsuSeasonNumber,
  relatedKitsuReleases,
  findKitsuReleaseForSeason,
} from "./kitsuReleaseVerification.js";

test("normalizes separate Kitsu release titles to the base show", () => {
  assert.equal(kitsuBaseTitle("Jujutsu Kaisen Season 2"), "Jujutsu Kaisen");
  assert.equal(
    kitsuBaseTitle("Jujutsu Kaisen Season 3: The Culling Game Part 1"),
    "Jujutsu Kaisen",
  );
});

test("parses season, ordinal, part, and cour numbers", () => {
  assert.equal(kitsuSeasonNumber("Show Season 2"), 2);
  assert.equal(kitsuSeasonNumber("Show 3rd Season"), 3);
  assert.equal(kitsuSeasonNumber("Show Part 2"), 2);
  assert.equal(kitsuSeasonNumber("Show Cour 2"), 2);
});

test("keeps unique related TV releases and excludes unrelated entries", () => {
  const hits = [
    { id: "1", title: "Jujutsu Kaisen", provider: "Kitsu", mediaType: "TV" },
    {
      id: "2",
      title: "Jujutsu Kaisen Season 2",
      provider: "Kitsu",
      mediaType: "TV",
    },
    {
      id: "2b",
      title: "Jujutsu Kaisen 2nd Season",
      provider: "Kitsu",
      mediaType: "TV",
    },
    {
      id: "m",
      title: "Jujutsu Kaisen 0",
      provider: "Kitsu",
      mediaType: "Movie",
    },
    {
      id: "x",
      title: "Different Show Season 2",
      provider: "Kitsu",
      mediaType: "TV",
    },
  ];
  assert.deepEqual(
    relatedKitsuReleases(hits, "Jujutsu Kaisen Season 2").map(
      ({ season, hit }) => [season, hit.id],
    ),
    [
      [1, "1"],
      [2, "2"],
    ],
  );
});

test("keeps future releases discoverable while selection can skip missing episode counts", () => {
  const hits = [
    {
      id: "s3",
      title: "Jujutsu Kaisen Season 3: The Culling Game Part 1",
      provider: "Kitsu",
      mediaType: "TV",
      episodeCount: 12,
    },
    {
      id: "s4",
      title: "Jujutsu Kaisen Season 4: The Culling Game Part 2",
      provider: "Kitsu",
      mediaType: "TV",
      episodeCount: 0,
    },
  ];
  const releases = relatedKitsuReleases(hits, hits[0].title);
  assert.deepEqual(
    releases.map(({ season, hit }) => [season, hit.episodeCount]),
    [
      [3, 12],
      [4, 0],
    ],
  );
  assert.deepEqual(
    releases
      .filter(({ hit }) => (hit.episodeCount ?? 0) > 0)
      .map(({ season }) => season),
    [3],
  );
});

test("resolves the exact Kitsu release for the imported season", () => {
  const hits = [
    {
      id: "s1",
      title: "Jujutsu Kaisen",
      provider: "Kitsu",
      mediaType: "TV",
      year: "2020",
      poster: "s1.jpg",
    },
    {
      id: "s2",
      title: "Jujutsu Kaisen Season 2",
      provider: "Kitsu",
      mediaType: "TV",
      year: "2023",
      poster: "s2.jpg",
    },
    {
      id: "s3",
      title: "Jujutsu Kaisen Season 3: The Culling Game Part 1",
      provider: "Kitsu",
      mediaType: "TV",
      year: "2026",
      poster: "s3.jpg",
    },
  ];

  assert.equal(findKitsuReleaseForSeason(hits, hits[2].title, 1)?.id, "s1");
  assert.equal(findKitsuReleaseForSeason(hits, hits[0].title, 2)?.id, "s2");
  assert.equal(findKitsuReleaseForSeason(hits, hits[1].title, 3)?.id, "s3");
  assert.equal(findKitsuReleaseForSeason(hits, hits[0].title, 4), null);
});

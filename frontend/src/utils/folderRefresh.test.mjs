import test from "node:test";
import assert from "node:assert/strict";
import {
  applyDetectedSubtitlePreference,
  mergeFolderRows,
  normalizeFolderPath,
} from "./folderRefresh.js";

test("normalizes Windows paths case-insensitively", () => {
  assert.equal(
    normalizeFolderPath("C:\\Anime\\Show E01.mkv"),
    "c:/anime/show e01.mkv",
  );
});

test("preserves checkbox and edited title state for unchanged files", () => {
  const current = [
    {
      original: "Show E01.mkv",
      newName: "Show S01 E01 - Custom title.mkv",
      fullPath: "C:\\Anime\\Show E01.mkv",
      included: false,
      episode: 1,
      detectedEpisode: 1,
      episodeTitle: "Custom title",
    },
  ];

  const scanned = [
    {
      original: "Show E01.mkv",
      newName: "Show E01.mkv",
      fullPath: "c:\\anime\\show e01.mkv",
      included: true,
      episode: 1,
      detectedEpisode: 1,
      episodeTitle: "Episode 1",
    },
  ];

  const merged = mergeFolderRows(current, scanned);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].included, false);
  assert.equal(merged[0].episodeTitle, "Custom title");
});

test("treats an externally renamed path as a new file", () => {
  const current = [
    {
      original: "Show E05 - Wrong.mkv.mkv",
      newName: "old preview.mkv",
      fullPath: "C:\\Anime\\Show E05 - Wrong.mkv.mkv",
      included: false,
      episode: 5,
      detectedEpisode: 5,
      episodeTitle: "Wrong mkv",
    },
  ];

  const scanned = [
    {
      original: "Show E05 - Correct.mkv",
      newName: "Show E05 - Correct.mkv",
      fullPath: "C:\\Anime\\Show E05 - Correct.mkv",
      included: true,
      episode: 5,
      detectedEpisode: 5,
      episodeTitle: "Correct",
    },
  ];

  const merged = mergeFolderRows(current, scanned);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].included, true);
  assert.equal(merged[0].episodeTitle, "Correct");
  assert.equal(merged[0].newName, "Show E05 - Correct.mkv");
});

test("adds new files and removes deleted files", () => {
  const current = [
    {
      original: "Deleted E01.mkv",
      newName: "Deleted E01.mkv",
      fullPath: "C:\\Anime\\Deleted E01.mkv",
      included: true,
      episode: 1,
      detectedEpisode: 1,
      episodeTitle: "Episode 1",
    },
  ];

  const scanned = [
    {
      original: "Added E02.mkv",
      newName: "Added E02.mkv",
      fullPath: "C:\\Anime\\Added E02.mkv",
      included: true,
      episode: 2,
      detectedEpisode: 2,
      episodeTitle: "Episode 2",
    },
  ];

  const merged = mergeFolderRows(current, scanned);

  assert.deepEqual(
    merged.map((row) => row.original),
    ["Added E02.mkv"],
  );
});

test("preserves matched subtitle sidecars during folder refresh", () => {
  const sidecar = {
    original: "Show S01E01_Track05.ass",
    newName: "Show S01E01.en.ass",
    fullPath: "C:\\Anime\\Show S01E01_Track05.ass",
    language: "en",
    matched: true,
  };
  const merged = mergeFolderRows(
    [
      {
        original: "Show S01E01.mkv",
        newName: "Show S01E01.mkv",
        fullPath: "C:\\Anime\\Show S01E01.mkv",
        included: true,
        episode: 1,
        subtitleSidecars: [sidecar],
      },
    ],
    [
      {
        original: "Show S01E01.mkv",
        newName: "Show S01E01.mkv",
        fullPath: "C:\\Anime\\Show S01E01.mkv",
        included: true,
        episode: 1,
      },
    ],
  );
  assert.equal(merged[0].subtitleSidecars[0].language, "en");
});

test("preserves ignored detected subtitles across refresh", () => {
  const refreshed = applyDetectedSubtitlePreference(
    [
      {
        fullPath: "C:\\Anime\\Show S01E01.mkv",
        subtitleSidecars: [
          {
            original: "Show S01E01.en.ass",
            fullPath: "C:\\Anime\\Show S01E01.en.ass",
            matched: true,
          },
        ],
      },
    ],
    true,
  );
  assert.deepEqual(refreshed[0].subtitleSidecars, []);
});

test("keeps detected subtitles when ignore preference is off", () => {
  const rows = [
    { fullPath: "show.mkv", subtitleSidecars: [{ original: "show.ass" }] },
  ];
  assert.equal(applyDetectedSubtitlePreference(rows, false), rows);
});

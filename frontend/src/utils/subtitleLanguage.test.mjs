import test from "node:test";
import assert from "node:assert/strict";
import { applySubtitleLanguage } from "./subtitleLanguage.js";

test("applies the selected language only to subtitles without one", () => {
  const rows = applySubtitleLanguage(
    [
      {
        newName: "Show - S01E01 - Pilot.mkv",
        subtitleSidecars: [
          {
            original: "Show S01E01_Track05.ass",
            language: "und",
            flags: "",
            matched: true,
          },
          {
            original: "Show S01E01.ja.srt",
            language: "ja",
            flags: "forced",
            matched: true,
          },
        ],
      },
    ],
    "en",
  );
  assert.equal(
    rows[0].subtitleSidecars[0].newName,
    "Show - S01E01 - Pilot.en.ass",
  );
  assert.equal(
    rows[0].subtitleSidecars[1].newName,
    "Show - S01E01 - Pilot.ja.forced.srt",
  );
});

test("applies language to subtitle-only rows", () => {
  const [row] = applySubtitleLanguage(
    [
      {
        original: "Show S01E01_Track05.ass",
        newName: "Show S01E01.und.ass",
        subtitleOnly: true,
        subtitleLanguage: "und",
        subtitleFlags: "",
      },
    ],
    "en",
  );
  assert.equal(row.newName, "Show S01E01.en.ass");
  assert.equal(row.subtitleLanguage, "en");
});

test("preserves valid custom language codes like it and pt-br", () => {
  const [videoRow, subtitleOnlyRow] = applySubtitleLanguage(
    [
      {
        newName: "Show - S01E01 - Pilot.mkv",
        subtitleSidecars: [
          {
            original: "Show S01E01.it.ass",
            language: "it",
            flags: "",
            matched: true,
          },
          {
            original: "Show S01E01.pt-br.srt",
            language: "pt-br",
            flags: "forced",
            matched: true,
          },
          {
            original: "Show S01E01_Track03.ass",
            language: "und",
            flags: "",
            matched: true,
          },
        ],
      },
      {
        original: "Show S01E02.pt-br.ass",
        newName: "Show S01E02.pt-br.ass",
        subtitleOnly: true,
        subtitleLanguage: "pt-br",
        subtitleFlags: "",
      },
    ],
    "en",
  );
  assert.deepEqual(
    videoRow.subtitleSidecars.map((s) => s.language),
    ["it", "pt-br", "en"],
  );
  assert.equal(
    videoRow.subtitleSidecars[1].newName,
    "Show - S01E01 - Pilot.pt-br.forced.srt",
  );
  assert.equal(subtitleOnlyRow.subtitleLanguage, "pt-br");
  assert.equal(subtitleOnlyRow.newName, "Show S01E02.pt-br.ass");
});

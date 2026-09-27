import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CUSTOM_TEMPLATE,
  DEFAULT_SPECIAL_TEMPLATE,
  DEFAULT_MOVIE_TEMPLATE,
  FILENAME_TOKEN_DETAILS,
  isCustomTemplateValid,
  renderTemplatePreview,
  templateValidationError,
} from "./filenameTemplate.js";
test("accepts advanced tokens", () =>
  assert.equal(
    isCustomTemplateValid(
      "custom",
      "{series_title} {year} {provider} {type} {language}.{extension}",
    ),
    true,
  ));
test("keeps legacy aliases", () =>
  assert.equal(
    isCustomTemplateValid("custom", "{title} {episodeTitle}"),
    true,
  ));
test("rejects bad tokens", () =>
  assert.match(templateValidationError("custom", "{bad}"), /Unsupported/));
test("renders padding", () =>
  assert.equal(
    renderTemplatePreview("{title} S{season:02}E{episode:03}.{extension}", {
      series_title: "JJK",
      season: 2,
      episode: 5,
      extension: "mkv",
    }),
    "JJK S02E005.mkv",
  ));

test("describes advanced tokens", () => {
  const year = FILENAME_TOKEN_DETAILS.find(({ token }) => token === "{year}");
  const legacy = FILENAME_TOKEN_DETAILS.find(
    ({ token }) => token === "{title}",
  );
  assert.deepEqual(year, {
    token: "{year}",
    description: "Release year from selected metadata",
    example: "2023",
  });
  assert.match(legacy?.description ?? "", /Legacy alias/);
});

test("provides the label-matching default for series", () => {
  assert.equal(
    DEFAULT_CUSTOM_TEMPLATE,
    "{series_title} S{season:02} E{episode:02} - {episode_title}",
  );
});
test("provides a dedicated default for specials", () => {
  assert.equal(
    DEFAULT_SPECIAL_TEMPLATE,
    "{series_title} - Special {episode:02} - {episode_title}",
  );
});

test("provides a dedicated default for movies", () => {
  assert.equal(DEFAULT_MOVIE_TEMPLATE, "{series_title} ({year})");
});

test("renders verified absolute episode padding", () => {
  assert.equal(
    renderTemplatePreview("{title} - {absolute_episode:03}", {
      series_title: "AOT",
      absolute_episode: 86,
    }),
    "AOT - 086",
  );
});

test("uses continuous absolute numbering for seasonless preset semantics", () => {
  assert.equal(
    renderTemplatePreview(
      "{series_title} - {absolute_episode:02} - {episode_title}",
      {
        series_title: "Attack on Titan",
        absolute_episode: 60,
        episode_title: "Other Side of the Sea",
      },
    ),
    "Attack on Titan - 60 - Other Side of the Sea",
  );
});

test("preserves ranges parts and versions in rendered filenames", () => {
  assert.equal(
    renderTemplatePreview(
      "S{season:02}E{episode:02}-{episode_end:02}{episode_part}{version}",
      {
        season: 1,
        episode: 1,
        episode_end: 3,
        episode_part: "a",
        version: "v2",
      },
    ),
    "S01E01-03av2",
  );
});

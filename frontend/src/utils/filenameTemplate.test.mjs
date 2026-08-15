import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CUSTOM_TEMPLATE,
  isCustomTemplateValid,
  safeTemplatePreview,
} from "./filenameTemplate.js";

test("defines the shared default custom template", () => {
  assert.equal(
    DEFAULT_CUSTOM_TEMPLATE,
    "{title} S{season} E{episode} - {episodeTitle}",
  );
});

test("rejects only an empty active custom template", () => {
  assert.equal(isCustomTemplateValid("custom", "   "), false);
  assert.equal(isCustomTemplateValid("custom", DEFAULT_CUSTOM_TEMPLATE), true);
  assert.equal(isCustomTemplateValid("preset", ""), true);
});

test("keeps preview safe when custom input is empty", () => {
  assert.equal(safeTemplatePreview("custom", "", "Current filename"), "Current filename");
});

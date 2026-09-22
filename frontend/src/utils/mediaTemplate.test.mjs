import test from "node:test";
import assert from "node:assert/strict";
import { filenameTemplateKind } from "./mediaTemplate.js";

test("classifies special release types", () => {
  for (const value of [
    "Special",
    "TV Special",
    "OVA",
    "Original Video Animation",
  ]) {
    assert.equal(filenameTemplateKind(value, "Anime"), "special");
  }
});

test("classifies movie release types", () => {
  for (const value of ["Movie", "Film"])
    assert.equal(filenameTemplateKind(value, ""), "movie");
});
test("keeps series, web releases, and unknown values on the series template", () => {
  for (const value of ["TV", "TV Series", "ONA", "Web", ""])
    assert.equal(filenameTemplateKind(value, ""), "series");
});

test("uses content type only when it identifies a special", () => {
  assert.equal(filenameTemplateKind("", "TV Special"), "special");
  assert.equal(filenameTemplateKind("", "Anime"), "series");
});

test("special classification takes priority over movie", () => {
  assert.equal(filenameTemplateKind("Movie", "TV Special"), "special");
});

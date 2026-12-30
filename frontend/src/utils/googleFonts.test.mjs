import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_APP_FONT,
  GOOGLE_FONTS_STORAGE_KEY,
  GOOGLE_FONT_LINK_ID,
  GOOGLE_FONT_ORIGINS_STORAGE_KEY,
  GOOGLE_FONT_PREVIEW_LINK_ID,
  areFontOriginsEqual,
  buildGoogleFontStylesheetUrl,
  doesFontFaceMatchFamily,
  encodeGoogleFontFamilyParam,
  filterFontOriginsForList,
  formatCssFontStack,
  hasBalancedParentheses,
  isSafeFontFamilyName,
  loadAndVerifyGoogleFontPreview,
  mergeUniqueFontList,
  normalizeFontFamilyName,
  parseGoogleFontFamilyFromUrl,
  parseStoredFontList,
  parseStoredFontOrigins,
  removeFontFromList,
  removeGoogleFontPreviewLink,
  resolveFontSource,
  shouldLoadGoogleFontStylesheet,
  syncGoogleFontStylesheetLink,
} from "./googleFonts.js";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

function createFakeDocument({ onHref, fontLoad } = {}) {
  const headChildren = [];
  const requested = [];
  const createElement = (tag) => {
    let hrefValue = "";
    const el = {
      tag,
      id: "",
      rel: "",
      dataset: {},
      onload: null,
      onerror: null,
      hrefAssignments: 0,
      get href() {
        return hrefValue;
      },
      set href(next) {
        hrefValue = next;
        this.hrefAssignments += 1;
        requested.push(next);
        if (onHref) {
          queueMicrotask(() => onHref(el, next));
        }
      },
      getAttribute(name) {
        return name === "href" ? hrefValue || null : null;
      },
      remove() {
        const index = headChildren.indexOf(this);
        if (index >= 0) headChildren.splice(index, 1);
      },
    };
    return el;
  };
  return {
    requested,
    head: {
      children: headChildren,
      appendChild(el) {
        headChildren.push(el);
      },
    },
    createElement,
    getElementById(id) {
      return headChildren.find((el) => el.id === id) || null;
    },
    fonts: fontLoad ? { load: fontLoad } : undefined,
  };
}

test("parseGoogleFontFamilyFromUrl accepts valid specimen and selection URLs including trailing subpath slash and axis suffixes", () => {
  assert.equal(
    parseGoogleFontFamilyFromUrl("https://fonts.google.com/specimen/Fira+Code"),
    "Fira Code",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/specimen/Fira+Code/",
    ),
    "Fira Code",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/specimen/Fira+Code/about",
    ),
    "Fira Code",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/specimen/Fira+Code/about/",
    ),
    "Fira Code",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/specimen/Fira+Code/glyphs?query=fira",
    ),
    "Fira Code",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/specimen/Fira%20Code#specimen",
    ),
    "Fira Code",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/specimen/Noto+Sans+日本語",
    ),
    "Noto Sans 日本語",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/specimen/Noto+Sans+%E6%97%A5%E6%9C%AC%E8%AA%9E",
    ),
    "Noto Sans 日本語",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl("https://fonts.google.com/specimen/M+PLUS+1p"),
    "M PLUS 1p",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/selection?family=Roboto:wght@400;700",
    ),
    "Roboto",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/selection?family=Open+Sans:ital,wght@0,300..800;1,300..800&preview.text=hello",
    ),
    "Open Sans",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/selection?family=Roboto+Flex:opsz,wdth,wght@8..144,25..151,100..1000",
    ),
    "Roboto Flex",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/selection?family=Cinzel:slnt@-10..0",
    ),
    "Cinzel",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/selection?family=Roboto+Mono%3Awght%40400%3B700",
    ),
    "Roboto Mono",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/selection?family=A%27B+(C)",
    ),
    "A'B (C)",
  );
  assert.equal(
    parseGoogleFontFamilyFromUrl(
      "https://fonts.google.com/selection?family=M%2BPLUS%2B1p",
    ),
    "M+PLUS+1p",
  );
});

test("parseGoogleFontFamilyFromUrl rejects invalid schemes, hosts, paths, unbalanced parens, encodings, injections, and lengths", () => {
  const invalidUrls = [
    "",
    "Fira Code",
    "http://fonts.google.com/specimen/Fira+Code",
    "https://evil.fonts.google.com/specimen/Fira+Code",
    "https://fonts.google.com:8443/specimen/Fira+Code",
    "https://user:pass@fonts.google.com/specimen/Fira+Code",
    "https://fonts.google.com/specimen/",
    "https://fonts.google.com/specimen//about",
    "https://fonts.google.com/specimen/Fira+Code/about/extra",
    "https://fonts.google.com/specimen/Fira+Code/invalid/",
    "https://fonts.google.com/specimen/%E0%A4%A",
    "https://fonts.google.com/specimen/Caveat+(orghghghgh",
    "https://fonts.google.com/specimen/Caveat+()",
    "https://fonts.google.com/specimen/Caveat)Bad",
    "https://fonts.google.com/specimen/Fira+Code:wght@400;700",
    "https://fonts.google.com/specimen/Fira%2FCode",
    "https://fonts.google.com/specimen/Fira%5CCode",
    "https://fonts.google.com/selection",
    "https://fonts.google.com/selectionfoo?family=Roboto",
    "https://fonts.google.com/selection?family=",
    "https://fonts.google.com/selection?family=%E0%A4%A",
    "https://fonts.google.com/selection?family=Roboto&family=Inter",
    "https://fonts.google.com/selection?family=Roboto:bad=1",
    "https://fonts.google.com/selection?family=Roboto+Mono%3Awght%40400%3B700%26evil%3D1",
    "https://fonts.google.com/selection?family=Bad%0AFamily",
    "https://fonts.google.com/selection?family=Roboto%22%3Bevil",
    "https://fonts.google.com/selection?family=...",
    "https://fonts.google.com/specimen/" + "A".repeat(81),
    "https://fonts.google.com/specimen/Fira+Code?pad=" + "x".repeat(520),
  ];

  for (const url of invalidUrls) {
    assert.equal(
      parseGoogleFontFamilyFromUrl(url),
      null,
      `Expected URL to be rejected: ${url}`,
    );
  }
});

test("balanced parentheses, safe encoding, weighted/weightless URLs, and safe CSS stack formatting", () => {
  assert.equal(hasBalancedParentheses("Caveat (orghghghgh"), false);
  assert.equal(hasBalancedParentheses("Foo)Bar"), false);
  assert.equal(hasBalancedParentheses("Foo ()"), false);
  assert.equal(hasBalancedParentheses("A'B (C)"), true);
  assert.equal(hasBalancedParentheses("Font (Var (2))"), true);
  assert.equal(normalizeFontFamilyName("  Fira   Code  "), "Fira Code");
  assert.equal(isSafeFontFamilyName("Noto Sans 日本語"), true);
  assert.equal(isSafeFontFamilyName("Font’s Name (2)"), true);
  assert.equal(isSafeFontFamilyName("Caveat (orghghghgh"), false);
  assert.equal(isSafeFontFamilyName("..."), false);
  assert.equal(isSafeFontFamilyName('Bad"Font'), false);
  assert.equal(isSafeFontFamilyName("Bad\\Font"), false);

  assert.equal(encodeGoogleFontFamilyParam("M PLUS 1p"), "M+PLUS+1p");
  assert.equal(
    buildGoogleFontStylesheetUrl("Fira Code"),
    "https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&display=swap",
  );
  assert.equal(
    buildGoogleFontStylesheetUrl("Noto Sans 日本語"),
    "https://fonts.googleapis.com/css2?family=Noto+Sans+%E6%97%A5%E6%9C%AC%E8%AA%9E:wght@400;500;600;700&display=swap",
  );
  assert.equal(
    buildGoogleFontStylesheetUrl("A'B (C)+D"),
    "https://fonts.googleapis.com/css2?family=A%27B+%28C%29%2BD:wght@400;500;600;700&display=swap",
  );
  assert.equal(
    buildGoogleFontStylesheetUrl("Space Mono", { includeWeights: false }),
    "https://fonts.googleapis.com/css2?family=Space+Mono&display=swap",
  );
  assert.equal(
    buildGoogleFontStylesheetUrl("Noto Sans 日本語", { includeWeights: false }),
    "https://fonts.googleapis.com/css2?family=Noto+Sans+%E6%97%A5%E6%9C%AC%E8%AA%9E&display=swap",
  );
  assert.equal(buildGoogleFontStylesheetUrl("Roboto:wght@400;700"), null);
  assert.equal(buildGoogleFontStylesheetUrl("Roboto&display=block"), null);
  assert.equal(buildGoogleFontStylesheetUrl("Roboto#fragment"), null);
  assert.equal(buildGoogleFontStylesheetUrl('Roboto";url(evil)'), null);
  assert.equal(buildGoogleFontStylesheetUrl("Caveat (bad"), null);

  assert.equal(
    formatCssFontStack("Fira Code"),
    '"Fira Code", "Inter", "Segoe UI Variable", "Segoe UI", sans-serif',
  );
  assert.equal(
    formatCssFontStack('Unsafe"Font;color:red'),
    `"${DEFAULT_APP_FONT}", "Inter", "Segoe UI Variable", "Segoe UI", sans-serif`,
  );
  assert.equal(
    formatCssFontStack(""),
    `"${DEFAULT_APP_FONT}", "Inter", "Segoe UI Variable", "Segoe UI", sans-serif`,
  );
});

test("stored font list, removal helper, and origin map resist corruption, duplicates, and prototype pollution", () => {
  assert.deepEqual(parseStoredFontList("{broken"), []);
  assert.deepEqual(parseStoredFontList("123"), []);
  assert.deepEqual(parseStoredFontList(null), []);
  assert.deepEqual(
    parseStoredFontList([
      "Fira Code",
      42,
      "fira code",
      "Bad;Font",
      "Caveat (orghghghgh",
      "  Cascadia   Mono  ",
      "...",
    ]),
    ["Fira Code", "Cascadia Mono"],
  );
  assert.deepEqual(
    mergeUniqueFontList(["LegacyFont"], ["legacyfont", "Fira Code"]),
    ["LegacyFont", "Fira Code"],
  );
  assert.deepEqual(
    removeFontFromList(["Caveat", "Caveat (Bad)", "Cabin"], "caveat (bad)"),
    ["Caveat", "Cabin"],
  );

  assert.deepEqual(parseStoredFontOrigins("{broken"), {});
  assert.deepEqual(parseStoredFontOrigins('["Fira Code"]'), {});
  const cleaned = parseStoredFontOrigins(
    '{"Fira Code":"google","Cascadia Mono":"local","__proto__":"google","constructor":"google","prototype":"local","Bad":"cdn","Bad;Name":"google"}',
  );
  assert.deepEqual(cleaned, {
    "fira code": "google",
    "cascadia mono": "local",
  });
  assert.equal(
    Object.prototype.hasOwnProperty.call(cleaned, "constructor"),
    false,
  );
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(
    areFontOriginsEqual(
      { "fira code": "google", "cascadia mono": "local" },
      { "cascadia mono": "local", "fira code": "google" },
    ),
    true,
  );
  assert.equal(
    areFontOriginsEqual({ "fira code": "google" }, { "fira code": "local" }),
    false,
  );
  assert.equal(GOOGLE_FONTS_STORAGE_KEY, "aniloom-added-fonts");
  assert.equal(GOOGLE_FONT_ORIGINS_STORAGE_KEY, "aniloom-font-origins");
});

test("font origin classification preserves privacy, case-insensitive bundled lookup, removal cleanup, and backup restore", () => {
  const bundled = new Set(["Google Sans", "Inter", "Poppins"]);
  const persistedOrigins = parseStoredFontOrigins(
    JSON.stringify({
      "Fira Code": "google",
      "Cascadia Mono": "local",
    }),
  );

  assert.equal(
    resolveFontSource({
      selected: "poppins",
      bundledGoogleFonts: bundled,
      fontOrigins: persistedOrigins,
    }),
    "bundled-google",
  );
  assert.equal(
    shouldLoadGoogleFontStylesheet({
      selected: "poppins",
      bundledGoogleFonts: bundled,
      fontOrigins: persistedOrigins,
    }),
    true,
  );
  assert.equal(
    resolveFontSource({
      selected: "Fira Code",
      bundledGoogleFonts: bundled,
      fontOrigins: persistedOrigins,
    }),
    "added-google",
  );
  assert.equal(
    shouldLoadGoogleFontStylesheet({
      selected: "Fira Code",
      bundledGoogleFonts: bundled,
      fontOrigins: persistedOrigins,
    }),
    true,
  );
  assert.equal(
    resolveFontSource({
      selected: "Cascadia Mono",
      bundledGoogleFonts: bundled,
      fontOrigins: persistedOrigins,
    }),
    "added-local",
  );
  assert.equal(
    shouldLoadGoogleFontStylesheet({
      selected: "Cascadia Mono",
      bundledGoogleFonts: bundled,
      fontOrigins: persistedOrigins,
    }),
    false,
  );
  assert.equal(
    resolveFontSource({
      selected: "Unknown Legacy Font",
      bundledGoogleFonts: bundled,
      fontOrigins: persistedOrigins,
    }),
    "unknown-legacy",
  );
  assert.equal(
    shouldLoadGoogleFontStylesheet({
      selected: "Unknown Legacy Font",
      bundledGoogleFonts: bundled,
      fontOrigins: persistedOrigins,
    }),
    false,
  );

  // Simulated removal + Cancel/Save origin cleanup
  const afterRemove = removeFontFromList(
    ["Fira Code", "Cascadia Mono"],
    "Fira Code",
  );
  assert.deepEqual(afterRemove, ["Cascadia Mono"]);
  assert.deepEqual(filterFontOriginsForList(persistedOrigins, afterRemove), {
    "cascadia mono": "local",
  });

  // Backup restore on a fresh machine keeps unknown backup fonts offline
  const backupAddedFonts = parseStoredFontList([
    "Fira Code",
    "Cascadia Mono",
    "BackupOnlyFont",
  ]);
  const freshOrigins = filterFontOriginsForList({}, backupAddedFonts);
  assert.deepEqual(freshOrigins, {});
  assert.equal(
    shouldLoadGoogleFontStylesheet({
      selected: "BackupOnlyFont",
      bundledGoogleFonts: bundled,
      fontOrigins: freshOrigins,
    }),
    false,
  );

  // Backup restore on the same machine preserves verified origins and drops stale keys
  const sameMachineOrigins = filterFontOriginsForList(
    { ...persistedOrigins, "removed font": "google" },
    backupAddedFonts,
  );
  assert.deepEqual(sameMachineOrigins, {
    "fira code": "google",
    "cascadia mono": "local",
  });
  assert.equal(
    shouldLoadGoogleFontStylesheet({
      selected: "Fira Code",
      bundledGoogleFonts: bundled,
      fontOrigins: sameMachineOrigins,
    }),
    true,
  );
  assert.equal(
    shouldLoadGoogleFontStylesheet({
      selected: "BackupOnlyFont",
      bundledGoogleFonts: bundled,
      fontOrigins: sameMachineOrigins,
    }),
    false,
  );
});

test("syncGoogleFontStylesheetLink handles reuse, noop, rapid switching, weightless fallback, and removal", async () => {
  const doc = createFakeDocument();
  const firaUrl = buildGoogleFontStylesheetUrl("Fira Code");
  const notoUrl = buildGoogleFontStylesheetUrl("Noto Sans 日本語");
  const robotoSlabUrl = buildGoogleFontStylesheetUrl("Roboto Slab");

  assert.equal(syncGoogleFontStylesheetLink(doc, null), "noop");
  assert.equal(syncGoogleFontStylesheetLink(doc, firaUrl), "created");
  assert.equal(doc.head.children.length, 1);

  const link = doc.getElementById(GOOGLE_FONT_LINK_ID);
  assert.ok(link);
  assert.equal(link.hrefAssignments, 1);
  assert.equal(syncGoogleFontStylesheetLink(doc, firaUrl), "unchanged");
  assert.equal(link.hrefAssignments, 1);
  assert.equal(syncGoogleFontStylesheetLink(doc, notoUrl), "updated");
  assert.equal(syncGoogleFontStylesheetLink(doc, robotoSlabUrl), "updated");
  assert.equal(doc.head.children.length, 1);
  assert.equal(link.href, robotoSlabUrl);
  assert.equal(link.hrefAssignments, 3);
  assert.equal(
    syncGoogleFontStylesheetLink(doc, "https://evil.example/css2?family=Foo"),
    "removed",
  );
  assert.equal(doc.head.children.length, 0);

  // One-shot weightless onerror fallback
  const fbDoc = createFakeDocument({
    onHref(el, url) {
      if (url.includes(":wght@")) el.onerror?.();
    },
  });
  const weighted = buildGoogleFontStylesheetUrl("Space Mono", {
    includeWeights: true,
  });
  const weightless = buildGoogleFontStylesheetUrl("Space Mono", {
    includeWeights: false,
  });
  assert.equal(
    syncGoogleFontStylesheetLink(fbDoc, weighted, GOOGLE_FONT_LINK_ID, {
      fallbackHref: weightless,
    }),
    "created",
  );
  await new Promise((r) => queueMicrotask(() => queueMicrotask(r)));
  assert.equal(fbDoc.head.children.length, 1);
  assert.deepEqual(fbDoc.requested, [weighted, weightless]);
  assert.equal(
    syncGoogleFontStylesheetLink(fbDoc, weighted, GOOGLE_FONT_LINK_ID, {
      fallbackHref: weightless,
    }),
    "unchanged",
  );
  assert.equal(syncGoogleFontStylesheetLink(fbDoc, null), "removed");
  assert.equal(fbDoc.head.children.length, 0);
});

test("loadAndVerifyGoogleFontPreview verifies FontFace load, retries weightless, rejects mismatches, and cancels stale requests", async () => {
  assert.equal(
    doesFontFaceMatchFamily({ family: '"Caveat"', status: "loaded" }, "caveat"),
    true,
  );
  assert.equal(
    doesFontFaceMatchFamily({ family: '"Inter"', status: "loaded" }, "Caveat"),
    false,
  );
  assert.equal(
    doesFontFaceMatchFamily({ family: '"Caveat"', status: "error" }, "Caveat"),
    false,
  );

  const fallbackDoc = createFakeDocument({
    onHref(el, url) {
      if (url.includes(":wght@")) el.onerror?.();
      else el.onload?.();
    },
    fontLoad: async () => [{ family: '"Pacifico"', status: "loaded" }],
  });
  const okRes = await loadAndVerifyGoogleFontPreview({
    doc: fallbackDoc,
    family: "Pacifico",
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.usedFallback, true);
  assert.equal(fallbackDoc.requested.length, 2);
  assert.ok(fallbackDoc.getElementById(GOOGLE_FONT_PREVIEW_LINK_ID));
  assert.equal(removeGoogleFontPreviewLink(fallbackDoc), true);
  assert.equal(fallbackDoc.head.children.length, 0);

  const mismatchDoc = createFakeDocument({
    onHref(el) {
      el.onload?.();
    },
    fontLoad: async () => [{ family: '"Inter"', status: "loaded" }],
  });
  const badRes = await loadAndVerifyGoogleFontPreview({
    doc: mismatchDoc,
    family: "DefinitelyFakeFont",
  });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, "mismatch");
  assert.equal(mismatchDoc.head.children.length, 0);

  let stale = false;
  const staleDoc = createFakeDocument({
    onHref(el) {
      stale = true;
      el.onload?.();
    },
    fontLoad: async () => [{ family: '"Caveat"', status: "loaded" }],
  });
  const staleRes = await loadAndVerifyGoogleFontPreview({
    doc: staleDoc,
    family: "Caveat",
    isStale: () => stale,
  });
  assert.equal(staleRes.ok, false);
  assert.equal(staleRes.status, "stale");
});

test("AddFontDialog, GeneralSettingsTab, SettingsDialog, and App.tsx wire preview, verification, removal, and safe fallback contracts", () => {
  const afd = read("../components/settings/AddFontDialog.tsx");
  assert.match(afd, /GOOGLE_FONT_PREVIEW_LINK_ID/);
  assert.match(afd, /loadAndVerifyGoogleFontPreview\(/);
  assert.match(afd, /removeGoogleFontPreviewLink\(/);
  assert.match(afd, /const PREVIEW_DEBOUNCE_MS = 350;/);
  assert.match(afd, /formatCssFontStack\(previewFontFamily\)/);
  assert.match(afd, /disabled=\{!canAdd\}/);
  assert.doesNotMatch(afd, /fontFamily:\s*`"\$\{previewFont\}"/);

  const gst = read("../components/settings/GeneralSettingsTab.tsx");
  assert.match(gst, /aria-label="Added fonts"/);
  assert.match(gst, /aria-label=\{`Remove font \$\{font\}`\}/);
  assert.match(gst, /formatCssFontStack\(draft\.font\)/);
  assert.doesNotMatch(gst, /Fonts are loaded from Windows\./);
  assert.doesNotMatch(gst, /\bw-\[18px\]!/);
  assert.doesNotMatch(gst, /previewTimer = \{ current: 0 \};/);
  assert.match(gst, /useRef<number \| null>\(null\)/);
  assert.match(gst, /useEffect\(\(\) => clearPreviewTimer, \[\]\);/);
  assert.match(gst, /window\.clearTimeout\(previewTimer\.current\);/);

  const sd = read("../components/SettingsDialog.tsx");
  assert.match(sd, /onRemoveFont: \(font: string\) => void;/);
  assert.match(sd, /addedFonts=\{p\.addedFonts\}/);
  assert.match(sd, /onRemoveFont=\{p\.onRemoveFont\}/);

  const app = read("../App.tsx");
  assert.doesNotMatch(
    app,
    /if\s*\(\s*!selected\s*\|\|\s*!googleFontFamilies\.has\(selected\)\s*\)\s*return;/,
  );
  assert.doesNotMatch(
    app,
    /JSON\.parse\(\s*localStorage\.getItem\("aniloom-added-fonts"\)/,
  );
  assert.doesNotMatch(app, /!isInstalledFontFamily\(/);
  assert.doesNotMatch(app, /decodeURIComponent\(\s*match\[1\]/);
  assert.match(app, /parseGoogleFontFamilyFromUrl\(/);
  assert.match(app, /shouldLoadGoogleFontStylesheet\(/);
  assert.match(app, /buildGoogleFontStylesheetUrl\(/);
  assert.match(app, /parseStoredFontList\(/);
  assert.match(app, /parseStoredFontOrigins\(/);
  assert.match(app, /filterFontOriginsForList\(/);
  assert.match(app, /areFontOriginsEqual\(/);
  assert.match(app, /formatCssFontStack\(/);
  assert.match(app, /GOOGLE_FONT_ORIGINS_STORAGE_KEY/);
  assert.match(app, /GOOGLE_FONTS_STORAGE_KEY/);
  assert.match(app, /removeFontFromList\(/);
  assert.match(app, /function removeAddedFont\(/);
  assert.match(app, /onRemoveFont=\{removeAddedFont\}/);
  assert.match(app, /active\.customFont \|\| ""/);
  assert.match(
    app,
    /syncGoogleFontStylesheetLink\(\s*document,\s*activeGoogleFontUrl,\s*undefined,\s*\{\s*fallbackHref:\s*activeGoogleFontFallbackUrl,?\s*\},?\s*\)/,
  );
});

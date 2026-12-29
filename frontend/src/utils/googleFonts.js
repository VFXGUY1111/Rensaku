export const GOOGLE_FONTS_STORAGE_KEY = "aniloom-added-fonts";
export const GOOGLE_FONT_ORIGINS_STORAGE_KEY = "aniloom-font-origins";
export const GOOGLE_FONT_LINK_ID = "aniloom-google-font";
export const GOOGLE_FONT_PREVIEW_LINK_ID = "aniloom-google-font-preview";
export const DEFAULT_APP_FONT = "Google Sans";
export const DEFAULT_APP_FONT_FALLBACKS = Object.freeze([
  "Inter",
  "Segoe UI Variable",
  "Segoe UI",
  "sans-serif",
]);

const MAX_FONT_FAMILY_LENGTH = 80;
const MAX_STORED_FONTS = 200;
const SAFE_FONT_FAMILY_RE = /^[\p{L}\p{N} ._'’()+-]+$/u;
const HAS_ALNUM_RE = /[\p{L}\p{N}]/u;
const CSS2_AXIS_SUFFIX_RE = /:[A-Za-z]{4}(?:,[A-Za-z]{4})*@[0-9.,;-]+$/;
const VALID_SPECIMEN_SUBPATHS = new Set([
  "about",
  "glyphs",
  "license",
  "tester",
  "pairings",
  "styles",
]);
const GENERIC_CSS_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
]);
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function normalizeFontFamilyName(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/ +/g, " ");
}

function normalizeFamilyKey(value) {
  return normalizeFontFamilyName(value).toLowerCase();
}

export function hasBalancedParentheses(value) {
  if (typeof value !== "string") return false;
  let depth = 0;
  let prev = "";
  for (const ch of value) {
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      if (prev === "(" || depth === 0) return false;
      depth -= 1;
    }
    prev = ch;
  }
  return depth === 0;
}

export function isSafeFontFamilyName(value) {
  const family = normalizeFontFamilyName(value);
  if (!family || family.length > MAX_FONT_FAMILY_LENGTH) return false;
  if (!HAS_ALNUM_RE.test(family)) return false;
  if (!hasBalancedParentheses(family)) return false;
  return SAFE_FONT_FAMILY_RE.test(family);
}

function decodeFormComponentStrict(raw) {
  if (typeof raw !== "string" || !raw) return null;
  try {
    return decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    return null;
  }
}

function extractRawSelectionFamilyValues(search) {
  const rawQuery = search.startsWith("?") ? search.slice(1) : search;
  if (!rawQuery) return [];
  const values = [];
  for (const part of rawQuery.split("&")) {
    if (!part) continue;
    const eqIdx = part.indexOf("=");
    const rawKey = eqIdx >= 0 ? part.slice(0, eqIdx) : part;
    const decodedKey = decodeFormComponentStrict(rawKey);
    if (decodedKey === "family") {
      values.push(eqIdx >= 0 ? part.slice(eqIdx + 1) : "");
    }
  }
  return values;
}

export function parseGoogleFontFamilyFromUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "fonts.google.com" ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== ""
  ) {
    return null;
  }

  let rawFamily = "";
  let allowAxisSuffix = false;

  if (parsed.pathname.startsWith("/specimen/")) {
    const rest = parsed.pathname.slice("/specimen/".length);
    const segments = rest.split("/");
    if (segments.length === 3 && segments[2] === "") {
      segments.pop();
    }
    if (!segments[0]) return null;
    if (segments.length > 2) return null;
    if (
      segments.length === 2 &&
      segments[1] !== "" &&
      !VALID_SPECIMEN_SUBPATHS.has(segments[1].toLowerCase())
    ) {
      return null;
    }
    rawFamily = segments[0];
    allowAxisSuffix = false;
  } else if (
    parsed.pathname === "/selection" ||
    parsed.pathname === "/selection/"
  ) {
    const rawValues = extractRawSelectionFamilyValues(parsed.search);
    if (rawValues.length !== 1 || !rawValues[0]) return null;
    rawFamily = rawValues[0];
    allowAxisSuffix = true;
  } else {
    return null;
  }

  const decoded = decodeFormComponentStrict(rawFamily);
  if (decoded === null) return null;

  const candidate = allowAxisSuffix
    ? decoded.replace(CSS2_AXIS_SUFFIX_RE, "")
    : decoded;
  const normalized = normalizeFontFamilyName(candidate);
  if (!isSafeFontFamilyName(normalized)) return null;
  return normalized;
}

export function encodeGoogleFontFamilyParam(family) {
  const normalized = normalizeFontFamilyName(family);
  if (!isSafeFontFamilyName(normalized)) return null;
  return encodeURIComponent(normalized)
    .replace(/%20/g, "+")
    .replace(/'/g, "%27")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29");
}

export function buildGoogleFontStylesheetUrl(
  family,
  { includeWeights = true } = {},
) {
  const normalized = normalizeFontFamilyName(family);
  if (!isSafeFontFamilyName(normalized)) return null;
  const encodedFamily = encodeGoogleFontFamilyParam(normalized);
  if (!encodedFamily) return null;

  const familySpec = includeWeights
    ? `${encodedFamily}:wght@400;500;600;700`
    : encodedFamily;
  const expectedParam = includeWeights
    ? `${normalized}:wght@400;500;600;700`
    : normalized;

  const base = new URL("https://fonts.googleapis.com/css2");
  base.searchParams.set("display", "swap");
  const candidate = `${base.origin}${base.pathname}?family=${familySpec}&${base.searchParams.toString()}`;

  try {
    const verified = new URL(candidate);
    if (
      verified.origin !== "https://fonts.googleapis.com" ||
      verified.pathname !== "/css2" ||
      verified.searchParams.get("display") !== "swap" ||
      verified.searchParams.getAll("family").length !== 1 ||
      verified.searchParams.get("family") !== expectedParam
    ) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

export function formatCssFontStack(
  family,
  fallbacks = DEFAULT_APP_FONT_FALLBACKS,
) {
  const normalized = normalizeFontFamilyName(family);
  const chosen = isSafeFontFamilyName(normalized)
    ? normalized
    : DEFAULT_APP_FONT;
  const escapeCssQuoted = (name) =>
    name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const formattedFallbacks = Array.isArray(fallbacks)
    ? fallbacks
        .map((item) => normalizeFontFamilyName(item))
        .filter((item) => item && isSafeFontFamilyName(item))
        .map((item) =>
          GENERIC_CSS_FAMILIES.has(item.toLowerCase())
            ? item.toLowerCase()
            : `"${escapeCssQuoted(item)}"`,
        )
    : [];
  return [`"${escapeCssQuoted(chosen)}"`, ...formattedFallbacks].join(", ");
}

export function mergeUniqueFontList(existing = [], additions = []) {
  const seen = new Set();
  const result = [];
  for (const source of [existing, additions]) {
    if (!Array.isArray(source)) continue;
    for (const item of source) {
      if (typeof item !== "string") continue;
      const normalized = normalizeFontFamilyName(item);
      if (!isSafeFontFamilyName(normalized)) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key) || FORBIDDEN_KEYS.has(key)) continue;
      seen.add(key);
      result.push(normalized);
      if (result.length >= MAX_STORED_FONTS) return result;
    }
  }
  return result;
}

export function removeFontFromList(fonts = [], target = "") {
  if (!Array.isArray(fonts)) return [];
  const targetKey = normalizeFamilyKey(target);
  if (!targetKey) return [...fonts];
  return fonts.filter(
    (item) =>
      typeof item === "string" && normalizeFamilyKey(item) !== targetKey,
  );
}

export function parseStoredFontList(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return [];
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return mergeUniqueFontList([], parsed);
}

export function parseStoredFontOrigins(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return {};
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {};
  }
  const clean = {};
  let count = 0;
  for (const [rawKey, rawOrigin] of Object.entries(parsed)) {
    if (rawOrigin !== "google" && rawOrigin !== "local") continue;
    const normalized = normalizeFontFamilyName(rawKey);
    if (!isSafeFontFamilyName(normalized)) continue;
    const key = normalized.toLowerCase();
    if (FORBIDDEN_KEYS.has(key)) continue;
    clean[key] = rawOrigin;
    count += 1;
    if (count >= MAX_STORED_FONTS) break;
  }
  return clean;
}

export function areFontOriginsEqual(left, right) {
  const a = parseStoredFontOrigins(left);
  const b = parseStoredFontOrigins(right);
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    if (keysA[i] !== keysB[i] || a[keysA[i]] !== b[keysB[i]]) {
      return false;
    }
  }
  return true;
}

export function filterFontOriginsForList(origins, fonts) {
  const safeOrigins = parseStoredFontOrigins(origins);
  const allowedKeys = new Set(
    mergeUniqueFontList([], fonts).map((item) => item.toLowerCase()),
  );
  const next = {};
  for (const [key, origin] of Object.entries(safeOrigins)) {
    if (allowedKeys.has(key)) {
      next[key] = origin;
    }
  }
  return next;
}

export function resolveFontSource({
  selected = "",
  bundledGoogleFonts = null,
  fontOrigins = null,
} = {}) {
  const normalized = normalizeFontFamilyName(selected);
  if (!isSafeFontFamilyName(normalized)) return "none";

  const key = normalized.toLowerCase();
  if (bundledGoogleFonts instanceof Set) {
    if (bundledGoogleFonts.has(normalized)) {
      return "bundled-google";
    }
    for (const candidate of bundledGoogleFonts) {
      if (
        typeof candidate === "string" &&
        normalizeFamilyKey(candidate) === key
      ) {
        return "bundled-google";
      }
    }
  }

  if (
    fontOrigins &&
    typeof fontOrigins === "object" &&
    !FORBIDDEN_KEYS.has(key) &&
    Object.prototype.hasOwnProperty.call(fontOrigins, key)
  ) {
    if (fontOrigins[key] === "google") return "added-google";
    if (fontOrigins[key] === "local") return "added-local";
  }

  return "unknown-legacy";
}

export function shouldLoadGoogleFontStylesheet(options) {
  const source = resolveFontSource(options);
  return source === "bundled-google" || source === "added-google";
}

export function doesFontFaceMatchFamily(face, expectedFamily) {
  if (!face || face.status !== "loaded" || typeof face.family !== "string") {
    return false;
  }
  const stripped = face.family.trim().replace(/^["']+|["']+$/g, "");
  return normalizeFamilyKey(stripped) === normalizeFamilyKey(expectedFamily);
}

export function removeGoogleFontPreviewLink(
  doc,
  linkId = GOOGLE_FONT_PREVIEW_LINK_ID,
) {
  if (!doc || typeof doc.getElementById !== "function") return false;
  const existing = doc.getElementById(linkId);
  if (!existing) return false;
  existing.onload = null;
  existing.onerror = null;
  if (typeof existing.remove === "function") {
    existing.remove();
  }
  return true;
}

export function syncGoogleFontStylesheetLink(
  doc,
  nextHref,
  linkId = GOOGLE_FONT_LINK_ID,
  options = {},
) {
  if (!doc || typeof doc.getElementById !== "function") return "noop";
  const existing = doc.getElementById(linkId);
  if (
    typeof nextHref !== "string" ||
    !nextHref.startsWith("https://fonts.googleapis.com/css2?")
  ) {
    if (existing) {
      existing.onload = null;
      existing.onerror = null;
      if (typeof existing.remove === "function") {
        existing.remove();
      }
      return "removed";
    }
    return "noop";
  }

  let link = existing;
  let created = false;
  if (!link) {
    if (
      typeof doc.createElement !== "function" ||
      !doc.head ||
      typeof doc.head.appendChild !== "function"
    ) {
      return "noop";
    }
    link = doc.createElement("link");
    link.id = linkId;
    link.rel = "stylesheet";
    doc.head.appendChild(link);
    created = true;
  }

  const fallbackHref =
    typeof options?.fallbackHref === "string" &&
    options.fallbackHref.startsWith("https://fonts.googleapis.com/css2?") &&
    options.fallbackHref !== nextHref
      ? options.fallbackHref
      : null;

  const currentHref =
    typeof link.getAttribute === "function"
      ? link.getAttribute("href")
      : link.href;
  const currentPrimary = link.dataset ? link.dataset.primaryHref : currentHref;
  if (
    currentHref === nextHref ||
    (fallbackHref &&
      currentPrimary === nextHref &&
      currentHref === fallbackHref)
  ) {
    return "unchanged";
  }

  if (link.dataset) {
    link.dataset.primaryHref = nextHref;
    delete link.dataset.fallbackTried;
  }
  link.onload = null;
  link.onerror = fallbackHref
    ? () => {
        const activeHref =
          typeof link.getAttribute === "function"
            ? link.getAttribute("href")
            : link.href;
        if (activeHref !== nextHref) return;
        if (link.dataset) {
          if (link.dataset.fallbackTried === fallbackHref) return;
          link.dataset.fallbackTried = fallbackHref;
        }
        link.onerror = null;
        link.href = fallbackHref;
      }
    : null;
  link.href = nextHref;
  return created ? "created" : "updated";
}

export async function loadAndVerifyGoogleFontPreview({
  doc,
  family,
  linkId = GOOGLE_FONT_PREVIEW_LINK_ID,
  isStale = () => false,
  timeoutMs = 8000,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  const weightedHref = buildGoogleFontStylesheetUrl(family, {
    includeWeights: true,
  });
  const weightlessHref = buildGoogleFontStylesheetUrl(family, {
    includeWeights: false,
  });
  if (!weightedHref || !weightlessHref) {
    return {
      ok: false,
      status: "error",
      reason: "invalid-family",
      href: null,
      usedFallback: false,
    };
  }
  if (
    !doc ||
    typeof doc.getElementById !== "function" ||
    typeof doc.createElement !== "function" ||
    !doc.head ||
    typeof doc.head.appendChild !== "function"
  ) {
    return {
      ok: false,
      status: "error",
      reason: "unavailable",
      href: null,
      usedFallback: false,
    };
  }

  const attachAndWait = (href) =>
    new Promise((resolve) => {
      if (isStale()) {
        resolve("stale");
        return;
      }
      removeGoogleFontPreviewLink(doc, linkId);
      const link = doc.createElement("link");
      link.id = linkId;
      link.rel = "stylesheet";
      let settled = false;
      const finish = (outcome) => {
        if (settled) return;
        settled = true;
        clearTimer(timerId);
        link.onload = null;
        link.onerror = null;
        resolve(outcome);
      };
      const timerId = setTimer(() => finish("timeout"), timeoutMs);
      link.onload = () => finish("loaded");
      link.onerror = () => finish("error");
      doc.head.appendChild(link);
      link.href = href;
    });

  const verifyFontFace = async () => {
    if (isStale()) return "stale";
    if (!doc.fonts || typeof doc.fonts.load !== "function") {
      return "no-font-api";
    }
    const escaped = normalizeFontFamilyName(family)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"');
    const settled = await Promise.allSettled([
      doc.fonts.load(`400 16px "${escaped}"`),
      doc.fonts.load(`700 16px "${escaped}"`),
    ]);
    if (isStale()) return "stale";
    for (const entry of settled) {
      if (entry.status !== "fulfilled" || !Array.isArray(entry.value)) continue;
      if (entry.value.some((face) => doesFontFaceMatchFamily(face, family))) {
        return "matched";
      }
    }
    return "mismatch";
  };

  const attempts = [
    { href: weightedHref, usedFallback: false },
    { href: weightlessHref, usedFallback: true },
  ];
  let lastReason = "unavailable";

  for (const attempt of attempts) {
    if (isStale()) {
      return {
        ok: false,
        status: "stale",
        reason: "stale",
        href: null,
        usedFallback: false,
      };
    }
    const linkResult = await attachAndWait(attempt.href);
    if (isStale() || linkResult === "stale") {
      return {
        ok: false,
        status: "stale",
        reason: "stale",
        href: null,
        usedFallback: false,
      };
    }
    if (linkResult !== "loaded") {
      lastReason = linkResult;
      continue;
    }
    const faceResult = await verifyFontFace();
    if (isStale() || faceResult === "stale") {
      return {
        ok: false,
        status: "stale",
        reason: "stale",
        href: null,
        usedFallback: false,
      };
    }
    if (faceResult === "matched") {
      return {
        ok: true,
        status: "loaded",
        href: attempt.href,
        usedFallback: attempt.usedFallback,
      };
    }
    lastReason = faceResult;
  }

  if (!isStale()) {
    removeGoogleFontPreviewLink(doc, linkId);
  }
  return {
    ok: false,
    status: "error",
    reason: lastReason,
    href: null,
    usedFallback: false,
  };
}

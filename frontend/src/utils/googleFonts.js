export const GOOGLE_FONTS_STORAGE_KEY = "aniloom-added-fonts";
export const GOOGLE_FONT_ORIGINS_STORAGE_KEY = "aniloom-font-origins";
export const GOOGLE_FONT_LINK_ID = "aniloom-google-font";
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

export function isSafeFontFamilyName(value) {
  const family = normalizeFontFamilyName(value);
  if (!family || family.length > MAX_FONT_FAMILY_LENGTH) return false;
  if (!HAS_ALNUM_RE.test(family)) return false;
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

export function buildGoogleFontStylesheetUrl(family) {
  const normalized = normalizeFontFamilyName(family);
  if (!isSafeFontFamilyName(normalized)) return null;
  const encodedFamily = encodeGoogleFontFamilyParam(normalized);
  if (!encodedFamily) return null;

  const base = new URL("https://fonts.googleapis.com/css2");
  base.searchParams.set("display", "swap");
  const candidate = `${base.origin}${base.pathname}?family=${encodedFamily}:wght@400;500;600;700&${base.searchParams.toString()}`;

  try {
    const verified = new URL(candidate);
    if (
      verified.origin !== "https://fonts.googleapis.com" ||
      verified.pathname !== "/css2" ||
      verified.searchParams.get("display") !== "swap" ||
      verified.searchParams.getAll("family").length !== 1 ||
      verified.searchParams.get("family") !==
        `${normalized}:wght@400;500;600;700`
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

  if (bundledGoogleFonts instanceof Set && bundledGoogleFonts.has(normalized)) {
    return "bundled-google";
  }

  const key = normalized.toLowerCase();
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

export function syncGoogleFontStylesheetLink(
  doc,
  nextHref,
  linkId = GOOGLE_FONT_LINK_ID,
) {
  if (!doc || typeof doc.getElementById !== "function") return "noop";
  const existing = doc.getElementById(linkId);
  if (
    typeof nextHref !== "string" ||
    !nextHref.startsWith("https://fonts.googleapis.com/css2?")
  ) {
    if (existing && typeof existing.remove === "function") {
      existing.remove();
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

  const currentHref =
    typeof link.getAttribute === "function"
      ? link.getAttribute("href")
      : link.href;
  if (currentHref === nextHref) {
    return "unchanged";
  }
  link.href = nextHref;
  return created ? "created" : "updated";
}

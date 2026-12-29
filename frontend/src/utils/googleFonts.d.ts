export const GOOGLE_FONTS_STORAGE_KEY: string;
export const GOOGLE_FONT_ORIGINS_STORAGE_KEY: string;
export const GOOGLE_FONT_LINK_ID: string;
export const DEFAULT_APP_FONT: string;
export const DEFAULT_APP_FONT_FALLBACKS: readonly string[];

export type FontOrigin = "google" | "local";
export type FontSource =
  "none" | "bundled-google" | "added-google" | "added-local" | "unknown-legacy";

export type FontOriginOptions = {
  selected?: unknown;
  bundledGoogleFonts?: Set<string> | null;
  fontOrigins?: Record<string, FontOrigin> | null;
};

export type StylesheetSyncResult =
  "noop" | "created" | "updated" | "unchanged" | "removed";

export function normalizeFontFamilyName(value: unknown): string;

export function isSafeFontFamilyName(value: unknown): boolean;

export function parseGoogleFontFamilyFromUrl(value: unknown): string | null;

export function encodeGoogleFontFamilyParam(family: unknown): string | null;

export function buildGoogleFontStylesheetUrl(family: unknown): string | null;

export function formatCssFontStack(
  family: unknown,
  fallbacks?: readonly string[],
): string;

export function mergeUniqueFontList(
  existing?: unknown,
  additions?: unknown,
): string[];

export function parseStoredFontList(raw: unknown): string[];

export function parseStoredFontOrigins(
  raw: unknown,
): Record<string, FontOrigin>;

export function areFontOriginsEqual(left: unknown, right: unknown): boolean;

export function filterFontOriginsForList(
  origins: unknown,
  fonts: unknown,
): Record<string, FontOrigin>;

export function resolveFontSource(options?: FontOriginOptions): FontSource;

export function shouldLoadGoogleFontStylesheet(
  options?: FontOriginOptions,
): boolean;

export function syncGoogleFontStylesheetLink(
  doc: Document | null | undefined,
  nextHref: string | null | undefined,
  linkId?: string,
): StylesheetSyncResult;

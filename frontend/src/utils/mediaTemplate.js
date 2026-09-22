export const SERIES_TEMPLATE_KIND = "series";
export const SPECIAL_TEMPLATE_KIND = "special";

const SPECIAL_TYPES = new Set([
  "special",
  "tv special",
  "ova",
  "original video animation",
  "picture drama",
  "bonus",
  "extra",
]);

export function filenameTemplateKind(mediaType, contentType) {
  const values = [mediaType, contentType]
    .map((value) =>
      String(value ?? "")
        .trim()
        .toLowerCase(),
    )
    .filter(Boolean);
  return values.some((value) => SPECIAL_TYPES.has(value))
    ? SPECIAL_TEMPLATE_KIND
    : SERIES_TEMPLATE_KIND;
}

export function isSpecialFilenameTemplate(mediaType, contentType) {
  return filenameTemplateKind(mediaType, contentType) === SPECIAL_TEMPLATE_KIND;
}

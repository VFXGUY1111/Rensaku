export const SERIES_TEMPLATE_KIND = "series";
export const SPECIAL_TEMPLATE_KIND = "special";
export const MOVIE_TEMPLATE_KIND = "movie";
const MOVIE_TYPES = new Set(["movie", "film"]);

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
  if (values.some((value) => SPECIAL_TYPES.has(value))) {
    return SPECIAL_TEMPLATE_KIND;
  }
  if (values.some((value) => MOVIE_TYPES.has(value))) {
    return MOVIE_TEMPLATE_KIND;
  }
  return SERIES_TEMPLATE_KIND;
}

export function isMovieFilenameTemplate(mediaType, contentType) {
  return filenameTemplateKind(mediaType, contentType) === MOVIE_TEMPLATE_KIND;
}
export function isSpecialFilenameTemplate(mediaType, contentType) {
  return filenameTemplateKind(mediaType, contentType) === SPECIAL_TEMPLATE_KIND;
}

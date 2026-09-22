export type FilenameTemplateKind = "series" | "movie" | "special";
export function filenameTemplateKind(
  mediaType?: string,
  contentType?: string,
): FilenameTemplateKind;
export function isMovieFilenameTemplate(
  mediaType?: string,
  contentType?: string,
): boolean;
export function isSpecialFilenameTemplate(
  mediaType?: string,
  contentType?: string,
): boolean;

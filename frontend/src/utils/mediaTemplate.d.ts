export type FilenameTemplateKind = "series" | "special";
export function filenameTemplateKind(
  mediaType?: string,
  contentType?: string,
): FilenameTemplateKind;
export function isSpecialFilenameTemplate(
  mediaType?: string,
  contentType?: string,
): boolean;

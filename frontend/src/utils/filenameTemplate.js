export const DEFAULT_CUSTOM_TEMPLATE =
  "{title} S{season} E{episode} - {episodeTitle}";

export function isCustomTemplateValid(format, template) {
  return format !== "custom" || template.trim().length > 0;
}

export function safeTemplatePreview(format, template, fallback) {
  if (format === "custom" && !template.trim()) return fallback;
  return format === "custom" ? template : format;
}

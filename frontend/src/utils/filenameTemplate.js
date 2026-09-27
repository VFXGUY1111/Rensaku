export const DEFAULT_CUSTOM_TEMPLATE =
  "{series_title} S{season:02} E{episode:02} - {episode_title}";
export const DEFAULT_SPECIAL_TEMPLATE =
  "{series_title} - Special {episode:02} - {episode_title}";
export const DEFAULT_MOVIE_TEMPLATE = "{series_title} ({year})";
export const FILENAME_TOKEN_DETAILS = [
  {
    token: "{series_title}",
    description: "Selected series title",
    example: "Jujutsu Kaisen",
  },
  {
    token: "{episode_title}",
    description: "Episode title",
    example: "Premature Death",
  },
  {
    token: "{season:02}",
    description: "Season number padded to two digits",
    example: "02",
  },
  {
    token: "{episode:02}",
    description: "Episode number padded to two digits",
    example: "05",
  },
  {
    token: "{absolute_episode:03}",
    description: "Verified continuous episode number across the series",
    example: "086",
  },
  {
    token: "{episode_end:02}",
    description: "Ending episode for a multi-episode file",
    example: "03",
  },
  {
    token: "{episode_part}",
    description: "Split episode part, such as a or b",
    example: "a",
  },
  {
    token: "{version}",
    description: "Release revision, such as v2",
    example: "v2",
  },
  {
    token: "{year}",
    description: "Release year from selected metadata",
    example: "2023",
  },
  {
    token: "{provider}",
    description: "Selected metadata provider",
    example: "TVmaze",
  },
  { token: "{type}", description: "Selected media type", example: "TV" },
  {
    token: "{language}",
    description: "Metadata language when available",
    example: "Japanese",
  },
  {
    token: "{extension}",
    description: "Original file extension",
    example: "mkv",
  },
  {
    token: "{title}",
    description: "Legacy alias for {series_title}",
    example: "Jujutsu Kaisen",
  },
  {
    token: "{episodeTitle}",
    description: "Legacy alias for {episode_title}",
    example: "Premature Death",
  },
];
export const SUPPORTED_FILENAME_TOKENS = FILENAME_TOKEN_DETAILS.map(
  ({ token }) => token,
);
const TOKEN_PATTERN = /\{([A-Za-z_][A-Za-z0-9_]*)(?::(\d+))?\}/g;
const NAMES = new Set([
  "series_title",
  "episode_title",
  "season",
  "episode",
  "absolute_episode",
  "absolute_episode_end",
  "episode_end",
  "episode_part",
  "version",
  "year",
  "provider",
  "type",
  "language",
  "extension",
  "title",
  "episodeTitle",
]);
export function templateValidationError(format, template) {
  if (format !== "custom") return "";
  const value = template.trim();
  if (!value) return "Enter a filename template or reset to the default.";
  if (/[{}]/.test(value.replace(TOKEN_PATTERN, "")))
    return "Fix the malformed token syntax.";
  for (const match of value.matchAll(TOKEN_PATTERN)) {
    const [, name, width] = match;
    if (!NAMES.has(name)) return `Unsupported token: {${name}}`;
    if (
      width &&
      ![
        "season",
        "episode",
        "absolute_episode",
        "episode_end",
        "absolute_episode_end",
      ].includes(name)
    )
      return "Padding is supported only for numeric season and episode tokens.";
    if (width && (Number(width) < 1 || Number(width) > 4))
      return "Numeric padding must be between 1 and 4 digits.";
  }
  return "";
}
export function isCustomTemplateValid(format, template) {
  return templateValidationError(format, template) === "";
}
export function safeTemplatePreview(format, template, fallback) {
  if (format === "custom" && !template.trim()) return fallback;
  return format === "custom" ? template : format;
}
export function renderTemplatePreview(template, values) {
  return template.replace(TOKEN_PATTERN, (token, name, width) => {
    if (!NAMES.has(name)) return token;
    const key =
      name === "title"
        ? "series_title"
        : name === "episodeTitle"
          ? "episode_title"
          : name;
    const raw = String(values[key] ?? "");
    return width ? raw.padStart(Number(width), "0") : raw;
  });
}

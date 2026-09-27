export const DEFAULT_CUSTOM_TEMPLATE: string;
export const DEFAULT_SPECIAL_TEMPLATE: string;
export const DEFAULT_MOVIE_TEMPLATE: string;
export type FilenameTokenDetail = {
  token: string;
  description: string;
  example: string;
};
export const FILENAME_TOKEN_DETAILS: FilenameTokenDetail[];
export const SUPPORTED_FILENAME_TOKENS: string[];
export function templateValidationError(
  format: string,
  template: string,
): string;
export function isCustomTemplateValid(
  format: string,
  template: string,
): boolean;
export function safeTemplatePreview(
  format: string,
  template: string,
  fallback: string,
): string;
export function renderTemplatePreview(
  template: string,
  values: Record<string, string | number | undefined>,
): string;

// Supported parser-preservation tokens include episode_end, absolute_episode_end, episode_part, and version.

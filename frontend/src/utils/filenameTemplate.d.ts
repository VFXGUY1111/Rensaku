export const DEFAULT_CUSTOM_TEMPLATE: string;
export function isCustomTemplateValid(
  format: string,
  template: string,
): boolean;
export function safeTemplatePreview(
  format: string,
  template: string,
  fallback: string,
): string;

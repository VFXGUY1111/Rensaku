import type { FilenameRow } from "../types/filename";

export function normalizeFolderPath(value: string): string;

export function mergeFolderRows(
  currentRows: FilenameRow[],
  scannedRows: FilenameRow[],
): FilenameRow[];

export function applyDetectedSubtitlePreference<
  T extends { subtitleSidecars?: unknown[] },
>(rows: T[], ignored: boolean): T[];

export function folderOrganizationTemplateError(template: string): string;

export function renderOrganizedDestination(
  template: string,
  values: {
    title: string;
    season: number;
    provider: string;
    rows: Array<{
      included?: boolean;
      fullPath?: string;
      templateYear?: string;
      templateType?: string;
      templateLanguage?: string;
    }>;
  },
): string;

export function hasPendingFolderOrganization(
  template: string,
  values: {
    title: string;
    season: number;
    provider: string;
    rows: Array<{
      included?: boolean;
      fullPath?: string;
      templateYear?: string;
      templateType?: string;
      templateLanguage?: string;
    }>;
  },
): boolean;

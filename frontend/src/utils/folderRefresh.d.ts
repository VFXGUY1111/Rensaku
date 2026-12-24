import type { FilenameRow } from "../types/filename";

export function normalizeFolderPath(value: string): string;

export function mergeRowSubtitleSidecars(
  existingRow: FilenameRow | null | undefined,
  scannedRow: FilenameRow,
  options?: {
    fallbackLanguage?: string;
    videoName?: string;
  },
): NonNullable<FilenameRow["subtitleSidecars"]>;

export function hasWatchedFolderContentsChanged(
  currentRows: FilenameRow[],
  nextRows: FilenameRow[],
): boolean;

export function mergeFolderRows(
  currentRows: FilenameRow[],
  scannedRows: FilenameRow[],
  options?: {
    fallbackLanguage?: string;
  },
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
export const EMPTY_SUBTITLE_FOLDER_ERROR: string;
export function isEmptySubtitleFolderError(error: unknown): boolean;
export const DIRECT_UNDO_WATCHER_RESTART_ERROR_PREFIX: string;
export function isDirectUndoWatcherRestartError(error: unknown): boolean;
export function directUndoRestoredStatus(
  previousStatus: string,
  options?: { watcherRestartFailed?: boolean },
): string;
export function folderSegmentOverlap(
  baseSegments: string[],
  targetSegments: string[],
): number;
export function resolveOrganizedRelativeSegments(
  baseDirectory: string,
  renderedRelative: string,
): {
  baseSegments: string[];
  targetSegments: string[];
  overlap: number;
  remainingSegments: string[];
};

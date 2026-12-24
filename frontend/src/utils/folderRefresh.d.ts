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
export const DIRECT_RENAME_WATCH_DEST_ERROR_PREFIX: string;
export const DIRECT_RENAME_INCOMPLETE_RECOVERY_PREFIX: string;
export const DIRECT_UNDO_INCOMPLETE_RECOVERY_PREFIX: string;
export const DIRECT_INCOMPLETE_RECOVERY_SUFFIX: string;
export const DIRECT_RENAME_WATCHER_RESTORE_MARKER: string;
export type DirectRenameWatcherRollbackKind =
  | "none"
  | "rolled-back-watcher-ok"
  | "rolled-back-watcher-stopped"
  | "incomplete-recovery-watcher-ok"
  | "incomplete-recovery-watcher-stopped";
export function isDirectIncompleteRecoveryError(error: unknown): boolean;
export function classifyDirectRenameWatcherRollbackError(
  error: unknown,
): DirectRenameWatcherRollbackKind;
export function directRenameWatcherRollbackStatus(
  error: unknown,
  kind: DirectRenameWatcherRollbackKind,
): string;
export function shouldRunWatchedFolderRefresh(state: {
  folderWatchActive: boolean;
  suppressedSession: number | null;
  currentSession: number;
  activeRunId: number;
  blocked: boolean;
}): boolean;
export function isWatchedFolderRefreshStale(state: {
  requestSession: number;
  currentSession: number;
  requestRunId: number;
  latestRunId: number;
  suppressedSession: number | null;
}): boolean;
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

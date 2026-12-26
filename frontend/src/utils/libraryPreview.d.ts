import type { FilenameRow } from "../types/filename";
export function normalizeLibraryPath(value: string): string;
export function sameLibraryPath(left?: string, right?: string): boolean;
export function canUndoLibraryOrganizationForRoot(
  undoState:
    | {
        available?: boolean;
        recoveryUnresolved?: boolean;
        root?: string;
      }
    | null
    | undefined,
  currentRoot?: string,
): boolean;
export type LibraryPreviewWatcherOutcome = {
  applied: boolean;
  stale: boolean;
  ok: boolean;
  root?: string;
  error?: unknown;
};
export type LibraryPreviewWatcherCoordinator = {
  syncStart: (
    session: number,
    root: string,
  ) => Promise<LibraryPreviewWatcherOutcome>;
  syncStop: (session: number) => Promise<LibraryPreviewWatcherOutcome>;
  reconcileCurrent: () => Promise<LibraryPreviewWatcherOutcome>;
  getState: () => { latestSession: number; desiredRoot: string };
};
export function createLibraryPreviewWatcherCoordinator(adapters: {
  start: (root: string) => Promise<unknown> | unknown;
  stop: () => Promise<unknown> | unknown;
}): LibraryPreviewWatcherCoordinator;
export function enrichLibraryRows(
  rows: FilenameRow[],
  evidence: Array<Record<string, unknown>>,
): FilenameRow[];
export function libraryActionBlocked(
  active: boolean,
  seasons: number[],
): boolean;
export function sourceFolderCount(
  evidence: Array<{ relativeDirectory?: string }>,
): number;
export function recursivePreviewCanvasClass(summary: unknown): string;

import type { LibraryReviewGroup, LibraryScanPreview } from "../types/filename";
export function libraryRootFolderLabel(root?: string): string;
export function libraryGroupFullPath(
  root: string | undefined,
  relativeDirectory: string,
): string;
export function groupLibraryRows(
  rows: FilenameRow[],
  evidence: Array<Record<string, unknown>>,
  root?: string,
): Array<LibraryReviewGroup & { fullPath: string }>;
export function deriveSelectedLibraryTitle(
  rows: FilenameRow[],
  root?: string,
  fallbackTitle?: string,
): string;
export function buildSelectedLibraryPreview(
  preview: LibraryScanPreview,
  selectedPaths: string[],
  subtitlesIgnored: boolean,
): LibraryScanPreview;
export function formatLibraryFolderLabel(value: string): string;
export function hasLibraryRowEvidence(
  currentRows: FilenameRow[],
  enrichedRows: FilenameRow[],
): boolean;
export function shouldShowRowSourceContext(
  active: boolean,
  sourceFolderCountValue: number,
): boolean;
export function preserveReadOnlyLibraryNames(
  rows: FilenameRow[],
): FilenameRow[];
export function shouldApplyEpisodeRangeValidation(
  libraryPreviewActive: boolean,
  movieTemplateActive: boolean,
): boolean;
export function selectedLibrarySourceFolders(
  preview: LibraryScanPreview,
  selectedPaths: string[],
): string[];
export function buildRefreshedLibrarySelection(
  preview: LibraryScanPreview,
  selectedPaths: string[],
  selectedFolders: string[],
  subtitlesIgnored: boolean,
): LibraryScanPreview;
export function mergeRefreshedLibrarySelection(
  preview: LibraryScanPreview,
  currentRows: FilenameRow[],
  selectedPaths: string[],
  selectedFolders: string[],
  subtitlesIgnored: boolean,
  fallbackLanguage?: string,
): LibraryScanPreview;
export function organizationUndoSelectionPaths(
  rows: Array<{ sourcePath: string; action: string }>,
): string[];
export function buildPostOrganizationLibrarySelection(
  preview: LibraryScanPreview,
  targetPaths: string[],
  subtitlesIgnored: boolean,
): LibraryScanPreview;
export function resolveOrganizationUndoVideoPaths(
  preview: LibraryScanPreview,
  restoredMoves: Array<{ targetPath?: string }> | undefined,
  savedPaths: string[],
): string[];
export function subtitleStateAfterLibraryRefresh(
  preserveDecision: boolean,
  subtitlesIgnored: boolean,
  matchedCount: number,
): "none" | "pending" | "ignored";
export type LibraryOrganizationFailureLike = {
  message?: string;
  rollbackComplete?: boolean;
  recoveryComplete?: boolean;
  rolledBack?: unknown[];
  rollbackFailures?: Array<{
    sourcePath?: string;
    error?: string;
    failureError?: string;
    recoveryFailureError?: string;
  }>;
  recoveryFailures?: Array<{
    sourcePath?: string;
    error?: string;
    failureError?: string;
    recoveryFailureError?: string;
  }>;
  leftoverTemporaryPaths?: string[];
};
export function sanitizeLibraryOrganizationError(error: unknown): string;
export function formatLibraryOrganizationFailureMessage(
  result: LibraryOrganizationFailureLike | null | undefined,
  error?: unknown,
): string;
export function formatLibraryOrganizationRecoveryWarning(
  result: LibraryOrganizationFailureLike | null | undefined,
): string;
export function formatLibraryOrganizationUndoFailureMessage(
  result: LibraryOrganizationFailureLike | null | undefined,
  error?: unknown,
): string;
export function formatLibraryOrganizationUndoSuccessMessage(
  result: LibraryOrganizationFailureLike | null | undefined,
): string;
export function formatLibraryOrganizationUndoRecoveryWarning(
  result: LibraryOrganizationFailureLike | null | undefined,
): string;
export function buildLibraryOrganizationDiagnosticEntry(options: {
  operation: string;
  result?: LibraryOrganizationFailureLike | null;
  error?: unknown;
  conflictBehavior?: string;
}): {
  operation: string;
  originalFile?: string;
  conflictBehavior?: string;
  reason: string;
};

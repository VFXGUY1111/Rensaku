import type { FilenameRow } from "../types/filename";
export function normalizeLibraryPath(value: string): string;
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

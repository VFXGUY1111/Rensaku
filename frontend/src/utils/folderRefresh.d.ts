import type { FilenameRow } from "../types/filename";

export function normalizeFolderPath(value: string): string;

export function mergeFolderRows(
  currentRows: FilenameRow[],
  scannedRows: FilenameRow[],
): FilenameRow[];

export function applyDetectedSubtitlePreference<
  T extends { subtitleSidecars?: unknown[] },
>(rows: T[], ignored: boolean): T[];

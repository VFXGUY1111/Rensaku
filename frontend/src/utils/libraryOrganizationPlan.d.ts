import type {
  FilenameRow,
  OrganizationPlanCandidate,
  OrganizationPlanInspection,
} from "../types/filename";

export type OrganizationSeasonSource =
  "filename" | "folder" | "both" | "unresolved";
export type OrganizationPlanAction =
  "rename" | "move" | "rename-and-move" | "unchanged" | "skipped" | "blocked";
export type LibraryOrganizationSubtitlePlan = {
  sourcePath: string;
  sourceName: string;
  proposedName: string;
  proposedPath: string;
  language?: string;
  flags?: string;
  action: OrganizationPlanAction;
  conflicts: string[];
};
export type LibraryOrganizationPlanRow = {
  sourcePath: string;
  sourceName: string;
  effectiveSeason?: number;
  seasonSource: OrganizationSeasonSource;
  proposedName: string;
  relativeDestination: string;
  proposedPath: string;
  action: OrganizationPlanAction;
  conflicts: string[];
  subtitlePlans: LibraryOrganizationSubtitlePlan[];
};
export type LibraryOrganizationPlan = {
  rows: LibraryOrganizationPlanRow[];
  counts: {
    total: number;
    rename: number;
    move: number;
    renameAndMove: number;
    unchanged: number;
    skipped: number;
    blocked: number;
    subtitleRename: number;
    subtitleMove: number;
    subtitleRenameAndMove: number;
    subtitleUnchanged: number;
    actionable: number;
  };
  hasBlockingConflicts: boolean;
};
export function classifyOrganizationPlanAction(
  sourcePath: string,
  proposedPath: string,
  sourceName: string,
  proposedName: string,
): OrganizationPlanAction;
export function normalizeOrganizationPath(value: string): string;
export function resolveOrganizationSeason(row: FilenameRow): {
  season?: number;
  source: OrganizationSeasonSource;
  conflict: string;
};
export function buildLibraryOrganizationPlan(options: {
  root: string;
  rows: FilenameRow[];
  title: string;
  provider: string;
  filenameTemplate: string;
  folderTemplate: string;
  folderOrganizationEnabled?: boolean;
  quotes?: boolean;
  conflictBehavior?: "stop" | "skip" | "suffix";
}): LibraryOrganizationPlan;
export function collectInspectableOrganizationCandidates(
  plan: LibraryOrganizationPlan,
): OrganizationPlanCandidate[];
export function applyOrganizationPlanInspection(
  plan: LibraryOrganizationPlan,
  inspection: OrganizationPlanInspection | null | undefined,
  options?: { isReinspection?: boolean },
): {
  plan: LibraryOrganizationPlan;
  needsReinspection: boolean;
};

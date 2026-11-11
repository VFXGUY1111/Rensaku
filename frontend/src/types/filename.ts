export type FilenameRow = {
  original: string;
  newName: string;
  fullPath: string;
  included: boolean;
  episode: number;
  detectedEpisode?: number;
  episodeTitle?: string;
  absoluteEpisode?: number;
  absoluteEpisodeSource?: "provider" | "derived" | "filename";
  detectedSeason?: number;
  episodeEnd?: number;
  absoluteEpisodeEnd?: number;
  episodePart?: string;
  releaseVersion?: number;
  numberingKind?: string;
  numberingConfidence?: string;
  numberingSource?: string;
  absoluteCandidate?: number;
  templateYear?: string;
  templateProvider?: string;
  templateType?: string;
  templateLanguage?: string;
  subtitleOnly?: boolean;
  subtitleLanguage?: string;
  subtitleFlags?: string;
  relativeDirectory?: string;
  folderKind?: string;
  detectedFolderSeason?: number;
  scanWarning?: string;
  subtitleSidecars?: Array<{
    original: string;
    newName: string;
    fullPath: string;
    language: string;
    flags?: string;
    matched: boolean;
  }>;
};

export type FilenameColumn =
  "select" | "number" | "original" | "episode" | "renamed";

export type FilenameColumnWidths = Record<FilenameColumn, number>;

export type LibraryScanSummary = {
  directoriesScanned: number;
  videosFound: number;
  subtitlesFound: number;
  skippedDirectories: number;
  linksSkipped: number;
  warnings: string[];
  subtitleMatched: number;
  subtitleUnmatched: number;
};
export type LibraryScanPreview = {
  root: string;
  scanResult: {
    rows: FilenameRow[];
    title: string;
    seasons: number[];
    selectedSeason: number;
    watchFolder: boolean;
    needsMetadata: boolean;
    subtitleMatched?: number;
    subtitleUnmatched?: number;
  };
  summary: Omit<LibraryScanSummary, "subtitleMatched" | "subtitleUnmatched">;
  evidence: Array<{
    fullPath: string;
    relativeDirectory?: string;
    folderKind?: string;
    detectedFolderSeason?: number;
    scanWarning?: string;
  }>;
};

export type LibraryReviewGroup = {
  key: string;
  label: string;
  rows: FilenameRow[];
};

export type OrganizationPlanInspectionConflict = {
  code: string;
  sourcePath: string;
  targetPath: string;
  message: string;
  suggestedTarget?: string;
};
export type OrganizationPlanInspection = {
  root: string;
  conflicts: OrganizationPlanInspectionConflict[];
  safe: boolean;
};

export type OrganizationPlanCandidate = {
  sourcePath: string;
  targetPath: string;
  kind?: string;
};

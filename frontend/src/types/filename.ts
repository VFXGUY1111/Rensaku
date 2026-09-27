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

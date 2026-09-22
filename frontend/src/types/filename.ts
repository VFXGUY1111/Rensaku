export type FilenameRow = {
  original: string;
  newName: string;
  fullPath: string;
  included: boolean;
  episode: number;
  detectedEpisode?: number;
  episodeTitle?: string;
  templateYear?: string;
  templateProvider?: string;
  templateType?: string;
  templateLanguage?: string;
};

export type FilenameColumn =
  "select" | "number" | "original" | "episode" | "renamed";

export type FilenameColumnWidths = Record<FilenameColumn, number>;

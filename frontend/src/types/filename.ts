export type FilenameRow = {
  original: string;
  newName: string;
  fullPath: string;
  included: boolean;
  episode: number;
  detectedEpisode?: number;
  episodeTitle?: string;
};

export type FilenameColumn =
  | "select"
  | "number"
  | "original"
  | "episode"
  | "renamed";

export type FilenameColumnWidths = Record<FilenameColumn, number>;

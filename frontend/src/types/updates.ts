export type UpdateInfo = {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt: string;
};

export type UpdateCheckState =
  "idle" | "checking" | "current" | "available" | "unpublished" | "error";

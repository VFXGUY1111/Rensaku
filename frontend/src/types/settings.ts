export type CredentialKey = "tmdb" | "tvdb" | "omdb" | "mal" | "anidb";
export type SettingsTab =
  "general" | "naming" | "providers" | "status" | "about";
export type AppConfig = {
  theme: string;
  baseColor: import("../utils/baseColors").BaseColorName;
  defaultMetadataProvider: string;
  accent: string;
  font: string;
  customFont: string;
  soundEffects: boolean;
  updateNotifications: boolean;
  tmdb: string;
  tvdb: string;
  omdb: string;
  mal: string;
  anidb: string;
  anidbUsername: string;
  anidbPassword: string;
  rememberAniDBPassword: boolean;
  renameConflictBehavior: "stop" | "skip" | "suffix";
  folderOrganizationEnabled: boolean;
  folderOrganizationTemplate: string;
};
export type AccentChoice = { value: string; label: string; color: string };
export type FormatChoice = { value: string; label: string };
export type CredentialItem = {
  key: CredentialKey;
  name: string;
  placeholder: string;
};

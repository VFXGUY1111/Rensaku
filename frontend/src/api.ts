import type {
  OrganizationPlanCandidate,
  OrganizationPlanInspection,
} from "./types/filename";
import type { metadata } from "./wailsjs/wailsjs/go/models";
const app = () => (window as any).go?.main?.App;
export const api = {
  minimize: () => app()?.WindowMinimise(),
  maximize: () => app()?.WindowToggleMaximise(),
  close: () => app()?.WindowClose(),
  pickFolder: () => app()?.PickFolder(),
  pickLibraryFolder: (recursive: boolean) =>
    app()?.PickLibraryFolder(recursive),
  previewLibraryFolder: (root: string, recursive: boolean) =>
    app()?.PreviewLibraryFolder(root, recursive),
  startLibraryPreviewWatcher: (root: string, recursive: boolean) =>
    app()?.StartLibraryPreviewWatcher(root, recursive),
  stopLibraryPreviewWatcher: () => app()?.StopLibraryPreviewWatcher(),
  inspectLibraryOrganizationPlan: (
    root: string,
    candidates: OrganizationPlanCandidate[],
    behavior: "stop" | "skip" | "suffix",
  ): Promise<OrganizationPlanInspection> =>
    app()?.InspectLibraryOrganizationPlan(root, candidates, behavior),
  executeLibraryOrganization: (request: {
    root: string;
    candidates: OrganizationPlanCandidate[];
  }) => app()?.ExecuteLibraryOrganization(request),
  undoLibraryOrganization: () => app()?.UndoLibraryOrganization(),
  getLibraryOrganizationUndoState: () =>
    app()?.GetLibraryOrganizationUndoState(),
  clearLibraryOrganizationUndo: () => app()?.ClearLibraryOrganizationUndo(),
  pickFiles: () => app()?.PickFiles(),
  pickSubtitleFolder: (rows: any, language: string) =>
    app()?.PickSubtitleFolder(rows, language),
  scanFolder: (path: string) => app()?.ScanFolder(path),
  refreshCurrentFolder: () => app()?.RefreshCurrentFolder(),
  stopFolderWatch: () => app()?.StopFolderWatch(),
  search: (p: string, q: string, k: string) => app()?.SearchMetadata(p, q, k),
  episodes: (p: string, id: string, s: number) => app()?.LoadEpisodes(p, id, s),
  episodesWithGroup: (
    p: string,
    id: string,
    s: number,
    episodeGroupId: string,
  ) => app()?.LoadEpisodesWithEpisodeGroup(p, id, s, episodeGroupId),
  seasons: (p: string, id: string) => app()?.LoadSeasons(p, id),
  seasonDetails: (p: string, id: string) => app()?.LoadSeasonDetails(p, id),
  episodeGroupCatalog: (
    p: string,
    id: string,
  ): Promise<metadata.EpisodeGroupCatalog> =>
    app()?.LoadEpisodeGroupCatalog(p, id),
  episodeGroups: (p: string, id: string) => app()?.LoadEpisodeGroups(p, id),
  seasonDetailsWithGroup: (p: string, id: string, episodeGroupId: string) =>
    app()?.LoadSeasonDetailsWithEpisodeGroup(p, id, episodeGroupId),
  showDetails: (
    p: string,
    id: string,
    forceRefresh = false,
  ): Promise<metadata.ShowDetails> =>
    app()?.LoadShowDetails(p, id, forceRefresh),
  showPeople: (
    p: string,
    id: string,
    kind: "characters" | "staff",
    page: number,
    forceRefresh = false,
  ): Promise<metadata.ShowPeople> =>
    app()?.LoadShowPeople(p, id, kind, page, forceRefresh),
  showEpisodes: (
    p: string,
    id: string,
    seasonId: string,
    season: number,
    forceRefresh = false,
  ): Promise<metadata.ShowEpisodes> =>
    app()?.LoadShowEpisodes(p, id, seasonId, season, forceRefresh),
  showEpisodesPage: (
    p: string,
    id: string,
    seasonId: string,
    season: number,
    page: number,
    forceRefresh = false,
  ): Promise<metadata.ShowEpisodes> =>
    app()?.LoadShowEpisodesPage(p, id, seasonId, season, page, forceRefresh),
  showEpisodeGroup: (
    p: string,
    id: string,
    groupId: string,
    forceRefresh = false,
  ): Promise<metadata.ShowEpisodeGroupDetails> =>
    app()?.LoadShowEpisodeGroup(p, id, groupId, forceRefresh),
  loadArtworkDataURL: (url: string): Promise<string> =>
    app()?.LoadArtworkDataURL?.(url),
  preview: (r: any, t: string, s: number, f: number, p: string, q: boolean) =>
    app()?.BuildPreview(r, t, s, f, p, q),
  rename: (r: any, behavior: string) => app()?.Rename(r, behavior),
  renameOrganized: (
    r: any,
    behavior: string,
    template: string,
    season: number,
    title: string,
  ) => app()?.RenameOrganized(r, behavior, template, season, title),
  undo: () => app()?.Undo(),
  loadSettings: () => app()?.LoadSettings(),
  saveSettings: (s: any) => app()?.SaveSettings(s),
  setAniDBSessionPassword: (password: string) =>
    app()?.SetAniDBSessionPassword(password),
  configureAniDBSessionPassword: (password: string, remember: boolean) =>
    app()?.ConfigureAniDBSessionPassword(password, remember),
  hasSavedAniDBSessionPassword: () => app()?.HasSavedAniDBSessionPassword(),
  forgetSavedAniDBSessionPassword: () =>
    app()?.ForgetSavedAniDBSessionPassword(),
  settingsPath: () => app()?.SettingsPath(),
  exportSettingsBackup: (payload: any) => app()?.ExportSettingsBackup(payload),
  restoreSettingsBackup: () => app()?.RestoreSettingsBackup(),
  openConfigFolder: () => app()?.OpenConfigFolder(),
  exportDiagnostics: (report: string) => app()?.ExportDiagnostics(report),
  appVersion: () => app()?.AppVersion(),
  checkForUpdates: () => app()?.CheckForUpdates(),
  openRensakuReleases: () => app()?.OpenRensakuReleases(),
  nextEpisode: (t: string) => app()?.OpenNextEpisode(t),
  validate: (p: string, k: string) => app()?.ValidateProvider(p, k),
  checkSources: (s: any) => app()?.CheckSources(s),
};

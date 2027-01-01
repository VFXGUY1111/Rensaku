import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { flushSync } from "react-dom";
import {
  EventsOn,
  OnFileDrop,
  OnFileDropOff,
} from "./wailsjs/wailsjs/runtime/runtime";
import * as Tooltip from "@radix-ui/react-tooltip";
import { api } from "./api";
import { AppFooter } from "./components/AppFooter";
import { SeasonOverrideDetailsDialog } from "./components/SeasonOverrideDetailsDialog";
import { AppTitlebar } from "./components/AppTitlebar";
import { LibraryHeader } from "./components/LibraryHeader";
import { LibraryScanSummary } from "./components/LibraryScanSummary";
import { LibraryReviewDialog } from "./components/LibraryReviewDialog";
import { LibraryOrganizationPlanDialog } from "./components/LibraryOrganizationPlanDialog";
import { MetadataSearchDialog } from "./components/MetadataSearchDialog";
import { ProviderErrorDialog } from "./components/ProviderErrorDialog";
import { UpdateDialog } from "./components/UpdateDialog";
import {
  createActionCloseScheduler,
  effectiveSuccessHoldMs,
  type ActionButtonState,
  type DialogActionKey,
} from "./utils/dialogActionMotion.js";
import type { UpdateCheckState, UpdateInfo } from "./types/updates";
import {
  providerFailureFromError,
  type ProviderFailure,
} from "./types/providerErrors";
import { SettingsDialog } from "./components/SettingsDialog";
import { AddFontDialog } from "./components/settings/AddFontDialog";
import {
  DEFAULT_APP_FONT,
  GOOGLE_FONTS_STORAGE_KEY,
  GOOGLE_FONT_ORIGINS_STORAGE_KEY,
  areFontOriginsEqual,
  buildGoogleFontStylesheetUrl,
  filterFontOriginsForList,
  formatCssFontStack,
  isSafeFontFamilyName,
  mergeUniqueFontList,
  normalizeFontFamilyName,
  parseGoogleFontFamilyFromUrl,
  parseStoredFontList,
  parseStoredFontOrigins,
  removeFontFromList,
  shouldLoadGoogleFontStylesheet,
  syncGoogleFontStylesheetLink,
  type FontOrigin,
} from "./utils/googleFonts.js";
import { FilenameTable } from "./components/FilenameTable";
import { RenameConfirmDialog } from "./components/RenameConfirmDialog";
import { SubtitleLanguageDialog } from "./components/SubtitleLanguageDialog";
import { MetadataMismatchDialog } from "./components/MetadataMismatchDialog";
import { useResizableSidebar } from "./hooks/useResizableSidebar";
import { SidebarMetadataControls } from "./components/SidebarMetadataControls";
import { SidebarEpisodeControls } from "./components/SidebarEpisodeControls";
import { SidebarNamingControls } from "./components/SidebarNamingControls";
import { SidebarActions } from "./components/SidebarActions";
import { type Hit, type SeasonDetail } from "./types/metadata";
import {
  EMPTY_ACTIVE_GROUP_DETAILS_STATE,
  EMPTY_EPISODE_GROUP_STATE,
  activeEpisodeGroupIdForHit,
  buildActiveGroupDetailsRequestKey,
  buildEpisodeGroupWarningDetails,
  buildImportedRowBaseline,
  buildSeasonPartMappingSummary,
  clampSeasonToProviderDetails,
  createActiveGroupDetailsCoordinator,
  evaluateEpisodeGroupTitleLoadSafety,
  isVerifiedMappedSeasonTarget,
  resolvePreferredMappedSeason,
  runTMDBTitleLoadBranch,
  mergeBaselinesForRows,
  migrateBaselinesAfterRename,
  normalizeBaselinePath,
  resetRowToImportedBaseline,
  resolveAbsoluteCandidateWithGroupSafety,
  resolveFocusedSeasonHasFiles,
  shouldDeferTMDBSeasonMismatchForEpisodeGroups,
  showKeyForHit,
  type ActiveGroupDetailsState,
  type EpisodeGroupState,
  type EpisodeGroupWarningDetails,
  type ImportedRowBaseline,
} from "./utils/tmdbEpisodeGroups.js";
import { resolveDisplayedSidebarSeason } from "./utils/seasonSelector.js";
import { providers, type Provider } from "./data/providers";
import { supportsEpisodeTitles } from "./types/providers";
import {
  verifySeasonTitles,
  type SeasonVerificationResult,
} from "./utils/seasonVerification.js";
import {
  DEFAULT_CUSTOM_TEMPLATE,
  DEFAULT_MOVIE_TEMPLATE,
  DEFAULT_SPECIAL_TEMPLATE,
  isCustomTemplateValid,
  renderTemplatePreview,
  safeTemplatePreview,
} from "./utils/filenameTemplate.js";
import {
  buildSeasonMetadata,
  buildVerifiedSeasonMetadata,
  chooseVerifiedSeason,
  multiSeasonEpisodeRangeIssue,
} from "./utils/seasonMetadata.js";
import { filenameTemplateKind } from "./utils/mediaTemplate.js";
import {
  kitsuBaseTitle,
  relatedKitsuReleases,
  findKitsuReleaseForSeason,
} from "./utils/kitsuReleaseVerification.js";
import {
  applyDetectedSubtitlePreference,
  folderOrganizationTemplateError,
  hasPendingFolderOrganization,
  hasWatchedFolderContentsChanged,
  mergeFolderRows,
  classifyDirectRenameWatcherRollbackError,
  directRenameWatcherRollbackStatus,
  directUndoRestoredStatus,
  isDirectIncompleteRecoveryError,
  isDirectUndoWatcherRestartError,
  isWatchedFolderRefreshStale,
  shouldRunWatchedFolderRefresh,
  renderOrganizedDestination,
  isEmptySubtitleFolderError,
} from "./utils/folderRefresh.js";
import { applySubtitleLanguage } from "./utils/subtitleLanguage.js";
import { formatElapsedDuration } from "./utils/duration";
import {
  applyEpisodeTitlesBySeason,
  buildImportedSeasonInventory,
  deriveSeriesAbsoluteEpisode,
  detectedSeasonCounts,
  effectiveRowSeason,
  episodeMapsBySeason,
  evaluateMetadataSeasonMismatch,
  extractImportedEpisodeTitle,
  formatImportedSeasonsPhrase,
  importedSeasonNumbers,
  seasonFocusKind,
  selectPreferredMetadataSeason,
} from "./utils/multiSeasonEpisodes.js";
import { buildSeasonOverrideDetails } from "./utils/seasonOverrideDetails.js";
import type {
  FilenameColumn,
  FilenameColumnWidths,
  FilenameRow,
  LibraryScanPreview,
  LibraryScanSummary as LibraryScanSummaryType,
} from "./types/filename";
import {
  canUndoLibraryOrganizationForRoot,
  createLibraryPreviewWatcherCoordinator,
  enrichLibraryRows,
  hasLibraryRowEvidence,
  libraryActionBlocked,
  mergeRefreshedLibrarySelection,
  normalizeLibraryPath,
  organizationUndoSelectionPaths,
  buildPostOrganizationLibrarySelection,
  resolveOrganizationUndoVideoPaths,
  buildSelectedLibraryPreview,
  sameLibraryPath,
  selectedLibrarySourceFolders,
  subtitleStateAfterLibraryRefresh,
  recursivePreviewCanvasClass,
  shouldApplyEpisodeRangeValidation,
  buildLibraryOrganizationDiagnosticEntry,
  formatLibraryOrganizationFailureMessage,
  formatLibraryOrganizationRecoveryWarning,
  formatLibraryOrganizationUndoFailureMessage,
  formatLibraryOrganizationUndoRecoveryWarning,
  formatLibraryOrganizationUndoSuccessMessage,
  shouldShowRowSourceContext,
  sourceFolderCount,
} from "./utils/libraryPreview.js";

import {
  applyOrganizationPlanInspection,
  buildLibraryOrganizationPlan,
  collectInspectableOrganizationCandidates,
  type LibraryOrganizationPlan,
} from "./utils/libraryOrganizationPlan.js";
type Config = {
  theme: string;
  baseColor: import("./utils/baseColors").BaseColorName;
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

type DiagnosticEntry = {
  id: string;
  timestamp: string;
  operation: string;
  provider?: string;
  query?: string;
  originalFile?: string;
  proposedFile?: string;
  conflictBehavior?: string;
  reason: string;
};
type CredentialKey = "tmdb" | "tvdb" | "omdb" | "mal" | "anidb";
type SettingsTab = "general" | "naming" | "providers" | "status" | "about";

type SourceStatus = {
  name: string;
  description: string;
  status:
    | "online"
    | "offline"
    | "warning"
    | "credentials"
    | "configured"
    | "not-configured"
    | "checking"
    | "error"
    | "not-checked";
  message: string;
  latencyMs: number;
  lastSuccessfulCheck?: string;
  udpStatus?: SourceStatus["status"];
  udpMessage?: string;
  logo?: string;
};

const SOURCE_SUCCESS_TIMESTAMPS_KEY = "aniloom-provider-last-successful-checks";
function loadSourceSuccessTimestamps(): Record<string, string> {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(SOURCE_SUCCESS_TIMESTAMPS_KEY) || "{}",
    );
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
function successfulSourceStatus(status: SourceStatus["status"]) {
  return status === "online" || status === "configured";
}
const defaults: Config = {
  theme: "system",
  baseColor: "neutral",
  defaultMetadataProvider: "TVmaze",
  accent: "sky",
  font: "Google Sans",
  customFont: "",
  soundEffects: true,
  updateNotifications: true,
  tmdb: "",
  tvdb: "",
  omdb: "",
  mal: "",
  anidb: "aniloom",
  anidbUsername: "",
  anidbPassword: "",
  rememberAniDBPassword: false,
  renameConflictBehavior: "stop",
  folderOrganizationEnabled: false,
  folderOrganizationTemplate: "{series_title}/Season {season:02}",
};

const accentChoices = [
  {
    value: "amber",
    label: "Amber",
    color: "oklch(0.77 0.16 70)",
  },
  {
    value: "blue",
    label: "Blue",
    color: "oklch(0.42 0.18 266)",
  },
  {
    value: "cyan",
    label: "Cyan",
    color: "oklch(0.71 0.13 215)",
  },
  {
    value: "emerald",
    label: "Emerald",
    color: "oklch(0.70 0.15 162)",
  },
  {
    value: "fuchsia",
    label: "Fuchsia",
    color: "oklch(0.67 0.26 322)",
  },
  {
    value: "green",
    label: "Green",
    color: "oklch(0.648 0.2 131.684)",
  },
  {
    value: "indigo",
    label: "Indigo",
    color: "oklch(0.59 0.20 277)",
  },
  {
    value: "lime",
    label: "Lime",
    color: "oklch(0.77 0.20 131)",
  },
  {
    value: "neutral",
    label: "Neutral",
    color: "oklch(0.922 0 0)",
  },
  {
    value: "orange",
    label: "Orange",
    color: "oklch(0.705 0.213 47.604)",
  },
  {
    value: "pink",
    label: "Pink",
    color: "oklch(0.66 0.21 354)",
  },
  {
    value: "purple",
    label: "Purple",
    color: "oklch(0.63 0.23 304)",
  },
  {
    value: "red",
    label: "Red",
    color: "oklch(0.637 0.237 25.331)",
  },
  {
    value: "rose",
    label: "Rose",
    color: "oklch(0.645 0.246 16.439)",
  },
  {
    value: "sky",
    label: "Sky",
    color: "oklch(0.68 0.15 237)",
  },
  {
    value: "teal",
    label: "Teal",
    color: "oklch(0.70 0.12 183)",
  },
  {
    value: "violet",
    label: "Violet",
    color: "oklch(0.606 0.25 292.717)",
  },
  {
    value: "yellow",
    label: "Yellow",
    color: "oklch(0.795 0.184 86.047)",
  },
];

const googleFontFamilies = new Set([
  "Bricolage Grotesque",
  "DM Sans",
  "Figtree",
  "Geist Sans",
  "Google Sans",
  "Inter",
  "JetBrains Mono",
  "Manrope",
  "Noto Sans",
  "Nunito Sans",
  "Outfit",
  "Plus Jakarta Sans",
  "Poppins",
  "Public Sans",
  "Raleway",
  "Roboto",
  "Space Grotesk",
  "Open Sans",
  "Source Sans Pro",
  "Lato",
  "Montserrat",
]);

const LEGACY_DEFAULT_CUSTOM_TEMPLATE =
  "{series_title} - S{season:02}E{episode:02} - {episode_title}";
const CONTINUOUS_TWO_DIGIT_TEMPLATE =
  "{series_title} - {absolute_episode:02} - {episode_title}";
const formats = [
  {
    label: "Title S01 E01 - Episode Title",
    value: DEFAULT_CUSTOM_TEMPLATE,
  },
  {
    label: "Title - S01E01 - Episode Title",
    value: "{title} - S{season}E{episode} - {episodeTitle}",
  },
  {
    label: "S01E01 - Episode Title",
    value: "S{season}E{episode} - {episodeTitle}",
  },
  {
    label: "Title - 01 - Episode Title",
    value: CONTINUOUS_TWO_DIGIT_TEMPLATE,
  },
  {
    label: "Title [S01E01] Episode Title",
    value: "{title} [S{season}E{episode}] {episodeTitle}",
  },
  {
    label: "Title.S01E01.Episode.Title",
    value: "{title}.S{season}E{episode}.{episodeTitle}",
  },
  {
    label: "Title - 001 - Episode Title",
    value: "{series_title} - {absolute_episode:03} - {episode_title}",
  },
  {
    label: "Title S01 E01 - 001 - Episode Title",
    value:
      "{series_title} S{season:02} E{episode:02} - {absolute_episode:03} - {episode_title}",
  },
];
const movieFormats = [
  { label: "Title (Year)", value: DEFAULT_MOVIE_TEMPLATE },
  { label: "Title - Year", value: "{series_title} - {year}" },
  { label: "Title [Year]", value: "{series_title} [{year}]" },
  { label: "Title", value: "{series_title}" },
];
const specialFormats = [
  {
    label: "Title - Special 01 - Special Title",
    value: DEFAULT_SPECIAL_TEMPLATE,
  },
  ...formats,
];

const bundledFontChoices = [
  "Bricolage Grotesque",
  "DM Sans",
  "Figtree",
  "Geist Sans",
  "Google Sans",
  "Inter",
  "JetBrains Mono",
  "Manrope",
  "Noto Sans",
  "Nunito Sans",
  "Outfit",
  "Plus Jakarta Sans",
  "Poppins",
  "Public Sans",
  "Raleway",
  "Roboto",
  "Space Grotesk",
  "Segoe UI Variable",
  "Segoe UI",
  "Open Sans",
  "Source Sans Pro",
  "Lato",
  "Montserrat",
  "Bahnschrift",
];

const credentialItems: Array<{
  key: CredentialKey;
  name: string;
  placeholder: string;
}> = [
  {
    key: "tmdb",
    name: "TheMovieDB",
    placeholder: "Bearer token or API key",
  },
  {
    key: "tvdb",
    name: "TheTVDB",
    placeholder: "API key",
  },
  {
    key: "omdb",
    name: "OMDb",
    placeholder: "API key",
  },
  {
    key: "mal",
    name: "MyAnimeList",
    placeholder: "Client ID",
  },
  {
    key: "anidb",
    name: "AniDB",
    placeholder: "Client identifier",
  },
];

function IconTip({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="radix-tooltip" sideOffset={6}>
          {label}
          <Tooltip.Arrow className="radix-tooltip-arrow" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

function isValidGoogleFontUrl(value: string) {
  return parseGoogleFontFamilyFromUrl(value) !== null;
}

function isInstalledFontFamily(value: string) {
  const family = normalizeFontFamilyName(value);

  if (!isSafeFontFamilyName(family)) {
    return false;
  }

  if (typeof document === "undefined") {
    return false;
  }

  const testText = "mmmmmmmmmmlliWW1234567890";
  const testSize = "72px";

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (!context) {
    return false;
  }

  const fallbackFamilies = ["monospace", "serif", "sans-serif"];

  return fallbackFamilies.some((fallback) => {
    context.font = `${testSize} ${fallback}`;
    const fallbackWidth = context.measureText(testText).width;

    context.font = `${testSize} "${family}", ${fallback}`;

    const selectedWidth = context.measureText(testText).width;

    return selectedWidth !== fallbackWidth;
  });
}

function cleanStatusError(error: unknown) {
  const message = String(error);

  return message.replace(/^error:\s*/i, "").trim();
}

function isEmptyLibraryPreviewError(error: unknown) {
  return /no supported video files were found in the selected folder(?: or its scanned subfolders)?/i.test(
    cleanStatusError(error),
  );
}

function diagnosticFilename(value: string | undefined) {
  if (!value) return undefined;
  return value.split(/[\\/]/).pop() || undefined;
}
function sanitizedDiagnosticReason(error: unknown) {
  const rawReason = cleanStatusError(error);

  if (
    /timed? out|timeout|connection attempt failed|failed to respond|network is unreachable|no such host|connection refused|wsarecv|read tcp|dial tcp/i.test(
      rawReason,
    )
  ) {
    return "Network connection timed out or the provider could not be reached.";
  }

  return rawReason
    .replace(
      /((?:api[_ -]?key|token|password|authorization|client[_ -]?id)\s*[:=]\s*)\S+/gi,
      "$1[redacted]",
    )
    .replace(/https?:\/\/\S+/gi, "[request URL redacted]")
    .replace(
      /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g,
      "[network address redacted]",
    )
    .replace(
      /\b(?:[a-f0-9]{0,4}:){2,7}[a-f0-9]{0,4}\b/gi,
      "[network address redacted]",
    )
    .replace(/[A-Za-z]:\\[^\r\n"'<>|]+/g, "[local path redacted]")
    .replace(/\\\\[^\r\n"'<>|]+/g, "[network path redacted]")
    .slice(0, 1000);
}

function replacePathFilename(fullPath: string, filename: string) {
  const separatorIndex = Math.max(
    fullPath.lastIndexOf("\\"),
    fullPath.lastIndexOf("/"),
  );

  if (separatorIndex < 0) {
    return filename;
  }

  return fullPath.slice(0, separatorIndex + 1) + filename;
}

function importedEpisodeTitle(row: FilenameRow) {
  return extractImportedEpisodeTitle(row.original, row.episode);
}

function metadataSeasonFromTitle(hit: Hit) {
  const explicitSeason = hit.title.match(/\bSeason\s+(\d+)\b/i);
  if (explicitSeason) return Number(explicitSeason[1]);
  const ordinalSeason = hit.title.match(/\b(\d+)(?:st|nd|rd|th)\s+Season\b/i);
  if (ordinalSeason) return Number(ordinalSeason[1]);
  return 1;
}

function normalizedSeriesTitle(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function filenameTitleForMetadata(hit: Hit) {
  const separateReleaseProvider =
    hit.provider === "AniList" || hit.provider === "Kitsu";
  if (!separateReleaseProvider || hit.mediaType?.toUpperCase() !== "TV") {
    return hit.title;
  }

  return kitsuBaseTitle(hit.title) || hit.title;
}

type ImportedEvidence = {
  title: string;
  season: number;
  firstEpisode: number;
  lastEpisode: number;
  fileCount: number;
};

const MINIMUM_MANUAL_UPDATE_FEEDBACK_MS = 700;
const UNRESOLVED_RECOVERY_WARNING =
  "A previous organization transaction has unresolved recovery artifacts. Do not start another organization operation.";

export default function App() {
  const { sidebarWidth, startSidebarResize, resetSidebarWidth } =
    useResizableSidebar();
  const [rows, setRows] = useState<FilenameRow[]>([]);
  const [title, setTitle] = useState("");
  const [provider, setProvider] = useState<Provider>(providers[0]);

  const [settings, setSettings] = useState<Config>(defaults);
  const [draft, setDraft] = useState<Config>(defaults);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renameConfirmOpen, setRenameConfirmOpen] = useState(false);
  const [subtitleLanguageOpen, setSubtitleLanguageOpen] = useState(false);
  const [subtitleDialogMode, setSubtitleDialogMode] = useState<
    "detected" | "selected"
  >("selected");
  const [subtitleLanguage, setSubtitleLanguage] = useState("en");
  const [subtitleCustomLanguage, setSubtitleCustomLanguage] = useState("");
  const [pendingSubtitleRows, setPendingSubtitleRows] = useState<
    FilenameRow[] | null
  >(null);
  const [pendingSubtitleMatched, setPendingSubtitleMatched] = useState(0);
  const [pendingSubtitleUnmatched, setPendingSubtitleUnmatched] = useState(0);
  const [pendingSubtitleContext, setPendingSubtitleContext] = useState<{
    title: string;
    season: number;
    first: number;
    seasons: number[];
  } | null>(null);
  const [subtitlePreviewSnapshot, setSubtitlePreviewSnapshot] = useState<{
    rows: FilenameRow[];
    title: string;
    season: number;
    first: number;
    seasons: number[];
    seasonDetails: SeasonDetail[];
    folderWatchActive: boolean;
  } | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [focusCredential, setFocusCredential] = useState<CredentialKey | null>(
    null,
  );
  const [fontOpen, setFontOpen] = useState(false);
  const [accentOpen, setAccentOpen] = useState(false);
  const [fontModalOpen, setFontModalOpen] = useState(false);
  const [fontUrl, setFontUrl] = useState("");
  const fontInputIsUrl = isValidGoogleFontUrl(fontUrl);

  const fontInputIsInstalledFamily = isInstalledFontFamily(fontUrl);

  const validFontInput = fontInputIsUrl || fontInputIsInstalledFamily;

  const showFontInputError = Boolean(fontUrl.trim()) && !validFontInput;
  const [addedFonts, setAddedFonts] = useState<string[]>([]);
  const [fontOrigins, setFontOrigins] = useState<Record<string, FontOrigin>>(
    {},
  );
  const [customNaming, setCustomNaming] = useState(DEFAULT_CUSTOM_TEMPLATE);
  const [specialFormat, setSpecialFormat] = useState(DEFAULT_SPECIAL_TEMPLATE);
  const [specialCustomNaming, setSpecialCustomNaming] = useState(
    DEFAULT_SPECIAL_TEMPLATE,
  );
  const [movieFormat, setMovieFormat] = useState(DEFAULT_MOVIE_TEMPLATE);
  const [movieCustomNaming, setMovieCustomNaming] = useState(
    DEFAULT_MOVIE_TEMPLATE,
  );

  const [status, setStatusState] = useState("Ready. Add media to begin.");
  const [providerFailure, setProviderFailure] =
    useState<ProviderFailure | null>(null);
  const [appVersion, setAppVersion] = useState("1.7.0");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateCheckState>("idle");
  const [updateMessage, setUpdateMessage] = useState("Not checked");
  const updateAutoCheckStartedRef = useRef(false);
  const updateCheckRunningRef = useRef(false);
  const updateCheckFeedbackTimerRef = useRef<number | null>(null);
  const [manualUpdateFeedbackActive, setManualUpdateFeedbackActive] =
    useState(false);
  const [organizationApplyState, setOrganizationApplyState] =
    useState<ActionButtonState>("idle");
  const [organizationUndoState, setOrganizationUndoState] =
    useState<ActionButtonState>("idle");
  const [renameConfirmState, setRenameConfirmState] =
    useState<ActionButtonState>("idle");
  const actionCloseSchedulerRef = useRef<ReturnType<
    typeof createActionCloseScheduler
  > | null>(null);
  if (!actionCloseSchedulerRef.current) {
    actionCloseSchedulerRef.current = createActionCloseScheduler();
  }
  const cancelDialogActionClose = (key?: DialogActionKey) => {
    if (key) actionCloseSchedulerRef.current?.cancel(key);
    else actionCloseSchedulerRef.current?.cancelAll();
  };
  const scheduleDialogActionClose = (
    key: DialogActionKey,
    session: number,
    closeFn: () => void,
  ) => {
    actionCloseSchedulerRef.current?.schedule(
      key,
      effectiveSuccessHoldMs(),
      () => {
        if (session !== workspaceSessionRef.current) return;
        closeFn();
      },
    );
  };
  useEffect(() => {
    return () => {
      actionCloseSchedulerRef.current?.cancelAll();
    };
  }, []);
  useEffect(() => {
    if (renameConfirmOpen) {
      setRenameConfirmState("idle");
    }
  }, [renameConfirmOpen]);
  const statusTimerRef = useRef<number | null>(null);
  const statusVersionRef = useRef(0);
  const [statusWarningDetails, setStatusWarningDetails] =
    useState<EpisodeGroupWarningDetails | null>(null);
  const statusWarningDetailsRef = useRef<EpisodeGroupWarningDetails | null>(
    null,
  );

  function setStatus(
    message: string,
    warningDetails: EpisodeGroupWarningDetails | null = null,
  ) {
    statusVersionRef.current += 1;

    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }

    if (!warningDetails && statusWarningDetailsRef.current) {
      setSeasonOverrideDetailsOpen(false);
    }
    statusWarningDetailsRef.current = warningDetails;
    setStatusWarningDetails(warningDetails);
    setStatusState(message);
  }

  function setTemporaryStatus(
    message: string,
    restoreMessage: string,
    duration = 2500,
  ) {
    setStatus(message);

    const version = statusVersionRef.current;

    statusTimerRef.current = window.setTimeout(() => {
      statusTimerRef.current = null;

      if (statusVersionRef.current !== version) return;

      statusVersionRef.current += 1;
      setStatusState(restoreMessage);
    }, duration);
  }

  const [valid, setValid] = useState<Record<string, string>>({});
  const [aniDBPasswordSaved, setAniDBPasswordSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [settingsDataBusy, setSettingsDataBusy] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticEntry[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [rowsBeforeRename, setRowsBeforeRename] = useState<
    FilenameRow[] | null
  >(null);

  const [season, setSeason] = useState(1);
  const [first, setFirst] = useState(1);
  const [format, setFormat] = useState(formats[0].value);
  const [quotes, setQuotes] = useState(false);
  const [useFullMetadataTitle, setUseFullMetadataTitle] = useState(false);
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [seasonOverrideDetailsOpen, setSeasonOverrideDetailsOpen] =
    useState(false);
  const [mismatchEvidence, setMismatchEvidence] =
    useState<ImportedEvidence | null>(null);
  const [mismatchHit, setMismatchHit] = useState<Hit | null>(null);
  const [mismatchSeason, setMismatchSeason] = useState(1);
  const [mismatchOverrideKey, setMismatchOverrideKey] = useState("");
  const [mismatchFromSeasonSelector, setMismatchFromSeasonSelector] =
    useState(false);
  const [mismatchVerification, setMismatchVerification] =
    useState<SeasonVerificationResult | null>(null);
  const [verifiedImportedSeason, setVerifiedImportedSeason] = useState<
    number | null
  >(null);
  const [verifiedImportedVerification, setVerifiedImportedVerification] =
    useState<SeasonVerificationResult | null>(null);

  const [searchResult, setSearchResult] = useState("");
  const [metadataDialogOpen, setMetadataDialogOpen] = useState(false);
  const [pendingHit, setPendingHit] = useState<Hit | null>(null);
  const [metadataQuery, setMetadataQuery] = useState("");
  const [metadataSearching, setMetadataSearching] = useState(false);
  const [metadataSearchError, setMetadataSearchError] = useState("");
  const [metadataApplying, setMetadataApplying] = useState(false);
  const [metadataPreviewingHit, setMetadataPreviewingHit] =
    useState<Hit | null>(null);
  const [metadataPreviewProgress, setMetadataPreviewProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [sidebarMetadataApplying, setSidebarMetadataApplying] =
    useState<Hit | null>(null);
  const [episodeTitlesLoading, setEpisodeTitlesLoading] = useState(false);
  const [episodeLoadElapsedSeconds, setEpisodeLoadElapsedSeconds] = useState(0);
  const episodeLoadStartedAtRef = useRef<number | null>(null);
  const [hits, setHits] = useState<Hit[]>([]);
  const [selectedHit, setSelectedHit] = useState<Hit | null>(null);
  const [detectedSeasons, setDetectedSeasons] = useState<number[]>([1]);
  const [seasonDetails, setSeasonDetails] = useState<SeasonDetail[]>([
    { season: 1, episodes: 0 },
  ]);
  const [episodeGroupState, setEpisodeGroupState] = useState<EpisodeGroupState>(
    EMPTY_EPISODE_GROUP_STATE,
  );
  const [episodeGroupLoading, setEpisodeGroupLoading] = useState(false);
  const [tmdbCredentialEpoch, setTmdbCredentialEpoch] = useState(0);
  const lastTmdbCredentialRef = useRef<string | null>(null);
  const [malCredentialEpoch, setMalCredentialEpoch] = useState(0);
  const lastMalCredentialRef = useRef<string | null>(null);
  const [tvdbCredentialEpoch, setTvdbCredentialEpoch] = useState(0);
  const lastTvdbCredentialRef = useRef<string | null>(null);
  const [omdbCredentialEpoch, setOmdbCredentialEpoch] = useState(0);
  const lastOmdbCredentialRef = useRef<string | null>(null);
  const [anidbCredentialEpoch, setAnidbCredentialEpoch] = useState(0);
  const lastAnidbCredentialRef = useRef<string | null>(null);
  const [groupDetailsRefreshNonce, setGroupDetailsRefreshNonce] = useState(0);
  const [activeGroupDetailsState, setActiveGroupDetailsState] =
    useState<ActiveGroupDetailsState>(EMPTY_ACTIVE_GROUP_DETAILS_STATE);
  const activeGroupDetailsCoordinatorRef = useRef<ReturnType<
    typeof createActiveGroupDetailsCoordinator
  > | null>(null);
  if (!activeGroupDetailsCoordinatorRef.current) {
    activeGroupDetailsCoordinatorRef.current =
      createActiveGroupDetailsCoordinator((nextState) => {
        setActiveGroupDetailsState(nextState);
      });
  }
  const selectedHitRef = useRef<Hit | null>(selectedHit);
  selectedHitRef.current = selectedHit;
  const episodeGroupStateRef = useRef<EpisodeGroupState>(episodeGroupState);
  episodeGroupStateRef.current = episodeGroupState;
  const activeEpisodeGroupId = activeEpisodeGroupIdForHit(
    episodeGroupState,
    selectedHit,
  );
  const metadataSelectionRequestRef = useRef(0);
  const metadataPreviewRequestRef = useRef(0);
  const previewRequestRef = useRef(0);
  const episodeLoadRequestRef = useRef(0);
  const importedEpisodeTitlesRef = useRef<Map<string, string>>(new Map());
  const importedBaselinesRef = useRef<Map<string, ImportedRowBaseline>>(
    new Map(),
  );
  const baselinesBeforeRenameRef = useRef<Map<
    string,
    ImportedRowBaseline
  > | null>(null);
  const detectedSubtitlesIgnoredRef = useRef(false);
  const detectedSubtitleFallbackLanguageRef = useRef("");
  const manualTitleRef = useRef(false);
  const workspaceSessionRef = useRef(0);
  const folderRefreshPendingRef = useRef(false);
  const folderRefreshRunIdRef = useRef(0);
  const folderRefreshActiveRunIdRef = useRef(0);
  const directRecoverySuppressedSessionRef = useRef<number | null>(null);
  const fileOpRunningRef = useRef(false);
  const [fileOpRunning, setFileOpRunning] = useState(false);
  const windowBlurredRef = useRef(false);
  const [folderWatchActive, setFolderWatchActive] = useState(false);
  const watcherPausedForUndoRef = useRef<{
    session: number;
    active: boolean;
  } | null>(null);
  const [libraryPreviewRoot, setLibraryPreviewRoot] = useState("");
  const [librarySummary, setLibrarySummary] =
    useState<LibraryScanSummaryType | null>(null);
  const [libraryPreviewActive, setLibraryPreviewActive] = useState(false);
  const [librarySubtitleState, setLibrarySubtitleState] = useState<
    "none" | "pending" | "ignored" | "resolved"
  >("none");
  const [libraryReviewPreview, setLibraryReviewPreview] =
    useState<LibraryScanPreview | null>(null);
  const [libraryReviewOpen, setLibraryReviewOpen] = useState(false);
  const [organizationPlanOpen, setOrganizationPlanOpen] = useState(false);
  const [organizationPlanLoading, setOrganizationPlanLoading] = useState(false);
  const [organizationPlan, setOrganizationPlan] =
    useState<LibraryOrganizationPlan | null>(null);
  const [organizationExecuting, setOrganizationExecuting] = useState(false);
  const [canOrganizationUndo, setCanOrganizationUndo] = useState(false);
  const [organizationUndoRoot, setOrganizationUndoRoot] = useState("");
  const [organizationRecoveryUnresolved, setOrganizationRecoveryUnresolved] =
    useState(false);
  const [organizationResultMessage, setOrganizationResultMessage] =
    useState("");
  const [organizationRecoveryWarning, setOrganizationRecoveryWarning] =
    useState("");
  const [organizationWatcherWarning, setOrganizationWatcherWarning] =
    useState("");
  const libraryWatcherCoordinatorRef = useRef<ReturnType<
    typeof createLibraryPreviewWatcherCoordinator
  > | null>(null);
  if (!libraryWatcherCoordinatorRef.current) {
    libraryWatcherCoordinatorRef.current =
      createLibraryPreviewWatcherCoordinator({
        start: (root: string) => api.startLibraryPreviewWatcher(root, true),
        stop: () => api.stopLibraryPreviewWatcher(),
      });
  }
  const libraryRefreshPendingRef = useRef(false);
  const libraryRefreshRunIdRef = useRef(0);
  const libraryRefreshActiveRunIdRef = useRef(0);
  const folderRefreshBlockedRef = useRef(false);
  const libraryRefreshBlockedRef = useRef(false);
  const renameActionMessageRef = useRef("");
  const addDroppedFolderRef = useRef<(paths: string[]) => Promise<void>>(
    async () => {},
  );
  const libraryChangedHandlerRef = useRef<(eventPath?: string) => void>(
    () => {},
  );
  const folderChangedHandlerRef = useRef<() => void>(() => {});
  const windowFocusHandlerRef = useRef<() => void>(() => {});
  const refreshWatchedFolderRef = useRef<
    (reason?: "automatic" | "focus" | "manual") => Promise<void>
  >(async () => {});
  const refreshLibraryPreviewRef = useRef<
    (reason?: "automatic" | "manual") => Promise<void>
  >(async () => {});
  const libraryEvidenceRef = useRef<LibraryScanPreview["evidence"]>([]);
  const librarySelectedPathsRef = useRef<string[]>([]);
  const librarySelectedFoldersRef = useRef<string[]>([]);
  const libraryOrganizationUndoPathsRef = useRef<string[]>([]);
  const [manualFolderRefreshing, setManualFolderRefreshing] = useState(false);

  const [sourceStatuses, setSourceStatuses] = useState<SourceStatus[]>(() => {
    const savedTimestamps = loadSourceSuccessTimestamps();
    return providers.map((item) => ({
      name: item.name,
      description: item.note,
      status: "not-checked",
      message: "Ready to check",
      latencyMs: 0,
      lastSuccessfulCheck: savedTimestamps[item.name],
      logo: item.logo,
    }));
  });
  const [checkingSources, setCheckingSources] = useState(false);
  useEffect(() => {
    const timestamps = Object.fromEntries(
      sourceStatuses
        .filter((source) => Boolean(source.lastSuccessfulCheck))
        .map((source) => [source.name, source.lastSuccessfulCheck]),
    );
    localStorage.setItem(
      SOURCE_SUCCESS_TIMESTAMPS_KEY,
      JSON.stringify(timestamps),
    );
  }, [sourceStatuses]);
  const sourceStatusAutoCheckStartedRef = useRef(false);
  const sourceStatusCheckRunningRef = useRef(false);
  const displaySourceStatuses = useMemo(
    () =>
      sourceStatuses.map((source) => {
        const providerInfo = providers.find(
          (item) => item.name === source.name,
        );

        const credential = providerInfo?.credential;

        const missingCredential =
          Boolean(credential) && !draft[credential!].trim();

        return {
          ...source,
          skipDuringCheck: missingCredential,
        };
      }),
    [sourceStatuses, draft],
  );
  const [columnWidths, setColumnWidths] = useState<FilenameColumnWidths>({
    select: 42,
    number: 54,
    original: 430,
    episode: 240,
    renamed: 420,
  });

  useEffect(() => {
    OnFileDrop((_x, _y, paths) => {
      void addDroppedFolderRef.current(paths);
    }, true);
    return () => OnFileDropOff();
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
      if (updateCheckFeedbackTimerRef.current !== null) {
        window.clearTimeout(updateCheckFeedbackTimerRef.current);
      }
    };
  }, []);
  useEffect(() => {
    if (!episodeTitlesLoading || episodeLoadStartedAtRef.current === null)
      return;
    const updateElapsedTime = () => {
      const startedAt = episodeLoadStartedAtRef.current;
      if (startedAt === null) return;
      setEpisodeLoadElapsedSeconds(
        Math.max(0, Math.floor((performance.now() - startedAt) / 1000)),
      );
    };
    updateElapsedTime();
    const timer = window.setInterval(updateElapsedTime, 250);
    return () => window.clearInterval(timer);
  }, [episodeTitlesLoading]);

  const folderRefreshBlocked =
    busy ||
    fileOpRunning ||
    metadataApplying ||
    Boolean(sidebarMetadataApplying) ||
    episodeTitlesLoading ||
    mismatchOpen ||
    renameConfirmOpen ||
    subtitleLanguageOpen;
  const libraryRefreshBlocked =
    busy ||
    fileOpRunning ||
    organizationExecuting ||
    organizationPlanLoading ||
    organizationPlanOpen ||
    libraryReviewOpen ||
    metadataApplying ||
    Boolean(sidebarMetadataApplying) ||
    episodeTitlesLoading ||
    mismatchOpen ||
    subtitleLanguageOpen;
  const effectiveCanOrganizationUndo = canUndoLibraryOrganizationForRoot(
    {
      available: canOrganizationUndo,
      recoveryUnresolved: organizationRecoveryUnresolved,
      root: organizationUndoRoot,
    },
    libraryPreviewRoot,
  );
  folderRefreshBlockedRef.current = folderRefreshBlocked;
  libraryRefreshBlockedRef.current = libraryRefreshBlocked;

  useEffect(() => {
    if (
      !libraryPreviewActive ||
      !rows.length ||
      !libraryEvidenceRef.current.length
    ) {
      return;
    }
    const enrichedRows = enrichLibraryRows(
      rows,
      libraryEvidenceRef.current,
    ) as FilenameRow[];
    if (!hasLibraryRowEvidence(rows, enrichedRows)) {
      setRows(enrichedRows);
    }
  }, [rows, libraryPreviewActive, detectedSeasons]);
  useEffect(() => {
    const cancelLibraryListener = EventsOn(
      "library:changed",
      (eventPath?: string) => {
        libraryChangedHandlerRef.current(eventPath);
      },
    );
    return () => cancelLibraryListener();
  }, []);
  useEffect(() => {
    const cancelFolderListener = EventsOn("folder:changed", () => {
      folderChangedHandlerRef.current();
    });

    return () => cancelFolderListener();
  }, []);

  useEffect(() => {
    if (
      folderRefreshPendingRef.current &&
      shouldRunWatchedFolderRefresh({
        folderWatchActive,
        suppressedSession: directRecoverySuppressedSessionRef.current,
        currentSession: workspaceSessionRef.current,
        activeRunId: folderRefreshActiveRunIdRef.current,
        blocked: folderRefreshBlocked,
      })
    ) {
      void refreshWatchedFolderRef.current();
    }
  }, [folderRefreshBlocked, folderWatchActive]);

  useEffect(() => {
    if (
      !libraryRefreshBlocked &&
      libraryRefreshPendingRef.current &&
      libraryRefreshActiveRunIdRef.current === 0 &&
      libraryPreviewActive &&
      libraryPreviewRoot
    ) {
      void refreshLibraryPreviewRef.current();
    }
  }, [libraryRefreshBlocked, libraryPreviewActive, libraryPreviewRoot]);

  useEffect(() => {
    const handleWindowBlur = () => {
      windowBlurredRef.current = true;
    };

    const handleWindowFocus = () => {
      windowFocusHandlerRef.current();
    };

    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("focus", handleWindowFocus);

    return () => {
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const saved = await api.loadSettings();
        const merged: Config = {
          ...defaults,
          ...(saved ?? {}),
        };

        if (!merged.font) {
          merged.font = "Google Sans";
        }

        setSettings(merged);
        setDraft(merged);
        setProvider(
          providers.find(
            (item) => item.name === merged.defaultMetadataProvider,
          ) ?? providers[0],
        );
        setAniDBPasswordSaved(
          Boolean(await api.hasSavedAniDBSessionPassword()),
        );
        const version = await api.appVersion();
        if (version) setAppVersion(version);
        if (merged.updateNotifications && !updateAutoCheckStartedRef.current) {
          updateAutoCheckStartedRef.current = true;
          window.setTimeout(() => void checkForUpdates(false), 1200);
        }
      } catch {
        setSettings(defaults);
        setDraft(defaults);
      }
    };

    setAddedFonts(
      parseStoredFontList(localStorage.getItem(GOOGLE_FONTS_STORAGE_KEY)),
    );
    setFontOrigins(
      parseStoredFontOrigins(
        localStorage.getItem(GOOGLE_FONT_ORIGINS_STORAGE_KEY),
      ),
    );
    const savedCustomNaming = localStorage.getItem("aniloom-custom-naming");
    const savedFilenameFormat = localStorage.getItem("aniloom-filename-format");
    const migratedFilenameFormat =
      savedFilenameFormat === "{title} - {episode} - {episodeTitle}"
        ? CONTINUOUS_TWO_DIGIT_TEMPLATE
        : savedFilenameFormat;
    setCustomNaming(
      !savedCustomNaming || savedCustomNaming === LEGACY_DEFAULT_CUSTOM_TEMPLATE
        ? DEFAULT_CUSTOM_TEMPLATE
        : savedCustomNaming,
    );
    setFormat(
      !migratedFilenameFormat ||
        migratedFilenameFormat === LEGACY_DEFAULT_CUSTOM_TEMPLATE
        ? formats[0].value
        : migratedFilenameFormat,
    );
    const savedSpecialFormat = localStorage.getItem(
      "aniloom-special-filename-format",
    );
    const savedSpecialCustomNaming =
      localStorage.getItem("aniloom-special-custom-naming") ||
      DEFAULT_SPECIAL_TEMPLATE;
    const savedSpecialUsesLegacyDefault =
      (!savedSpecialFormat || savedSpecialFormat === "custom") &&
      savedSpecialCustomNaming === DEFAULT_SPECIAL_TEMPLATE;
    setSpecialFormat(
      savedSpecialUsesLegacyDefault
        ? DEFAULT_SPECIAL_TEMPLATE
        : savedSpecialFormat || DEFAULT_SPECIAL_TEMPLATE,
    );
    setSpecialCustomNaming(savedSpecialCustomNaming);
    setMovieFormat(
      localStorage.getItem("aniloom-movie-filename-format") ||
        DEFAULT_MOVIE_TEMPLATE,
    );
    setMovieCustomNaming(
      localStorage.getItem("aniloom-movie-custom-naming") ||
        DEFAULT_MOVIE_TEMPLATE,
    );
    setQuotes(localStorage.getItem("aniloom-filename-quotes") === "true");
    setUseFullMetadataTitle(
      localStorage.getItem("aniloom-full-metadata-title") === "true",
    );
    void load();
  }, []);

  const activeAppearanceConfig = settingsOpen ? draft : settings;
  const activeFontSelected =
    activeAppearanceConfig.font === "custom"
      ? (activeAppearanceConfig.customFont || "").trim()
      : activeAppearanceConfig.font;
  const activeGoogleFontUrl = shouldLoadGoogleFontStylesheet({
    selected: activeFontSelected,
    bundledGoogleFonts: googleFontFamilies,
    fontOrigins,
  })
    ? buildGoogleFontStylesheetUrl(activeFontSelected)
    : null;
  const activeGoogleFontFallbackUrl = activeGoogleFontUrl
    ? buildGoogleFontStylesheetUrl(activeFontSelected, {
        includeWeights: false,
      })
    : null;

  useEffect(() => {
    syncGoogleFontStylesheetLink(document, activeGoogleFontUrl, undefined, {
      fallbackHref: activeGoogleFontFallbackUrl,
    });
  }, [activeGoogleFontUrl, activeGoogleFontFallbackUrl]);

  useEffect(() => {
    const active = settingsOpen ? draft : settings;

    document.documentElement.dataset.theme = active.theme || "system";
    document.documentElement.dataset.baseColor = active.baseColor || "neutral";
    document.documentElement.dataset.accent = active.accent || "sky";

    const chosenFont =
      active.font === "custom" ? (active.customFont || "").trim() : active.font;

    document.documentElement.style.setProperty(
      "--app-font",
      formatCssFontStack(chosenFont),
    );
  }, [settings, draft, settingsOpen]);

  useEffect(() => {
    let cancelled = false;
    void api
      .getLibraryOrganizationUndoState()
      .then((state: any) => {
        if (cancelled || !state) return;
        const unresolved = Boolean(state.recoveryUnresolved);
        setCanOrganizationUndo(Boolean(state.available) && !unresolved);
        setOrganizationRecoveryUnresolved(unresolved);
        setOrganizationUndoRoot(String(state.root || ""));
        setOrganizationRecoveryWarning(
          unresolved ? UNRESOLVED_RECOVERY_WARNING : "",
        );
      })
      .catch(() => {
        // Startup state probing is best-effort; normal organization actions still report errors.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const importedInventory = useMemo(
    () => buildImportedSeasonInventory(rows, title),
    [rows, title],
  );
  const importedEvidence = importedInventory.primaryEvidence;
  const hasAnyRows = rows.length > 0;
  const detectedSeasonKeys = Object.keys(detectedSeasonCounts(rows))
    .map(Number)
    .filter((s) => s > 0);
  const hasCanonicalSequenceImport =
    detectedSeasonKeys.length >= 2 || detectedSeasonKeys.some((s) => s > 1);
  const selectedHitProvider = selectedHit?.provider ?? "";
  const selectedHitId = selectedHit?.id ?? "";
  const selectedHitKey = showKeyForHit(selectedHit);
  const groupCatalogMatchesShow = episodeGroupState.showKey === selectedHitKey;
  const isSingleCanonicalOriginal =
    episodeGroupState.originalSeasons.length === 1 &&
    Number(episodeGroupState.originalSeasons[0].season) === 1 &&
    Number(episodeGroupState.originalSeasons[0].episodes) > 0;
  const desiredGroupId =
    selectedHitProvider === "TheMovieDB" &&
    selectedHitId &&
    hasAnyRows &&
    groupCatalogMatchesShow
      ? activeEpisodeGroupId
        ? activeEpisodeGroupId
        : hasCanonicalSequenceImport && isSingleCanonicalOriginal
          ? "__original__"
          : ""
      : "";
  const desiredGroupDetailsKey = desiredGroupId
    ? buildActiveGroupDetailsRequestKey({
        provider: selectedHitProvider,
        showId: selectedHitId,
        groupId: desiredGroupId,
        credentialEpoch: tmdbCredentialEpoch,
        refreshNonce: groupDetailsRefreshNonce,
      })
    : "";

  const seasonPartMappingSummary = useMemo(() => {
    const empty = {
      verified: false,
      hidePhantomSeasons: false,
      strategy: "none" as const,
      partLabelMode: "season" as const,
      labels: null as Record<number, string> | null,
      hasFiles: null as Record<number, boolean> | null,
    };
    if (!selectedHit || selectedHit.provider !== "TheMovieDB" || !rows.length) {
      return empty;
    }
    const curKey = showKeyForHit(selectedHit);
    if (episodeGroupState.showKey !== curKey) return empty;
    if (
      !desiredGroupDetailsKey ||
      activeGroupDetailsState.requestKey !== desiredGroupDetailsKey ||
      activeGroupDetailsState.status !== "ready" ||
      !activeGroupDetailsState.details
    ) {
      return empty;
    }
    const origSeasons = episodeGroupState.originalSeasons;
    const summaryGroup = activeEpisodeGroupId
      ? (episodeGroupState.groups.find((g) => g.id === activeEpisodeGroupId) ??
        null)
      : origSeasons.length === 1 && Number(origSeasons[0].season) === 1
        ? {
            id: "original",
            name: "Original Seasons",
            type: 1,
            typeLabel: "Original air date",
            groupCount: 1,
            episodeCount: Number(origSeasons[0].episodes || 0),
          }
        : null;
    if (!summaryGroup) return empty;
    const baselineTitlesByPath = new Map(
      Array.from(importedBaselinesRef.current.entries()).map(([k, v]) => [
        k,
        v.episodeTitle,
      ]),
    );
    return buildSeasonPartMappingSummary({
      rows,
      selectedGroup: summaryGroup,
      groupDetails: activeGroupDetailsState.details,
      groupSeasons: seasonDetails,
      originalSeasons: origSeasons,
      baselineTitlesByPath,
      fallbackSeason: season,
    });
  }, [
    selectedHit,
    rows,
    season,
    seasonDetails,
    episodeGroupState,
    activeEpisodeGroupId,
    desiredGroupDetailsKey,
    activeGroupDetailsState,
  ]);

  const importedSeasonTotals = useMemo(
    () => detectedSeasonCounts(rows),
    [rows],
  );
  const importedSeasonSelected = useMemo(
    () => detectedSeasonCounts(rows, true),
    [rows],
  );
  const displayedSidebarSeason = useMemo(
    () =>
      resolveDisplayedSidebarSeason(
        season,
        seasonDetails,
        seasonPartMappingSummary,
      ),
    [season, seasonDetails, seasonPartMappingSummary],
  );

  const mismatchKey = selectedHit
    ? `${selectedHit.provider}:${selectedHit.id}:${season}`
    : "";
  const seasonMismatch = Boolean(
    selectedHit &&
    filenameTemplateKind(selectedHit.mediaType, selectedHit.contentType) !==
      "movie" &&
    evaluateMetadataSeasonMismatch(importedInventory, season) &&
    !isVerifiedMappedSeasonTarget(season, seasonPartMappingSummary) &&
    mismatchOverrideKey !== mismatchKey,
  );

  const importedMetadataHit = useMemo(() => {
    if (!importedEvidence) return null;

    const importedBase = normalizedSeriesTitle(importedEvidence.title);
    const baseHit =
      selectedHit &&
      normalizedSeriesTitle(filenameTitleForMetadata(selectedHit)) ===
        importedBase
        ? selectedHit
        : (hits.find(
            (hit) =>
              normalizedSeriesTitle(filenameTitleForMetadata(hit)) ===
              importedBase,
          ) ?? null);

    if (!baseHit) return null;

    const importedDetail = seasonDetails.find(
      (item) => item.season === importedEvidence.season,
    ) as
      | (SeasonDetail & {
          title?: string;
          poster?: string;
          year?: number;
        })
      | undefined;

    return {
      ...baseHit,
      title: importedDetail?.title || filenameTitleForMetadata(baseHit),
      poster: importedDetail?.poster || undefined,
      year: importedDetail?.year || baseHit.year,
      episodeCount: importedDetail?.episodes || baseHit.episodeCount,
    };
  }, [hits, importedEvidence, seasonDetails, selectedHit]);

  const mismatchImportedMetadata = useMemo(() => {
    if (!mismatchEvidence) return importedMetadataHit;
    const referenceHit = selectedHit ?? mismatchHit;
    if (referenceHit?.provider === "Kitsu") {
      const importedRelease = findKitsuReleaseForSeason(
        hits,
        referenceHit.title,
        mismatchEvidence.season,
      );
      if (importedRelease) return importedRelease;
    }
    const stableSeriesHit =
      hits.find(
        (hit) =>
          hit.provider === referenceHit?.provider &&
          hit.id === referenceHit?.id,
      ) ?? referenceHit;
    const importedDetail = seasonDetails.find(
      (item) => item.season === mismatchEvidence.season,
    );
    return buildVerifiedSeasonMetadata(stableSeriesHit, importedDetail);
  }, [
    hits,
    importedMetadataHit,
    mismatchEvidence,
    mismatchHit,
    seasonDetails,
    selectedHit,
  ]);

  const ready = useMemo(
    () => rows.filter((row) => row.included).length,
    [rows],
  );

  const allRowsIncluded = rows.length > 0 && ready === rows.length;

  const someRowsIncluded = ready > 0 && ready < rows.length;

  const activeTemplateKind = filenameTemplateKind(
    selectedHit?.mediaType,
    selectedHit?.contentType,
  );
  const movieSelectionInvalid = activeTemplateKind === "movie" && ready !== 1;
  const selectedSeasonRangeIssue = useMemo(() => {
    if (
      !shouldApplyEpisodeRangeValidation(
        libraryPreviewActive,
        activeTemplateKind === "movie",
      ) ||
      (seasonPartMappingSummary.verified &&
        seasonPartMappingSummary.strategy !== "group-relative")
    ) {
      return null;
    }
    return multiSeasonEpisodeRangeIssue(
      rows.filter((row) => row.included),
      seasonDetails,
      season,
    );
  }, [
    activeTemplateKind,
    libraryPreviewActive,
    rows,
    season,
    seasonDetails,
    seasonPartMappingSummary,
  ]);
  const footerOverrideDetails = useMemo(() => {
    if (!selectedSeasonRangeIssue || !importedEvidence) return null;
    const selectedDetail = seasonDetails.find((item) => item.season === season);
    return buildSeasonOverrideDetails(
      rows,
      importedEvidence.season,
      season,
      selectedDetail?.episodes ?? 0,
    );
  }, [importedEvidence, rows, season, seasonDetails, selectedSeasonRangeIssue]);
  const activeFormat =
    activeTemplateKind === "movie"
      ? movieFormat
      : activeTemplateKind === "special"
        ? specialFormat
        : format;
  const activeCustomNaming =
    activeTemplateKind === "movie"
      ? movieCustomNaming
      : activeTemplateKind === "special"
        ? specialCustomNaming
        : customNaming;
  const activeTemplate =
    activeFormat === "custom" ? activeCustomNaming : activeFormat;
  const absoluteTemplateRequested =
    activeTemplate.includes("{absolute_episode");
  const absoluteTemplateAvailable = rows
    .filter((row) => row.included)
    .every((row) => (row.absoluteEpisode ?? 0) > 0);
  const customTemplateValid =
    isCustomTemplateValid(activeFormat, activeCustomNaming) &&
    (!absoluteTemplateRequested || absoluteTemplateAvailable);
  const seriesTemplateValid = isCustomTemplateValid(format, customNaming);
  const specialTemplateValid = isCustomTemplateValid(
    specialFormat,
    specialCustomNaming,
  );
  const movieTemplateValid = isCustomTemplateValid(
    movieFormat,
    movieCustomNaming,
  );

  const pendingVideoRenameCount = useMemo(
    () =>
      seasonMismatch || movieSelectionInvalid || selectedSeasonRangeIssue
        ? 0
        : rows.filter((row) => row.included && row.original !== row.newName)
            .length,
    [rows, seasonMismatch, movieSelectionInvalid, selectedSeasonRangeIssue],
  );
  const pendingSubtitleRenameCount = useMemo(
    () =>
      seasonMismatch || movieSelectionInvalid || selectedSeasonRangeIssue
        ? 0
        : rows.reduce(
            (count, row) =>
              count +
              (row.included
                ? row.subtitleSidecars?.filter(
                    (subtitle) =>
                      subtitle.matched &&
                      subtitle.original !== subtitle.newName,
                  ).length || 0
                : 0),
            0,
          ),
    [rows, seasonMismatch, movieSelectionInvalid, selectedSeasonRangeIssue],
  );
  const pendingRenameCount =
    pendingVideoRenameCount + pendingSubtitleRenameCount;
  const folderOrganizationTemplateValid =
    !settings.folderOrganizationEnabled ||
    !folderOrganizationTemplateError(settings.folderOrganizationTemplate);
  const pendingFolderOrganization =
    settings.folderOrganizationEnabled &&
    folderOrganizationTemplateValid &&
    hasPendingFolderOrganization(settings.folderOrganizationTemplate, {
      title,
      season,
      provider: provider.name,
      rows,
    });
  const recursiveActionBlocked = libraryActionBlocked(
    libraryPreviewActive,
    detectedSeasons,
  );
  const hasPendingRenames =
    !recursiveActionBlocked &&
    customTemplateValid &&
    folderOrganizationTemplateValid &&
    !seasonMismatch &&
    !movieSelectionInvalid &&
    !selectedSeasonRangeIssue &&
    (pendingRenameCount > 0 || pendingFolderOrganization);
  const renameActionLabel = pendingFolderOrganization
    ? pendingRenameCount > 0
      ? "Rename and organize files"
      : "Organize files"
    : "Rename files";
  const duplicateRenameTargets = useMemo(() => {
    const pendingRows = rows.filter(
      (row) => row.included && row.original !== row.newName,
    );
    const conflicts = new Map<
      string,
      {
        target: string;
        sources: string[];
        existingTarget?: string;
      }
    >();

    for (const row of pendingRows) {
      const key = row.newName.trim().toLowerCase();
      if (!key) continue;

      const matchingSources = pendingRows.filter(
        (candidate) => candidate.newName.trim().toLowerCase() === key,
      );
      const existingOwner = rows.find(
        (candidate) =>
          candidate.fullPath !== row.fullPath &&
          candidate.original.trim().toLowerCase() === key,
      );

      if (matchingSources.length < 2 && !existingOwner) continue;

      conflicts.set(key, {
        target: row.newName,
        sources: Array.from(
          new Set(matchingSources.map((candidate) => candidate.original)),
        ),
        existingTarget: existingOwner?.original,
      });
    }

    return Array.from(conflicts.values());
  }, [rows]);
  const maxFirstEpisode = useMemo(() => {
    const includedRows = rows.filter((row) => row.included);
    if (!includedRows.length) return 9999;

    const detected = includedRows.map(
      (row) => row.detectedEpisode || row.episode,
    );
    const span = Math.max(...detected) - Math.min(...detected);
    return Math.max(1, 9999 - span);
  }, [rows]);

  const renameActionMessage = useMemo(() => {
    if (!rows.length) {
      return "Add media to begin";
    }
    if (recursiveActionBlocked) {
      return settings.folderOrganizationEnabled
        ? "Review where files will be renamed and moved."
        : "Review filename changes for files loaded from subfolders.";
    }

    if (ready === 0) {
      return "No files selected for renaming";
    }

    if (seasonMismatch) {
      return "Resolve the metadata mismatch before renaming";
    }

    if (movieSelectionInvalid) {
      return "Movie metadata can be applied to one selected file only.";
    }
    if (selectedSeasonRangeIssue) {
      return selectedSeasonRangeIssue;
    }
    if (!customTemplateValid) {
      return absoluteTemplateRequested && !absoluteTemplateAvailable
        ? "Load verified absolute episode numbers or choose a season-based template"
        : "Enter a custom template or reset to the default";
    }
    if (!folderOrganizationTemplateValid) {
      return folderOrganizationTemplateError(
        settings.folderOrganizationTemplate,
      );
    }

    if (pendingFolderOrganization && pendingRenameCount === 0) {
      return `${ready} file${ready === 1 ? "" : "s"} ready to organize`;
    }
    if (pendingRenameCount > 0) {
      if (pendingVideoRenameCount === 0) {
        return `${pendingSubtitleRenameCount} subtitle file${
          pendingSubtitleRenameCount === 1 ? "" : "s"
        } ready to rename`;
      }
      if (pendingSubtitleRenameCount > 0) {
        return `${pendingVideoRenameCount} video file${
          pendingVideoRenameCount === 1 ? "" : "s"
        } + ${pendingSubtitleRenameCount} subtitle file${
          pendingSubtitleRenameCount === 1 ? "" : "s"
        } ready to rename`;
      }
      return `${pendingVideoRenameCount} file${
        pendingVideoRenameCount === 1 ? "" : "s"
      } ready to rename`;
    }

    if (canUndo) {
      if (status.startsWith("Renamed and organized ")) {
        return "Rename and organization complete · Undo available";
      }
      if (status.startsWith("Organized ")) {
        return "Organization complete · Undo available";
      }
      return "Rename complete · Undo available";
    }

    return "No filename or folder changes pending";
  }, [
    rows.length,
    ready,
    pendingRenameCount,
    pendingVideoRenameCount,
    pendingSubtitleRenameCount,
    pendingFolderOrganization,
    folderOrganizationTemplateValid,
    settings.folderOrganizationTemplate,
    recursiveActionBlocked,
    settings.folderOrganizationEnabled,
    canUndo,
    status,
    seasonMismatch,
    movieSelectionInvalid,
    selectedSeasonRangeIssue,
    customTemplateValid,
    absoluteTemplateRequested,
    absoluteTemplateAvailable,
  ]);
  renameActionMessageRef.current = renameActionMessage;

  const settingsDirty = useMemo(() => {
    const savedFonts = parseStoredFontList(
      localStorage.getItem(GOOGLE_FONTS_STORAGE_KEY),
    );
    const savedFontOrigins = parseStoredFontOrigins(
      localStorage.getItem(GOOGLE_FONT_ORIGINS_STORAGE_KEY),
    );

    const savedNaming =
      localStorage.getItem("aniloom-custom-naming") || DEFAULT_CUSTOM_TEMPLATE;

    return (
      JSON.stringify(draft) !== JSON.stringify(settings) ||
      JSON.stringify(mergeUniqueFontList([], addedFonts)) !==
        JSON.stringify(savedFonts) ||
      !areFontOriginsEqual(fontOrigins, savedFontOrigins) ||
      customNaming !== savedNaming ||
      specialFormat !==
        (localStorage.getItem("aniloom-special-filename-format") ||
          DEFAULT_SPECIAL_TEMPLATE) ||
      specialCustomNaming !==
        (localStorage.getItem("aniloom-special-custom-naming") ||
          DEFAULT_SPECIAL_TEMPLATE) ||
      movieFormat !==
        (localStorage.getItem("aniloom-movie-filename-format") ||
          DEFAULT_MOVIE_TEMPLATE) ||
      movieCustomNaming !==
        (localStorage.getItem("aniloom-movie-custom-naming") ||
          DEFAULT_MOVIE_TEMPLATE)
    );
  }, [
    draft,
    settings,
    addedFonts,
    fontOrigins,
    customNaming,
    specialFormat,
    specialCustomNaming,
    movieFormat,
    movieCustomNaming,
  ]);

  const filenameTemplateContext = useMemo(
    () => ({
      templateYear: selectedHit?.year || "",
      templateProvider: selectedHit?.provider || provider.name,
      templateType: selectedHit?.mediaType || selectedHit?.contentType || "",
      templateLanguage: selectedHit?.language || "",
    }),
    [provider.name, selectedHit],
  );
  function rowsWithFilenameTemplateContext(source: FilenameRow[]) {
    return source.map((row) => ({ ...row, ...filenameTemplateContext }));
  }
  useEffect(() => {
    const cleanTmdb = settings.tmdb.trim();
    if (lastTmdbCredentialRef.current === null) {
      lastTmdbCredentialRef.current = cleanTmdb;
      return;
    }
    if (lastTmdbCredentialRef.current !== cleanTmdb) {
      lastTmdbCredentialRef.current = cleanTmdb;
      activeGroupDetailsCoordinatorRef.current?.reset();
      setTmdbCredentialEpoch((value) => value + 1);
    }
  }, [settings.tmdb]);

  useEffect(() => {
    const cleanMal = settings.mal.trim();
    if (lastMalCredentialRef.current === null) {
      lastMalCredentialRef.current = cleanMal;
      return;
    }
    if (lastMalCredentialRef.current !== cleanMal) {
      lastMalCredentialRef.current = cleanMal;
      setMalCredentialEpoch((value) => value + 1);
    }
  }, [settings.mal]);

  useEffect(() => {
    const cleanTvdb = settings.tvdb.trim();
    if (lastTvdbCredentialRef.current === null) {
      lastTvdbCredentialRef.current = cleanTvdb;
      return;
    }
    if (lastTvdbCredentialRef.current !== cleanTvdb) {
      lastTvdbCredentialRef.current = cleanTvdb;
      setTvdbCredentialEpoch((value) => value + 1);
    }
  }, [settings.tvdb]);

  useEffect(() => {
    const cleanOmdb = settings.omdb.trim();
    if (lastOmdbCredentialRef.current === null) {
      lastOmdbCredentialRef.current = cleanOmdb;
      return;
    }
    if (lastOmdbCredentialRef.current !== cleanOmdb) {
      lastOmdbCredentialRef.current = cleanOmdb;
      setOmdbCredentialEpoch((value) => value + 1);
    }
  }, [settings.omdb]);

  useEffect(() => {
    const cleanAnidb = settings.anidb.trim();
    if (lastAnidbCredentialRef.current === null) {
      lastAnidbCredentialRef.current = cleanAnidb;
      return;
    }
    if (lastAnidbCredentialRef.current !== cleanAnidb) {
      lastAnidbCredentialRef.current = cleanAnidb;
      setAnidbCredentialEpoch((value) => value + 1);
    }
  }, [settings.anidb]);

  useEffect(() => {
    const coordinator = activeGroupDetailsCoordinatorRef.current;
    if (!coordinator) return;
    if (!desiredGroupDetailsKey || !desiredGroupId) {
      coordinator.reset();
      return;
    }
    void coordinator.ensure({
      provider: selectedHitProvider,
      showId: selectedHitId,
      showKey: selectedHitKey,
      groupId: desiredGroupId,
      credentialEpoch: tmdbCredentialEpoch,
      refreshNonce: groupDetailsRefreshNonce,
      fetcher: async () => {
        if (desiredGroupId !== "__original__") {
          const details = await api.showEpisodeGroup(
            "TheMovieDB",
            selectedHitId,
            desiredGroupId,
            false,
          );
          return (details ?? null) as any;
        }
        const loaded = await api.episodes("TheMovieDB", selectedHitId, 1);
        const eps = Array.isArray(loaded) ? loaded : [];
        if (!eps.length) return null;
        return {
          provider: "TheMovieDB",
          id: selectedHitId,
          groupId: "original",
          name: "Original Seasons",
          type: 1,
          typeLabel: "Original air date",
          seasons: [
            {
              summary: {
                season: 1,
                name: "Season 1",
                episodeCount: eps.length,
              },
              episodes: eps.map((ep: any) => ({
                id: String(ep.id || ep.number),
                season: 1,
                number: Number(ep.number),
                originalSeason: 1,
                originalEpisode: Number(ep.number),
                title: String(ep.title || ""),
              })),
            },
          ],
        } as any;
      },
    });
  }, [
    desiredGroupDetailsKey,
    desiredGroupId,
    selectedHitProvider,
    selectedHitId,
    selectedHitKey,
    tmdbCredentialEpoch,
    groupDetailsRefreshNonce,
  ]);

  const lastAutoFocusedMappingKeyRef = useRef("");
  useEffect(() => {
    if (!desiredGroupDetailsKey) {
      lastAutoFocusedMappingKeyRef.current = "";
      return;
    }
    if (!seasonPartMappingSummary.verified) return;
    if (lastAutoFocusedMappingKeyRef.current === desiredGroupDetailsKey) return;
    lastAutoFocusedMappingKeyRef.current = desiredGroupDetailsKey;
    const preferred = resolvePreferredMappedSeason(
      season,
      seasonPartMappingSummary,
      seasonDetails,
    );
    if (preferred !== season) {
      setSeason(preferred);
    }
  }, [desiredGroupDetailsKey, seasonPartMappingSummary, season, seasonDetails]);

  function resolveAbsoluteCandidate(
    row: FilenameRow,
    details: SeasonDetail[],
    usingEpisodeGroup = Boolean(activeEpisodeGroupId),
  ): FilenameRow {
    return resolveAbsoluteCandidateWithGroupSafety(
      row,
      details,
      usingEpisodeGroup,
    );
  }
  function rowsWithAbsoluteEpisodes(
    source: FilenameRow[],
    selectedSeason: number,
    details: SeasonDetail[],
    seriesHit: Hit | null = selectedHit,
  ) {
    const stableSeriesHit = seriesHit
      ? (hits.find(
          (hit) =>
            hit.provider === seriesHit.provider && hit.id === seriesHit.id,
        ) ?? seriesHit)
      : null;
    return source.map((row) => {
      if (
        (row.absoluteEpisode ?? 0) > 0 &&
        (row.absoluteEpisodeSource === "provider" ||
          row.absoluteEpisodeSource === "filename")
      )
        return row;
      const derived = deriveSeriesAbsoluteEpisode(
        effectiveRowSeason(row) || selectedSeason,
        row.episode,
        details,
        stableSeriesHit,
      );
      return {
        ...row,
        absoluteEpisode: derived ?? undefined,
        absoluteEpisodeEnd:
          derived && (row.episodeEnd ?? 0) > row.episode
            ? derived + (row.episodeEnd! - row.episode)
            : undefined,
        absoluteEpisodeSource: derived ? ("derived" as const) : undefined,
      };
    });
  }
  const subtitleOnlyMode =
    rows.length > 0 && rows.every((row) => row.subtitleOnly);
  const subtitlePreviewExtension =
    rows.find((row) => row.subtitleOnly)?.original.match(/(\.[^.]+)$/)?.[1] ||
    ".ass";
  const subtitlePreviewLanguage =
    rows.find((row) => row.subtitleOnly)?.subtitleLanguage || "en";
  const templatePreview = useMemo(() => {
    if (absoluteTemplateRequested && !absoluteTemplateAvailable) {
      return "Absolute episode number unavailable";
    }
    const focusedSeason = displayedSidebarSeason;
    const hasExplicitSeasons = rows.some((row) => effectiveRowSeason(row) > 0);
    const focusedSeasonRows =
      activeTemplateKind !== "movie" && hasExplicitSeasons
        ? (() => {
            const includedForSeason = rows.filter(
              (row) =>
                row.included && effectiveRowSeason(row) === focusedSeason,
            );
            return includedForSeason.length
              ? includedForSeason
              : rows.filter((row) => effectiveRowSeason(row) === focusedSeason);
          })()
        : [];
    if (
      activeTemplateKind !== "movie" &&
      hasExplicitSeasons &&
      focusedSeasonRows.length === 0
    ) {
      return `No filename preview for metadata-only Season ${focusedSeason}`;
    }
    const focusedEpisodes = focusedSeasonRows
      .map((row) => row.episode || row.detectedEpisode || 0)
      .filter((value) => value > 0);
    const previewEpisode = focusedEpisodes.length
      ? Math.min(...focusedEpisodes)
      : first;
    const previewAbsoluteEpisode =
      focusedSeasonRows.find((row) => (row.absoluteEpisode ?? 0) > 0)
        ?.absoluteEpisode ??
      rows.find((row) => (row.absoluteEpisode ?? 0) > 0)?.absoluteEpisode ??
      86;
    const template = safeTemplatePreview(
      activeFormat,
      activeCustomNaming,
      "Current filename",
    );
    const rendered = renderTemplatePreview(template, {
      series_title: title || "Series Title",
      season: focusedSeason,
      episode: previewEpisode,
      absolute_episode: previewAbsoluteEpisode,
      episode_title: quotes ? "“Episode Title”" : "Episode Title",
      year: filenameTemplateContext.templateYear || "Year",
      provider: filenameTemplateContext.templateProvider || "Provider",
      type: filenameTemplateContext.templateType || "Type",
      language: filenameTemplateContext.templateLanguage || "Language",
      extension: subtitleOnlyMode
        ? subtitlePreviewExtension.replace(/^\./, "")
        : "mkv",
    });
    if (!subtitleOnlyMode) {
      return template.includes("{extension}") ? rendered : `${rendered}.mkv`;
    }
    const base = template.includes("{extension}")
      ? rendered.replace(/\.[^.]+$/, "")
      : rendered;
    return `${base}.${subtitlePreviewLanguage}${subtitlePreviewExtension}`;
  }, [
    subtitleOnlyMode,
    subtitlePreviewExtension,
    subtitlePreviewLanguage,
    absoluteTemplateRequested,
    absoluteTemplateAvailable,
    activeTemplateKind,
    activeFormat,
    activeCustomNaming,
    rows,
    title,
    displayedSidebarSeason,
    first,
    quotes,
    filenameTemplateContext,
  ]);

  const seriesTemplatePreview = useMemo(() => {
    const template = safeTemplatePreview(
      format,
      customNaming,
      "Current filename",
    );
    const rendered = renderTemplatePreview(template, {
      series_title: title || "Series Title",
      season: Math.max(1, season || 1),
      episode: first,
      absolute_episode:
        rows.find((row) => (row.absoluteEpisode ?? 0) > 0)?.absoluteEpisode ??
        86,
      episode_title: quotes ? "“Episode Title”" : "Episode Title",
      year: filenameTemplateContext.templateYear || "Year",
      provider: filenameTemplateContext.templateProvider || "Provider",
      type: filenameTemplateContext.templateType || "Type",
      language: filenameTemplateContext.templateLanguage || "Language",
      extension: "mkv",
    });
    return template.includes("{extension}") ? rendered : `${rendered}.mkv`;
  }, [
    format,
    customNaming,
    title,
    season,
    first,
    quotes,
    filenameTemplateContext,
  ]);
  const specialTemplatePreview = useMemo(() => {
    const template = safeTemplatePreview(
      specialFormat,
      specialCustomNaming,
      "Current filename",
    );
    const rendered = renderTemplatePreview(template, {
      series_title: title || "Series Title",
      season: Math.max(1, season || 1),
      episode: first,
      absolute_episode:
        rows.find((row) => (row.absoluteEpisode ?? 0) > 0)?.absoluteEpisode ??
        86,
      episode_title: quotes ? "“Special Title”" : "Special Title",
      year: filenameTemplateContext.templateYear || "Year",
      provider: filenameTemplateContext.templateProvider || "Provider",
      type: filenameTemplateContext.templateType || "Special",
      language: filenameTemplateContext.templateLanguage || "Language",
      extension: "mkv",
    });
    return template.includes("{extension}") ? rendered : `${rendered}.mkv`;
  }, [
    specialFormat,
    specialCustomNaming,
    title,
    season,
    first,
    quotes,
    filenameTemplateContext,
  ]);
  const movieTemplatePreview = useMemo(() => {
    const template = safeTemplatePreview(
      movieFormat,
      movieCustomNaming,
      "Current filename",
    );
    const rendered = renderTemplatePreview(template, {
      series_title: title || "Movie Title",
      year: filenameTemplateContext.templateYear || "Year",
      provider: filenameTemplateContext.templateProvider || "Provider",
      type: filenameTemplateContext.templateType || "Movie",
      language: filenameTemplateContext.templateLanguage || "Language",
      extension: "mkv",
    });
    return template.includes("{extension}") ? rendered : `${rendered}.mkv`;
  }, [movieFormat, movieCustomNaming, title, filenameTemplateContext]);
  async function buildPreviewWithEffectiveSeasons<T extends FilenameRow>(
    sourceRows: T[],
    previewTitle: string,
    previewSeason: number,
    previewFirst: number,
    previewFormat: string,
    previewQuotes: boolean,
  ): Promise<any> {
    const previewInput = sourceRows.map((row) => {
      const effectiveSeason = effectiveRowSeason(row);
      return effectiveSeason > 0 &&
        effectiveSeason !== (row.detectedSeason ?? 0)
        ? { ...row, detectedSeason: effectiveSeason }
        : row;
    });
    const preview = await api.preview(
      previewInput,
      previewTitle,
      previewSeason,
      previewFirst,
      previewFormat,
      previewQuotes,
    );
    if (!Array.isArray(preview)) return sourceRows;
    const sourceByPath = new Map(
      sourceRows.map((row) => [
        row.fullPath.replace(/\\/g, "/").toLowerCase(),
        row,
      ]),
    );
    return preview.map((row: T) => {
      const original = sourceByPath.get(
        row.fullPath.replace(/\\/g, "/").toLowerCase(),
      );
      return original
        ? {
            ...row,
            detectedSeason: original.detectedSeason,
            relativeDirectory: original.relativeDirectory,
            folderKind: original.folderKind,
            detectedFolderSeason: original.detectedFolderSeason,
            scanWarning: original.scanWarning,
          }
        : row;
    });
  }

  async function syncOrganizationUndoState() {
    try {
      const state = await api.getLibraryOrganizationUndoState();
      if (!state) return null;
      const unresolved = Boolean(state.recoveryUnresolved);
      const available = Boolean(state.available) && !unresolved;
      const root = String(state.root || "");
      setCanOrganizationUndo(available);
      setOrganizationRecoveryUnresolved(unresolved);
      setOrganizationUndoRoot(root);
      setOrganizationRecoveryWarning(
        unresolved ? UNRESOLVED_RECOVERY_WARNING : "",
      );
      return { available, recoveryUnresolved: unresolved, root };
    } catch {
      return null;
    }
  }
  async function clearOrganizationUndoForWorkspaceSwitch() {
    try {
      await api.clearLibraryOrganizationUndo();
    } catch {
      // Fall through to authoritative backend probe.
    }
    const state = await syncOrganizationUndoState();
    if (state && !state.available && !state.recoveryUnresolved) {
      libraryOrganizationUndoPathsRef.current = [];
    }
  }
  async function resetLibraryPreviewWorkspace(session: number) {
    libraryRefreshPendingRef.current = false;
    libraryRefreshActiveRunIdRef.current = 0;
    libraryRefreshRunIdRef.current += 1;
    libraryEvidenceRef.current = [];
    librarySelectedPathsRef.current = [];
    librarySelectedFoldersRef.current = [];
    setLibraryPreviewActive(false);
    setLibraryPreviewRoot("");
    setLibrarySummary(null);
    setLibrarySubtitleState("none");
    setOrganizationPlanOpen(false);
    setOrganizationPlan(null);
    setOrganizationResultMessage("");
    setOrganizationWatcherWarning("");
    if (!organizationRecoveryUnresolved) {
      setCanOrganizationUndo(false);
      setOrganizationUndoRoot("");
      libraryOrganizationUndoPathsRef.current = [];
    }
    await libraryWatcherCoordinatorRef.current!.syncStop(session);
  }
  async function applyFolderResult(
    result: any,
    preserveDetectedSubtitlePreference = false,
    expectedSession = workspaceSessionRef.current,
  ) {
    if (!result || expectedSession !== workspaceSessionRef.current) return;
    const curGroupId = activeEpisodeGroupIdForHit(
      episodeGroupStateRef.current,
      selectedHit,
    );
    const hasSavedOrig =
      selectedHit?.provider === "TheMovieDB" &&
      episodeGroupStateRef.current.showKey === showKeyForHit(selectedHit) &&
      episodeGroupStateRef.current.originalSeasons.length > 0;
    const preserveProviderMetadataOnMediaImport = Boolean(
      selectedHit &&
      (seasonDetails.some((item) => item.episodes > 0) || hasSavedOrig),
    );
    if (!preserveDetectedSubtitlePreference) {
      metadataSelectionRequestRef.current += 1;
      episodeLoadRequestRef.current += 1;
      previewRequestRef.current += 1;
      setEpisodeGroupLoading(false);
      baselinesBeforeRenameRef.current = null;
      if (!selectedHit || selectedHit.provider !== "TheMovieDB")
        setEpisodeGroupState(EMPTY_EPISODE_GROUP_STATE);
      else if (curGroupId !== "")
        setEpisodeGroupState((prev) => ({ ...prev, selectedGroupId: "" }));
    }
    const providerSeasonDetailsBeforeImport =
      !preserveDetectedSubtitlePreference && curGroupId !== "" && hasSavedOrig
        ? episodeGroupStateRef.current.originalSeasons
        : seasonDetails;
    const providerDetectedSeasonsBeforeImport =
      !preserveDetectedSubtitlePreference && curGroupId !== "" && hasSavedOrig
        ? episodeGroupStateRef.current.originalSeasons.map(
            (item) => item.season,
          )
        : detectedSeasons;
    const providerSelectedSeasonBeforeImport =
      !preserveDetectedSubtitlePreference && curGroupId !== "" && hasSavedOrig
        ? clampSeasonToProviderDetails(
            season,
            providerSeasonDetailsBeforeImport,
          )
        : season;
    const providerTitleBeforeImport = title;
    const preserveManualTitle =
      manualTitleRef.current && Boolean(providerTitleBeforeImport.trim());
    if (!preserveDetectedSubtitlePreference) {
      detectedSubtitlesIgnoredRef.current = false;
      detectedSubtitleFallbackLanguageRef.current = "";
    }

    setFolderWatchActive(Boolean(result.watchFolder));

    const enrichedRows: FilenameRow[] = (result.rows || []).map(
      (row: FilenameRow) => ({
        ...row,
        episodeTitle: importedEpisodeTitle(row),
      }),
    );
    const detectedFirstEpisode =
      enrichedRows[0]?.detectedEpisode || enrichedRows[0]?.episode || 1;
    const importedMediaInventory = buildImportedSeasonInventory(
      enrichedRows,
      result.title,
    );
    const detectedSeason =
      result.selectedSeason > 0
        ? result.selectedSeason
        : (importedMediaInventory.seasonNumbers[0] ?? 1);
    const providerSeasonForImportedMedia =
      preserveProviderMetadataOnMediaImport &&
      importedMediaInventory.hasExplicitEvidence
        ? importedMediaInventory.seasonNumbers.includes(
            providerSelectedSeasonBeforeImport,
          )
          ? providerSelectedSeasonBeforeImport
          : (selectPreferredMetadataSeason(
              providerSeasonDetailsBeforeImport,
              importedMediaInventory,
            ) ?? providerSelectedSeasonBeforeImport)
        : providerSelectedSeasonBeforeImport;
    const previewSeason = preserveProviderMetadataOnMediaImport
      ? providerSeasonForImportedMedia
      : detectedSeason;
    const nextTitle = preserveProviderMetadataOnMediaImport
      ? providerTitleBeforeImport
      : preserveManualTitle
        ? providerTitleBeforeImport
        : result.title;

    setCanUndo(false);
    setRowsBeforeRename(null);
    setMismatchOverrideKey("");
    setMismatchOpen(false);
    setVerifiedImportedSeason(
      preserveProviderMetadataOnMediaImport &&
        !importedMediaInventory.isMultiSeason
        ? (importedMediaInventory.primaryEvidence?.season ?? null)
        : null,
    );
    setVerifiedImportedVerification(null);
    importedBaselinesRef.current = preserveDetectedSubtitlePreference
      ? mergeBaselinesForRows(importedBaselinesRef.current, enrichedRows)
      : new Map(
          enrichedRows.map((row) => [
            normalizeBaselinePath(row.fullPath),
            buildImportedRowBaseline(row),
          ]),
        );
    importedEpisodeTitlesRef.current = new Map(
      enrichedRows.map((row) => [
        row.fullPath,
        importedBaselinesRef.current.get(normalizeBaselinePath(row.fullPath))
          ?.episodeTitle ||
          row.episodeTitle ||
          `Episode ${row.episode}`,
      ]),
    );

    const validDetectedSeasons: number[] = Array.from(
      new Set<number>(
        ((result.seasons || []) as number[])
          .map((value) => Math.max(1, value || 1))
          .filter((value) => value >= 1),
      ),
    );

    setStatus(
      nextTitle
        ? `Preparing ${nextTitle}, Season ${detectedSeason}, ${enrichedRows.length} video files...`
        : `Preparing ${enrichedRows.length} video files...`,
    );

    const hasResolvedEpisodicRows = enrichedRows.some(
      (row) =>
        row.numberingConfidence !== "unresolved" &&
        row.numberingConfidence !== "metadata-required",
    );
    const canPreviewOnImport =
      Boolean(nextTitle.trim()) &&
      (!result.needsMetadata || hasResolvedEpisodicRows);
    let finalRows = enrichedRows;
    try {
      const preview = !canPreviewOnImport
        ? enrichedRows
        : await buildPreviewWithEffectiveSeasons(
            rowsWithFilenameTemplateContext(enrichedRows),
            nextTitle,
            previewSeason,
            detectedFirstEpisode,
            activeFormat === "custom" ? activeCustomNaming : activeFormat,
            quotes,
          );
      if (Array.isArray(preview)) {
        finalRows = result.needsMetadata
          ? preview.map((row: FilenameRow) =>
              row.numberingConfidence === "unresolved" ||
              row.numberingConfidence === "metadata-required"
                ? { ...row, newName: row.original }
                : row,
            )
          : preview;
      }
    } catch {
      finalRows = enrichedRows;
    }
    if (expectedSession !== workspaceSessionRef.current) return;

    setRows(finalRows);
    if (
      (result.subtitleMatched || 0) > 0 &&
      !preserveDetectedSubtitlePreference
    ) {
      setPendingSubtitleRows(finalRows);
      setPendingSubtitleMatched(result.subtitleMatched || 0);
      setPendingSubtitleUnmatched(result.subtitleUnmatched || 0);
      setSubtitleDialogMode("detected");
      setSubtitleLanguage("en");
      setSubtitleCustomLanguage("");
      setSubtitleLanguageOpen(true);
    }
    setTitle(nextTitle);
    setSeason(previewSeason);
    setFirst(detectedFirstEpisode);
    setDetectedSeasons(
      preserveProviderMetadataOnMediaImport
        ? providerDetectedSeasonsBeforeImport
        : validDetectedSeasons.length
          ? validDetectedSeasons
          : [detectedSeason],
    );
    setSeasonDetails(
      preserveProviderMetadataOnMediaImport
        ? providerSeasonDetailsBeforeImport
        : [
            {
              season: detectedSeason,
              episodes: enrichedRows.length,
            },
          ],
    );
    setStatus(
      preserveProviderMetadataOnMediaImport
        ? `Imported ${enrichedRows.length} video file${enrichedRows.length === 1 ? "" : "s"} using provider Season ${previewSeason} metadata.`
        : result.needsMetadata
          ? `Selected ${enrichedRows.length} video file. Search metadata to identify the release.`
          : nextTitle
            ? `Detected ${nextTitle}, Season ${detectedSeason}, ${enrichedRows.length} video files.`
            : `Loaded ${enrichedRows.length} video files. Enter a title to search metadata.`,
    );
  }

  async function chooseFiles() {
    try {
      const result = await api.pickFiles();
      if (!result || !Array.isArray(result.rows) || result.rows.length === 0) {
        return;
      }
      const nextSession = ++workspaceSessionRef.current;
      folderRefreshPendingRef.current = false;
      folderRefreshActiveRunIdRef.current = 0;
      folderRefreshRunIdRef.current += 1;
      setManualFolderRefreshing(false);
      resetSubtitleDialogState();
      detectedSubtitleFallbackLanguageRef.current = "";
      await resetLibraryPreviewWorkspace(nextSession);
      await clearOrganizationUndoForWorkspaceSwitch();
      if (nextSession !== workspaceSessionRef.current) return;
      if (rows.length > 0) manualTitleRef.current = false;
      await applyFolderResult(result, false, nextSession);
    } catch (error) {
      setStatus(cleanStatusError(error));
      playErrorSound();
    }
  }
  async function chooseSubtitleFolder() {
    try {
      const result = await api.pickSubtitleFolder(rows, "und");
      if (!result?.rows) return;
      if (!rows.length) {
        const nextContext = {
          title: result.title || "",
          season: Math.max(1, result.selectedSeason || 1),
          first: result.rows[0]?.episode || 1,
          seasons: result.seasons?.length ? result.seasons : [1],
        };
        setSubtitlePreviewSnapshot({
          rows,
          title,
          season,
          first,
          seasons: detectedSeasons,
          seasonDetails,
          folderWatchActive,
        });
        setPendingSubtitleContext(nextContext);
        setRows(result.rows);
        setTitle(nextContext.title);
        setSeason(nextContext.season);
        setFirst(nextContext.first);
        setDetectedSeasons(nextContext.seasons);
        setSeasonDetails([
          { season: nextContext.season, episodes: result.rows.length },
        ]);
        setFolderWatchActive(false);
      } else {
        setPendingSubtitleContext(null);
        setSubtitlePreviewSnapshot(null);
      }
      setPendingSubtitleRows(result.rows);
      setPendingSubtitleMatched(result.subtitleMatched || 0);
      setPendingSubtitleUnmatched(result.subtitleUnmatched || 0);
      setSubtitleDialogMode("selected");
      setSubtitleLanguage("en");
      setSubtitleCustomLanguage("");
      setSubtitleLanguageOpen(true);
    } catch (error) {
      if (isEmptySubtitleFolderError(error)) {
        setStatus(
          "No supported subtitle files were found in the selected folder.",
        );
        return;
      }
      setStatus(
        `Subtitle folder could not be added: ${cleanStatusError(error)}`,
      );
      playErrorSound();
    }
  }
  function resetSubtitleDialogState() {
    setSubtitleLanguageOpen(false);
    setPendingSubtitleRows(null);
    setPendingSubtitleContext(null);
    setSubtitlePreviewSnapshot(null);
  }
  function closeSubtitleDialog() {
    if (subtitleDialogMode === "selected" && subtitlePreviewSnapshot) {
      setRows(subtitlePreviewSnapshot.rows);
      setTitle(subtitlePreviewSnapshot.title);
      setSeason(subtitlePreviewSnapshot.season);
      setFirst(subtitlePreviewSnapshot.first);
      setDetectedSeasons(subtitlePreviewSnapshot.seasons);
      setSeasonDetails(subtitlePreviewSnapshot.seasonDetails);
      setFolderWatchActive(subtitlePreviewSnapshot.folderWatchActive);
    }
    setSubtitleLanguageOpen(false);
    setPendingSubtitleRows(null);
    setPendingSubtitleContext(null);
    setSubtitlePreviewSnapshot(null);
  }
  function ignoreDetectedSubtitles() {
    if (subtitleDialogMode !== "detected") return;
    detectedSubtitlesIgnoredRef.current = true;
    detectedSubtitleFallbackLanguageRef.current = "";
    if (libraryPreviewActive) setLibrarySubtitleState("ignored");
    setRows((current) => applyDetectedSubtitlePreference(current, true));
    closeSubtitleDialog();
    setStatus("Loaded video files without external subtitles.");
  }
  function keepDetectedSubtitles() {
    if (subtitleDialogMode !== "detected") return;
    detectedSubtitlesIgnoredRef.current = false;
    detectedSubtitleFallbackLanguageRef.current = "";
    if (libraryPreviewActive) setLibrarySubtitleState("resolved");
    closeSubtitleDialog();
    setStatus(
      `Kept ${pendingSubtitleMatched} detected subtitle file${pendingSubtitleMatched === 1 ? "" : "s"} as detected.`,
    );
  }
  async function confirmSubtitleLanguage() {
    if (!pendingSubtitleRows) return;
    const language =
      subtitleLanguage === "custom"
        ? subtitleCustomLanguage.trim().toLowerCase()
        : subtitleLanguage;
    const localizedRows = applySubtitleLanguage(pendingSubtitleRows, language);
    const subtitleOnly = localizedRows.every((row) => row.subtitleOnly);
    try {
      if (subtitleOnly) {
        const context = pendingSubtitleContext ?? {
          title: "",
          season: 1,
          first: localizedRows[0]?.episode || 1,
          seasons: [1],
        };
        importedBaselinesRef.current = new Map(
          localizedRows.map((row) => [
            normalizeBaselinePath(row.fullPath),
            buildImportedRowBaseline(row),
          ]),
        );
        importedEpisodeTitlesRef.current = new Map(
          localizedRows.map((row) => [
            row.fullPath,
            row.episodeTitle || `Episode ${row.episode}`,
          ]),
        );
        setRows(localizedRows);
        setTitle(context.title);
        setSeason(context.season);
        setFirst(context.first);
        setDetectedSeasons(context.seasons);
        setSeasonDetails([
          { season: context.season, episodes: localizedRows.length },
        ]);
        setFolderWatchActive(false);
      } else {
        const preview = await buildPreviewWithEffectiveSeasons(
          localizedRows,
          title,
          season,
          first,
          activeFormat === "custom" ? activeCustomNaming : activeFormat,
          quotes,
        );
        setRows(Array.isArray(preview) ? preview : localizedRows);
      }
      if (!subtitleOnly && subtitleDialogMode === "detected") {
        detectedSubtitlesIgnoredRef.current = false;
        detectedSubtitleFallbackLanguageRef.current =
          language && language !== "und" ? language : "";
      }
      if (!subtitleOnly && libraryPreviewActive) {
        setLibrarySubtitleState("resolved");
      }
      setSubtitleLanguageOpen(false);
      setPendingSubtitleRows(null);
      setPendingSubtitleContext(null);
      setSubtitlePreviewSnapshot(null);
      setStatus(
        subtitleOnly
          ? `Loaded ${localizedRows.length} subtitle file${localizedRows.length === 1 ? "" : "s"}. Metadata can now be selected for template naming.`
          : `Matched ${pendingSubtitleMatched} subtitle file${pendingSubtitleMatched === 1 ? "" : "s"}${pendingSubtitleUnmatched ? `; left ${pendingSubtitleUnmatched} unmatched` : ""}.`,
      );
    } catch (error) {
      setStatus(`Subtitle preview failed: ${cleanStatusError(error)}`);
      playErrorSound();
    }
  }
  async function applyLibraryPreview(
    preview: LibraryScanPreview,
    preserveSubtitleDecision = false,
    expectedSession = workspaceSessionRef.current,
  ) {
    if (expectedSession !== workspaceSessionRef.current) return;
    const evidence = Array.isArray(preview.evidence) ? preview.evidence : [];
    const result = preview.scanResult;
    const rawEnriched = enrichLibraryRows(
      result.rows || [],
      evidence,
    ) as FilenameRow[];
    const enriched =
      preserveSubtitleDecision &&
      !detectedSubtitlesIgnoredRef.current &&
      detectedSubtitleFallbackLanguageRef.current
        ? (applySubtitleLanguage(
            rawEnriched,
            detectedSubtitleFallbackLanguageRef.current,
          ) as FilenameRow[])
        : rawEnriched;
    await applyFolderResult(
      { ...result, rows: enriched, watchFolder: false },
      preserveSubtitleDecision,
      expectedSession,
    );
    if (expectedSession !== workspaceSessionRef.current) return;
    libraryEvidenceRef.current = evidence;
    setLibraryPreviewRoot(preview.root);
    setLibraryPreviewActive(true);
    if (preserveSubtitleDecision) {
      setLibrarySubtitleState((current) =>
        detectedSubtitlesIgnoredRef.current
          ? "ignored"
          : (result.subtitleMatched || 0) > 0
            ? current === "pending"
              ? "resolved"
              : current === "none"
                ? "resolved"
                : current
            : "none",
      );
    } else {
      setLibrarySubtitleState(
        subtitleStateAfterLibraryRefresh(
          false,
          detectedSubtitlesIgnoredRef.current,
          result.subtitleMatched || 0,
        ),
      );
    }
    setLibrarySummary({
      ...preview.summary,
      directoriesScanned: sourceFolderCount(preview.evidence),
      subtitleMatched: result.subtitleMatched || 0,
      subtitleUnmatched: result.subtitleUnmatched || 0,
    });
    const watchOutcome = await libraryWatcherCoordinatorRef.current!.syncStart(
      expectedSession,
      preview.root,
    );
    if (watchOutcome.stale || expectedSession !== workspaceSessionRef.current) {
      return;
    }
    if (!watchOutcome.ok) {
      setStatus(
        `Recursive preview loaded ${enriched.length} video${enriched.length === 1 ? "" : "s"}, but automatic folder monitoring could not be started: ${cleanStatusError(watchOutcome.error)}`,
      );
      return;
    }
    setStatus(
      result.selectedSeason === 0
        ? `Recursive preview loaded ${enriched.length} videos across multiple seasons.`
        : `Recursive preview loaded ${enriched.length} videos from ${sourceFolderCount(preview.evidence)} source folder${sourceFolderCount(preview.evidence) === 1 ? "" : "s"}.`,
    );
  }
  async function chooseLibraryFolder() {
    setStatus("Scanning the selected folder and subfolders…");
    try {
      const preview = (await api.pickLibraryFolder(true)) as LibraryScanPreview;
      if (!preview?.scanResult?.rows?.length) {
        setStatus("Folder selection cancelled.");
        return;
      }
      setLibraryReviewPreview(preview);
      setLibraryReviewOpen(true);
      setStatus(
        `Review ${preview.scanResult.rows.length} discovered video files before loading.`,
      );
    } catch (error) {
      if (isEmptyLibraryPreviewError(error)) {
        setStatus(
          "No supported video files were found in the selected folder.",
        );
        return;
      }
      setStatus(`Library preview failed: ${cleanStatusError(error)}`);
      playErrorSound();
    }
  }
  async function confirmLibraryReview(selectedPaths: string[]) {
    if (!libraryReviewPreview) return;
    const selectedPreview = buildSelectedLibraryPreview(
      libraryReviewPreview,
      selectedPaths,
      false,
    ) as LibraryScanPreview;
    if (!selectedPreview.scanResult.rows.length) return;
    const nextSession = ++workspaceSessionRef.current;
    folderRefreshPendingRef.current = false;
    folderRefreshActiveRunIdRef.current = 0;
    folderRefreshRunIdRef.current += 1;
    libraryRefreshPendingRef.current = false;
    libraryRefreshActiveRunIdRef.current = 0;
    libraryRefreshRunIdRef.current += 1;
    setManualFolderRefreshing(false);
    resetSubtitleDialogState();
    detectedSubtitleFallbackLanguageRef.current = "";
    librarySelectedPathsRef.current = selectedPreview.scanResult.rows.map(
      (row) => row.fullPath,
    );
    librarySelectedFoldersRef.current = selectedLibrarySourceFolders(
      libraryReviewPreview,
      selectedPaths,
    );
    if (!sameLibraryPath(libraryPreviewRoot, selectedPreview.root)) {
      void libraryWatcherCoordinatorRef.current!.syncStop(nextSession);
    }
    setLibraryReviewOpen(false);
    setLibraryReviewPreview(null);
    setOrganizationPlanOpen(false);
    setOrganizationPlan(null);
    setOrganizationResultMessage("");
    setOrganizationWatcherWarning("");
    if (!sameLibraryPath(organizationUndoRoot, selectedPreview.root)) {
      await clearOrganizationUndoForWorkspaceSwitch();
    } else {
      await syncOrganizationUndoState();
    }
    try {
      await api.stopFolderWatch();
    } catch {
      // Best-effort teardown when switching to recursive preview.
    }
    if (nextSession !== workspaceSessionRef.current) return;
    setFolderWatchActive(false);
    if (rows.length > 0) manualTitleRef.current = false;
    await applyLibraryPreview(selectedPreview, false, nextSession);
  }
  function cancelLibraryReview() {
    setLibraryReviewOpen(false);
    setLibraryReviewPreview(null);
    setStatus("Library selection cancelled. Existing files were not changed.");
  }
  async function previewLibraryOrganizationPlan() {
    if (!libraryPreviewActive || !libraryPreviewRoot || organizationPlanLoading)
      return;
    const session = workspaceSessionRef.current;
    const targetRoot = libraryPreviewRoot;
    cancelDialogActionClose("apply");
    cancelDialogActionClose("undo");
    setOrganizationApplyState("idle");
    setOrganizationUndoState("idle");
    setOrganizationResultMessage("");
    setOrganizationWatcherWarning("");
    if (!organizationRecoveryUnresolved) {
      setOrganizationRecoveryWarning("");
    }
    setOrganizationPlanLoading(true);
    setStatus("Checking filenames and destination folders...");
    try {
      const initialPlan = buildLibraryOrganizationPlan({
        root: targetRoot,
        rows,
        title: title.trim(),
        provider: provider.name,
        filenameTemplate:
          activeFormat === "custom" ? activeCustomNaming : activeFormat,
        folderTemplate: settings.folderOrganizationTemplate,
        folderOrganizationEnabled: settings.folderOrganizationEnabled,
        quotes,
        conflictBehavior: settings.renameConflictBehavior,
      }) as LibraryOrganizationPlan;
      const candidates = collectInspectableOrganizationCandidates(initialPlan);
      const inspection = candidates.length
        ? await api.inspectLibraryOrganizationPlan(
            targetRoot,
            candidates,
            settings.renameConflictBehavior,
          )
        : {
            root: targetRoot,
            conflicts: [],
            safe: !initialPlan.hasBlockingConflicts,
          };
      if (session !== workspaceSessionRef.current) return;
      let outcome = applyOrganizationPlanInspection(initialPlan, inspection);
      if (outcome.needsReinspection) {
        const reinspectCandidates = collectInspectableOrganizationCandidates(
          outcome.plan,
        );
        const reinspection = reinspectCandidates.length
          ? await api.inspectLibraryOrganizationPlan(
              targetRoot,
              reinspectCandidates,
              settings.renameConflictBehavior,
            )
          : {
              root: targetRoot,
              conflicts: [],
              safe: !outcome.plan.hasBlockingConflicts,
            };
        if (session !== workspaceSessionRef.current) return;
        outcome = applyOrganizationPlanInspection(outcome.plan, reinspection, {
          isReinspection: true,
        });
      }
      const plan = outcome.plan;
      setOrganizationPlan(plan);
      setOrganizationPlanOpen(true);
      const videoActionable =
        plan.counts.rename + plan.counts.move + plan.counts.renameAndMove;
      const subtitleActionable =
        plan.counts.subtitleRename +
        plan.counts.subtitleMove +
        plan.counts.subtitleRenameAndMove;
      setStatus(
        plan.hasBlockingConflicts
          ? plan.counts.blocked > 0
            ? `${plan.counts.blocked} video file${plan.counts.blocked === 1 ? " is" : "s are"} blocked and need attention.`
            : "Final destination safety could not be verified. Review conflicts before continuing."
          : plan.counts.actionable === 0
            ? "No video or subtitle filename or folder changes are needed."
            : videoActionable === 0
              ? `${subtitleActionable} subtitle file${subtitleActionable === 1 ? " is" : "s are"} ready for review; selected video filenames are unchanged.`
              : subtitleActionable === 0
                ? `${videoActionable} video file${videoActionable === 1 ? " is" : "s are"} ready for review.`
                : `${videoActionable} video and ${subtitleActionable} subtitle change${videoActionable + subtitleActionable === 1 ? " is" : "s are"} ready for review.`,
      );
    } catch (error) {
      if (session !== workspaceSessionRef.current) return;
      setStatus(`File review failed: ${cleanStatusError(error)}`);
      playErrorSound();
    } finally {
      setOrganizationPlanLoading(false);
    }
  }

  function organizationCandidates(plan: LibraryOrganizationPlan) {
    return plan.rows.flatMap((row) => {
      if (row.action === "blocked" || row.action === "skipped") return [];
      const candidates =
        row.action === "unchanged"
          ? []
          : [
              {
                sourcePath: row.sourcePath,
                targetPath: row.proposedPath,
                kind: "video",
              },
            ];
      for (const subtitle of row.subtitlePlans) {
        if (subtitle.conflicts.length) continue;
        if (
          subtitle.sourcePath.replace(/\\/g, "/").toLowerCase() ===
          subtitle.proposedPath.replace(/\\/g, "/").toLowerCase()
        )
          continue;
        candidates.push({
          sourcePath: subtitle.sourcePath,
          targetPath: subtitle.proposedPath,
          kind: "subtitle",
        });
      }
      return candidates;
    });
  }

  async function applyLibraryOrganization() {
    if (
      !organizationPlan ||
      organizationExecuting ||
      organizationRecoveryUnresolved ||
      organizationPlan.hasBlockingConflicts
    )
      return;
    const session = workspaceSessionRef.current;
    const targetRoot = libraryPreviewRoot;
    const appliedPlan = organizationPlan;
    const undoSelectionPaths = organizationUndoSelectionPaths(appliedPlan.rows);
    const candidates = organizationCandidates(appliedPlan);
    if (!candidates.length) return;
    cancelDialogActionClose("apply");
    cancelDialogActionClose("undo");
    setOrganizationApplyState("loading");
    setOrganizationExecuting(true);
    setOrganizationResultMessage("");
    if (!organizationRecoveryUnresolved) {
      setOrganizationRecoveryWarning("");
    }
    setOrganizationWatcherWarning("");
    try {
      const response = await api.executeLibraryOrganization({
        root: targetRoot,
        candidates,
      });
      const reconcileOutcome =
        await libraryWatcherCoordinatorRef.current!.reconcileCurrent();
      await syncOrganizationUndoState();
      if (session !== workspaceSessionRef.current) {
        return;
      }
      const result = response?.result;
      const watcherWarningParts = [response?.watcherWarning || ""].filter(
        Boolean,
      );
      if (
        reconcileOutcome.applied &&
        !reconcileOutcome.stale &&
        !reconcileOutcome.ok
      ) {
        watcherWarningParts.push(
          `Automatic folder monitoring could not be restored: ${cleanStatusError(reconcileOutcome.error)}`,
        );
      }
      setOrganizationWatcherWarning(watcherWarningParts.join("; "));
      if (!result?.success) {
        setOrganizationResultMessage(
          formatLibraryOrganizationFailureMessage(result),
        );
        if (!result?.rollbackComplete) {
          setOrganizationRecoveryWarning(
            formatLibraryOrganizationRecoveryWarning(result),
          );
        }
        recordDiagnostic(
          buildLibraryOrganizationDiagnosticEntry({
            operation: result?.rollbackComplete
              ? "Organize library files"
              : "Recover library organization",
            result,
            conflictBehavior: settings.renameConflictBehavior,
          }),
        );
        setOrganizationApplyState("idle");
        playErrorSound();
        return;
      }
      libraryRefreshPendingRef.current = false;
      libraryOrganizationUndoPathsRef.current = undoSelectionPaths;
      if (
        session !== workspaceSessionRef.current ||
        !sameLibraryPath(libraryPreviewRoot, response?.root || targetRoot)
      ) {
        setOrganizationResultMessage(
          "Organization completed successfully. No further video or subtitle changes are needed.",
        );
        setOrganizationApplyState("idle");
        playSuccessSound();
        return;
      }
      const videoTargets = appliedPlan.rows
        .filter((row) => !["blocked", "skipped"].includes(row.action))
        .map((row) => row.proposedPath);
      librarySelectedPathsRef.current = videoTargets;
      librarySelectedFoldersRef.current = [];
      const applyWatcherWarningSuffix = watcherWarningParts.length
        ? ` Watcher warning: ${watcherWarningParts.join("; ")}.`
        : "";
      try {
        const preview = (await api.previewLibraryFolder(
          String(response?.root || targetRoot),
          true,
        )) as LibraryScanPreview;
        if (session !== workspaceSessionRef.current) return;
        const selectedPreview = buildPostOrganizationLibrarySelection(
          preview,
          videoTargets,
          detectedSubtitlesIgnoredRef.current,
        ) as LibraryScanPreview;
        librarySelectedPathsRef.current = selectedPreview.scanResult.rows.map(
          (row) => row.fullPath,
        );
        await applyLibraryPreview(selectedPreview, true, session);
        if (session !== workspaceSessionRef.current) return;
        setStatus(
          `Organized ${result.completed?.length || candidates.length} file${(result.completed?.length || candidates.length) === 1 ? "" : "s"} and reloaded ${selectedPreview.scanResult.rows.length} video${selectedPreview.scanResult.rows.length === 1 ? "" : "s"}. Undo is available.${applyWatcherWarningSuffix}`,
        );
        setOrganizationApplyState("success");
        scheduleDialogActionClose("apply", session, () => {
          setOrganizationPlanOpen(false);
        });
      } catch (refreshError) {
        if (session !== workspaceSessionRef.current) return;
        setStatus(
          `Organization completed, but the library could not be refreshed: ${cleanStatusError(refreshError)}. Undo is still available.${applyWatcherWarningSuffix}`,
        );
        setOrganizationApplyState("success");
        scheduleDialogActionClose("apply", session, () => {
          setOrganizationPlanOpen(false);
        });
      }
      playSuccessSound();
    } catch (error) {
      const reconcileOutcome =
        await libraryWatcherCoordinatorRef.current!.reconcileCurrent();
      await syncOrganizationUndoState();
      if (session !== workspaceSessionRef.current) return;
      if (
        reconcileOutcome.applied &&
        !reconcileOutcome.stale &&
        !reconcileOutcome.ok
      ) {
        setOrganizationWatcherWarning(
          `Automatic folder monitoring could not be restored: ${cleanStatusError(reconcileOutcome.error)}`,
        );
      }
      recordDiagnostic(
        buildLibraryOrganizationDiagnosticEntry({
          operation: "Organize library files",
          error,
          conflictBehavior: settings.renameConflictBehavior,
        }),
      );
      setOrganizationApplyState("idle");
      setOrganizationResultMessage(
        formatLibraryOrganizationFailureMessage(null, error),
      );
      playErrorSound();
    } finally {
      setOrganizationExecuting(false);
    }
  }

  async function undoLibraryOrganization() {
    if (!effectiveCanOrganizationUndo || organizationExecuting) return;
    const session = workspaceSessionRef.current;
    const initialRoot = organizationUndoRoot || libraryPreviewRoot;
    cancelDialogActionClose("apply");
    cancelDialogActionClose("undo");
    setOrganizationUndoState("loading");
    setOrganizationExecuting(true);
    try {
      const response = await api.undoLibraryOrganization();
      const reconcileOutcome =
        await libraryWatcherCoordinatorRef.current!.reconcileCurrent();
      await syncOrganizationUndoState();
      if (session !== workspaceSessionRef.current) {
        return;
      }
      const result = response?.result;
      const targetRoot = String(response?.root || initialRoot || "");
      const watcherWarningParts = [response?.watcherWarning || ""].filter(
        Boolean,
      );
      if (
        reconcileOutcome.applied &&
        !reconcileOutcome.stale &&
        !reconcileOutcome.ok
      ) {
        watcherWarningParts.push(
          `Automatic folder monitoring could not be restored: ${cleanStatusError(reconcileOutcome.error)}`,
        );
      }
      setOrganizationWatcherWarning(watcherWarningParts.join("; "));
      if (!result?.success) {
        setOrganizationResultMessage(
          formatLibraryOrganizationUndoFailureMessage(result),
        );
        if (!result?.recoveryComplete) {
          setOrganizationRecoveryWarning(
            formatLibraryOrganizationUndoRecoveryWarning(result),
          );
        }
        recordDiagnostic(
          buildLibraryOrganizationDiagnosticEntry({
            operation: result?.recoveryComplete
              ? "Undo library organization"
              : "Recover library undo",
            result,
          }),
        );
        setOrganizationUndoState("idle");
        playErrorSound();
        return;
      }
      const undoSuccessMessage =
        formatLibraryOrganizationUndoSuccessMessage(result);
      libraryRefreshPendingRef.current = false;
      if (
        session !== workspaceSessionRef.current ||
        !sameLibraryPath(libraryPreviewRoot, targetRoot)
      ) {
        setOrganizationResultMessage(undoSuccessMessage);
        setOrganizationUndoState("idle");
        playSuccessSound();
        return;
      }
      librarySelectedFoldersRef.current = [];
      try {
        if (!targetRoot) {
          throw new Error("the original library root is unavailable");
        }
        const preview = (await api.previewLibraryFolder(
          targetRoot,
          true,
        )) as LibraryScanPreview;
        if (
          session !== workspaceSessionRef.current ||
          !sameLibraryPath(libraryPreviewRoot, targetRoot)
        ) {
          return;
        }
        const undoSelectionPaths = resolveOrganizationUndoVideoPaths(
          preview,
          result?.restored,
          libraryOrganizationUndoPathsRef.current,
        );
        const selectedPreview = buildPostOrganizationLibrarySelection(
          preview,
          undoSelectionPaths,
          detectedSubtitlesIgnoredRef.current,
        ) as LibraryScanPreview;
        if (selectedPreview.scanResult.rows.length === 0) {
          throw new Error(
            "the restored video selection could not be recovered from the library scan",
          );
        }
        librarySelectedPathsRef.current = selectedPreview.scanResult.rows.map(
          (row) => row.fullPath,
        );
        await applyLibraryPreview(selectedPreview, true, session);
        if (session !== workspaceSessionRef.current) return;
        libraryOrganizationUndoPathsRef.current = [];
        const cleanupWarningIndex = undoSuccessMessage.indexOf(
          "(directory cleanup warnings:",
        );
        const undoWarningSuffix = [
          cleanupWarningIndex >= 0
            ? undoSuccessMessage.slice(cleanupWarningIndex).trim()
            : "",
          watcherWarningParts.length
            ? `Watcher warning: ${watcherWarningParts.join("; ")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" ");
        setStatus(
          `Library organization undone and reloaded ${selectedPreview.scanResult.rows.length} video${selectedPreview.scanResult.rows.length === 1 ? "" : "s"}.${undoWarningSuffix ? ` ${undoWarningSuffix}` : ""}`,
        );
        setOrganizationUndoState("success");
        scheduleDialogActionClose("undo", session, () => {
          setOrganizationPlanOpen(false);
        });
      } catch (refreshError) {
        if (session !== workspaceSessionRef.current) return;
        const cleanupWarningIndex = undoSuccessMessage.indexOf(
          "(directory cleanup warnings:",
        );
        const undoWarningSuffix = [
          cleanupWarningIndex >= 0
            ? undoSuccessMessage.slice(cleanupWarningIndex).trim()
            : "",
          watcherWarningParts.length
            ? `Watcher warning: ${watcherWarningParts.join("; ")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" ");
        setOrganizationResultMessage(undoSuccessMessage);
        setOrganizationUndoState("idle");
        setStatus(
          `Library organization was undone, but the restored files could not be reloaded: ${cleanStatusError(refreshError)}. Refresh the library to try again.${undoWarningSuffix ? ` ${undoWarningSuffix}` : ""}`,
        );
      }
      playSuccessSound();
    } catch (error) {
      const reconcileOutcome =
        await libraryWatcherCoordinatorRef.current!.reconcileCurrent();
      await syncOrganizationUndoState();
      if (session !== workspaceSessionRef.current) return;
      if (
        reconcileOutcome.applied &&
        !reconcileOutcome.stale &&
        !reconcileOutcome.ok
      ) {
        setOrganizationWatcherWarning(
          `Automatic folder monitoring could not be restored: ${cleanStatusError(reconcileOutcome.error)}`,
        );
      }
      setOrganizationUndoState("idle");
      recordDiagnostic(
        buildLibraryOrganizationDiagnosticEntry({
          operation: "Undo library organization",
          error,
        }),
      );
      setOrganizationResultMessage(
        formatLibraryOrganizationUndoFailureMessage(null, error),
      );
      playErrorSound();
    } finally {
      setOrganizationExecuting(false);
    }
  }

  async function refreshLibraryPreview(
    reason: "automatic" | "manual" = "automatic",
  ) {
    if (!libraryPreviewActive || !libraryPreviewRoot) return;
    if (libraryRefreshActiveRunIdRef.current !== 0) {
      libraryRefreshPendingRef.current = true;
      if (reason === "manual") {
        setStatus("A library refresh is already in progress.");
      }
      return;
    }
    if (libraryRefreshBlocked) {
      libraryRefreshPendingRef.current = true;
      if (reason === "manual") {
        setStatus(
          "Library refresh queued until the current operation finishes.",
        );
      }
      return;
    }

    const session = workspaceSessionRef.current;
    const rootAtStart = libraryPreviewRoot;
    const runId = ++libraryRefreshRunIdRef.current;
    libraryRefreshPendingRef.current = false;
    libraryRefreshActiveRunIdRef.current = runId;

    const manualRefreshStartedAt = reason === "manual" ? performance.now() : 0;
    let manualRefreshSuccessMessage: string | null = null;
    let hadEmptyRoot = false;
    const snapshotRows = rows;
    const snapshotSelectedPaths = [...librarySelectedPathsRef.current];
    const snapshotSelectedFolders = [...librarySelectedFoldersRef.current];
    const snapshotSubtitlesIgnored = detectedSubtitlesIgnoredRef.current;
    const snapshotTitle = title;
    const snapshotSeason = season;
    const snapshotFirst = first;
    const snapshotFormat =
      activeFormat === "custom" ? activeCustomNaming : activeFormat;
    const snapshotQuotes = quotes;
    const snapshotTemplateCtx = filenameTemplateContext;

    if (reason === "manual") {
      setManualFolderRefreshing(true);
      setStatus("Refreshing the selected library...");
    }

    try {
      const preview = (await api.previewLibraryFolder(
        rootAtStart,
        true,
      )) as LibraryScanPreview;
      if (session !== workspaceSessionRef.current) return;

      const selectedPreview = mergeRefreshedLibrarySelection(
        preview,
        snapshotRows,
        snapshotSelectedPaths,
        snapshotSelectedFolders,
        snapshotSubtitlesIgnored,
        detectedSubtitleFallbackLanguageRef.current,
      ) as LibraryScanPreview;
      const snapshotRowKeys = new Set(
        snapshotRows.map((row) => normalizeLibraryPath(row.fullPath)),
      );
      const mergedRows: FilenameRow[] = (
        selectedPreview.scanResult.rows || []
      ).map((row) =>
        snapshotRowKeys.has(normalizeLibraryPath(row.fullPath))
          ? row
          : { ...row, episodeTitle: importedEpisodeTitle(row) },
      );

      const libraryContentsChanged = hasWatchedFolderContentsChanged(
        snapshotRows,
        mergedRows,
      );
      libraryEvidenceRef.current = selectedPreview.evidence || [];
      librarySelectedPathsRef.current = mergedRows.map((row) => row.fullPath);

      const nextMatched = snapshotSubtitlesIgnored
        ? 0
        : mergedRows.reduce(
            (total, item) => total + (item.subtitleSidecars?.length || 0),
            0,
          );
      const nextUnmatched = snapshotSubtitlesIgnored
        ? 0
        : selectedPreview.scanResult.subtitleUnmatched || 0;
      setLibrarySummary({
        ...selectedPreview.summary,
        directoriesScanned: sourceFolderCount(selectedPreview.evidence),
        subtitleMatched: nextMatched,
        subtitleUnmatched: nextUnmatched,
      });
      setLibrarySubtitleState((current) =>
        snapshotSubtitlesIgnored
          ? "ignored"
          : nextMatched > 0
            ? current === "none" || current === "pending"
              ? "resolved"
              : current
            : "none",
      );

      if (!mergedRows.length) {
        setRows([]);
        importedBaselinesRef.current = new Map();
        importedEpisodeTitlesRef.current = new Map();
        setStatus(
          "No selected video files remain in the library. Waiting for new files.",
        );
        if (reason === "manual") {
          manualRefreshSuccessMessage =
            "Library refreshed: 0 selected video files.";
        }
        const watchOutcome =
          await libraryWatcherCoordinatorRef.current!.syncStart(
            session,
            preview.root,
          );
        if (watchOutcome.stale || session !== workspaceSessionRef.current) {
          return;
        }
        if (!watchOutcome.ok) {
          manualRefreshSuccessMessage = null;
          setStatus(
            `No selected video files remain in the library, and automatic folder monitoring could not be updated: ${cleanStatusError(watchOutcome.error)}`,
          );
        }
        return;
      }

      const hasResolvedEpisodicRows = mergedRows.some(
        (row) =>
          row.numberingConfidence !== "unresolved" &&
          row.numberingConfidence !== "metadata-required",
      );
      const canPreview =
        Boolean(snapshotTitle.trim()) &&
        (!selectedPreview.scanResult.needsMetadata || hasResolvedEpisodicRows);
      let finalRows = mergedRows;
      if (canPreview) {
        try {
          const previewRows = await buildPreviewWithEffectiveSeasons(
            mergedRows.map((row) => ({ ...row, ...snapshotTemplateCtx })),
            snapshotTitle,
            snapshotSeason,
            snapshotFirst,
            snapshotFormat,
            snapshotQuotes,
          );
          if (session !== workspaceSessionRef.current) return;
          if (Array.isArray(previewRows)) {
            const mergedByPath = new Map(
              mergedRows.map((row) => [
                normalizeLibraryPath(row.fullPath),
                row,
              ]),
            );
            finalRows = previewRows.map((row: FilenameRow) => {
              const preserved = mergedByPath.get(
                normalizeLibraryPath(row.fullPath),
              );
              if (!preserved) return row;
              const readOnlyUnresolved =
                selectedPreview.scanResult.needsMetadata &&
                (row.numberingConfidence === "unresolved" ||
                  row.numberingConfidence === "metadata-required");
              return {
                ...row,
                included: preserved.included,
                episodeTitle: preserved.episodeTitle,
                ...(preserved.absoluteEpisode !== undefined
                  ? {
                      absoluteEpisode: preserved.absoluteEpisode,
                      absoluteEpisodeEnd: preserved.absoluteEpisodeEnd,
                      absoluteEpisodeSource: preserved.absoluteEpisodeSource,
                    }
                  : {}),
                newName: readOnlyUnresolved ? preserved.newName : row.newName,
              };
            });
          }
        } catch {
          if (session !== workspaceSessionRef.current) return;
          finalRows = mergedRows;
        }
      }

      setRows(finalRows);
      if (session !== workspaceSessionRef.current) return;

      const nextBaseMap = new Map<string, ImportedRowBaseline>();
      for (const row of finalRows) {
        const key = normalizeBaselinePath(row.fullPath);
        nextBaseMap.set(
          key,
          importedBaselinesRef.current.get(key) ??
            buildImportedRowBaseline(row),
        );
      }
      importedBaselinesRef.current = nextBaseMap;
      importedEpisodeTitlesRef.current = new Map(
        finalRows.map((row) => [
          row.fullPath,
          importedBaselinesRef.current.get(normalizeBaselinePath(row.fullPath))
            ?.episodeTitle ||
            row.episodeTitle ||
            `Episode ${row.episode}`,
        ]),
      );

      const watchOutcome =
        await libraryWatcherCoordinatorRef.current!.syncStart(
          session,
          preview.root,
        );
      if (watchOutcome.stale || session !== workspaceSessionRef.current) {
        return;
      }
      if (!watchOutcome.ok) {
        manualRefreshSuccessMessage = null;
        setStatus(
          `Library refreshed, but automatic folder monitoring could not be updated: ${cleanStatusError(watchOutcome.error)}`,
        );
        return;
      }

      if (reason === "manual") {
        manualRefreshSuccessMessage = `Library refreshed: ${finalRows.length} video file${
          finalRows.length === 1 ? "" : "s"
        }.`;
      } else if (libraryContentsChanged) {
        setStatus(
          `Library updated automatically: ${finalRows.length} video file${
            finalRows.length === 1 ? "" : "s"
          }.`,
        );
      }
    } catch (error) {
      if (session !== workspaceSessionRef.current) return;
      if (isEmptyLibraryPreviewError(error)) {
        hadEmptyRoot = true;
        libraryEvidenceRef.current = [];
        librarySelectedPathsRef.current = [];
        setRows([]);
        importedBaselinesRef.current = new Map();
        importedEpisodeTitlesRef.current = new Map();
        setLibrarySummary((current) =>
          current
            ? {
                ...current,
                videosFound: 0,
                directoriesScanned: 0,
                subtitleMatched: 0,
                subtitleUnmatched: 0,
              }
            : current,
        );
        setLibrarySubtitleState(snapshotSubtitlesIgnored ? "ignored" : "none");
        // Keep the existing libraryWatcher active; libraryscan.Scan errors when 0 videos exist.
        setStatus(
          "No supported video files remain in the selected library. Waiting for new files.",
        );
        if (reason === "manual") {
          manualRefreshSuccessMessage =
            "Library refreshed: 0 video files remain.";
        }
        return;
      }
      setStatus(`Library preview refresh failed: ${cleanStatusError(error)}`);
    } finally {
      if (libraryRefreshActiveRunIdRef.current === runId) {
        libraryRefreshActiveRunIdRef.current = 0;
      }
      if (reason === "manual" && session === workspaceSessionRef.current) {
        const elapsed = performance.now() - manualRefreshStartedAt;
        const remaining = Math.max(0, 450 - elapsed);
        if (remaining > 0) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, remaining);
          });
        }
        if (session === workspaceSessionRef.current) {
          setManualFolderRefreshing(false);
          if (manualRefreshSuccessMessage) {
            setTemporaryStatus(
              manualRefreshSuccessMessage,
              hadEmptyRoot
                ? "No supported video files remain in the selected library. Waiting for new files."
                : renameActionMessageRef.current,
              4000,
            );
          }
        }
      }
      if (
        session === workspaceSessionRef.current &&
        libraryRefreshPendingRef.current &&
        !libraryRefreshBlockedRef.current
      ) {
        window.setTimeout(() => {
          void refreshLibraryPreviewRef.current();
        }, 0);
      }
    }
  }
  async function chooseFolder() {
    try {
      const result = await api.pickFolder();
      if (!result || !Array.isArray(result.rows) || result.rows.length === 0) {
        return;
      }
      const nextSession = ++workspaceSessionRef.current;
      folderRefreshPendingRef.current = false;
      folderRefreshActiveRunIdRef.current = 0;
      folderRefreshRunIdRef.current += 1;
      setManualFolderRefreshing(false);
      resetSubtitleDialogState();
      detectedSubtitleFallbackLanguageRef.current = "";
      await resetLibraryPreviewWorkspace(nextSession);
      await clearOrganizationUndoForWorkspaceSwitch();
      if (nextSession !== workspaceSessionRef.current) return;
      if (rows.length > 0) manualTitleRef.current = false;
      await applyFolderResult(result, false, nextSession);
    } catch (error) {
      setStatus(cleanStatusError(error));
      playErrorSound();
    }
  }

  async function addDroppedFolder(paths: string[]) {
    if (!paths.length) return;
    if (paths.length > 1) {
      setStatus("Drop one folder at a time.");
      playErrorSound();
      return;
    }
    try {
      const result = await api.scanFolder(paths[0]);
      if (!result || !Array.isArray(result.rows) || result.rows.length === 0) {
        return;
      }
      const nextSession = ++workspaceSessionRef.current;
      folderRefreshPendingRef.current = false;
      folderRefreshActiveRunIdRef.current = 0;
      folderRefreshRunIdRef.current += 1;
      setManualFolderRefreshing(false);
      resetSubtitleDialogState();
      detectedSubtitleFallbackLanguageRef.current = "";
      await resetLibraryPreviewWorkspace(nextSession);
      await clearOrganizationUndoForWorkspaceSwitch();
      if (nextSession !== workspaceSessionRef.current) return;
      if (rows.length > 0) manualTitleRef.current = false;
      await applyFolderResult(result, false, nextSession);
    } catch (error) {
      recordDiagnostic({
        operation: "Scan dropped folder",
        reason: sanitizedDiagnosticReason(error),
      });
      setStatus(`Folder drop failed: ${cleanStatusError(error)}`);
      playErrorSound();
    }
  }

  async function refreshWatchedFolder(
    reason: "automatic" | "focus" | "manual" = "automatic",
  ) {
    if (!folderWatchActive) return;
    const session = workspaceSessionRef.current;
    if (directRecoverySuppressedSessionRef.current === session) {
      folderRefreshPendingRef.current = false;
      return;
    }

    if (folderRefreshActiveRunIdRef.current !== 0) {
      folderRefreshPendingRef.current = true;

      if (reason === "manual") {
        setStatus("A folder refresh is already in progress.");
      }

      return;
    }

    if (folderRefreshBlocked) {
      folderRefreshPendingRef.current = true;

      if (reason === "manual") {
        setStatus(
          "Folder refresh queued until the current operation finishes.",
        );
      }

      return;
    }

    const runId = ++folderRefreshRunIdRef.current;
    const isRefreshStale = () =>
      isWatchedFolderRefreshStale({
        requestSession: session,
        currentSession: workspaceSessionRef.current,
        requestRunId: runId,
        latestRunId: folderRefreshRunIdRef.current,
        suppressedSession: directRecoverySuppressedSessionRef.current,
      });
    folderRefreshPendingRef.current = false;
    folderRefreshActiveRunIdRef.current = runId;

    const manualRefreshStartedAt = reason === "manual" ? performance.now() : 0;
    let manualRefreshSuccessMessage: string | null = null;

    if (reason === "manual") {
      setManualFolderRefreshing(true);
      setStatus("Refreshing the selected folder...");
    }

    try {
      const result = await api.refreshCurrentFolder();
      if (isRefreshStale()) return;
      if (!result || !Array.isArray(result.rows)) return;

      const scannedRows: FilenameRow[] = result.rows.map(
        (row: FilenameRow) => ({
          ...row,
          episodeTitle: importedEpisodeTitle(row),
        }),
      );

      const mergedRows = applyDetectedSubtitlePreference(
        mergeFolderRows(rows, scannedRows, {
          fallbackLanguage: detectedSubtitleFallbackLanguageRef.current,
        }),
        detectedSubtitlesIgnoredRef.current,
      );
      const folderContentsChanged = hasWatchedFolderContentsChanged(
        rows,
        mergedRows,
      );

      if (!mergedRows.length) {
        importedEpisodeTitlesRef.current = new Map();
        importedBaselinesRef.current = new Map();
        baselinesBeforeRenameRef.current = null;
        setRows([]);
        setCanUndo(false);
        setRowsBeforeRename(null);
        setStatus(
          "The selected folder no longer contains video files. Waiting for new files.",
        );
        return;
      }

      let finalRows = mergedRows;

      try {
        const preview = await buildPreviewWithEffectiveSeasons(
          rowsWithFilenameTemplateContext(mergedRows),
          title || result.title,
          season,
          first,
          activeFormat === "custom" ? activeCustomNaming : activeFormat,
          quotes,
        );
        if (isRefreshStale()) return;

        if (Array.isArray(preview)) {
          const titlesByPath = new Map(
            mergedRows.map((row) => [row.fullPath, row.episodeTitle]),
          );

          finalRows = applyDetectedSubtitlePreference(
            preview.map((row: FilenameRow) => ({
              ...row,
              episodeTitle:
                titlesByPath.get(row.fullPath) ||
                row.episodeTitle ||
                `Episode ${row.episode}`,
            })),
            detectedSubtitlesIgnoredRef.current,
          );
        }
      } catch {
        finalRows = mergedRows;
      }

      const nextBaseMap = new Map<string, ImportedRowBaseline>();
      for (const sr of scannedRows) {
        const k = sr.fullPath.replace(/\\/g, "/").toLowerCase();
        nextBaseMap.set(
          k,
          importedBaselinesRef.current.get(k) ?? buildImportedRowBaseline(sr),
        );
      }
      importedBaselinesRef.current = nextBaseMap;
      importedEpisodeTitlesRef.current = new Map(
        scannedRows.map((row) => [
          row.fullPath,
          importedBaselinesRef.current.get(
            row.fullPath.replace(/\\/g, "/").toLowerCase(),
          )?.episodeTitle ||
            row.episodeTitle ||
            `Episode ${row.episode}`,
        ]),
      );

      const preserveCompletedRename =
        reason === "focus" && canUndo && !folderContentsChanged;

      if (!preserveCompletedRename) {
        setRows(finalRows);
      }

      if (folderContentsChanged) {
        setCanUndo(false);
        setRowsBeforeRename(null);
      }

      if (reason === "manual") {
        manualRefreshSuccessMessage = `Folder refreshed: ${finalRows.length} video file${
          finalRows.length === 1 ? "" : "s"
        }.`;
      } else if (reason === "focus") {
        if (folderContentsChanged) {
          setStatus(
            `Folder updated after returning to Rensaku: ${
              finalRows.length
            } video file${finalRows.length === 1 ? "" : "s"}.`,
          );
        }
      } else if (folderContentsChanged) {
        setStatus(
          `Folder updated automatically: ${finalRows.length} video file${
            finalRows.length === 1 ? "" : "s"
          }.`,
        );
      }
    } catch (error) {
      if (isRefreshStale()) return;
      setStatus(
        `${
          reason === "manual"
            ? "Folder refresh"
            : reason === "focus"
              ? "Folder focus check"
              : "Folder auto-refresh"
        } failed: ${cleanStatusError(error)}`,
      );
    } finally {
      if (folderRefreshActiveRunIdRef.current === runId) {
        folderRefreshActiveRunIdRef.current = 0;
      }

      if (reason === "manual" && session === workspaceSessionRef.current) {
        const elapsed = performance.now() - manualRefreshStartedAt;
        const remaining = Math.max(0, 450 - elapsed);

        if (remaining > 0) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, remaining);
          });
        }

        if (session === workspaceSessionRef.current) {
          setManualFolderRefreshing(false);

          if (manualRefreshSuccessMessage && !isRefreshStale()) {
            setTemporaryStatus(
              manualRefreshSuccessMessage,
              renameActionMessageRef.current,
              4000,
            );
          }
        }
      }

      if (
        session === workspaceSessionRef.current &&
        folderRefreshPendingRef.current &&
        shouldRunWatchedFolderRefresh({
          folderWatchActive,
          suppressedSession: directRecoverySuppressedSessionRef.current,
          currentSession: workspaceSessionRef.current,
          activeRunId: folderRefreshActiveRunIdRef.current,
          blocked: folderRefreshBlockedRef.current,
        })
      ) {
        window.setTimeout(() => {
          void refreshWatchedFolderRef.current();
        }, 0);
      }
    }
  }
  addDroppedFolderRef.current = addDroppedFolder;
  refreshWatchedFolderRef.current = refreshWatchedFolder;
  refreshLibraryPreviewRef.current = refreshLibraryPreview;
  libraryChangedHandlerRef.current = (eventPath?: string) => {
    if (!libraryPreviewActive || !libraryPreviewRoot) return;
    if (eventPath && !sameLibraryPath(eventPath, libraryPreviewRoot)) return;
    void refreshLibraryPreviewRef.current();
  };
  folderChangedHandlerRef.current = () => {
    if (
      !folderWatchActive ||
      directRecoverySuppressedSessionRef.current === workspaceSessionRef.current
    ) {
      folderRefreshPendingRef.current = false;
      return;
    }
    folderRefreshPendingRef.current = true;
    if (!folderRefreshBlockedRef.current) {
      void refreshWatchedFolderRef.current();
    }
  };
  windowFocusHandlerRef.current = () => {
    if (!windowBlurredRef.current) return;
    if (libraryPreviewActive && libraryPreviewRoot) {
      windowBlurredRef.current = false;
      libraryRefreshPendingRef.current = true;
      if (!libraryRefreshBlockedRef.current) {
        void refreshLibraryPreviewRef.current("automatic");
      }
      return;
    }
    if (!folderWatchActive) return;
    windowBlurredRef.current = false;
    if (
      directRecoverySuppressedSessionRef.current === workspaceSessionRef.current
    ) {
      folderRefreshPendingRef.current = false;
      return;
    }
    folderRefreshPendingRef.current = true;
    if (!folderRefreshBlockedRef.current) {
      void refreshWatchedFolderRef.current("focus");
    }
  };

  async function rebuild(
    source = rows,
    quotesOverride = quotes,
    titleOverride = title,
    seasonOverride = season,
    preserveEpisodeTitles = false,
    formatOverride = format,
  ) {
    if (!source.length) {
      return;
    }

    const previewRequest = ++previewRequestRef.current;
    try {
      const absoluteSource = rowsWithAbsoluteEpisodes(
        source,
        seasonOverride,
        seasonDetails,
      );
      const preview = await buildPreviewWithEffectiveSeasons(
        rowsWithFilenameTemplateContext(absoluteSource),
        titleOverride,
        seasonOverride,
        first,
        formatOverride === "custom" ? customNaming : formatOverride,
        quotesOverride,
      );

      if (previewRequest === previewRequestRef.current && preview) {
        if (preserveEpisodeTitles) {
          const titlesByPath = new Map(
            absoluteSource.map((row) => [row.fullPath, row.episodeTitle]),
          );
          setRows(
            preview.map((row: FilenameRow) => ({
              ...row,
              episodeTitle: titlesByPath.get(row.fullPath) ?? row.episodeTitle,
            })),
          );
        } else {
          setRows(preview);
        }
      }
    } catch (error) {
      recordDiagnostic({
        operation: "Build filename preview",
        provider: provider.name,
        reason: sanitizedDiagnosticReason(error),
      });
      setStatus(`Preview failed: ${String(error)}`);
    }
  }

  function clearList() {
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }

    statusVersionRef.current += 1;
    const nextSession = ++workspaceSessionRef.current;
    folderRefreshPendingRef.current = false;
    folderRefreshActiveRunIdRef.current = 0;
    folderRefreshRunIdRef.current += 1;
    libraryRefreshPendingRef.current = false;
    libraryRefreshActiveRunIdRef.current = 0;
    libraryRefreshRunIdRef.current += 1;
    windowBlurredRef.current = false;
    setManualFolderRefreshing(false);
    setFolderWatchActive(false);
    setLibraryPreviewActive(false);
    setLibraryPreviewRoot("");
    setLibrarySummary(null);
    setLibrarySubtitleState("none");
    setOrganizationPlanOpen(false);
    setOrganizationPlan(null);
    setOrganizationResultMessage("");
    setOrganizationWatcherWarning("");
    if (!organizationRecoveryUnresolved) {
      setCanOrganizationUndo(false);
      setOrganizationUndoRoot("");
      libraryOrganizationUndoPathsRef.current = [];
    }
    void clearOrganizationUndoForWorkspaceSwitch();
    libraryEvidenceRef.current = [];
    librarySelectedPathsRef.current = [];
    librarySelectedFoldersRef.current = [];
    setLibraryReviewOpen(false);
    setLibraryReviewPreview(null);
    void api.stopFolderWatch();
    void libraryWatcherCoordinatorRef.current!.syncStop(nextSession);

    const table = document.querySelector<HTMLElement>(
      "[data-filename-table-scroll]",
    );
    if (table) {
      table.scrollLeft = 0;
      table.scrollTop = 0;
    }

    setCanUndo(false);
    setRowsBeforeRename(null);
    setVerifiedImportedSeason(null);
    setVerifiedImportedVerification(null);
    resetSubtitleDialogState();
    detectedSubtitlesIgnoredRef.current = false;
    detectedSubtitleFallbackLanguageRef.current = "";
    manualTitleRef.current = false;
    metadataSelectionRequestRef.current += 1;
    episodeLoadRequestRef.current += 1;
    previewRequestRef.current += 1;
    importedEpisodeTitlesRef.current = new Map();
    importedBaselinesRef.current = new Map();
    baselinesBeforeRenameRef.current = null;
    setRows([]);
    setTitle("");
    setHits([]);
    setSelectedHit(null);
    setPendingHit(null);
    setSearchResult("");
    setMetadataQuery("");
    setEpisodeGroupState(EMPTY_EPISODE_GROUP_STATE);
    setEpisodeGroupLoading(false);
    activeGroupDetailsCoordinatorRef.current?.reset();
    setDetectedSeasons([1]);
    setSeasonDetails([{ season: 1, episodes: 0 }]);
    setSeason(1);
    setFirst(1);
    setStatus("List cleared. Add media to begin.");
  }

  async function search(queryOverride?: string) {
    if (
      provider.name !== "TVmaze" &&
      provider.name !== "MyAnimeList" &&
      provider.name !== "AniList" &&
      provider.name !== "Kitsu" &&
      provider.name !== "TheMovieDB" &&
      provider.name !== "TheTVDB" &&
      provider.name !== "OMDb" &&
      provider.name !== "AniDB"
    ) {
      setStatus(
        `${provider.name} search is not implemented yet. Use the Status tab to test connectivity.`,
      );
      openSettings("status");
      return;
    }
    if (provider.credential && !settings[provider.credential].trim()) {
      setStatus(
        `Configure the ${provider.name} credential to search metadata.`,
      );
      openSettings("providers");
      playErrorSound();
      return;
    }
    const query = (queryOverride ?? title).trim();
    if (!query) {
      setStatus("Enter or detect a title before searching.");
      playErrorSound();
      return;
    }
    metadataPreviewRequestRef.current += 1;
    setMetadataPreviewingHit(null);
    setMetadataPreviewProgress(null);
    setMetadataSearching(true);
    setMetadataSearchError("");
    setMetadataQuery(query);
    setMetadataDialogOpen(true);
    setPendingHit(null);
    try {
      const result = await api.search(
        provider.name,
        query,
        provider.credential ? settings[provider.credential] : "",
      );
      const nextHits = Array.isArray(result) ? result : [];
      setHits(nextHits);
      const onlyHit = nextHits.length === 1 ? nextHits[0] : null;
      const importedSeasons = Object.keys(detectedSeasonCounts(rows)).map(
        Number,
      );
      const highestImportedSeason = importedSeasons.length
        ? Math.max(...importedSeasons)
        : 0;
      const verifiedHit =
        onlyHit &&
        rows.length > 0 &&
        provider.name !== "AniDB" &&
        normalizedSeriesTitle(filenameTitleForMetadata(onlyHit)) ===
          normalizedSeriesTitle(query) &&
        highestImportedSeason > 0 &&
        (onlyHit.seasonCount ?? 0) >= highestImportedSeason
          ? onlyHit
          : null;
      setStatus(
        verifiedHit
          ? `Preselected ${verifiedHit.title}${verifiedHit.year ? ` (${verifiedHit.year})` : ""}. Review it before using metadata.`
          : nextHits.length
            ? `Found ${nextHits.length} matching titles. Choose the correct title.`
            : "No matching titles found.",
      );
      if (verifiedHit) {
        await previewMetadataHit(verifiedHit, nextHits);
        return;
      }

      if (provider.name === "AniDB" && nextHits.length > 0) {
        void previewMetadataHit(nextHits[0], nextHits);
      }
    } catch (error) {
      recordDiagnostic({
        operation: "Search metadata",
        provider: provider.name,
        query,
        reason: sanitizedDiagnosticReason(error),
      });
      setHits([]);

      const rawError = String(error);
      const normalizedError = rawError.toLowerCase();
      const timedOut =
        rawError.includes("HTTP 504") ||
        normalizedError.includes("deadline exceeded") ||
        normalizedError.includes("timeout") ||
        normalizedError.includes("timed out");
      const networkUnavailable =
        normalizedError.includes("no such host") ||
        normalizedError.includes("connection refused") ||
        normalizedError.includes("connection attempt failed") ||
        normalizedError.includes("failed to respond") ||
        normalizedError.includes("network is unreachable") ||
        normalizedError.includes("dial tcp") ||
        normalizedError.includes("read tcp") ||
        normalizedError.includes("wsarecv");

      const searchError = timedOut
        ? `${provider.name} did not respond in time. Try searching again in a moment.`
        : networkUnavailable
          ? `${provider.name} could not be reached. Check the internet connection and try again.`
          : `Search could not be completed. ${sanitizedDiagnosticReason(error)}`;

      setMetadataSearchError(searchError);
      setStatus(searchError);
      playErrorSound();
    } finally {
      setMetadataSearching(false);
    }
  }

  async function verifyAmbiguousImportedSeason(
    nextHit: Hit,
    details: SeasonDetail[],
    targetEpisodeGroupId = "",
    sourceRows: FilenameRow[] = rows,
    sourceTitle: string = title,
  ) {
    if (
      buildImportedSeasonInventory(sourceRows, sourceTitle).hasExplicitEvidence
    )
      return null;
    const imported = sourceRows
      .filter((row) => row.included)
      .map((row) => ({
        number: row.detectedEpisode || row.episode,
        title:
          importedBaselinesRef.current.get(
            row.fullPath.replace(/\\/g, "/").toLowerCase(),
          )?.episodeTitle ||
          importedEpisodeTitlesRef.current.get(row.fullPath) ||
          "",
      }));
    const comparableCount = imported.filter(
      (episode) =>
        episode.title.trim() && !/^episode\s+\d+$/i.test(episode.title.trim()),
    ).length;
    if (comparableCount < 4) return null;
    if (nextHit.provider === "Kitsu") {
      const relatedResult = await api.search(
        "Kitsu",
        kitsuBaseTitle(nextHit.title) || nextHit.title,
        "",
      );
      const releases = relatedKitsuReleases(
        Array.isArray(relatedResult) ? relatedResult : [],
        nextHit.title,
      );
      const settledReleases = await Promise.allSettled(
        releases
          .filter(({ hit }) => (hit.episodeCount ?? 0) > 0)
          .map(async ({ season, hit }) => ({
            season,
            episodes: await api.episodes("Kitsu", hit.id, season),
          })),
      );
      const seasonEpisodes = settledReleases.flatMap((result) =>
        result.status === "fulfilled" && result.value.episodes.length
          ? [result.value]
          : [],
      );
      return seasonEpisodes.length
        ? verifySeasonTitles(imported, seasonEpisodes)
        : null;
    }

    const seasonEpisodes = await Promise.all(
      details
        .filter((item) => item.season > 0)
        .map(async (item) => ({
          season: item.season,
          episodes:
            nextHit.provider === "TheMovieDB" && targetEpisodeGroupId
              ? await api.episodesWithGroup(
                  nextHit.provider,
                  nextHit.id,
                  item.season,
                  targetEpisodeGroupId,
                )
              : await api.episodes(nextHit.provider, nextHit.id, item.season),
        })),
    );
    return verifySeasonTitles(imported, seasonEpisodes);
  }

  async function previewMetadataHit(nextHit: Hit, resultHits = hits) {
    setPendingHit(nextHit);
    setMetadataSearchError("");

    const request = ++metadataPreviewRequestRef.current;
    const orderedHits = [
      nextHit,
      ...resultHits.filter(
        (hit) => hit.provider !== nextHit.provider || hit.id !== nextHit.id,
      ),
    ];
    const pendingAniDBHits = orderedHits.filter(
      (hit) =>
        hit.provider === "AniDB" &&
        !(
          hit.poster ||
          hit.year ||
          hit.mediaType ||
          hit.episodeCount ||
          (hit.summary &&
            hit.summary !==
              "Select this result to load AniDB release details." &&
            !hit.summary.startsWith("Release details could not be loaded."))
        ),
    );

    if (nextHit.provider !== "AniDB" || pendingAniDBHits.length === 0) return;

    setMetadataPreviewProgress({
      completed: 0,
      total: pendingAniDBHits.length,
    });

    for (let index = 0; index < pendingAniDBHits.length; index += 1) {
      if (request !== metadataPreviewRequestRef.current) return;
      const hit = pendingAniDBHits[index];
      setMetadataPreviewingHit(hit);

      try {
        const details = await api.seasonDetails(hit.provider, hit.id);
        if (request !== metadataPreviewRequestRef.current) return;

        const detail = Array.isArray(details) ? details[0] : undefined;
        if (!detail) throw new Error("AniDB did not return release details.");

        const enrichedHit: Hit = {
          ...hit,
          title: detail.title || hit.title,
          mediaType: detail.mediaType || hit.mediaType,
          poster: detail.poster || hit.poster,
          summary: detail.summary || "",
          year: detail.year || hit.year,
          premiered: detail.premiered || hit.premiered,
          ended: detail.ended || hit.ended,
          seasonCount: 1,
          episodeCount: detail.episodes || hit.episodeCount || 0,
        };

        setHits((currentHits) =>
          currentHits.map((currentHit) =>
            currentHit.provider === enrichedHit.provider &&
            currentHit.id === enrichedHit.id
              ? enrichedHit
              : currentHit,
          ),
        );
        setPendingHit((currentHit) =>
          currentHit?.provider === enrichedHit.provider &&
          currentHit.id === enrichedHit.id
            ? enrichedHit
            : currentHit,
        );
      } catch (error) {
        if (request !== metadataPreviewRequestRef.current) return;
        const message = String(error)
          .replace(/^Error:\s*/i, "")
          .trim();
        const blocked =
          message
            .toLowerCase()
            .includes("temporarily blocked further requests") ||
          message.toLowerCase().includes("banned");
        const failedSummary = blocked
          ? "AniDB temporarily blocked further requests. Cached metadata remains available. Try again later."
          : `Release details could not be loaded. ${message}`;
        setStatus(
          blocked
            ? "AniDB temporarily blocked further requests. Using cached metadata only; try again later."
            : `AniDB release details could not be loaded: ${message}`,
        );
        setHits((currentHits) =>
          currentHits.map((currentHit) =>
            currentHit.provider === hit.provider && currentHit.id === hit.id
              ? { ...currentHit, summary: failedSummary }
              : currentHit,
          ),
        );
        setPendingHit((currentHit) =>
          currentHit?.provider === hit.provider && currentHit.id === hit.id
            ? { ...currentHit, summary: failedSummary }
            : currentHit,
        );
        if (blocked) {
          setMetadataPreviewingHit(null);
          setMetadataPreviewProgress(null);
          return;
        }
      } finally {
        if (request === metadataPreviewRequestRef.current) {
          setMetadataPreviewProgress({
            completed: index + 1,
            total: pendingAniDBHits.length,
          });
        }
      }
    }

    if (request === metadataPreviewRequestRef.current) {
      setMetadataPreviewingHit(null);
      setMetadataPreviewProgress(null);
    }
  }

  async function selectMetadataHit(
    nextHit: Hit,
    preserveEpisodeTitles = true,
    bypassMismatch = false,
  ) {
    const filenameTitle = useFullMetadataTitle
      ? nextHit.title
      : filenameTitleForMetadata(nextHit);
    const selectionRequest = ++metadataSelectionRequestRef.current;
    episodeLoadRequestRef.current += 1;
    previewRequestRef.current += 1;
    setEpisodeGroupLoading(false);
    setGroupDetailsRefreshNonce((value) => value + 1);

    const resetRows = rows.map((row) =>
      resetRowToImportedBaseline(
        row,
        importedBaselinesRef.current.get(
          row.fullPath.replace(/\\/g, "/").toLowerCase(),
        ),
      ),
    );

    const nextTemplateKind = filenameTemplateKind(
      nextHit.mediaType,
      nextHit.contentType,
    );
    if (nextTemplateKind === "movie") {
      const movieRows = resetRows.map((row) => ({
        ...row,
        templateYear: nextHit.year || "",
        templateProvider: nextHit.provider,
        templateType: nextHit.mediaType || nextHit.contentType || "Movie",
        templateLanguage: nextHit.language || "",
      }));
      let finalRows = movieRows;
      try {
        const preview = await api.preview(
          movieRows,
          filenameTitle,
          1,
          1,
          movieFormat === "custom" ? movieCustomNaming : movieFormat,
          false,
        );
        finalRows = Array.isArray(preview) ? preview : movieRows;
      } catch {
        finalRows = movieRows;
      }
      if (selectionRequest !== metadataSelectionRequestRef.current) return;
      flushSync(() => {
        setRows(finalRows);
        setSearchResult(nextHit.id);
        setSelectedHit(nextHit);
        setPendingHit(nextHit);
        manualTitleRef.current = false;
        setTitle(filenameTitle);
        setSeason(1);
        setFirst(1);
        setSeasonDetails([]);
        setDetectedSeasons([1]);
        setEpisodeGroupState(EMPTY_EPISODE_GROUP_STATE);
        activeGroupDetailsCoordinatorRef.current?.reset();
        setMismatchOpen(false);
        setMetadataDialogOpen(false);
      });
      setStatus(
        `Selected movie metadata: ${nextHit.title}${nextHit.year ? ` (${nextHit.year})` : ""}.`,
      );
      return;
    }
    try {
      const [details, groupCatalog] = await Promise.all([
        api.seasonDetails(nextHit.provider, nextHit.id),
        nextHit.provider === "TheMovieDB"
          ? api
              .episodeGroupCatalog(nextHit.provider, nextHit.id)
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      if (selectionRequest !== metadataSelectionRequestRef.current) return;

      const nextDetails = Array.isArray(details) ? details : [];
      const inventory = buildImportedSeasonInventory(resetRows, filenameTitle);
      const explicitImportedSeason = selectPreferredMetadataSeason(
        nextDetails,
        inventory,
      );
      const importedSeasonDetail = explicitImportedSeason
        ? nextDetails.find(
            (item: SeasonDetail) => item.season === explicitImportedSeason,
          )
        : undefined;
      const preferredImportedSeason = importedSeasonDetail
        ? explicitImportedSeason
        : undefined;
      const preferredSeasonDetail = importedSeasonDetail ?? nextDetails[0];
      const nextSeason = Math.max(
        1,
        preferredImportedSeason ?? preferredSeasonDetail?.season ?? 1,
      );
      const detailSummary = preferredSeasonDetail?.summary?.trim() || "";
      const lightweightAniDBSummary =
        nextHit.provider === "AniDB" &&
        nextHit.summary === "Select this result to load AniDB release details.";
      const resolvedHit: Hit = {
        ...nextHit,
        title: preferredSeasonDetail?.title || nextHit.title,
        mediaType: preferredSeasonDetail?.mediaType || nextHit.mediaType,
        poster: preferredSeasonDetail?.poster || nextHit.poster || "",
        summary:
          detailSummary || (lightweightAniDBSummary ? "" : nextHit.summary),
        year: preferredSeasonDetail?.year || nextHit.year,
        premiered: preferredSeasonDetail?.premiered || nextHit.premiered,
        ended: preferredSeasonDetail?.ended || nextHit.ended,
        episodeCount:
          preferredSeasonDetail?.episodes || nextHit.episodeCount || 0,
      };

      const nextMismatchKey = `${nextHit.provider}:${nextHit.id}:${nextSeason}`;
      let verification: SeasonVerificationResult | null = null;
      if (!inventory.hasExplicitEvidence) {
        try {
          verification = await verifyAmbiguousImportedSeason(
            nextHit,
            nextDetails,
            "",
            resetRows,
            filenameTitle,
          );
        } catch {
          verification = null;
        }
      }
      if (selectionRequest !== metadataSelectionRequestRef.current) return;
      const automaticallyVerifiedSeason = chooseVerifiedSeason(
        nextDetails,
        inventory.hasExplicitEvidence
          ? { season: inventory.seasonNumbers[0] }
          : null,
        verification,
      );
      const effectiveSeason = automaticallyVerifiedSeason ?? nextSeason;
      const effectiveSeasonDetail =
        nextDetails.find(
          (item: SeasonDetail) => item.season === effectiveSeason,
        ) ?? preferredSeasonDetail;
      const effectiveResolvedHit: Hit = {
        ...resolvedHit,
        title: effectiveSeasonDetail?.title || resolvedHit.title,
        mediaType: effectiveSeasonDetail?.mediaType || resolvedHit.mediaType,
        poster:
          effectiveSeasonDetail?.poster || nextHit.poster || resolvedHit.poster,
        summary: effectiveSeasonDetail?.summary?.trim() || resolvedHit.summary,
        year: effectiveSeasonDetail?.year || resolvedHit.year,
        premiered: effectiveSeasonDetail?.premiered || resolvedHit.premiered,
        ended: effectiveSeasonDetail?.ended || resolvedHit.ended,
        episodeCount:
          effectiveSeasonDetail?.episodes || resolvedHit.episodeCount || 0,
      };
      const originalSeasonsForGroupCheck =
        Array.isArray(groupCatalog?.originalSeasons) &&
        groupCatalog.originalSeasons.length
          ? groupCatalog.originalSeasons
          : nextDetails;
      const deferMismatchForEpisodeGroups =
        shouldDeferTMDBSeasonMismatchForEpisodeGroups({
          provider: nextHit.provider,
          originalSeasons: originalSeasonsForGroupCheck,
          groups: groupCatalog?.groups,
          seasonNumbers: inventory.seasonNumbers,
          hasExplicitEvidence: inventory.hasExplicitEvidence,
          nextSeason,
        });
      if (
        !bypassMismatch &&
        !deferMismatchForEpisodeGroups &&
        evaluateMetadataSeasonMismatch(inventory, nextSeason) &&
        inventory.primaryEvidence &&
        mismatchOverrideKey !== nextMismatchKey
      ) {
        setMismatchVerification(null);
        setMismatchEvidence(inventory.primaryEvidence);
        setMismatchHit(resolvedHit);
        setMismatchSeason(nextSeason);
        setMismatchFromSeasonSelector(false);
        setMetadataDialogOpen(false);
        setMismatchOpen(true);
        setStatus(
          `Season mismatch: imported files contain ${formatImportedSeasonsPhrase(inventory.seasonNumbers)}, but the selected metadata represents Season ${nextSeason}.`,
        );
        return;
      }

      const validNextDetails = nextDetails
        .filter((item: SeasonDetail) => item.season >= 1)
        .map((item: SeasonDetail) => ({
          ...item,
          season: Math.max(1, item.season || 1),
        }));
      const selectionRows = resetRows;
      const metadataResolvedRows = selectionRows.map((row) =>
        resolveAbsoluteCandidate(row, validNextDetails, false),
      );
      const resolvedSeasons = Array.from(
        new Set(
          metadataResolvedRows
            .map((row) => effectiveRowSeason(row))
            .filter((v) => v >= 1),
        ),
      );
      const nextFirst =
        metadataResolvedRows.some((r) => r.numberingKind === "absolute") ||
        rows.some((r) => r.numberingKind === "absolute")
          ? metadataResolvedRows.find(
              (r) => (r.detectedEpisode || r.episode || 0) > 0,
            )?.detectedEpisode ||
            metadataResolvedRows[0]?.episode ||
            1
          : first;
      const candidateSeason =
        resolvedSeasons.length === 1 ? resolvedSeasons[0] : effectiveSeason;
      const resolvedSeason =
        deferMismatchForEpisodeGroups &&
        validNextDetails.length > 0 &&
        !validNextDetails.some((item) => item.season === candidateSeason)
          ? validNextDetails[0].season
          : candidateSeason;
      const absoluteRows = rowsWithAbsoluteEpisodes(
        metadataResolvedRows,
        resolvedSeason,
        validNextDetails,
        nextHit,
      );
      let finalRows = absoluteRows;
      try {
        const preview = await buildPreviewWithEffectiveSeasons(
          rowsWithFilenameTemplateContext(absoluteRows),
          filenameTitle,
          resolvedSeason,
          nextFirst,
          activeFormat === "custom" ? activeCustomNaming : activeFormat,
          quotes,
        );
        if (selectionRequest !== metadataSelectionRequestRef.current) return;
        finalRows = Array.isArray(preview) ? preview : absoluteRows;
      } catch {
        finalRows = absoluteRows;
      }

      setMismatchOverrideKey("");
      setMismatchOpen(false);
      flushSync(() => {
        setRows(finalRows);
        setSearchResult(nextHit.id);
        setSelectedHit(nextHit);
        setPendingHit(nextHit);
        manualTitleRef.current = false;
        setTitle(filenameTitle);
        setSeason(resolvedSeason);
        setFirst(nextFirst);
        setVerifiedImportedSeason(
          deferMismatchForEpisodeGroups ? null : automaticallyVerifiedSeason,
        );
        setVerifiedImportedVerification(
          !deferMismatchForEpisodeGroups && automaticallyVerifiedSeason
            ? verification
            : null,
        );
        setEpisodeGroupState(
          nextHit.provider === "TheMovieDB"
            ? {
                showKey: showKeyForHit(nextHit),
                groups: Array.isArray(groupCatalog?.groups)
                  ? groupCatalog.groups
                  : [],
                selectedGroupId: "",
                originalSeasons:
                  Array.isArray(groupCatalog?.originalSeasons) &&
                  groupCatalog.originalSeasons.length
                    ? groupCatalog.originalSeasons
                    : validNextDetails,
                originalSpecialsCount: Number(
                  groupCatalog?.originalSpecialsCount || 0,
                ),
              }
            : EMPTY_EPISODE_GROUP_STATE,
        );
        if (nextDetails.length) {
          setSeasonDetails(
            validNextDetails.length
              ? validNextDetails
              : [{ season: nextSeason, episodes: 0 }],
          );
          setDetectedSeasons(
            validNextDetails.length
              ? validNextDetails.map((item: SeasonDetail) => item.season)
              : [nextSeason],
          );
        }
        setMetadataDialogOpen(false);
      });

      if (selectionRequest !== metadataSelectionRequestRef.current) return;
      setStatus(
        deferMismatchForEpisodeGroups
          ? `Selected ${nextHit.title}${nextHit.year ? ` (${nextHit.year})` : ""}. TMDB Original Seasons uses Season 1; choose a Season order for multi-season numbering.`
          : `Selected ${nextHit.title}${nextHit.year ? ` (${nextHit.year})` : ""}.`,
      );
    } catch (error) {
      if (selectionRequest !== metadataSelectionRequestRef.current) return;
      recordDiagnostic({
        operation: "Apply metadata selection",
        provider: nextHit.provider,
        query: nextHit.title,
        reason: sanitizedDiagnosticReason(error),
      });
      setStatus(`Metadata selection failed: ${String(error)}`);
      playErrorSound();
    }
  }

  async function applyTMDBEpisodeGroup(nextGroupId: string) {
    const targetHit = selectedHitRef.current;
    if (!targetHit || targetHit.provider !== "TheMovieDB") return;
    const targetShowKey = showKeyForHit(targetHit);
    const filenameTitle = useFullMetadataTitle
      ? targetHit.title
      : filenameTitleForMetadata(targetHit);
    const templateCtx = {
      templateYear: targetHit.year || "",
      templateProvider: targetHit.provider,
      templateType: targetHit.mediaType || targetHit.contentType || "",
      templateLanguage: targetHit.language || "",
    };
    const tKind = filenameTemplateKind(
      targetHit.mediaType,
      targetHit.contentType,
    );
    const targetFormat =
      tKind === "movie"
        ? movieFormat
        : tKind === "special"
          ? specialFormat
          : format;
    const targetCustom =
      tKind === "movie"
        ? movieCustomNaming
        : tKind === "special"
          ? specialCustomNaming
          : customNaming;
    const snapshotRows = rows,
      snapshotFirst = first,
      snapshotQuotes = quotes;
    const groupRequest = ++metadataSelectionRequestRef.current;
    episodeLoadRequestRef.current += 1;
    previewRequestRef.current += 1;
    setEpisodeGroupLoading(true);
    try {
      let switchGroupError = "";
      const [details, switchGroupDetails] = await Promise.all([
        api.seasonDetailsWithGroup(
          targetHit.provider,
          targetHit.id,
          nextGroupId,
        ),
        nextGroupId
          ? api
              .showEpisodeGroup(
                targetHit.provider,
                targetHit.id,
                nextGroupId,
                false,
              )
              .catch((err) => {
                switchGroupError = sanitizedDiagnosticReason(err);
                return null;
              })
          : Promise.resolve(null),
      ]);
      if (
        groupRequest !== metadataSelectionRequestRef.current ||
        showKeyForHit(selectedHitRef.current) !== targetShowKey
      )
        return;
      const validNextDetails = (Array.isArray(details) ? details : [])
        .filter((item: SeasonDetail) => item.season >= 1)
        .map((item: SeasonDetail) => ({
          ...item,
          season: Math.max(1, item.season || 1),
        }));
      const resetRows = snapshotRows.map((row) =>
        resetRowToImportedBaseline(
          row,
          importedBaselinesRef.current.get(
            row.fullPath.replace(/\\/g, "/").toLowerCase(),
          ),
        ),
      );
      const metadataResolvedRows = resetRows.map((row) =>
        resolveAbsoluteCandidate(row, validNextDetails, Boolean(nextGroupId)),
      );
      const nextFirst =
        metadataResolvedRows.some((r) => r.numberingKind === "absolute") ||
        snapshotRows.some((r) => r.numberingKind === "absolute")
          ? metadataResolvedRows.find(
              (r) => (r.detectedEpisode || r.episode || 0) > 0,
            )?.detectedEpisode ||
            metadataResolvedRows[0]?.episode ||
            1
          : snapshotFirst;
      const inventory = buildImportedSeasonInventory(
        metadataResolvedRows,
        filenameTitle,
      );
      const preferredSeason = selectPreferredMetadataSeason(
        validNextDetails,
        inventory,
      );
      let verification: SeasonVerificationResult | null = null;
      if (!inventory.hasExplicitEvidence) {
        try {
          verification = await verifyAmbiguousImportedSeason(
            targetHit,
            validNextDetails,
            nextGroupId,
            metadataResolvedRows,
            filenameTitle,
          );
        } catch {
          verification = null;
        }
      }
      if (
        groupRequest !== metadataSelectionRequestRef.current ||
        showKeyForHit(selectedHitRef.current) !== targetShowKey
      )
        return;
      const verifiedSeason = chooseVerifiedSeason(
        validNextDetails,
        inventory.hasExplicitEvidence
          ? { season: inventory.seasonNumbers[0] }
          : null,
        verification,
      );
      const resolvedSeasons = Array.from(
        new Set(
          metadataResolvedRows
            .map((row) => effectiveRowSeason(row))
            .filter((v) => v >= 1),
        ),
      );
      const chosenGroupForSwitch = nextGroupId
        ? (episodeGroupStateRef.current.groups.find(
            (g) => g.id === nextGroupId,
          ) ?? null)
        : null;
      const rawNextSeason =
        resolvedSeasons.length === 1
          ? resolvedSeasons[0]
          : Math.max(
              1,
              verifiedSeason ??
                preferredSeason ??
                validNextDetails[0]?.season ??
                1,
            );
      const switchMappingSummary =
        nextGroupId && chosenGroupForSwitch && switchGroupDetails
          ? buildSeasonPartMappingSummary({
              rows: metadataResolvedRows,
              selectedGroup: chosenGroupForSwitch,
              groupDetails: switchGroupDetails,
              groupSeasons: validNextDetails,
              originalSeasons: episodeGroupStateRef.current.originalSeasons,
              baselineTitlesByPath: new Map(
                Array.from(importedBaselinesRef.current.entries()).map(
                  ([k, v]) => [k, v.episodeTitle],
                ),
              ),
              fallbackSeason: rawNextSeason,
            })
          : null;
      const nextSeason = switchMappingSummary?.verified
        ? resolvePreferredMappedSeason(
            rawNextSeason,
            switchMappingSummary,
            validNextDetails,
          )
        : !nextGroupId && validNextDetails.length > 0
          ? clampSeasonToProviderDetails(rawNextSeason, validNextDetails)
          : rawNextSeason;
      const absoluteRows = rowsWithAbsoluteEpisodes(
        metadataResolvedRows,
        nextSeason,
        validNextDetails,
        targetHit,
      );
      let finalRows = absoluteRows;
      try {
        const preview = await buildPreviewWithEffectiveSeasons(
          absoluteRows.map((row) => ({ ...row, ...templateCtx })),
          filenameTitle,
          nextSeason,
          nextFirst,
          targetFormat === "custom" ? targetCustom : targetFormat,
          snapshotQuotes,
        );
        if (
          groupRequest !== metadataSelectionRequestRef.current ||
          showKeyForHit(selectedHitRef.current) !== targetShowKey
        )
          return;
        finalRows = Array.isArray(preview) ? preview : absoluteRows;
      } catch {
        finalRows = absoluteRows;
      }
      setMismatchOverrideKey("");
      setMismatchOpen(false);
      flushSync(() => {
        setEpisodeGroupState((prev) =>
          prev.showKey === targetShowKey
            ? {
                ...prev,
                selectedGroupId: nextGroupId,
                originalSeasons:
                  !nextGroupId && validNextDetails.length
                    ? validNextDetails
                    : prev.originalSeasons,
              }
            : prev,
        );
        if (nextGroupId && !switchGroupError) {
          activeGroupDetailsCoordinatorRef.current?.seedReady({
            provider: targetHit.provider,
            showId: targetHit.id,
            showKey: targetShowKey,
            groupId: nextGroupId,
            credentialEpoch: tmdbCredentialEpoch,
            refreshNonce: groupDetailsRefreshNonce,
            details: (switchGroupDetails ?? null) as any,
          });
        } else if (nextGroupId && switchGroupError) {
          activeGroupDetailsCoordinatorRef.current?.seedError({
            provider: targetHit.provider,
            showId: targetHit.id,
            showKey: targetShowKey,
            groupId: nextGroupId,
            credentialEpoch: tmdbCredentialEpoch,
            refreshNonce: groupDetailsRefreshNonce,
            error: switchGroupError,
          });
        } else {
          activeGroupDetailsCoordinatorRef.current?.reset();
        }
        setRows((currentRows) => {
          const incByPath = new Map(
            currentRows.map((r) => [
              normalizeBaselinePath(r.fullPath),
              r.included,
            ]),
          );
          return finalRows.map((r) => {
            const k = normalizeBaselinePath(r.fullPath);
            return incByPath.has(k) ? { ...r, included: incByPath.get(k)! } : r;
          });
        });
        setSeason(nextSeason);
        setFirst(nextFirst);
        setVerifiedImportedSeason(verifiedSeason);
        setVerifiedImportedVerification(verifiedSeason ? verification : null);
        if (validNextDetails.length) {
          setSeasonDetails(validNextDetails);
          setDetectedSeasons(validNextDetails.map((item) => item.season));
        }
      });
      const chosenGroup = episodeGroupStateRef.current.groups.find(
        (g) => g.id === nextGroupId,
      );
      let switchStatus =
        nextGroupId && chosenGroup
          ? `Applied TMDB season order: ${chosenGroup.name} (${chosenGroup.typeLabel}).`
          : "Applied TMDB Original Seasons structure.";
      let switchWarningDetails: EpisodeGroupWarningDetails | null = null;
      if (nextGroupId && chosenGroup) {
        const switchSafety = evaluateEpisodeGroupTitleLoadSafety({
          rows: metadataResolvedRows,
          selectedGroup: chosenGroup,
          groupDetails: switchGroupDetails,
          groupSeasons: validNextDetails,
          originalSeasons: episodeGroupStateRef.current.originalSeasons,
          fetchedResults: [],
          baselineTitlesByPath: new Map(
            Array.from(importedBaselinesRef.current.entries()).map(([k, v]) => [
              k,
              v.episodeTitle,
            ]),
          ),
          fallbackSeason: nextSeason,
        });
        if (!switchSafety.safe) {
          switchWarningDetails =
            switchSafety.warningDetails ??
            buildEpisodeGroupWarningDetails({
              selectedGroup: chosenGroup,
              groupSeasons: validNextDetails,
              importedSeasons: importedSeasonNumbers(
                metadataResolvedRows,
                nextSeason,
              ),
              rangeOverflowSeasons: switchSafety.rangeOverflowSeasons,
              context: "switch",
            });
          switchStatus = switchWarningDetails.shortStatus;
        }
      }
      setStatus(switchStatus, switchWarningDetails);
    } catch (error) {
      if (groupRequest !== metadataSelectionRequestRef.current) return;
      recordDiagnostic({
        operation: "Switch TMDB episode group",
        provider: targetHit.provider,
        query: targetHit.title,
        reason: sanitizedDiagnosticReason(error),
      });
      setStatus(
        `Season order switch failed: ${sanitizedDiagnosticReason(error)}`,
      );
      playErrorSound();
    } finally {
      if (groupRequest === metadataSelectionRequestRef.current)
        setEpisodeGroupLoading(false);
    }
  }

  async function useMetadataHit() {
    if (!pendingHit || metadataApplying) return;
    setMetadataApplying(true);
    try {
      await selectMetadataHit(pendingHit);
    } finally {
      setMetadataApplying(false);
    }
  }

  async function loadTitles() {
    if (episodeTitlesLoading) return;
    if (!selectedHit) {
      setStatus("Select a search result first.");
      playErrorSound();
      return;
    }

    if (
      filenameTemplateKind(selectedHit.mediaType, selectedHit.contentType) ===
      "movie"
    ) {
      setStatus("Movies do not use episode titles.");
      return;
    }
    const episodeLoadRequest = ++episodeLoadRequestRef.current;
    const rowsBeforeEpisodeLoad = rows.map((row) => ({ ...row }));
    episodeLoadStartedAtRef.current = performance.now();
    setEpisodeLoadElapsedSeconds(0);
    setEpisodeTitlesLoading(true);
    setStatus(
      selectedHit.provider === "MyAnimeList"
        ? "Finding a verified TVmaze match and loading episode titles..."
        : `Loading episode titles from ${selectedHit.provider}...`,
    );
    let completionStatus: string | null = null;
    let completionWarningDetails: EpisodeGroupWarningDetails | null = null;
    try {
      const episodeProvider = selectedHit.provider;
      const episodeShowId = selectedHit.id;
      const episodeProviderInfo = providers.find(
        (item) => item.name === episodeProvider,
      );
      if (
        !episodeProviderInfo ||
        !supportsEpisodeTitles(
          episodeProviderInfo.capabilities,
          selectedHit.mediaType,
        )
      ) {
        throw new Error(
          `${episodeProvider} does not provide episode titles for this release through Rensaku.`,
        );
      }

      const currentGroupId =
        episodeProvider === "TheMovieDB"
          ? activeEpisodeGroupIdForHit(
              episodeGroupStateRef.current,
              selectedHit,
            )
          : "";
      const activeGroupSummary = currentGroupId
        ? (episodeGroupStateRef.current.groups.find(
            (g) => g.id === currentGroupId,
          ) ?? null)
        : null;
      const activeGroupSeasons = currentGroupId ? seasonDetails : [];
      const activeOriginalSeasons = currentGroupId
        ? episodeGroupStateRef.current.originalSeasons
        : [];
      const canonicalOriginalSeasons =
        episodeGroupStateRef.current.showKey === showKeyForHit(selectedHit) &&
        episodeGroupStateRef.current.originalSeasons.length > 0
          ? episodeGroupStateRef.current.originalSeasons
          : seasonDetails;
      const targetSeasons = importedSeasonNumbers(rows, season);
      const allImportedSeasons = Object.keys(detectedSeasonCounts(rows))
        .map(Number)
        .filter((s) => s > 0)
        .sort((a, b) => a - b);
      const baselineTitlesByPath = new Map(
        Array.from(importedBaselinesRef.current.entries()).map(([k, v]) => [
          k,
          v.episodeTitle,
        ]),
      );
      const applyMappedPreviewRows = (
        previewByPath: Map<string, FilenameRow>,
      ) => {
        setRows((currentRows) =>
          currentRows.map((currentRow) => {
            if (currentRow.included === false) return currentRow;
            const nextRow = previewByPath.get(currentRow.fullPath);
            if (!nextRow) return currentRow;
            if (
              nextRow.episodeTitle === currentRow.episodeTitle &&
              nextRow.newName === currentRow.newName &&
              nextRow.absoluteEpisode === currentRow.absoluteEpisode &&
              nextRow.absoluteEpisodeSource === currentRow.absoluteEpisodeSource
            )
              return currentRow;
            return { ...currentRow, ...nextRow };
          }),
        );
      };
      const tmdbBranchResult = await runTMDBTitleLoadBranch({
        rows,
        episodeProvider,
        episodeShowId,
        activeGroupSummary,
        activeGroupSeasons,
        activeOriginalSeasons,
        canonicalOriginalSeasons,
        allImportedSeasons,
        baselineTitlesByPath,
        fallbackSeason: season,
        loadCanonicalSeason1Episodes: () =>
          api.episodes(episodeProvider, episodeShowId, 1),
        loadShowEpisodeGroup: () =>
          api.showEpisodeGroup(
            episodeProvider,
            episodeShowId,
            currentGroupId,
            false,
          ),
        applyAbsolutes: (nextRows) =>
          rowsWithAbsoluteEpisodes(nextRows, season, seasonDetails),
        buildPreview: (nextRows) =>
          buildPreviewWithEffectiveSeasons(
            rowsWithFilenameTemplateContext(nextRows),
            title,
            season,
            first,
            activeFormat === "custom" ? activeCustomNaming : activeFormat,
            quotes,
          ),
        isCurrentOriginal: () =>
          episodeLoadRequest === episodeLoadRequestRef.current &&
          activeEpisodeGroupIdForHit(
            episodeGroupStateRef.current,
            selectedHitRef.current,
          ) === "",
        isCurrentGroup: () =>
          episodeLoadRequest === episodeLoadRequestRef.current &&
          activeEpisodeGroupIdForHit(
            episodeGroupStateRef.current,
            selectedHitRef.current,
          ) === currentGroupId,
        onApplyRows: applyMappedPreviewRows,
        onDiagnostic: (reason) =>
          recordDiagnostic({
            operation: "Load episode titles",
            provider: episodeProvider,
            query: title,
            reason,
          }),
        onSuccessSound: playSuccessSound,
        onErrorSound: playErrorSound,
      });
      if (tmdbBranchResult.action === "cancelled") return;
      if (
        tmdbBranchResult.action === "blocked" ||
        tmdbBranchResult.action === "applied"
      ) {
        completionWarningDetails = tmdbBranchResult.completionWarningDetails;
        completionStatus = tmdbBranchResult.completionStatus;
        return;
      }
      const results = await Promise.all(
        targetSeasons.map(async (targetSeason) => {
          const seasonHit =
            episodeProvider === "Kitsu"
              ? findKitsuReleaseForSeason(hits, selectedHit.title, targetSeason)
              : selectedHit;
          if (!seasonHit)
            return {
              season: targetSeason,
              episodes: [],
              error: `No ${episodeProvider} release was found for season ${targetSeason}.`,
            };
          try {
            // Use the batch-scoped currentGroupId captured above so every season request stays aligned.
            const loaded =
              episodeProvider === "TheMovieDB" && currentGroupId
                ? await api.episodesWithGroup(
                    episodeProvider,
                    seasonHit.id,
                    targetSeason,
                    currentGroupId,
                  )
                : await api.episodes(
                    episodeProvider,
                    seasonHit.id,
                    targetSeason,
                  );
            return {
              season: targetSeason,
              episodes: Array.isArray(loaded) ? loaded : [],
              error: "",
            };
          } catch (error) {
            return {
              season: targetSeason,
              episodes: [],
              error: error instanceof Error ? error.message : String(error),
            };
          }
        }),
      );
      if (
        episodeLoadRequest !== episodeLoadRequestRef.current ||
        (episodeProvider === "TheMovieDB" &&
          activeEpisodeGroupIdForHit(
            episodeGroupStateRef.current,
            selectedHitRef.current,
          ) !== currentGroupId)
      )
        return;
      const successful = results.filter((result) => result.episodes.length > 0);
      if (!successful.length)
        throw new Error(
          results
            .map(
              (result) =>
                result.error || `No titles for season ${result.season}`,
            )
            .join(" "),
        );
      if (episodeProvider === "TheMovieDB" && activeGroupSummary) {
        const baselineTitlesByPath = new Map(
          Array.from(importedBaselinesRef.current.entries()).map(([k, v]) => [
            k,
            v.episodeTitle,
          ]),
        );
        const titleSafety = evaluateEpisodeGroupTitleLoadSafety({
          rows,
          selectedGroup: activeGroupSummary,
          groupSeasons: activeGroupSeasons,
          fetchedResults: successful,
          baselineTitlesByPath,
          fallbackSeason: season,
        });
        if (!titleSafety.safe) {
          completionWarningDetails = titleSafety.warningDetails ?? null;
          completionStatus =
            completionWarningDetails?.shortStatus ?? titleSafety.reason;
          recordDiagnostic({
            operation: "Load episode titles",
            provider: episodeProvider,
            query: title,
            reason:
              completionWarningDetails?.diagnosticText ?? titleSafety.reason,
          });
          playErrorSound();
          return;
        }
      }
      const maps = episodeMapsBySeason(successful);
      const updated = applyEpisodeTitlesBySeason(
        rows,
        maps,
        season,
      ) as FilenameRow[];
      const absoluteRows = rowsWithAbsoluteEpisodes(
        updated,
        season,
        seasonDetails,
      );
      const preview = await buildPreviewWithEffectiveSeasons(
        rowsWithFilenameTemplateContext(absoluteRows),
        title,
        season,
        first,
        activeFormat === "custom" ? activeCustomNaming : activeFormat,
        quotes,
      );
      if (episodeLoadRequest !== episodeLoadRequestRef.current) return;
      const previewRows = Array.isArray(preview) ? preview : absoluteRows;
      const previewByPath = new Map(
        previewRows.map((row: FilenameRow, index: number) => [
          row.fullPath,
          {
            ...row,
            episodeTitle:
              absoluteRows[index]?.episodeTitle ||
              row.episodeTitle ||
              `Episode ${row.episode}`,
          },
        ]),
      );
      setRows((currentRows) =>
        currentRows.map((currentRow) => {
          const nextRow = previewByPath.get(currentRow.fullPath);
          if (!nextRow) return currentRow;
          if (
            nextRow.episodeTitle === currentRow.episodeTitle &&
            nextRow.newName === currentRow.newName &&
            nextRow.absoluteEpisode === currentRow.absoluteEpisode &&
            nextRow.absoluteEpisodeSource === currentRow.absoluteEpisodeSource
          )
            return currentRow;
          return { ...currentRow, ...nextRow };
        }),
      );
      const matched = updated.filter((row) =>
        maps.titles.get(effectiveRowSeason(row) || season)?.has(row.episode),
      ).length;
      const loaded = successful.reduce(
        (total, result) => total + result.episodes.length,
        0,
      );
      const failed = results
        .filter((result) => !result.episodes.length)
        .map((result) => result.season);
      const source =
        episodeProvider === "MyAnimeList" ? "TVmaze fallback" : episodeProvider;
      completionStatus = failed.length
        ? `Loaded ${loaded} titles from ${source}; season${failed.length === 1 ? "" : "s"} ${failed.join(", ")} returned no titles. Preserved imported titles for failed seasons and matched ${matched} files.`
        : `Loaded ${loaded} titles from ${source} for ${targetSeasons.length} season${targetSeasons.length === 1 ? "" : "s"}; matched ${matched} files.`;
      playSuccessSound();
    } catch (error) {
      if (episodeLoadRequest !== episodeLoadRequestRef.current) return;
      previewRequestRef.current += 1;
      setRows(rowsBeforeEpisodeLoad);
      const failure = providerFailureFromError(
        selectedHit.provider,
        "Load episode titles",
        error,
      );
      const elapsedSeconds = Math.max(
        0,
        Math.round(
          (performance.now() -
            (episodeLoadStartedAtRef.current ?? performance.now())) /
            1000,
        ),
      );
      completionStatus = `Episode loading failed after ${formatElapsedDuration(elapsedSeconds)}: ${failure.message}`;
      recordDiagnostic({
        operation: "Load episode titles",
        provider: selectedHit.provider,
        query: title,
        reason: failure.message,
      });
      setProviderFailure(failure);
      playErrorSound();
    } finally {
      if (episodeLoadRequest === episodeLoadRequestRef.current) {
        const startedAt = episodeLoadStartedAtRef.current ?? performance.now();
        const minimumLoadingTimeMs = 600;
        const remainingLoadingTime = Math.max(
          0,
          minimumLoadingTimeMs - (performance.now() - startedAt),
        );
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, remainingLoadingTime);
        });
        if (episodeLoadRequest === episodeLoadRequestRef.current) {
          setEpisodeTitlesLoading(false);
          episodeLoadStartedAtRef.current = null;
          if (completionStatus)
            setStatus(completionStatus, completionWarningDetails);
        }
      }
    }
  }

  async function rename() {
    if (fileOpRunningRef.current) return;
    if (selectedSeasonRangeIssue) {
      setRenameConfirmOpen(false);
      setStatus(selectedSeasonRangeIssue);
      playErrorSound();
      return;
    }
    if (movieSelectionInvalid) {
      setRenameConfirmOpen(false);
      setStatus("Movie metadata can be applied to one selected file only.");
      playErrorSound();
      return;
    }
    if (seasonMismatch) {
      setMismatchEvidence(importedEvidence);
      setMismatchHit(selectedHit);
      setMismatchSeason(season);
      setMismatchOpen(true);
      setRenameConfirmOpen(false);
      setStatus("Resolve the metadata mismatch before renaming.");
      playErrorSound();
      return;
    }
    const session = workspaceSessionRef.current;
    cancelDialogActionClose("rename");
    setRenameConfirmState("loading");
    fileOpRunningRef.current = true;
    setFileOpRunning(true);
    try {
      const previousRows = rows.map((row) => ({
        ...row,
      }));

      const result = settings.folderOrganizationEnabled
        ? await api.renameOrganized(
            rows,
            settings.renameConflictBehavior,
            settings.folderOrganizationTemplate,
            season,
            title,
          )
        : await api.rename(rows, settings.renameConflictBehavior);
      if (session !== workspaceSessionRef.current) return;
      const renamedPairs = Array.isArray(result?.renamed) ? result.renamed : [];
      const skippedFiles = Array.isArray(result?.skipped) ? result.skipped : [];
      const resolvedConflicts = Number(result?.resolvedConflicts ?? 0);
      const renamedCount = renamedPairs.length;

      if (renamedCount <= 0) {
        setRenameConfirmState("idle");
        setRenameConfirmOpen(false);
        setStatus("No filename or folder changes were needed.");
        return;
      }

      setRowsBeforeRename(previousRows);
      baselinesBeforeRenameRef.current = new Map(importedBaselinesRef.current);

      const renamedByOldPath = new Map<string, string>(
        renamedPairs.map(
          (pair: { old: string; new: string }): [string, string] => [
            String(pair.old).replace(/\\/g, "/").toLowerCase(),
            String(pair.new),
          ],
        ),
      );
      setRows((current) =>
        current.map((row) => {
          const destination = renamedByOldPath.get(
            row.fullPath.replaceAll(String.fromCharCode(92), "/").toLowerCase(),
          );
          const updatedSubtitles = row.subtitleSidecars?.map((subtitle) => {
            const subtitleDestination = renamedByOldPath.get(
              subtitle.fullPath
                .replaceAll(String.fromCharCode(92), "/")
                .toLowerCase(),
            );
            if (!subtitleDestination) return subtitle;
            const finalSubtitleName =
              subtitleDestination
                .replaceAll(String.fromCharCode(92), "/")
                .split("/")
                .pop() || subtitle.newName;
            return {
              ...subtitle,
              original: finalSubtitleName,
              fullPath: subtitleDestination,
              newName: finalSubtitleName,
            };
          });
          if (!destination) {
            return { ...row, subtitleSidecars: updatedSubtitles };
          }
          const finalName =
            destination
              .replaceAll(String.fromCharCode(92), "/")
              .split("/")
              .pop() || row.newName;
          return {
            ...row,
            original: finalName,
            fullPath: destination,
            newName: finalName,
            subtitleSidecars: updatedSubtitles,
          };
        }),
      );

      importedBaselinesRef.current = migrateBaselinesAfterRename(
        importedBaselinesRef.current,
        renamedPairs,
      );
      importedEpisodeTitlesRef.current = new Map(
        Array.from(importedEpisodeTitlesRef.current.entries()).map(
          ([oldPath, epTitle]) => {
            const nextPath = renamedByOldPath.get(
              normalizeBaselinePath(oldPath),
            );
            return [nextPath ?? oldPath, epTitle];
          },
        ),
      );
      setCanUndo(true);

      const distinctDestinationDirs = new Set(
        renamedPairs.map((pair: { old: string; new: string }) => {
          const normalized = String(pair.new).replace(/\\/g, "/");
          const lastSlash = normalized.lastIndexOf("/");
          return (
            lastSlash >= 0 ? normalized.slice(0, lastSlash) : ""
          ).toLowerCase();
        }),
      );
      if (pendingFolderOrganization && distinctDestinationDirs.size > 1) {
        watcherPausedForUndoRef.current = folderWatchActive
          ? { session, active: true }
          : null;
        if (folderWatchActive) {
          setFolderWatchActive(false);
          folderRefreshPendingRef.current = false;
          folderRefreshRunIdRef.current += 1;
          folderRefreshActiveRunIdRef.current = 0;
        }
      } else {
        watcherPausedForUndoRef.current = null;
      }

      const completedAction = pendingFolderOrganization
        ? pendingRenameCount > 0
          ? "Renamed and organized"
          : "Organized"
        : "Renamed";
      setStatus(
        `${completedAction} ${renamedCount} file${renamedCount === 1 ? "" : "s"}${
          skippedFiles.length
            ? `; skipped ${skippedFiles.length} conflict${skippedFiles.length === 1 ? "" : "s"}`
            : ""
        }${
          resolvedConflicts
            ? `; resolved ${resolvedConflicts} conflict${resolvedConflicts === 1 ? "" : "s"} with numeric suffixes`
            : ""
        }.`,
      );

      playSuccessSound();
      setRenameConfirmState("success");
      scheduleDialogActionClose("rename", session, () => {
        setRenameConfirmOpen(false);
      });
    } catch (error) {
      setRenameConfirmState("idle");
      const rollbackKind = classifyDirectRenameWatcherRollbackError(error);
      const watcherStopped =
        rollbackKind === "rolled-back-watcher-stopped" ||
        rollbackKind === "incomplete-recovery-watcher-stopped";
      const incompleteRecovery =
        rollbackKind === "incomplete-recovery-watcher-ok" ||
        rollbackKind === "incomplete-recovery-watcher-stopped" ||
        isDirectIncompleteRecoveryError(error);

      const pending = rows.find(
        (row) => row.included && row.original !== row.newName,
      );
      recordDiagnostic({
        operation: watcherStopped
          ? "Restore folder watcher after rename rollback"
          : incompleteRecovery
            ? "Recover direct rename"
            : "Rename files",
        provider: provider.name,
        originalFile: pending?.original,
        proposedFile: pending?.newName,
        conflictBehavior: settings.renameConflictBehavior,
        reason: sanitizedDiagnosticReason(error),
      });
      if (session !== workspaceSessionRef.current) return;

      watcherPausedForUndoRef.current = null;
      setCanUndo(false);
      setRowsBeforeRename(null);
      baselinesBeforeRenameRef.current = null;

      if (incompleteRecovery) {
        directRecoverySuppressedSessionRef.current = session;
        folderRefreshPendingRef.current = false;
        folderRefreshRunIdRef.current += 1;
        folderRefreshActiveRunIdRef.current = 0;
      }
      if (watcherStopped) {
        setFolderWatchActive(false);
        folderRefreshPendingRef.current = false;
      }

      setStatus(
        rollbackKind !== "none"
          ? directRenameWatcherRollbackStatus(error, rollbackKind)
          : incompleteRecovery
            ? cleanStatusError(error)
            : `Rename failed: ${cleanStatusError(error)}`,
      );

      playErrorSound();
    } finally {
      fileOpRunningRef.current = false;
      setFileOpRunning(false);
    }
  }

  async function undo() {
    if (!canUndo || fileOpRunningRef.current) {
      return;
    }

    const session = workspaceSessionRef.current;
    const applyRestoredUndoState = () => {
      if (rowsBeforeRename) {
        setRows(rowsBeforeRename.map((row) => ({ ...row })));
        if (baselinesBeforeRenameRef.current) {
          importedBaselinesRef.current = new Map(
            baselinesBeforeRenameRef.current,
          );
          importedEpisodeTitlesRef.current = new Map(
            rowsBeforeRename.map((row) => [
              row.fullPath,
              importedBaselinesRef.current.get(
                normalizeBaselinePath(row.fullPath),
              )?.episodeTitle ||
                row.episodeTitle ||
                `Episode ${row.episode}`,
            ]),
          );
        }
      }

      setCanUndo(false);
      setRowsBeforeRename(null);
      baselinesBeforeRenameRef.current = null;
    };

    fileOpRunningRef.current = true;
    setFileOpRunning(true);
    try {
      await api.undo();
      if (session !== workspaceSessionRef.current) return;

      const pausedWatcher = watcherPausedForUndoRef.current;
      watcherPausedForUndoRef.current = null;
      applyRestoredUndoState();
      if (pausedWatcher?.active && pausedWatcher.session === session) {
        setFolderWatchActive(true);
      }
      setStatus(directUndoRestoredStatus(status));
      playSuccessSound();
    } catch (error) {
      if (isDirectUndoWatcherRestartError(error)) {
        recordDiagnostic({
          operation: "Restart folder watcher after undo",
          reason: sanitizedDiagnosticReason(error),
        });
        if (session !== workspaceSessionRef.current) return;

        watcherPausedForUndoRef.current = null;
        applyRestoredUndoState();
        setFolderWatchActive(false);
        folderRefreshPendingRef.current = false;
        setStatus(
          directUndoRestoredStatus(status, { watcherRestartFailed: true }),
        );
        playSuccessSound();
        return;
      }

      recordDiagnostic({
        operation: "Undo rename",
        reason: sanitizedDiagnosticReason(error),
      });
      if (session !== workspaceSessionRef.current) return;
      if (isDirectIncompleteRecoveryError(error)) {
        directRecoverySuppressedSessionRef.current = session;
        folderRefreshPendingRef.current = false;
        folderRefreshRunIdRef.current += 1;
        folderRefreshActiveRunIdRef.current = 0;
      }
      setStatus(`Undo failed: ${cleanStatusError(error)}`);

      playErrorSound();
    } finally {
      fileOpRunningRef.current = false;
      setFileOpRunning(false);
    }
  }

  async function checkForUpdates(manual = false) {
    if (updateCheckRunningRef.current) return;
    updateCheckRunningRef.current = true;

    if (manual) {
      setManualUpdateFeedbackActive(true);
      if (updateCheckFeedbackTimerRef.current !== null) {
        window.clearTimeout(updateCheckFeedbackTimerRef.current);
      }
      updateCheckFeedbackTimerRef.current = window.setTimeout(() => {
        updateCheckFeedbackTimerRef.current = null;
        setManualUpdateFeedbackActive(false);
      }, MINIMUM_MANUAL_UPDATE_FEEDBACK_MS);
    }

    try {
      if (updateState === "checking") return;
      const previousAvailableVersion =
        updateState === "available" ? (updateInfo?.latestVersion ?? "") : "";
      setUpdateState("checking");
      setUpdateMessage("Checking for updates...");
      try {
        const result = (await api.checkForUpdates()) as UpdateInfo;
        const redundantManualRecheck =
          manual &&
          Boolean(previousAvailableVersion) &&
          result?.latestVersion === previousAvailableVersion;
        setUpdateInfo(result);
        if (result?.updateAvailable) {
          setUpdateState("available");
          setUpdateMessage(`Version ${result.latestVersion} is available`);
          if (!redundantManualRecheck) {
            setUpdateDialogOpen(true);
          }
        } else if (result?.latestVersion) {
          setUpdateState("current");
          setUpdateMessage(`Rensaku is up to date (v${result.currentVersion})`);
        } else {
          setUpdateState("unpublished");
          setUpdateMessage("No published Rensaku release is available yet");
        }
      } catch (error) {
        setUpdateState("error");
        setUpdateMessage("Could not check for updates");
        if (manual)
          setProviderFailure(
            providerFailureFromError(
              "Rensaku Updates",
              "Check for updates",
              error,
            ),
          );
      }
    } finally {
      updateCheckRunningRef.current = false;
    }
  }

  async function saveSettings() {
    setBusy(true);

    const nextSettings: Config = {
      ...defaults,
      ...draft,
      font: draft.font || "Google Sans",
    };

    try {
      await api.configureAniDBSessionPassword(
        nextSettings.anidbPassword,
        nextSettings.rememberAniDBPassword,
      );
      await api.saveSettings(nextSettings);
      setAniDBPasswordSaved(Boolean(await api.hasSavedAniDBSessionPassword()));
      localStorage.setItem(
        GOOGLE_FONTS_STORAGE_KEY,
        JSON.stringify(addedFonts),
      );
      localStorage.setItem(
        GOOGLE_FONT_ORIGINS_STORAGE_KEY,
        JSON.stringify(fontOrigins),
      );
      localStorage.setItem("aniloom-custom-naming", customNaming);
      localStorage.setItem("aniloom-filename-format", format);
      localStorage.setItem("aniloom-special-filename-format", specialFormat);
      localStorage.setItem(
        "aniloom-special-custom-naming",
        specialCustomNaming,
      );
      localStorage.setItem("aniloom-movie-filename-format", movieFormat);
      localStorage.setItem("aniloom-movie-custom-naming", movieCustomNaming);
      localStorage.setItem("aniloom-filename-quotes", String(quotes));
      localStorage.setItem(
        "aniloom-full-metadata-title",
        String(useFullMetadataTitle),
      );

      if (nextSettings.soundEffects) {
        playTone(720, 0.07, true);
        window.setTimeout(() => playTone(940, 0.08, true), 70);
      }

      setSettings(nextSettings);
      setDraft(nextSettings);
      setProvider(
        providers.find(
          (item) => item.name === nextSettings.defaultMetadataProvider,
        ) ?? providers[0],
      );
      setSettingsOpen(false);
      setStatus("Settings saved.");
    } catch (error) {
      setStatus(`Could not save settings: ${String(error)}`);
      playErrorSound();
    } finally {
      setBusy(false);
    }
  }

  async function validate(key: CredentialKey) {
    setValid((current) => ({
      ...current,
      [key]: "Checking…",
    }));

    try {
      const result = await api.validate(key, draft[key]);

      setValid((current) => ({
        ...current,
        [key]: result.ok ? `✓ ${result.message}` : `✕ ${result.message}`,
      }));

      if (result.ok) {
        playSuccessSound();
      } else {
        playErrorSound();
      }
    } catch (error) {
      setValid((current) => ({
        ...current,
        [key]: `✕ ${String(error)}`,
      }));
      playErrorSound();
    }
  }

  function resetSettingsDraft() {
    setDraft({
      ...defaults,
      tmdb: settings.tmdb,
      tvdb: settings.tvdb,
      omdb: settings.omdb,
      mal: settings.mal,
      anidb: "aniloom",
      anidbUsername: settings.anidbUsername,
      anidbPassword: "",
      rememberAniDBPassword: settings.rememberAniDBPassword,
    });
    setCustomNaming(DEFAULT_CUSTOM_TEMPLATE);
    setFormat(formats[0].value);
    setSpecialFormat(DEFAULT_SPECIAL_TEMPLATE);
    setSpecialCustomNaming(DEFAULT_SPECIAL_TEMPLATE);
    setMovieFormat(DEFAULT_MOVIE_TEMPLATE);
    setMovieCustomNaming(DEFAULT_MOVIE_TEMPLATE);
    setQuotes(false);
    setUseFullMetadataTitle(false);
    setStatus("Defaults prepared. Save Changes to apply them.");
  }

  function recordDiagnostic(entry: Omit<DiagnosticEntry, "id" | "timestamp">) {
    const diagnostic: DiagnosticEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      timestamp: new Date().toISOString(),
      originalFile: diagnosticFilename(entry.originalFile),
      proposedFile: diagnosticFilename(entry.proposedFile),
      reason: sanitizedDiagnosticReason(entry.reason),
    };
    setDiagnostics((current) => [diagnostic, ...current].slice(0, 100));
  }
  function diagnosticsReport() {
    const lines = [
      "Rensaku Failed-Operation Diagnostics",
      `Generated: ${new Date().toISOString()}`,
      `Version: ${appVersion}`,
      "Privacy: credentials, passwords, authorization headers, and full folder paths are excluded.",
      "",
    ];
    for (const entry of diagnostics) {
      lines.push(`[${entry.timestamp}]`, `Operation: ${entry.operation}`);
      if (entry.provider) lines.push(`Provider: ${entry.provider}`);
      if (entry.query) lines.push(`Search query: ${entry.query}`);
      if (entry.originalFile)
        lines.push(`Original file: ${entry.originalFile}`);
      if (entry.proposedFile)
        lines.push(`Proposed file: ${entry.proposedFile}`);
      if (entry.conflictBehavior)
        lines.push(`Conflict behavior: ${entry.conflictBehavior}`);
      lines.push(`Reason: ${entry.reason}`, "");
    }
    return lines.join("\n").trim();
  }
  async function copyDiagnostics() {
    if (!diagnostics.length) return;
    await navigator.clipboard.writeText(diagnosticsReport());
    setTemporaryStatus(
      "Diagnostics copied to clipboard.",
      renameActionMessage,
      3000,
    );
  }
  async function exportDiagnostics() {
    if (!diagnostics.length) return;
    setSettingsDataBusy(true);
    try {
      if (await api.exportDiagnostics(diagnosticsReport())) {
        setTemporaryStatus(
          "Diagnostics exported successfully.",
          renameActionMessage,
          3000,
        );
      }
    } catch (error) {
      setStatus(`Could not export diagnostics: ${cleanStatusError(error)}`);
    } finally {
      setSettingsDataBusy(false);
    }
  }

  async function exportSettingsBackup() {
    setSettingsDataBusy(true);
    try {
      const exported = await api.exportSettingsBackup({
        addedFonts,
        customNaming,
        filenameFormat: format,
        filenameQuotes: quotes,
        fullMetadataTitle: useFullMetadataTitle,
        specialFilenameFormat: specialFormat,
        specialCustomNaming,
        movieFilenameFormat: movieFormat,
        movieCustomNaming,
      });
      if (exported) setStatus("Settings backup exported.");
    } catch (error) {
      setStatus(`Could not export settings backup: ${String(error)}`);
    } finally {
      setSettingsDataBusy(false);
    }
  }

  async function restoreSettingsBackup() {
    setSettingsDataBusy(true);
    try {
      const backup = await api.restoreSettingsBackup();
      if (!backup?.settings) return;
      const restored = {
        ...defaults,
        ...backup.settings,
        font: backup.settings.font || DEFAULT_APP_FONT,
      } as Config;
      const restoredAddedFonts = parseStoredFontList(backup.addedFonts);
      const restoredFontOrigins = filterFontOriginsForList(
        parseStoredFontOrigins(
          localStorage.getItem(GOOGLE_FONT_ORIGINS_STORAGE_KEY),
        ),
        restoredAddedFonts,
      );
      setSettings(restored);
      setDraft(restored);
      setAddedFonts(restoredAddedFonts);
      setFontOrigins(restoredFontOrigins);
      setCustomNaming(backup.customNaming || DEFAULT_CUSTOM_TEMPLATE);
      setFormat(backup.filenameFormat || formats[0].value);
      setSpecialFormat(
        backup.specialFilenameFormat || DEFAULT_SPECIAL_TEMPLATE,
      );
      setSpecialCustomNaming(
        backup.specialCustomNaming || DEFAULT_SPECIAL_TEMPLATE,
      );
      setMovieFormat(backup.movieFilenameFormat || DEFAULT_MOVIE_TEMPLATE);
      setMovieCustomNaming(backup.movieCustomNaming || DEFAULT_MOVIE_TEMPLATE);
      setQuotes(Boolean(backup.filenameQuotes));
      setUseFullMetadataTitle(Boolean(backup.fullMetadataTitle));
      localStorage.setItem(
        GOOGLE_FONTS_STORAGE_KEY,
        JSON.stringify(restoredAddedFonts),
      );
      localStorage.setItem(
        GOOGLE_FONT_ORIGINS_STORAGE_KEY,
        JSON.stringify(restoredFontOrigins),
      );
      localStorage.setItem(
        "aniloom-custom-naming",
        backup.customNaming || DEFAULT_CUSTOM_TEMPLATE,
      );
      localStorage.setItem(
        "aniloom-filename-format",
        backup.filenameFormat || formats[0].value,
      );
      localStorage.setItem(
        "aniloom-special-filename-format",
        backup.specialFilenameFormat || DEFAULT_SPECIAL_TEMPLATE,
      );
      localStorage.setItem(
        "aniloom-special-custom-naming",
        backup.specialCustomNaming || DEFAULT_SPECIAL_TEMPLATE,
      );
      localStorage.setItem(
        "aniloom-movie-filename-format",
        backup.movieFilenameFormat || DEFAULT_MOVIE_TEMPLATE,
      );
      localStorage.setItem(
        "aniloom-movie-custom-naming",
        backup.movieCustomNaming || DEFAULT_MOVIE_TEMPLATE,
      );
      localStorage.setItem(
        "aniloom-filename-quotes",
        String(Boolean(backup.filenameQuotes)),
      );
      localStorage.setItem(
        "aniloom-full-metadata-title",
        String(Boolean(backup.fullMetadataTitle)),
      );
      setProvider(
        providers.find(
          (item) => item.name === restored.defaultMetadataProvider,
        ) ?? providers[0],
      );
      setStatus(
        "Settings backup restored. Provider credentials were preserved.",
      );
    } catch (error) {
      setStatus(`Could not restore settings backup: ${String(error)}`);
    } finally {
      setSettingsDataBusy(false);
    }
  }

  function cancelSettings() {
    setDraft({ ...settings });
    setAddedFonts(
      parseStoredFontList(localStorage.getItem(GOOGLE_FONTS_STORAGE_KEY)),
    );
    setFontOrigins(
      parseStoredFontOrigins(
        localStorage.getItem(GOOGLE_FONT_ORIGINS_STORAGE_KEY),
      ),
    );
    const savedCustomNaming = localStorage.getItem("aniloom-custom-naming");
    const savedFilenameFormat = localStorage.getItem("aniloom-filename-format");
    const migratedFilenameFormat =
      savedFilenameFormat === "{title} - {episode} - {episodeTitle}"
        ? CONTINUOUS_TWO_DIGIT_TEMPLATE
        : savedFilenameFormat;
    setCustomNaming(
      !savedCustomNaming || savedCustomNaming === LEGACY_DEFAULT_CUSTOM_TEMPLATE
        ? DEFAULT_CUSTOM_TEMPLATE
        : savedCustomNaming,
    );
    setFormat(
      !migratedFilenameFormat ||
        migratedFilenameFormat === LEGACY_DEFAULT_CUSTOM_TEMPLATE
        ? formats[0].value
        : migratedFilenameFormat,
    );
    const savedSpecialFormat = localStorage.getItem(
      "aniloom-special-filename-format",
    );
    const savedSpecialCustomNaming =
      localStorage.getItem("aniloom-special-custom-naming") ||
      DEFAULT_SPECIAL_TEMPLATE;
    const savedSpecialUsesLegacyDefault =
      (!savedSpecialFormat || savedSpecialFormat === "custom") &&
      savedSpecialCustomNaming === DEFAULT_SPECIAL_TEMPLATE;
    setSpecialFormat(
      savedSpecialUsesLegacyDefault
        ? DEFAULT_SPECIAL_TEMPLATE
        : savedSpecialFormat || DEFAULT_SPECIAL_TEMPLATE,
    );
    setSpecialCustomNaming(savedSpecialCustomNaming);
    setMovieFormat(
      localStorage.getItem("aniloom-movie-filename-format") ||
        DEFAULT_MOVIE_TEMPLATE,
    );
    setMovieCustomNaming(
      localStorage.getItem("aniloom-movie-custom-naming") ||
        DEFAULT_MOVIE_TEMPLATE,
    );
    setQuotes(localStorage.getItem("aniloom-filename-quotes") === "true");
    setUseFullMetadataTitle(
      localStorage.getItem("aniloom-full-metadata-title") === "true",
    );
    setFontOpen(false);
    setAccentOpen(false);
    setFontModalOpen(false);
    setFocusCredential(null);
    setSettingsOpen(false);
  }

  function soundEnabled() {
    return settingsOpen ? draft.soundEffects : settings.soundEffects;
  }

  function playTone(frequency: number, duration: number, force = false) {
    if (!force && !soundEnabled()) {
      return;
    }

    try {
      type AudioWindow = typeof window & {
        webkitAudioContext?: typeof AudioContext;
      };

      const AudioContextClass =
        window.AudioContext || (window as AudioWindow).webkitAudioContext;

      if (!AudioContextClass) {
        return;
      }

      const context = new AudioContextClass();
      const oscillator = context.createOscillator();
      const gain = context.createGain();

      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.022, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        context.currentTime + duration,
      );

      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + duration);
      oscillator.addEventListener("ended", () => void context.close());
    } catch {
      // Optional sound feedback must never block the application.
    }
  }

  function playSuccessSound() {
    playTone(720, 0.07);
    window.setTimeout(() => playTone(940, 0.08), 70);
  }

  function playErrorSound() {
    playTone(260, 0.13);
  }

  function startColumnResize(
    column: FilenameColumn,
    event: React.PointerEvent<HTMLElement>,
  ) {
    event.preventDefault();

    const resizeHandle = event.currentTarget;
    const pointerId = event.pointerId;
    const scrollContainer = resizeHandle.closest<HTMLElement>(
      "[data-filename-table-scroll]",
    );
    const renderedWidth =
      resizeHandle.parentElement?.getBoundingClientRect().width;
    const minimums: FilenameColumnWidths = {
      select: 38,
      number: 48,
      original: 220,
      episode: 170,
      renamed: 240,
    };

    let currentWidth =
      renderedWidth && renderedWidth > 0 ? renderedWidth : columnWidths[column];
    let previousClientX = event.clientX;
    let stopped = false;

    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) {
        return;
      }

      const pointerDelta = moveEvent.clientX - previousClientX;
      previousClientX = moveEvent.clientX;

      if (pointerDelta === 0) {
        return;
      }

      const nextWidth = Math.max(minimums[column], currentWidth + pointerDelta);
      const appliedDelta = nextWidth - currentWidth;

      if (appliedDelta === 0) {
        return;
      }

      currentWidth = nextWidth;

      flushSync(() => {
        setColumnWidths((current) => ({
          ...current,
          [column]: currentWidth,
        }));
      });

      if (column === "renamed" && scrollContainer) {
        scrollContainer.scrollLeft += appliedDelta;
      }
    };

    const stop = () => {
      if (stopped) {
        return;
      }

      stopped = true;
      resizeHandle.removeEventListener("pointermove", move);
      resizeHandle.removeEventListener("pointerup", stop);
      resizeHandle.removeEventListener("pointercancel", stop);
      resizeHandle.removeEventListener("lostpointercapture", stop);

      if (resizeHandle.hasPointerCapture(pointerId)) {
        resizeHandle.releasePointerCapture(pointerId);
      }

      document.body.classList.remove("resizing-columns");
    };

    document.body.classList.add("resizing-columns");
    resizeHandle.setPointerCapture(pointerId);
    resizeHandle.addEventListener("pointermove", move);
    resizeHandle.addEventListener("pointerup", stop);
    resizeHandle.addEventListener("pointercancel", stop);
    resizeHandle.addEventListener("lostpointercapture", stop);
  }

  function seasonOverrideFooterStatus(
    selectedSeason: number,
    matchedCount?: number,
  ) {
    const inventory = buildImportedSeasonInventory(rows, title);
    if (
      !inventory.hasExplicitEvidence ||
      !inventory.primaryEvidence ||
      !evaluateMetadataSeasonMismatch(inventory, selectedSeason)
    )
      return null;
    const evidence = inventory.primaryEvidence;
    const selectedCount = rows.filter((row) => row.included).length;
    const selectedDetail = seasonDetails.find(
      (item) => item.season === selectedSeason,
    );
    const episodeCount = selectedDetail?.episodes ?? 0;
    const highestEpisode = Math.max(
      0,
      ...rows
        .filter((row) => row.included)
        .map((row) => Math.max(row.episode, row.episodeEnd ?? 0)),
    );
    const source = mismatchVerification
      ? `episode-title verification indicates Season ${evidence.season}`
      : `imported files indicate ${formatImportedSeasonsPhrase(inventory.seasonNumbers)}`;
    const prefix = `Season override active: ${source}, but Season ${selectedSeason} was selected.`;
    if (episodeCount > 0 && highestEpisode > episodeCount) {
      const unavailable = ` Episode ${highestEpisode} is unavailable because Season ${selectedSeason} has ${episodeCount} episodes.`;
      if (matchedCount !== undefined) {
        return `${prefix}${unavailable} Loaded titles for ${matchedCount} of ${selectedCount} selected files.`;
      }
      return `${prefix}${unavailable} Choose a valid first episode or another season.`;
    }
    if (matchedCount !== undefined) {
      return `${prefix} Loaded titles for ${matchedCount} of ${selectedCount} selected files.`;
    }
    return `${prefix} Load episode titles to retrieve Season ${selectedSeason} titles.`;
  }

  function applySeasonDetailSelection(baseHit: Hit, nextSeason: number) {
    const detail = seasonDetails.find((item) => item.season === nextSeason);
    const seasonalHit = buildSeasonMetadata(baseHit, detail) ?? baseHit;
    setSelectedHit(seasonalHit);
    setPendingHit(seasonalHit);
    setSearchResult(baseHit.id);
    setSeason(nextSeason);
    setDetectedSeasons(
      seasonDetails.length
        ? seasonDetails.map((item) => item.season)
        : [nextSeason],
    );
    return seasonalHit;
  }

  function applyApprovedSeason(nextSeason: number, _seasonalHit: Hit | null) {
    setSeason(nextSeason);
    const importedRows = rows.filter(
      (row) => effectiveRowSeason(row) === nextSeason,
    );
    if (
      importedRows.length > 0 ||
      rows.some((row) => effectiveRowSeason(row) > 0)
    ) {
      return;
    }

    const resetTitles = rowsWithAbsoluteEpisodes(
      rows.map((row) => ({
        ...row,
        absoluteEpisode:
          row.absoluteEpisodeSource === "provider"
            ? undefined
            : row.absoluteEpisode,
        absoluteEpisodeSource:
          row.absoluteEpisodeSource === "provider"
            ? undefined
            : row.absoluteEpisodeSource,
        episodeTitle:
          importedBaselinesRef.current.get(normalizeBaselinePath(row.fullPath))
            ?.episodeTitle ||
          importedEpisodeTitlesRef.current.get(row.fullPath) ||
          `Episode ${row.episode}`,
      })),
      nextSeason,
      seasonDetails,
    );

    void buildPreviewWithEffectiveSeasons(
      resetTitles,
      title,
      nextSeason,
      first,
      activeFormat === "custom" ? activeCustomNaming : activeFormat,
      quotes,
    ).then((preview: FilenameRow[]) => {
      setRows(Array.isArray(preview) ? preview : resetTitles);
    });
  }

  function updateFirstEpisode(requestedValue: number) {
    const nextFirst = Math.min(
      maxFirstEpisode,
      Math.max(1, Math.trunc(requestedValue || 1)),
    );

    setFirst(nextFirst);

    void buildPreviewWithEffectiveSeasons(
      rows,
      title,
      season,
      nextFirst,
      activeFormat === "custom" ? activeCustomNaming : activeFormat,
      quotes,
    ).then((preview: FilenameRow[]) => {
      if (Array.isArray(preview)) {
        setRows(preview);
      }
    });
  }

  async function updateEpisodeTitle(index: number, episodeTitle: string) {
    const nextRows = rows.map((row, rowIndex) =>
      rowIndex === index
        ? {
            ...row,
            episodeTitle: episodeTitle.trim() || `Episode ${row.episode}`,
          }
        : row,
    );
    setRows(nextRows);
    try {
      const preview = await buildPreviewWithEffectiveSeasons(
        rowsWithFilenameTemplateContext(nextRows),
        title,
        season,
        first,
        activeFormat === "custom" ? activeCustomNaming : activeFormat,
        quotes,
      );
      setRows(Array.isArray(preview) ? preview : nextRows);
    } catch (error) {
      setStatus(`Episode title preview failed: ${String(error)}`);
    }
  }

  async function checkAllSources() {
    if (sourceStatusCheckRunningRef.current) return;

    sourceStatusCheckRunningRef.current = true;
    setCheckingSources(true);

    try {
      const result = await api.checkSources(draft);
      const statuses = Array.isArray(result) ? (result as SourceStatus[]) : [];

      if (statuses.length) {
        setSourceStatuses((current) =>
          current.map((source) => {
            const update = statuses.find((item) => item.name === source.name);
            return update
              ? {
                  ...source,
                  ...update,
                  lastSuccessfulCheck: successfulSourceStatus(update.status)
                    ? new Date().toISOString()
                    : source.lastSuccessfulCheck,
                  logo:
                    source.logo ||
                    providers.find((item) => item.name === source.name)?.logo,
                }
              : {
                  ...source,
                  status: "warning",
                  message: "No response returned",
                };
          }),
        );
      } else {
        setSourceStatuses((current) =>
          current.map((source) => ({
            ...source,
            status: "warning",
            message: "No status response returned",
          })),
        );
      }

      const failed = statuses.some(
        (source) => source.status === "offline" || source.status === "error",
      );

      if (failed) {
        playErrorSound();
      } else {
        playSuccessSound();
      }
    } catch (error) {
      setSourceStatuses((current) =>
        current.map((source) => ({
          ...source,
          status: "error",
          message: String(error),
          latencyMs: 0,
        })),
      );
      playErrorSound();
    } finally {
      sourceStatusCheckRunningRef.current = false;
      setCheckingSources(false);
    }
  }

  function selectSettingsTab(tab: SettingsTab) {
    setSettingsTab(tab);

    if (
      tab === "status" &&
      !sourceStatusAutoCheckStartedRef.current &&
      !sourceStatusCheckRunningRef.current
    ) {
      sourceStatusAutoCheckStartedRef.current = true;
      void checkAllSources();
    }
  }

  function openSettings(
    tab: SettingsTab = "general",
    credentialToFocus: CredentialKey | null = null,
  ) {
    setDraft({
      ...defaults,
      ...settings,
    });
    setFocusCredential(credentialToFocus);
    selectSettingsTab(tab);
    setFontOpen(false);
    setAccentOpen(false);
    setSettingsOpen(true);
  }

  function nextEpisodeTitleForMetadata() {
    if (!selectedHit || activeTemplateKind !== "movie") return title;
    const movieTitle = normalizedSeriesTitle(selectedHit.title);
    const relatedSeries = hits
      .filter(
        (hit) =>
          filenameTemplateKind(hit.mediaType, hit.contentType) === "series" &&
          normalizedSeriesTitle(hit.title) !== movieTitle &&
          movieTitle.startsWith(`${normalizedSeriesTitle(hit.title)} `),
      )
      .sort(
        (left, right) =>
          normalizedSeriesTitle(right.title).length -
          normalizedSeriesTitle(left.title).length,
      )[0];
    return relatedSeries ? filenameTitleForMetadata(relatedSeries) : title;
  }
  function addGoogleFont() {
    const googleFamily = parseGoogleFontFamilyFromUrl(fontUrl);
    const localFamily =
      !googleFamily && isInstalledFontFamily(fontUrl)
        ? normalizeFontFamilyName(fontUrl)
        : "";
    const family = googleFamily || localFamily;
    const origin: FontOrigin | null = googleFamily
      ? "google"
      : localFamily
        ? "local"
        : null;

    if (!family || !origin) {
      return;
    }

    const matchedBundled = bundledFontChoices.find(
      (item) => item.toLowerCase() === family.toLowerCase(),
    );
    const nextFonts = matchedBundled
      ? addedFonts
      : mergeUniqueFontList(addedFonts, [family]);
    const canonicalFamily =
      matchedBundled ||
      nextFonts.find((item) => item.toLowerCase() === family.toLowerCase()) ||
      family;
    const nextOrigins: Record<string, FontOrigin> =
      !matchedBundled && !googleFontFamilies.has(canonicalFamily)
        ? { ...fontOrigins, [canonicalFamily.toLowerCase()]: origin }
        : fontOrigins;

    setAddedFonts(nextFonts);
    setFontOrigins(nextOrigins);
    setDraft({ ...draft, font: canonicalFamily, customFont: canonicalFamily });
    setFontUrl("");
    setFontModalOpen(false);
    setFontOpen(false);
  }

  function removeAddedFont(font: string) {
    const targetKey = normalizeFontFamilyName(font).toLowerCase();
    if (!targetKey) return;
    if (bundledFontChoices.some((item) => item.toLowerCase() === targetKey)) {
      return;
    }
    const nextFonts = removeFontFromList(addedFonts, font);
    const nextOrigins = filterFontOriginsForList(fontOrigins, nextFonts);
    setAddedFonts(nextFonts);
    setFontOrigins(nextOrigins);
    const activeDraftFont =
      draft.font === "custom" ? (draft.customFont || "").trim() : draft.font;
    if (normalizeFontFamilyName(activeDraftFont).toLowerCase() === targetKey) {
      setDraft({ ...draft, font: DEFAULT_APP_FONT, customFont: "" });
    }
  }

  return (
    <div className="grid h-screen grid-rows-[38px_minmax(0,1fr)_34px] bg-[var(--bg)] text-[var(--text)] [animation:enter_170ms_cubic-bezier(0.2,0.8,0.2,1)]">
      <Tooltip.Provider delayDuration={350}>
        <AppTitlebar
          version={appVersion}
          hasUpdate={Boolean(updateInfo?.updateAvailable)}
          onVersionClick={() => {
            if (updateInfo?.updateAvailable) setUpdateDialogOpen(true);
            else api.openRensakuReleases();
          }}
          onMinimize={api.minimize}
          onMaximize={api.maximize}
          onClose={() => {
            document.body.classList.add("closing");
            window.setTimeout(() => api.close(), 120);
          }}
        />

        <main
          className="app-canvas-bg grid! min-h-0 grid-cols-[var(--sidebar-width,408px)_5px_minmax(0,1fr)]! max-[980px]:grid-cols-[minmax(0,360px)_0_minmax(0,1fr)]!"
          style={
            {
              "--sidebar-width": `${sidebarWidth}px`,
            } as CSSProperties
          }
        >
          <aside className="app-canvas-bg sidebar grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden border-r border-[var(--border)] bg-[var(--bg)]">
            <div className="flex min-h-0 min-w-0 flex-col gap-[12px] overflow-x-hidden overflow-y-auto bg-[var(--bg)] px-[18px] pt-[16px] pb-[20px] [scrollbar-gutter:auto] [&>*]:w-full [&>*]:min-w-0 [&>*]:max-w-full [&>*]:shrink-0">
              <SidebarMetadataControls
                title={title}
                provider={{
                  value: provider.name,
                  label: provider.name,
                  detail: provider.note,
                  logo: provider.logo,
                  credential: provider.credential,
                  bestFor: provider.bestFor,
                  provides: provider.provides,
                  limitation: provider.limitation,
                  website: provider.website,
                  domain: provider.domain,
                  category: provider.category,
                  overview: provider.overview,
                  rensakuBehavior: provider.rensakuBehavior,
                  capabilities: provider.capabilities,
                  privacy: provider.privacy,
                  cachePolicy: provider.cachePolicy,
                  brandColor: provider.brandColor,
                  supportsShowDetails: Boolean(provider.supportsShowDetails),
                  configured:
                    !provider.credential ||
                    Boolean(settings[provider.credential].trim()),
                }}
                providers={providers.map((item) => ({
                  value: item.name,
                  label: item.name,
                  detail: item.note,
                  logo: item.logo,
                  credential: item.credential,
                  bestFor: item.bestFor,
                  provides: item.provides,
                  limitation: item.limitation,
                  website: item.website,
                  domain: item.domain,
                  category: item.category,
                  overview: item.overview,
                  rensakuBehavior: item.rensakuBehavior,
                  capabilities: item.capabilities,
                  privacy: item.privacy,
                  cachePolicy: item.cachePolicy,
                  brandColor: item.brandColor,
                  supportsShowDetails: Boolean(item.supportsShowDetails),
                  configured:
                    !item.credential ||
                    Boolean(settings[item.credential].trim()),
                }))}
                hits={hits}
                searchResult={searchResult}
                selectedHit={selectedHit}
                focusedSeason={
                  activeTemplateKind !== "movie" ? Math.max(1, season || 1) : 0
                }
                focusedEpisodeGroupId={activeEpisodeGroupId}
                tmdbCredentialEpoch={tmdbCredentialEpoch}
                malCredentialEpoch={malCredentialEpoch}
                tvdbCredentialEpoch={tvdbCredentialEpoch}
                omdbCredentialEpoch={omdbCredentialEpoch}
                anidbCredentialEpoch={anidbCredentialEpoch}
                applyingHit={sidebarMetadataApplying}
                loadingTitles={episodeTitlesLoading}
                loadingElapsedSeconds={episodeLoadElapsedSeconds}
                hasRows={rows.length > 0}
                onTitleChange={(nextTitle) => {
                  manualTitleRef.current = Boolean(nextTitle.trim());
                  setTitle(nextTitle);
                }}
                onTitleBlur={() => void rebuild()}
                onProviderChange={(name) => {
                  const next = providers.find((item) => item.name === name);
                  if (next) setProvider(next);
                }}
                onSearch={() => void search()}
                onOpenProviderSettings={(credential: CredentialKey) =>
                  openSettings("providers", credential)
                }
                onSelectedMetadataChange={(nextValue) => {
                  if (sidebarMetadataApplying) return;

                  const hit =
                    hits.find((item) => item.id === nextValue) ?? null;
                  if (!hit) return;

                  setSidebarMetadataApplying(hit);

                  void selectMetadataHit(hit).finally(() => {
                    setSidebarMetadataApplying((current) =>
                      current?.id === hit.id ? null : current,
                    );
                  });
                }}
                loadTitlesTitle={(() => {
                  if (!rows.length) return undefined;
                  const imported = importedSeasonNumbers(rows, season);
                  if (!imported.length) return undefined;
                  const scope =
                    imported.length === 1
                      ? `imported Season ${imported[0]}`
                      : imported.length === 2
                        ? `imported Seasons ${imported[0]} and ${imported[1]}`
                        : `imported Seasons ${imported.join(", ")}`;
                  return imported.includes(season)
                    ? `Load episode titles for ${scope}.`
                    : `Load episode titles for ${scope}. Focused Season ${season} has no local files and will not be loaded.`;
                })()}
                onLoadTitles={() => void loadTitles()}
                onNextEpisode={() =>
                  api.nextEpisode(nextEpisodeTitleForMetadata())
                }
              />
              {activeTemplateKind !== "movie" ? (
                <SidebarEpisodeControls
                  season={displayedSidebarSeason}
                  seasons={(() => {
                    const validSeasonDetails = seasonDetails
                      .filter((item) => item.season >= 1)
                      .map((item) => ({
                        ...item,
                        season: Math.max(1, item.season || 1),
                      }));

                    const explicitDetectedSeasonKeys =
                      Object.keys(importedSeasonTotals).map(Number);
                    const providerSeasonNumbers = new Set(
                      validSeasonDetails.map((item) => item.season),
                    );
                    const missingDetectedSeasons = Array.from(
                      new Set([
                        ...detectedSeasons,
                        ...explicitDetectedSeasonKeys,
                      ]),
                    )
                      .filter(
                        (value) =>
                          value >= 1 && !providerSeasonNumbers.has(value),
                      )
                      .map((value) => ({ season: value, episodes: 0 }));
                    if (
                      seasonPartMappingSummary.verified &&
                      seasonPartMappingSummary.hidePhantomSeasons &&
                      validSeasonDetails.length
                    ) {
                      return [...validSeasonDetails].sort(
                        (a, b) => a.season - b.season,
                      );
                    }
                    if (
                      validSeasonDetails.length ||
                      missingDetectedSeasons.length
                    ) {
                      return [
                        ...validSeasonDetails,
                        ...missingDetectedSeasons,
                      ].sort((a, b) => a.season - b.season);
                    }

                    const validDetectedSeasons = detectedSeasons
                      .filter((value) => value >= 1)
                      .map((value) => ({
                        season: Math.max(1, value || 1),
                        episodes: 0,
                      }));

                    return validDetectedSeasons.length
                      ? validDetectedSeasons
                      : [{ season: 1, episodes: 0 }];
                  })()}
                  selectedShow={selectedHit}
                  importedSeasonTotals={importedSeasonTotals}
                  importedSeasonSelected={importedSeasonSelected}
                  mappedSeasonLabels={
                    seasonPartMappingSummary.labels ?? undefined
                  }
                  mappedSeasonHasFiles={
                    seasonPartMappingSummary.hasFiles ?? undefined
                  }
                  seasonPartLabelMode={seasonPartMappingSummary.partLabelMode}
                  focusedHasImportedFiles={resolveFocusedSeasonHasFiles(
                    displayedSidebarSeason,
                    seasonPartMappingSummary,
                    importedSeasonTotals,
                  )}
                  focusedFirstEpisode={(() => {
                    const focused = rows.filter(
                      (row) =>
                        row.included &&
                        effectiveRowSeason(row) === displayedSidebarSeason,
                    );
                    const source = focused.length
                      ? focused
                      : rows.filter(
                          (row) =>
                            effectiveRowSeason(row) === displayedSidebarSeason,
                        );
                    const values = source
                      .map((row) => row.episode || row.detectedEpisode || 0)
                      .filter((value) => value > 0);
                    return values.length ? Math.min(...values) : first;
                  })()}
                  firstEpisode={first}
                  maxFirstEpisode={maxFirstEpisode}
                  episodeGroups={
                    selectedHit?.provider === "TheMovieDB" &&
                    episodeGroupState.showKey === showKeyForHit(selectedHit)
                      ? episodeGroupState.groups
                      : []
                  }
                  episodeGroupId={activeEpisodeGroupId}
                  episodeGroupLoading={episodeGroupLoading}
                  originalSeasons={
                    selectedHit?.provider === "TheMovieDB" &&
                    episodeGroupState.showKey === showKeyForHit(selectedHit)
                      ? episodeGroupState.originalSeasons
                      : []
                  }
                  originalSpecialsCount={
                    selectedHit?.provider === "TheMovieDB" &&
                    episodeGroupState.showKey === showKeyForHit(selectedHit)
                      ? episodeGroupState.originalSpecialsCount
                      : 0
                  }
                  onEpisodeGroupChange={(nextGroupId) =>
                    void applyTMDBEpisodeGroup(nextGroupId)
                  }
                  disabled={!rows.length || Boolean(sidebarMetadataApplying)}
                  onSeasonChange={(requestedSeason) => {
                    const nextSeason = Math.max(1, requestedSeason || 1);
                    const nextDetail = seasonDetails.find(
                      (item) => item.season === nextSeason,
                    ) as
                      | (SeasonDetail & {
                          title?: string;
                          poster?: string;
                          year?: number;
                        })
                      | undefined;
                    const seasonalHit: Hit | null = selectedHit
                      ? {
                          ...selectedHit,
                          title: nextDetail?.title || selectedHit.title,
                          poster: nextDetail?.poster || selectedHit.poster,
                          year: nextDetail?.year || selectedHit.year,
                          episodeCount:
                            nextDetail?.episodes || selectedHit.episodeCount,
                        }
                      : null;
                    const explicitDetectedCounts = detectedSeasonCounts(rows);
                    const explicitSelectedCounts = detectedSeasonCounts(
                      rows,
                      true,
                    );
                    const requestedSeasonUnit =
                      seasonPartMappingSummary.partLabelMode === "part"
                        ? "Part"
                        : "Season";
                    const requestedHasVerifiedMapping = Boolean(
                      seasonPartMappingSummary.verified &&
                      seasonPartMappingSummary.hasFiles,
                    );
                    const rawSeasonImported =
                      seasonFocusKind(rows, nextSeason) === "imported";
                    const requestedSeasonImported = requestedHasVerifiedMapping
                      ? isVerifiedMappedSeasonTarget(
                          nextSeason,
                          seasonPartMappingSummary,
                        )
                      : rawSeasonImported;
                    if (requestedSeasonImported) {
                      setMismatchVerification(null);
                      setMismatchFromSeasonSelector(false);
                      setMismatchOpen(false);
                      applyApprovedSeason(nextSeason, seasonalHit);
                      setStatus(
                        requestedHasVerifiedMapping && !rawSeasonImported
                          ? `Focused mapped ${requestedSeasonUnit} ${nextSeason}. Imported files and title-loading scope remain unchanged.`
                          : `Focused imported ${requestedSeasonUnit} ${nextSeason}. Imported files and title-loading scope remain unchanged.`,
                      );
                      return;
                    }
                    const detectedSeasonKeys = Object.keys(
                      explicitDetectedCounts,
                    ).map(Number);
                    const fallbackEvidenceSeason =
                      (explicitSelectedCounts[season] ?? 0) > 0
                        ? season
                        : (detectedSeasonKeys.find(
                            (value) => (explicitSelectedCounts[value] ?? 0) > 0,
                          ) ??
                          ((explicitDetectedCounts[season] ?? 0) > 0
                            ? season
                            : detectedSeasonKeys[0]));
                    const evidenceSourceRows = fallbackEvidenceSeason
                      ? (() => {
                          const includedForSeason = rows.filter(
                            (row) =>
                              row.included &&
                              effectiveRowSeason(row) ===
                                fallbackEvidenceSeason,
                          );
                          return includedForSeason.length
                            ? includedForSeason
                            : rows.filter(
                                (row) =>
                                  effectiveRowSeason(row) ===
                                  fallbackEvidenceSeason,
                              );
                        })()
                      : [];
                    const evidenceEpisodes = evidenceSourceRows
                      .map((row) => row.detectedEpisode || row.episode || 0)
                      .filter((value) => value > 0);
                    const explicitInventory = buildImportedSeasonInventory(
                      rows,
                      title,
                    );
                    const explicitEvidence = explicitInventory.primaryEvidence;
                    const forcedMultiSeasonEvidence =
                      !explicitEvidence &&
                      !requestedSeasonImported &&
                      fallbackEvidenceSeason
                        ? {
                            title:
                              title ||
                              (selectedHit || seasonalHit
                                ? filenameTitleForMetadata(
                                    (selectedHit || seasonalHit)!,
                                  )
                                : ""),
                            season: fallbackEvidenceSeason,
                            firstEpisode: evidenceEpisodes.length
                              ? Math.min(...evidenceEpisodes)
                              : 1,
                            lastEpisode: evidenceEpisodes.length
                              ? Math.max(...evidenceEpisodes)
                              : 1,
                            fileCount:
                              explicitSelectedCounts[fallbackEvidenceSeason] ??
                              explicitDetectedCounts[fallbackEvidenceSeason],
                          }
                        : null;
                    const evidence =
                      explicitEvidence ||
                      forcedMultiSeasonEvidence ||
                      (verifiedImportedSeason
                        ? {
                            title: filenameTitleForMetadata(
                              selectedHit || seasonalHit!,
                            ),
                            season: verifiedImportedSeason,
                            firstEpisode: Math.min(
                              ...rows
                                .filter((row) => row.included)
                                .map((row) => row.episode),
                            ),
                            lastEpisode: Math.max(
                              ...rows
                                .filter((row) => row.included)
                                .map((row) => row.episode),
                            ),
                            fileCount: rows.filter((row) => row.included)
                              .length,
                          }
                        : null);

                    if (
                      evidence &&
                      (requestedHasVerifiedMapping
                        ? !requestedSeasonImported
                        : explicitInventory.hasExplicitEvidence
                          ? evaluateMetadataSeasonMismatch(
                              explicitInventory,
                              nextSeason,
                            )
                          : evidence.season !== nextSeason) &&
                      seasonalHit
                    ) {
                      setMismatchVerification(
                        explicitEvidence ? null : verifiedImportedVerification,
                      );
                      setMismatchEvidence(evidence);
                      setMismatchHit(seasonalHit);
                      setMismatchSeason(nextSeason);
                      setMismatchOverrideKey("");
                      setMismatchFromSeasonSelector(true);
                      setMismatchOpen(true);
                      setStatus(
                        Object.keys(explicitDetectedCounts).length > 0
                          ? `${requestedSeasonUnit} ${nextSeason} has no ${requestedHasVerifiedMapping ? "mapped local" : "imported"} files. Review metadata-only focus.`
                          : explicitEvidence
                            ? `Season mismatch: imported files indicate Season ${evidence.season}, but the selected ${requestedSeasonUnit.toLowerCase()} is ${requestedSeasonUnit} ${nextSeason}.`
                            : `Season mismatch: episode-title verification indicates Season ${evidence.season}, but the selected ${requestedSeasonUnit.toLowerCase()} is ${requestedSeasonUnit} ${nextSeason}.`,
                      );
                      return;
                    }

                    setMismatchFromSeasonSelector(false);
                    setMismatchOpen(false);
                    applyApprovedSeason(nextSeason, seasonalHit);
                  }}
                  onFirstEpisodeChange={updateFirstEpisode}
                />
              ) : null}
              <SidebarNamingControls
                format={activeFormat}
                formatOptions={[
                  ...(activeTemplateKind === "movie"
                    ? movieFormats
                    : activeTemplateKind === "special"
                      ? specialFormats
                      : formats
                  ).map((item) => ({
                    value: item.value,
                    label: item.label,
                  })),
                  { value: "custom", label: "Custom format..." },
                ]}
                customNaming={activeCustomNaming}
                templatePreview={templatePreview}
                customTemplateValid={customTemplateValid}
                quotes={quotes}
                useFullMetadataTitle={useFullMetadataTitle}
                onFormatChange={(nextValue) => {
                  if (activeTemplateKind === "movie") setMovieFormat(nextValue);
                  else if (activeTemplateKind === "special")
                    setSpecialFormat(nextValue);
                  else setFormat(nextValue);
                  void rebuild(rows, quotes, title, season, false, nextValue);
                }}
                onCustomNamingChange={(value) => {
                  if (activeTemplateKind === "movie") {
                    setMovieCustomNaming(value);
                    setMovieFormat("custom");
                  } else if (activeTemplateKind === "special") {
                    setSpecialCustomNaming(value);
                    setSpecialFormat("custom");
                  } else {
                    setCustomNaming(value);
                    setFormat("custom");
                  }
                }}
                onCustomNamingBlur={() => {
                  if (!customTemplateValid) {
                    setRows((current) =>
                      current.map((row) => ({ ...row, newName: row.original })),
                    );
                    return;
                  }
                  void rebuild();
                }}
                onResetCustomNaming={() => {
                  const defaultTemplate =
                    activeTemplateKind === "movie"
                      ? DEFAULT_MOVIE_TEMPLATE
                      : activeTemplateKind === "special"
                        ? DEFAULT_SPECIAL_TEMPLATE
                        : DEFAULT_CUSTOM_TEMPLATE;
                  if (activeTemplateKind === "movie") {
                    setMovieCustomNaming(defaultTemplate);
                    setMovieFormat(defaultTemplate);
                  } else if (activeTemplateKind === "special") {
                    setSpecialCustomNaming(defaultTemplate);
                    setSpecialFormat(defaultTemplate);
                  } else {
                    setCustomNaming(defaultTemplate);
                    setFormat(defaultTemplate);
                  }
                  void rebuild(
                    rows,
                    quotes,
                    title,
                    season,
                    false,
                    defaultTemplate,
                  );
                }}
                onQuotesChange={(checked) => {
                  setQuotes(checked);
                  void rebuild(rows, checked);
                }}
                onUseFullMetadataTitleChange={(checked) => {
                  setUseFullMetadataTitle(checked);
                  const nextTitle =
                    checked && selectedHit
                      ? selectedHit.title
                      : selectedHit
                        ? filenameTitleForMetadata(selectedHit)
                        : title;
                  setTitle(nextTitle);
                  void rebuild(rows, quotes, nextTitle, season, true);
                }}
                onOpenSettings={() => openSettings("general")}
              />
            </div>
            <SidebarActions
              message={renameActionMessage}
              hasPendingRenames={hasPendingRenames}
              actionLabel={renameActionLabel}
              canUndo={canUndo}
              showOrganizationPlan={libraryPreviewActive}
              organizationPlanLoading={organizationPlanLoading}
              onPreviewOrganizationPlan={() =>
                void previewLibraryOrganizationPlan()
              }
              onRename={() => {
                if (hasPendingRenames) {
                  setRenameConfirmOpen(true);
                }
              }}
              onUndo={() => void undo()}
            />
          </aside>
          <button
            type="button"
            className="sidebar-resize-handle group relative! z-20! h-full! w-[5px]! min-w-[5px]! cursor-col-resize! rounded-none! border-0! bg-transparent! p-0! after:absolute after:inset-y-0 after:left-[2px] after:w-px after:bg-[var(--border)] after:transition-[width,left,background] after:duration-120 hover:after:left-px hover:after:w-[3px] hover:after:bg-[var(--accent)] [body.resizing-sidebar_&]:after:left-px [body.resizing-sidebar_&]:after:w-[3px] [body.resizing-sidebar_&]:after:bg-[var(--accent)] max-[980px]:hidden!"
            aria-label="Resize sidebar"
            title="Drag to resize. Double-click to reset."
            onPointerDown={startSidebarResize}
            onDoubleClick={resetSidebarWidth}
          />
          <section className="app-canvas-bg grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] bg-[var(--bg)] px-[10px] pt-2 pb-[10px]">
            <LibraryHeader
              hasRows={rows.length > 0}
              ready={ready}
              clearDisabled={!rows.length}
              refreshDisabled={
                !(
                  folderWatchActive ||
                  (libraryPreviewActive && Boolean(libraryPreviewRoot))
                ) ||
                (libraryPreviewActive
                  ? libraryRefreshBlocked
                  : folderRefreshBlocked) ||
                manualFolderRefreshing
              }
              refreshing={manualFolderRefreshing}
              onClear={clearList}
              onRefresh={() => {
                setGroupDetailsRefreshNonce((value) => value + 1);
                if (libraryPreviewActive) {
                  void refreshLibraryPreview("manual");
                } else {
                  void refreshWatchedFolder("manual");
                }
              }}
              onAddFiles={chooseFiles}
              onAddFolder={chooseFolder}
              onAddSubtitleFolder={chooseSubtitleFolder}
              onAddLibraryFolder={chooseLibraryFolder}
            />

            <div className={recursivePreviewCanvasClass(librarySummary)}>
              {librarySummary ? (
                <LibraryScanSummary
                  summary={librarySummary}
                  detectedSeasons={Array.from(
                    new Set(
                      rows
                        .map((row) => effectiveRowSeason(row))
                        .filter((value) => value >= 1),
                    ),
                  ).sort((a, b) => a - b)}
                  subtitleState={librarySubtitleState}
                />
              ) : null}
              <FilenameTable
                rows={rows}
                showSourceContext={shouldShowRowSourceContext(
                  libraryPreviewActive,
                  librarySummary?.directoriesScanned || 0,
                )}
                columnWidths={columnWidths}
                allRowsIncluded={allRowsIncluded}
                someRowsIncluded={someRowsIncluded}
                onToggleAll={(includeAll) => {
                  setRows((current) =>
                    current.map((row) => ({
                      ...row,
                      included: includeAll,
                    })),
                  );
                }}
                onToggleRow={(index, checked) => {
                  setRows((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index
                        ? {
                            ...row,
                            included: checked,
                          }
                        : row,
                    ),
                  );
                }}
                onEpisodeTitleChange={(index, episodeTitle) =>
                  void updateEpisodeTitle(index, episodeTitle)
                }
                onColumnResize={startColumnResize}
                onAddMedia={() => void chooseFolder()}
              />
            </div>
          </section>
        </main>

        <AppFooter
          status={
            footerOverrideDetails
              ? "Season override active · Episode range invalid"
              : status
          }
          onDetails={
            footerOverrideDetails || statusWarningDetails
              ? () => setSeasonOverrideDetailsOpen(true)
              : undefined
          }
        />
        <SeasonOverrideDetailsDialog
          open={seasonOverrideDetailsOpen}
          details={footerOverrideDetails}
          warningDetails={footerOverrideDetails ? null : statusWarningDetails}
          onOpenChange={setSeasonOverrideDetailsOpen}
        />
        <ProviderErrorDialog
          open={providerFailure !== null}
          failure={providerFailure}
          onClosed={() => setProviderFailure(null)}
        />
        <MetadataSearchDialog
          open={metadataDialogOpen}
          query={metadataQuery}
          searching={metadataSearching}
          searchError={metadataSearchError}
          applying={metadataApplying}
          previewingHit={metadataPreviewingHit}
          previewProgress={metadataPreviewProgress}
          hits={hits}
          pendingHit={pendingHit}
          onOpenChange={(open) => {
            if (!open) {
              metadataPreviewRequestRef.current += 1;
              setMetadataPreviewingHit(null);
              setMetadataPreviewProgress(null);
            }
            if (!metadataApplying) setMetadataDialogOpen(open);
          }}
          onQueryChange={setMetadataQuery}
          onSearch={(query) => void search(query)}
          onPendingHitChange={(hit) => void previewMetadataHit(hit, hits)}
          onUseSelected={() => void useMetadataHit()}
        />
        <MetadataMismatchDialog
          open={mismatchOpen}
          imported={mismatchEvidence}
          importedSeasons={Object.entries(detectedSeasonCounts(rows, true)).map(
            ([seasonNumber, fileCount]) => {
              const targetSeason = Number(seasonNumber);
              const seasonRows = rows.filter(
                (row) =>
                  row.included && effectiveRowSeason(row) === targetSeason,
              );
              const episodes = seasonRows
                .map((row) => row.detectedEpisode || row.episode || 0)
                .filter((value) => value > 0);
              return {
                season: targetSeason,
                firstEpisode: episodes.length ? Math.min(...episodes) : 1,
                lastEpisode: episodes.length ? Math.max(...episodes) : 1,
                fileCount,
              };
            },
          )}
          focusOnly={
            mismatchFromSeasonSelector &&
            rows.some((row) => effectiveRowSeason(row) > 0)
          }
          evidenceLabel={importedInventory.evidenceLabel}
          importedMetadata={mismatchImportedMetadata}
          selected={mismatchHit}
          selectedSeason={mismatchSeason}
          selectedUnitLabel={
            seasonPartMappingSummary.partLabelMode === "part"
              ? "Part"
              : "Season"
          }
          verification={mismatchVerification}
          showChooseAnother={!mismatchFromSeasonSelector}
          onUseImportedSeason={() => {
            if (!mismatchEvidence) return;
            const importedSeason = mismatchEvidence.season;

            if (mismatchFromSeasonSelector) {
              setMismatchOpen(false);
              setMismatchOverrideKey("");
              setMismatchFromSeasonSelector(false);
              setStatus(
                Object.keys(detectedSeasonCounts(rows)).length > 1
                  ? "Keeping imported seasons unchanged."
                  : `Keeping imported Season ${importedSeason}.`,
              );
              return;
            }

            if (mismatchVerification && mismatchHit) {
              const detectedHit =
                mismatchHit.provider === "Kitsu"
                  ? (findKitsuReleaseForSeason(
                      hits,
                      mismatchHit.title,
                      importedSeason,
                    ) ?? mismatchHit)
                  : mismatchHit;
              const detectedTitle = filenameTitleForMetadata(detectedHit);
              const preservedRows = rows.map((row) => ({
                ...row,
                episodeTitle: `Episode ${row.episode}`,
                newName: row.original,
              }));

              setMismatchOpen(false);
              setMismatchVerification(null);
              setMismatchOverrideKey("");
              applySeasonDetailSelection(detectedHit, importedSeason);
              setTitle(detectedTitle);
              setMetadataDialogOpen(false);

              void rebuild(
                preservedRows,
                quotes,
                detectedTitle,
                importedSeason,
                true,
              );
              setStatus(`Using detected Season ${importedSeason}.`);
              return;
            }

            const importedBase = normalizedSeriesTitle(mismatchEvidence.title);
            const matchingHit = hits.find(
              (hit) =>
                hit.mediaType?.toUpperCase() === "TV" &&
                metadataSeasonFromTitle(hit) === importedSeason &&
                normalizedSeriesTitle(filenameTitleForMetadata(hit)) ===
                  importedBase,
            );

            setMismatchOpen(false);
            setMismatchVerification(null);
            setMismatchOverrideKey("");
            if (
              selectedHit &&
              metadataSeasonFromTitle(selectedHit) === importedSeason &&
              normalizedSeriesTitle(filenameTitleForMetadata(selectedHit)) ===
                importedBase
            ) {
              setStatus(`Keeping imported Season ${importedSeason}.`);
              return;
            }
            if (matchingHit) {
              void selectMetadataHit(matchingHit, true, true);
              setStatus(
                `Switching to matching Season ${importedSeason} metadata.`,
              );
              return;
            }

            setStatus(
              `No matching Season ${importedSeason} metadata result is loaded. Choose or search for the correct result.`,
            );
            playErrorSound();
          }}
          onChooseAnother={() => {
            setMismatchOpen(false);
            setMismatchVerification(null);
            setMismatchOverrideKey("");
            if (mismatchFromSeasonSelector) {
              setMismatchFromSeasonSelector(false);
              setStatus(
                `Keeping imported Season ${mismatchEvidence?.season || season}.`,
              );
              return;
            }
            window.setTimeout(() => setMetadataDialogOpen(true), 160);
            setStatus("Choose metadata that matches the imported files.");
          }}
          onContinueAnyway={() => {
            if (!mismatchHit) return;
            const key = `${mismatchHit.provider}:${mismatchHit.id}:${mismatchSeason}`;
            setMismatchOverrideKey(key);

            if (mismatchFromSeasonSelector) {
              setMismatchOpen(false);
              const approvedHit = mismatchHit;
              setMismatchFromSeasonSelector(false);
              applyApprovedSeason(mismatchSeason, approvedHit);
              setStatus(
                rows.some((row) => effectiveRowSeason(row) > 0)
                  ? `Focused ${seasonPartMappingSummary.partLabelMode === "part" ? "Part" : "Season"} ${mismatchSeason}. Imported files and title-loading scope remain unchanged.`
                  : (seasonOverrideFooterStatus(mismatchSeason) ??
                      `Continuing with Season ${mismatchSeason}.`),
              );
              return;
            }

            if (mismatchVerification) {
              const selectedTitle = filenameTitleForMetadata(mismatchHit);
              const placeholderRows = rows.map((row) => ({
                ...row,
                episodeTitle: `Episode ${row.episode}`,
                newName: row.original,
              }));

              // Prepare the final placeholder-based filenames while the dialog
              // still covers the table. Commit the complete result once so the
              // Renamed column does not render an intermediate S01 frame.
              return (async () => {
                let finalRows = placeholderRows;

                try {
                  const preview = await buildPreviewWithEffectiveSeasons(
                    rowsWithFilenameTemplateContext(placeholderRows),
                    selectedTitle,
                    mismatchSeason,
                    first,
                    activeFormat === "custom"
                      ? activeCustomNaming
                      : activeFormat,
                    quotes,
                  );

                  if (Array.isArray(preview)) {
                    finalRows = preview;
                  }
                } catch {
                  finalRows = placeholderRows;
                }

                flushSync(() => {
                  setMismatchVerification(null);
                  applySeasonDetailSelection(mismatchHit, mismatchSeason);
                  setTitle(selectedTitle);
                  setMetadataDialogOpen(false);
                  setRows(finalRows);
                });

                window.requestAnimationFrame(() => {
                  setMismatchOpen(false);
                });

                setStatus(
                  seasonOverrideFooterStatus(mismatchSeason) ??
                    `Continuing with Season ${mismatchSeason}.`,
                );
              })();
              return;
            }

            setMismatchOpen(false);
            void selectMetadataHit(mismatchHit, false, true);
            setStatus(
              seasonOverrideFooterStatus(mismatchSeason) ??
                `Continuing with Season ${mismatchSeason}.`,
            );
          }}
        />
        <LibraryOrganizationPlanDialog
          open={organizationPlanOpen}
          plan={organizationPlan}
          root={libraryPreviewRoot}
          executing={organizationExecuting}
          applyState={organizationApplyState}
          undoState={organizationUndoState}
          canUndo={effectiveCanOrganizationUndo}
          resultMessage={organizationResultMessage}
          recoveryWarning={organizationRecoveryWarning}
          watcherWarning={organizationWatcherWarning}
          onApply={() => void applyLibraryOrganization()}
          onUndo={() => void undoLibraryOrganization()}
          onClose={() => {
            if (organizationExecuting) return;
            cancelDialogActionClose("apply");
            cancelDialogActionClose("undo");
            setOrganizationPlanOpen(false);
          }}
        />
        <LibraryReviewDialog
          open={libraryReviewOpen}
          preview={libraryReviewPreview}
          subtitlesIgnored={false}
          onCancel={cancelLibraryReview}
          onLoad={(selectedPaths) => void confirmLibraryReview(selectedPaths)}
        />
        <SubtitleLanguageDialog
          open={subtitleLanguageOpen}
          mode={subtitleDialogMode}
          subtitleOnly={Boolean(
            pendingSubtitleRows?.length &&
            pendingSubtitleRows.every((row) => row.subtitleOnly),
          )}
          matched={pendingSubtitleMatched}
          unmatched={pendingSubtitleUnmatched}
          language={subtitleLanguage}
          customLanguage={subtitleCustomLanguage}
          onLanguageChange={setSubtitleLanguage}
          onCustomLanguageChange={setSubtitleCustomLanguage}
          onOpenChange={(open) => {
            if (open) setSubtitleLanguageOpen(true);
            else closeSubtitleDialog();
          }}
          onIgnore={ignoreDetectedSubtitles}
          onKeep={keepDetectedSubtitles}
          onConfirm={() => void confirmSubtitleLanguage()}
        />
        <RenameConfirmDialog
          open={renameConfirmOpen}
          ready={pendingVideoRenameCount}
          selectedCount={ready}
          actionLabel={renameActionLabel}
          subtitleCount={pendingSubtitleRenameCount}
          subtitleOnly={subtitleOnlyMode}
          title={title}
          season={season}
          seasonLabel={(() => {
            const includedSeasons = Array.from(
              new Set(
                rows
                  .filter((row) => row.included !== false)
                  .map((row) => effectiveRowSeason(row) || season)
                  .filter((s) => s > 0),
              ),
            ).sort((a, b) => a - b);
            if (includedSeasons.length <= 1) {
              return `Season ${String(includedSeasons[0] ?? season).padStart(2, "0")}`;
            }
            return `${includedSeasons.length} seasons (${includedSeasons
              .map((s) => `S${String(s).padStart(2, "0")}`)
              .join(", ")})`;
          })()}
          duplicateTargets={duplicateRenameTargets}
          onOpenChange={(next) => {
            if (!next && renameConfirmState === "loading") return;
            if (!next) cancelDialogActionClose("rename");
            setRenameConfirmOpen(next);
          }}
          conflictBehavior={settings.renameConflictBehavior}
          folderOrganizationEnabled={pendingFolderOrganization}
          folderOrganizationDestination={renderOrganizedDestination(
            settings.folderOrganizationTemplate,
            { title, season, provider: provider.name, rows },
          )}
          confirmState={renameConfirmState}
          onConfirm={() => void rename()}
        />

        <UpdateDialog
          open={updateDialogOpen}
          info={updateInfo}
          onOpenChange={setUpdateDialogOpen}
        />

        <SettingsDialog
          open={settingsOpen}
          tab={settingsTab}
          draft={draft}
          addedFonts={addedFonts}
          customNaming={customNaming}
          format={format}
          templatePreview={seriesTemplatePreview}
          folderPreviewTitle={title}
          folderPreviewSeason={season}
          folderPreviewProvider={provider.name}
          folderPreviewFilename={
            rows.find((row) => row.included)?.newName || seriesTemplatePreview
          }
          customTemplateValid={seriesTemplateValid}
          specialFormat={specialFormat}
          specialCustomNaming={specialCustomNaming}
          specialTemplatePreview={specialTemplatePreview}
          specialTemplateValid={specialTemplateValid}
          movieFormat={movieFormat}
          movieCustomNaming={movieCustomNaming}
          movieTemplatePreview={movieTemplatePreview}
          movieTemplateValid={movieTemplateValid}
          quotes={quotes}
          useFullMetadataTitle={useFullMetadataTitle}
          valid={valid}
          credentialItems={credentialItems}
          accentChoices={accentChoices}
          bundledFontChoices={bundledFontChoices}
          formats={formats}
          sources={displaySourceStatuses}
          checkingSources={checkingSources}
          dirty={settingsDirty}
          busy={busy}
          onOpenChange={(open) => {
            if (!open) cancelSettings();
          }}
          onTabChange={selectSettingsTab}
          onDraftChange={setDraft}
          onOpenAddFont={() => setFontModalOpen(true)}
          onRemoveFont={removeAddedFont}
          version={appVersion}
          updateState={manualUpdateFeedbackActive ? "checking" : updateState}
          updateMessage={
            manualUpdateFeedbackActive
              ? "Checking for updates..."
              : updateMessage
          }
          onCheckUpdates={() => void checkForUpdates(true)}
          onViewUpdate={() => setUpdateDialogOpen(true)}
          settingsDataBusy={settingsDataBusy}
          onResetDefaults={resetSettingsDraft}
          onExportSettings={() => void exportSettingsBackup()}
          onRestoreSettings={() => void restoreSettingsBackup()}
          onOpenConfigFolder={() => void api.openConfigFolder()}
          diagnostics={diagnostics}
          onCopyDiagnostics={() => void copyDiagnostics()}
          onExportDiagnostics={() => void exportDiagnostics()}
          onClearDiagnostics={() => {
            setDiagnostics([]);
            setTemporaryStatus(
              "Diagnostics cleared.",
              renameActionMessage,
              3000,
            );
          }}
          onVersionClick={() => {
            if (updateInfo?.updateAvailable) setUpdateDialogOpen(true);
            else api.openRensakuReleases();
          }}
          onFormatChange={(nextFormat) => {
            setFormat(nextFormat);
            if (nextFormat !== "custom") {
              void rebuild(rows, quotes, title, season, false, nextFormat);
            }
          }}
          onCustomNamingChange={(value) => {
            setCustomNaming(value);
            setFormat("custom");
          }}
          onResetCustomNaming={() => {
            setCustomNaming(DEFAULT_CUSTOM_TEMPLATE);
            setFormat("custom");
          }}
          onSpecialFormatChange={(nextFormat) => {
            setSpecialFormat(nextFormat);
          }}
          onSpecialCustomNamingChange={(value) => {
            setSpecialCustomNaming(value);
            setSpecialFormat("custom");
          }}
          onResetSpecialCustomNaming={() => {
            setSpecialCustomNaming(DEFAULT_SPECIAL_TEMPLATE);
            setSpecialFormat(DEFAULT_SPECIAL_TEMPLATE);
          }}
          onMovieFormatChange={setMovieFormat}
          onMovieCustomNamingChange={(value) => {
            setMovieCustomNaming(value);
            setMovieFormat("custom");
          }}
          onResetMovieCustomNaming={() => {
            setMovieCustomNaming(DEFAULT_MOVIE_TEMPLATE);
            setMovieFormat(DEFAULT_MOVIE_TEMPLATE);
          }}
          onQuotesChange={setQuotes}
          onUseFullMetadataTitleChange={setUseFullMetadataTitle}
          onValidate={(key) => void validate(key)}
          focusCredential={focusCredential}
          aniDBPasswordSaved={aniDBPasswordSaved}
          onForgetAniDBPassword={() => {
            void api
              .forgetSavedAniDBSessionPassword()
              .then(() => {
                setAniDBPasswordSaved(false);
                setDraft((current) => ({
                  ...current,
                  anidbPassword: "",
                  rememberAniDBPassword: false,
                }));
                setSettings((current) => ({
                  ...current,
                  anidbPassword: "",
                  rememberAniDBPassword: false,
                }));
                setStatus("Saved AniDB password removed.");
              })
              .catch((error: unknown) => {
                setStatus(`Could not forget AniDB password: ${String(error)}`);
              });
          }}
          onCheckAllSources={() => void checkAllSources()}
          onCancel={cancelSettings}
          onSave={() => void saveSettings()}
        />

        <AddFontDialog
          open={fontModalOpen}
          value={fontUrl}
          valid={validFontInput}
          showError={showFontInputError}
          onOpenChange={(open) => {
            setFontModalOpen(open);
            if (!open) {
              setFontUrl("");
            }
          }}
          onValueChange={setFontUrl}
          onCancel={() => {
            setFontModalOpen(false);
            setFontUrl("");
          }}
          onAdd={addGoogleFont}
        />
      </Tooltip.Provider>
    </div>
  );
}

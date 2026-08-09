import {
  createElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import * as Select from "@radix-ui/react-select";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import * as Switch from "@radix-ui/react-switch";
import * as Checkbox from "@radix-ui/react-checkbox";
import * as ScrollArea from "@radix-ui/react-scroll-area";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  Check,
  ChevronDown,
  ExternalLink,
  FolderOpen,
  Minus,
  Plus,
  Save,
  SlidersHorizontal,
  Tags,
  Database,
  Activity,
  RotateCcw,
  Search,
  Settings,
  Square,
  X,
} from "lucide-react";
import { api } from "./api";
import { SelectOptionLogo } from "./components/SelectOptionLogo";
import { SourceStatusTab } from "./components/SourceStatusTab";
import { useResizableSidebar } from "./hooks/useResizableSidebar";
import { SelectedMetadataPreview } from "./components/SelectedMetadataPreview";
import { SeasonSelect } from "./components/SeasonSelect";
import { EpisodeNumberInput } from "./components/EpisodeNumberInput";
import {
  type Hit,
  type SeasonDetail,
  productionSummary,
  releaseSummary,
} from "./types/metadata";

type Row = {
  original: string;
  newName: string;
  fullPath: string;
  included: boolean;
  episode: number;
  detectedEpisode?: number;
  episodeTitle?: string;
};

type Config = {
  theme: string;
  accent: string;
  font: string;
  customFont: string;
  soundEffects: boolean;
  tmdb: string;
  tvdb: string;
  omdb: string;
  anidb: string;
};

type CredentialKey = "tmdb" | "tvdb" | "omdb" | "anidb";
type SettingsTab = "general" | "naming" | "providers" | "status";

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
  logo?: string;
};

type Provider = {
  name: string;
  note: string;
  logo: string;
  credential?: CredentialKey;
};

const providers: Provider[] = [
  {
    name: "TVmaze",
    note: "search enabled",
    logo: "/provider-logos/tvmaze.png",
  },
  {
    name: "Jikan / MyAnimeList",
    note: "status only",
    logo: "/provider-logos/myanimelist.png",
  },
  {
    name: "AniList",
    note: "status only",
    logo: "/provider-logos/anilist.svg",
  },
  {
    name: "Kitsu",
    note: "status only",
    logo: "/provider-logos/kitsu.svg",
  },
  {
    name: "TheMovieDB",
    note: "validation only",
    logo: "/provider-logos/tmdb_short.svg",
    credential: "tmdb",
  },
  {
    name: "TheTVDB",
    note: "validation only",
    logo: "/provider-logos/tvdb.svg",
    credential: "tvdb",
  },
  {
    name: "OMDb",
    note: "validation only",
    logo: "/provider-logos/omdb.ico",
    credential: "omdb",
  },
  {
    name: "AniDB",
    note: "validation only",
    logo: "/provider-logos/anidb.png",
    credential: "anidb",
  },
];

const defaults: Config = {
  theme: "dark",
  accent: "blue",
  font: "Google Sans",
  customFont: "",
  soundEffects: true,
  tmdb: "",
  tvdb: "",
  omdb: "",
  anidb: "",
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

const formats = [
  {
    label: "Title S01 E01 - Episode Title",
    value: "{title} S{season} E{episode} - {episodeTitle}",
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
    value: "{title} - {episode} - {episodeTitle}",
  },
  {
    label: "Title [S01E01] Episode Title",
    value: "{title} [S{season}E{episode}] {episodeTitle}",
  },
  {
    label: "Title.S01E01.Episode.Title",
    value: "{title}.S{season}E{episode}.{episodeTitle}",
  },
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
    key: "anidb",
    name: "AniDB",
    placeholder: "Client identifier",
  },
];

type SelectOption = {
  value: string;
  label: string;
  detail?: string;
  logo?: string;
  color?: string;
  fontFamily?: string;
};

function PolishedSelect({
  value,
  options,
  onChange,
  placeholder = "Select an option",
  className = "",
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const selectedOption =
    options.find((option) => option.value === value) ?? null;
  return (
    <Select.Root value={value || undefined} onValueChange={onChange}>
      <div className={`polished-select ${className}`}>
        <Select.Trigger
          className="polished-select-trigger"
          aria-label={placeholder}
        >
          <span className="polished-select-trigger-value">
            {selectedOption?.logo
              ? createElement(SelectOptionLogo, {
                  src: selectedOption.logo,
                  name: selectedOption.label,
                  variant: "trigger",
                })
              : null}

            {selectedOption?.color && (
              <span
                className="select-option-swatch"
                style={{ background: selectedOption.color }}
                aria-hidden="true"
              />
            )}

            <Select.Value placeholder={placeholder} />
          </span>
          <Select.Icon asChild>
            <ChevronDown />
          </Select.Icon>
        </Select.Trigger>
      </div>
      <Select.Portal>
        <Select.Content
          className="polished-select-content"
          position="popper"
          sideOffset={6}
          collisionPadding={12}
          avoidCollisions
        >
          <Select.ScrollUpButton className="polished-select-scroll-button">
            ▲
          </Select.ScrollUpButton>
          <Select.Viewport className="polished-select-viewport">
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value}
                className={`polished-select-item ${option.logo ? "has-option-logo" : ""}`}
              >
                {option.logo
                  ? createElement(SelectOptionLogo, {
                      src: option.logo,
                      name: option.label,
                      variant: "option",
                    })
                  : null}
                {option.color && (
                  <span
                    className="select-option-swatch"
                    style={{ background: option.color }}
                  />
                )}
                <Select.ItemText>
                  <span
                    className="polished-select-copy"
                    style={
                      option.fontFamily
                        ? { fontFamily: `"${option.fontFamily}", sans-serif` }
                        : undefined
                    }
                  >
                    <strong>{option.label}</strong>
                    {option.detail && <small>{option.detail}</small>}
                  </span>
                </Select.ItemText>
                <Select.ItemIndicator className="polished-select-indicator">
                  <Check />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="polished-select-scroll-button">
            ▼
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

function ProviderLogo({ provider }: { provider: Provider }) {
  const [failed, setFailed] = useState(false);

  return (
    <span className="provider-logo">
      {failed ? (
        <span>{provider.name.slice(0, 2).toUpperCase()}</span>
      ) : (
        <img src={provider.logo} alt="" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

function RadixCheck({
  checked,
  onCheckedChange,
  label,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <Checkbox.Root
      className="radix-checkbox"
      checked={checked}
      onCheckedChange={(value) => onCheckedChange(value === true)}
      aria-label={label}
    >
      <Checkbox.Indicator>
        <Check />
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
}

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
  const trimmed = value.trim();

  if (!trimmed) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);

    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "fonts.google.com" &&
      (parsed.pathname.startsWith("/specimen/") ||
        parsed.pathname.startsWith("/selection"))
    );
  } catch {
    return false;
  }
}

function isInstalledFontFamily(value: string) {
  const family = value.trim();

  if (
    !family ||
    family.length > 80 ||
    !/^[\p{L}\p{N} ._'’()+-]+$/u.test(family)
  ) {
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

function credentialResultClass(value?: string) {
  if (!value) {
    return "credential-result";
  }

  if (value === "Checking…") {
    return "credential-result checking";
  }

  if (value.startsWith("✓")) {
    return "credential-result ok";
  }

  return "credential-result bad";
}

type FooterStatusTone = "info" | "success" | "warning" | "error";

function footerStatusTone(message: string): FooterStatusTone {
  const normalized = message.trim().toLowerCase();

  if (
    normalized.includes("failed") ||
    normalized.includes("error") ||
    normalized.includes("could not") ||
    normalized.includes("rejected") ||
    normalized.includes("timed out")
  ) {
    return "error";
  }

  if (
    normalized.includes("no filenames needed changing") ||
    normalized.includes("not configured") ||
    normalized.includes("no matching") ||
    normalized.includes("nothing to")
  ) {
    return "warning";
  }

  if (
    normalized.includes("successfully") ||
    normalized.includes("undone") ||
    normalized.includes("settings saved") ||
    normalized.includes("credential is valid") ||
    (normalized.startsWith("loaded ") && normalized.includes("episode titles"))
  ) {
    return "success";
  }

  return "info";
}

function cleanStatusError(error: unknown) {
  const message = String(error);

  return message.replace(/^error:\s*/i, "").trim();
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

export default function App() {
  const { sidebarWidth, startSidebarResize, resetSidebarWidth } =
    useResizableSidebar();
  const [rows, setRows] = useState<Row[]>([]);
  const [title, setTitle] = useState("");
  const [provider, setProvider] = useState<Provider>(providers[0]);
  const [providerOpen, setProviderOpen] = useState(false);

  const [settings, setSettings] = useState<Config>(defaults);
  const [draft, setDraft] = useState<Config>(defaults);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renameConfirmOpen, setRenameConfirmOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [fontOpen, setFontOpen] = useState(false);
  const [accentOpen, setAccentOpen] = useState(false);
  const [fontModalOpen, setFontModalOpen] = useState(false);
  const [fontUrl, setFontUrl] = useState("");
  const fontInputIsUrl = isValidGoogleFontUrl(fontUrl);

  const fontInputIsInstalledFamily = isInstalledFontFamily(fontUrl);

  const validFontInput = fontInputIsUrl || fontInputIsInstalledFamily;

  const showFontInputError = Boolean(fontUrl.trim()) && !validFontInput;
  const [addedFonts, setAddedFonts] = useState<string[]>([]);
  const [customNaming, setCustomNaming] = useState(
    "{title} S{season} E{episode} - {episodeTitle}",
  );

  const [status, setStatus] = useState("Ready. Add a folder to begin.");
  const [valid, setValid] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [rowsBeforeRename, setRowsBeforeRename] = useState<Row[] | null>(null);

  const [season, setSeason] = useState(1);
  const [first, setFirst] = useState(1);
  const [format, setFormat] = useState(formats[0].value);
  const [quotes, setQuotes] = useState(false);

  const [searchResult, setSearchResult] = useState("");
  const [metadataDialogOpen, setMetadataDialogOpen] = useState(false);
  const [pendingHit, setPendingHit] = useState<Hit | null>(null);
  const [metadataQuery, setMetadataQuery] = useState("");
  const [metadataSearching, setMetadataSearching] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [selectedHit, setSelectedHit] = useState<Hit | null>(null);
  const [detectedSeasons, setDetectedSeasons] = useState<number[]>([1]);
  const [seasonDetails, setSeasonDetails] = useState<SeasonDetail[]>([
    { season: 1, episodes: 0 },
  ]);

  const [sourceStatuses, setSourceStatuses] = useState<SourceStatus[]>(
    providers.map((item) => ({
      name: item.name,
      description: item.note,
      status: "not-checked",
      message: "Ready to check",
      latencyMs: 0,
      logo: item.logo,
    })),
  );
  const [checkingSources, setCheckingSources] = useState(false);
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
  const [columnWidths, setColumnWidths] = useState({
    select: 42,
    number: 54,
    original: 500,
    episode: 300,
    renamed: 520,
  });

  const providerRef = useRef<HTMLDivElement>(null);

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
      } catch {
        setSettings(defaults);
        setDraft(defaults);
      }
    };

    setAddedFonts(
      JSON.parse(localStorage.getItem("aniloom-added-fonts") || "[]"),
    );
    setCustomNaming(
      localStorage.getItem("aniloom-custom-naming") ||
        "{title} S{season} E{episode} - {episodeTitle}",
    );
    void load();
  }, []);

  useEffect(() => {
    const active = settingsOpen ? draft : settings;
    const selected =
      active.font === "custom" ? active.customFont.trim() : active.font;

    if (!selected || !googleFontFamilies.has(selected)) return;

    const id = "aniloom-google-font";
    let link = document.getElementById(id) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      document.head.appendChild(link);
    }

    const family = selected.trim().replace(/\s+/g, "+");
    link.href = `https://fonts.googleapis.com/css2?family=${family}:wght@400;500;600;700&display=swap`;
  }, [settings, draft, settingsOpen]);

  useEffect(() => {
    const active = settingsOpen ? draft : settings;

    document.documentElement.dataset.theme = active.theme || "dark";
    document.documentElement.dataset.accent = active.accent || "blue";

    const chosenFont =
      active.font === "custom" ? active.customFont.trim() : active.font;

    const fontStack = chosenFont
      ? `"${chosenFont}", "Inter", "Segoe UI Variable", "Segoe UI", sans-serif`
      : `"Google Sans", "Inter", "Segoe UI Variable", "Segoe UI", sans-serif`;

    document.documentElement.style.setProperty("--app-font", fontStack);
  }, [settings, draft, settingsOpen]);

  useEffect(() => {
    const closeProvider = (event: MouseEvent) => {
      if (
        providerRef.current &&
        !providerRef.current.contains(event.target as Node)
      ) {
        setProviderOpen(false);
      }
    };

    window.addEventListener("mousedown", closeProvider);
    return () => window.removeEventListener("mousedown", closeProvider);
  }, []);

  const ready = useMemo(
    () => rows.filter((row) => row.included).length,
    [rows],
  );

  const allRowsIncluded = rows.length > 0 && ready === rows.length;

  const someRowsIncluded = ready > 0 && ready < rows.length;

  const hasPendingRenames = useMemo(
    () => rows.some((row) => row.included && row.original !== row.newName),
    [rows],
  );

  const pendingRenameCount = useMemo(
    () =>
      rows.filter((row) => row.included && row.original !== row.newName).length,
    [rows],
  );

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
      return "Add a folder to begin";
    }

    if (ready === 0) {
      return "No files selected for renaming";
    }

    if (pendingRenameCount > 0) {
      return `${pendingRenameCount} file${
        pendingRenameCount === 1 ? "" : "s"
      } ready to rename`;
    }

    if (canUndo) {
      return "Rename complete · Undo available";
    }

    return "No filename changes pending";
  }, [rows.length, ready, pendingRenameCount, canUndo]);

  const settingsSubtitle: Record<SettingsTab, string> = {
    general: "Choose the appearance, typography and sound feedback.",
    naming: "Configure filename presets and custom templates.",
    providers: "Manage credentials for metadata providers.",
    status: "Check metadata services, credentials and response latency.",
  };

  const settingsDirty = useMemo(() => {
    const savedFonts = localStorage.getItem("aniloom-added-fonts") || "[]";

    const savedNaming =
      localStorage.getItem("aniloom-custom-naming") ||
      "{title} S{season} E{episode} - {episodeTitle}";

    return (
      JSON.stringify(draft) !== JSON.stringify(settings) ||
      JSON.stringify(addedFonts) !== savedFonts ||
      customNaming !== savedNaming
    );
  }, [draft, settings, addedFonts, customNaming]);

  const templatePreview = useMemo(
    () =>
      (format === "custom" ? customNaming : format)
        .replace("{title}", title || "Title")
        .replace("{season}", String(season).padStart(2, "0"))
        .replace("{episode}", String(first).padStart(2, "0"))
        .replace(
          "{episodeTitle}",
          quotes ? '"Episode Title"' : "Episode Title",
        ),
    [format, customNaming, title, season, first, quotes],
  );

  async function chooseFolder() {
    try {
      setCanUndo(false);
      setRowsBeforeRename(null);
      const result = await api.pickFolder();

      if (!result) {
        return;
      }

      const detectedFirstEpisode =
        result.rows?.[0]?.detectedEpisode || result.rows?.[0]?.episode || 1;

      setRows(result.rows);
      setTitle(result.title);
      setSeason(result.selectedSeason);
      setFirst(detectedFirstEpisode);
      setDetectedSeasons(result.seasons?.length ? result.seasons : [1]);
      setStatus(
        `Detected ${result.title}, Season ${result.selectedSeason}, ${result.rows.length} MKV files.`,
      );

      const preview = await api.preview(
        result.rows,
        result.title,
        result.selectedSeason,
        detectedFirstEpisode,
        format === "custom" ? customNaming : format,
        quotes,
      );

      if (preview) {
        setRows(preview);
      }
    } catch (error) {
      setStatus(String(error));
      playErrorSound();
    }
  }

  async function rebuild(source = rows) {
    if (!source.length) {
      return;
    }

    try {
      const preview = await api.preview(
        source,
        title,
        season,
        first,
        format === "custom" ? customNaming : format,
        quotes,
      );

      if (preview) {
        setRows(preview);
      }
    } catch (error) {
      setStatus(`Preview failed: ${String(error)}`);
    }
  }

  function clearList() {
    setCanUndo(false);
    setRowsBeforeRename(null);
    setRows([]);
    setTitle("");
    setHits([]);
    setSelectedHit(null);
    setPendingHit(null);
    setSearchResult("");
    setMetadataQuery("");
    setDetectedSeasons([1]);
    setSeasonDetails([{ season: 1, episodes: 0 }]);
    setSeason(1);
    setFirst(1);
    setStatus("List cleared. Add a folder to begin.");
  }

  async function search(queryOverride?: string) {
    if (provider.name !== "TVmaze") {
      setStatus(
        `${provider.name} search is not implemented yet. Use the Status tab to test connectivity.`,
      );
      openSettings("status");
      return;
    }
    const query = (queryOverride ?? title).trim();
    if (!query) {
      setStatus("Enter or detect a title before searching.");
      playErrorSound();
      return;
    }
    setMetadataSearching(true);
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
      setStatus(
        nextHits.length
          ? `Found ${nextHits.length} matching shows. Choose the correct show.`
          : "No matching shows found.",
      );
    } catch (error) {
      setHits([]);
      setStatus(`Search failed: ${String(error)}`);
      playErrorSound();
    } finally {
      setMetadataSearching(false);
    }
  }

  async function useMetadataHit() {
    if (!pendingHit) return;
    setSelectedHit(pendingHit);
    setSearchResult(pendingHit.id);
    setTitle(pendingHit.title);
    const details = await api.seasonDetails(provider.name, pendingHit.id);
    if (Array.isArray(details) && details.length) {
      setSeasonDetails(details);
      setDetectedSeasons(details.map((item: SeasonDetail) => item.season));
      setSeason(details[0].season);
    }
    setMetadataDialogOpen(false);
    setStatus(
      `Selected ${pendingHit.title}${pendingHit.year ? ` (${pendingHit.year})` : ""}.`,
    );
    window.setTimeout(() => void rebuild(), 0);
  }

  async function loadTitles() {
    if (!selectedHit) {
      setStatus("Select a search result first.");
      playErrorSound();
      return;
    }

    try {
      let episodeProvider = provider.name;
      let episodeShowId = selectedHit.id;

      // TVmaze is AniLoom's normalized episode-title source. If the selected
      // metadata provider does not expose episodes yet, resolve the same show
      // through TVmaze instead of leaving the button non-functional.
      if (episodeProvider !== "TVmaze") {
        const tvmazeHits = await api.search(
          "TVmaze",
          selectedHit.title || title,
          "",
        );
        if (!Array.isArray(tvmazeHits) || !tvmazeHits.length) {
          throw new Error(
            "No matching TVmaze show was found for episode titles.",
          );
        }
        episodeProvider = "TVmaze";
        episodeShowId = tvmazeHits[0].id;
      }

      const episodes = await api.episodes(
        episodeProvider,
        episodeShowId,
        season,
      );
      if (!Array.isArray(episodes) || !episodes.length) {
        throw new Error(
          `No episode titles were returned for season ${season}.`,
        );
      }

      const titleMap = new Map<number, string>(
        (episodes as Array<{ number: number; title: string }>).map(
          (episode) => [episode.number, episode.title] as [number, string],
        ),
      );

      const updated = rows.map(
        (row): Row => ({
          ...row,
          episodeTitle: titleMap.get(row.episode) ?? `Episode ${row.episode}`,
        }),
      );

      const preview = await api.preview(
        updated,
        title,
        season,
        first,
        format === "custom" ? customNaming : format,
        quotes,
      );

      const previewRows = Array.isArray(preview) ? preview : updated;
      setRows(
        previewRows.map((row: Row, index: number) => ({
          ...row,
          episodeTitle:
            updated[index]?.episodeTitle ||
            row.episodeTitle ||
            `Episode ${row.episode}`,
        })),
      );
      const matchedCount = updated.filter((row) =>
        titleMap.has(row.episode),
      ).length;
      setStatus(
        `Loaded ${episodes.length} episode titles; matched ${matchedCount} selected file${matchedCount === 1 ? "" : "s"}.`,
      );
      playSuccessSound();
    } catch (error) {
      setStatus(`Episode loading failed: ${String(error)}`);
      playErrorSound();
    }
  }

  async function rename() {
    try {
      const previousRows = rows.map((row) => ({
        ...row,
      }));

      const result = await api.rename(rows);
      const renamedCount = Number(result ?? 0);

      setRenameConfirmOpen(false);

      if (renamedCount <= 0) {
        setStatus("No filenames needed changing.");
        return;
      }

      setRowsBeforeRename(previousRows);

      setRows((current) =>
        current.map((row) => {
          const filenameChanged = row.included && row.original !== row.newName;

          if (!filenameChanged) {
            return row;
          }

          return {
            ...row,
            original: row.newName,
            fullPath: replacePathFilename(row.fullPath, row.newName),
            newName: row.newName,
          };
        }),
      );

      setCanUndo(true);

      setStatus(
        `Renamed ${renamedCount} file${
          renamedCount === 1 ? "" : "s"
        } successfully.`,
      );

      playSuccessSound();
    } catch (error) {
      setCanUndo(false);
      setRowsBeforeRename(null);

      setStatus(`Rename failed: ${cleanStatusError(error)}`);

      playErrorSound();
    }
  }

  async function undo() {
    if (!canUndo) {
      return;
    }

    try {
      await api.undo();

      if (rowsBeforeRename) {
        setRows(
          rowsBeforeRename.map((row) => ({
            ...row,
          })),
        );
      }

      setCanUndo(false);
      setRowsBeforeRename(null);

      setStatus("Last rename undone.");
      playSuccessSound();
    } catch (error) {
      setStatus(`Undo failed: ${cleanStatusError(error)}`);

      playErrorSound();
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
      await api.saveSettings(nextSettings);
      localStorage.setItem("aniloom-added-fonts", JSON.stringify(addedFonts));
      localStorage.setItem("aniloom-custom-naming", customNaming);

      if (nextSettings.soundEffects) {
        playTone(720, 0.07, true);
        window.setTimeout(() => playTone(940, 0.08, true), 70);
      }

      setSettings(nextSettings);
      setDraft(nextSettings);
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

  function cancelSettings() {
    setDraft({ ...settings });
    setAddedFonts(
      JSON.parse(localStorage.getItem("aniloom-added-fonts") || "[]"),
    );
    setCustomNaming(
      localStorage.getItem("aniloom-custom-naming") ||
        "{title} S{season} E{episode} - {episodeTitle}",
    );
    setFontOpen(false);
    setAccentOpen(false);
    setFontModalOpen(false);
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
    column: keyof typeof columnWidths,
    event: React.PointerEvent<HTMLSpanElement>,
  ) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = columnWidths[column];
    const minimums = {
      select: 38,
      number: 48,
      original: 220,
      episode: 170,
      renamed: 240,
    };
    const move = (moveEvent: PointerEvent) => {
      setColumnWidths((current) => ({
        ...current,
        [column]: Math.max(
          minimums[column],
          startWidth + moveEvent.clientX - startX,
        ),
      }));
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      document.body.classList.remove("resizing-columns");
    };
    document.body.classList.add("resizing-columns");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

  function updateFirstEpisode(requestedValue: number) {
    const nextFirst = Math.min(
      maxFirstEpisode,
      Math.max(1, Math.trunc(requestedValue || 1)),
    );

    setFirst(nextFirst);

    void api
      .preview(
        rows,
        title,
        season,
        nextFirst,
        format === "custom" ? customNaming : format,
        quotes,
      )
      .then((preview: Row[]) => {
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
      const preview = await api.preview(
        nextRows,
        title,
        season,
        first,
        format === "custom" ? customNaming : format,
        quotes,
      );
      setRows(Array.isArray(preview) ? preview : nextRows);
    } catch (error) {
      setStatus(`Episode title preview failed: ${String(error)}`);
    }
  }

  async function checkAllSources() {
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
      setCheckingSources(false);
    }
  }

  function openSettings(tab: SettingsTab = "general") {
    setDraft({
      ...defaults,
      ...settings,
    });
    setSettingsTab(tab);
    setFontOpen(false);
    setAccentOpen(false);
    setSettingsOpen(true);
  }

  function addGoogleFont() {
    const inputIsValid =
      isValidGoogleFontUrl(fontUrl) || isInstalledFontFamily(fontUrl);

    if (!inputIsValid) {
      return;
    }

    const match = fontUrl.match(/(?:specimen|family)[=/]([^&?#]+)/i);
    const family = match
      ? decodeURIComponent(match[1].replace(/\+/g, " "))
      : fontUrl.trim();

    if (!family) return;

    const next = Array.from(new Set([...addedFonts, family]));
    setAddedFonts(next);
    setDraft({ ...draft, font: family, customFont: family });
    setFontUrl("");
    setFontModalOpen(false);
    setFontOpen(false);
  }

  return (
    <div className="window">
      <Tooltip.Provider delayDuration={350}>
        <header className="titlebar">
          <div className="brand">
            <img src="/aniloom-mark.svg" alt="AniLoom" />
            <span>AniLoom</span>
          </div>
          <div className="drag" />
          <div className="caption">
            <button aria-label="Minimize" onClick={api.minimize}>
              <Minus />
            </button>
            <button aria-label="Maximize or restore" onClick={api.maximize}>
              <Square />
            </button>
            <button
              aria-label="Close"
              className="close"
              onClick={() => {
                document.body.classList.add("closing");
                window.setTimeout(() => api.close(), 120);
              }}
            >
              <X />
            </button>
          </div>
        </header>

        <main
          style={
            {
              "--sidebar-width": `${sidebarWidth}px`,
            } as CSSProperties
          }
        >
          <aside className="sidebar">
            <div className="sidebar-scroll">
              <label className="field">
                <span>Title</span>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  onBlur={() => void rebuild()}
                  placeholder="Enter show or movie title"
                />
              </label>

              <div className="field">
                <span>Metadata source</span>
                <PolishedSelect
                  value={provider.name}
                  className="provider-radix-select"
                  options={providers.map((item) => ({
                    value: item.name,
                    label: item.name,
                    detail: item.note,
                    logo: item.logo,
                  }))}
                  onChange={(name) => {
                    const next = providers.find((item) => item.name === name);
                    if (next) setProvider(next);
                  }}
                />
              </div>

              <div className="button-row search-row">
                <button
                  className="primary"
                  disabled={!title.trim()}
                  onClick={() => void search()}
                >
                  <Search />
                  Search metadata
                </button>

                {provider.credential && (
                  <button onClick={() => openSettings("providers")}>
                    Provider key
                  </button>
                )}
              </div>

              <SelectedMetadataPreview
                hits={hits}
                disabled={!hits.length}
                value={searchResult}
                selectedHit={selectedHit}
                onChange={(nextValue) => {
                  setSearchResult(nextValue);
                  const hit =
                    hits.find((item) => item.id === nextValue) ?? null;
                  setSelectedHit(hit);
                  if (hit) {
                    setTitle(hit.title);
                    void api
                      .seasonDetails(provider.name, hit.id)
                      .then((details: SeasonDetail[]) => {
                        if (Array.isArray(details) && details.length) {
                          setSeasonDetails(details);
                          setDetectedSeasons(
                            details.map((item) => item.season),
                          );
                          setSeason(details[0].season);
                        }
                      });
                    window.setTimeout(() => void rebuild(), 0);
                  }
                }}
              />

              <div className="button-row">
                <button
                  className="primary load-titles-button"
                  disabled={!selectedHit || !rows.length}
                  onClick={() => void loadTitles()}
                >
                  Load episode titles
                </button>
                <button
                  disabled={!title.trim()}
                  onClick={() => api.nextEpisode(title)}
                >
                  <ExternalLink />
                  Next Episode
                </button>
              </div>

              <hr />

              <div className="two season-first-row">
                <div className="field season-field">
                  <span>Season</span>
                  <SeasonSelect
                    value={season}
                    disabled={!rows.length}
                    seasons={
                      seasonDetails.length
                        ? seasonDetails
                        : detectedSeasons.map((value) => ({
                            season: value,
                            episodes: 0,
                          }))
                    }
                    show={selectedHit}
                    onChange={(nextSeason) => {
                      setSeason(nextSeason);
                      const resetTitles = rows.map((row) => ({
                        ...row,
                        episodeTitle: `Episode ${row.episode}`,
                      }));
                      void api
                        .preview(
                          resetTitles,
                          title,
                          nextSeason,
                          first,
                          format === "custom" ? customNaming : format,
                          quotes,
                        )
                        .then((preview: Row[]) => {
                          setRows(
                            Array.isArray(preview) ? preview : resetTitles,
                          );
                        });
                    }}
                  />
                </div>

                <label className="field first-episode-field">
                  <span>First episode</span>

                  <EpisodeNumberInput
                    value={first}
                    min={1}
                    max={maxFirstEpisode}
                    disabled={!rows.length}
                    title={
                      rows.length
                        ? `Maximum ${maxFirstEpisode} for the current files`
                        : "Add a folder to edit"
                    }
                    onChange={updateFirstEpisode}
                  />
                </label>
              </div>

              <label className="field">
                <span>Filename format</span>
                <PolishedSelect
                  value={format}
                  options={[
                    ...formats.map((item) => ({
                      value: item.value,
                      label: item.label,
                    })),
                    { value: "custom", label: "Custom format..." },
                  ]}
                  onChange={(nextValue) => {
                    setFormat(nextValue);
                    window.setTimeout(() => void rebuild(), 0);
                  }}
                />
                {format === "custom" && (
                  <input
                    className="custom-format-input"
                    value={customNaming}
                    onChange={(event) => setCustomNaming(event.target.value)}
                    onBlur={() => void rebuild()}
                    placeholder="{title} S{season} E{episode} - {episodeTitle}"
                  />
                )}
              </label>

              <div className="template-preview" title={templatePreview}>
                {templatePreview}
              </div>

              <label className="check">
                <RadixCheck
                  checked={quotes}
                  label="Put episode title in quotes"
                  onCheckedChange={(checked) => {
                    setQuotes(checked);
                    window.setTimeout(() => void rebuild(), 0);
                  }}
                />
                <span>Put episode title in quotes</span>
              </label>

              <div className="safety">
                Only the outer filename changes. MKV video, audio, embedded
                subtitles, chapters, and metadata stay untouched.
              </div>

              <button onClick={() => openSettings("general")}>
                <Settings />
                Settings
              </button>
            </div>

            <div className="sidebar-actions">
              <p
                className={`rename-action-hint ${
                  hasPendingRenames ? "has-changes" : canUndo ? "can-undo" : ""
                }`}
                aria-live="polite"
              >
                {renameActionMessage}
              </p>

              <button
                className="primary"
                disabled={!hasPendingRenames}
                onClick={() => {
                  if (hasPendingRenames) {
                    setRenameConfirmOpen(true);
                  }
                }}
              >
                Rename files
              </button>
              <button disabled={!canUndo} onClick={() => void undo()}>
                <RotateCcw />
                Undo last rename
              </button>
            </div>
          </aside>

          <button
            type="button"
            className="sidebar-resize-handle"
            aria-label="Resize sidebar"
            title="Drag to resize. Double-click to reset."
            onPointerDown={startSidebarResize}
            onDoubleClick={resetSidebarWidth}
          />

          <section className="content">
            <div className="library">
              <div>
                <h2>
                  {rows.length ? "Selected folder" : "No folder selected"}{" "}
                  <span>{ready} ready</span>
                </h2>
                <p>
                  {rows.length
                    ? "Review filenames before renaming"
                    : "Select a folder to begin"}
                </p>
              </div>
              <div>
                <button disabled={!rows.length} onClick={clearList}>
                  Clear list
                </button>
                <button className="primary" onClick={() => void chooseFolder()}>
                  <FolderOpen />
                  Add folder
                </button>
              </div>
            </div>

            <div
              className={`table ${rows.length ? "has-rows" : "is-empty"}`}
              style={
                {
                  "--table-columns": `${columnWidths.select}px ${columnWidths.number}px ${columnWidths.original}px ${columnWidths.episode}px ${columnWidths.renamed}px`,
                } as CSSProperties
              }
            >
              <div className="thead">
                <span className="column-heading select-all-heading">
                  <Checkbox.Root
                    className="radix-checkbox select-all-checkbox"
                    checked={
                      allRowsIncluded
                        ? true
                        : someRowsIncluded
                          ? "indeterminate"
                          : false
                    }
                    disabled={!rows.length}
                    aria-label={
                      allRowsIncluded
                        ? "Deselect all files"
                        : "Select all files"
                    }
                    onCheckedChange={(checked) => {
                      const includeAll = checked === true;

                      setRows((current) =>
                        current.map((row) => ({
                          ...row,
                          included: includeAll,
                        })),
                      );
                    }}
                  >
                    <Checkbox.Indicator>
                      {someRowsIncluded && !allRowsIncluded ? (
                        <Minus />
                      ) : (
                        <Check />
                      )}
                    </Checkbox.Indicator>
                  </Checkbox.Root>
                </span>
                <span className="column-heading">
                  #
                  <i
                    className="column-resizer"
                    onPointerDown={(event) =>
                      startColumnResize("number", event)
                    }
                  />
                </span>
                <span className="column-heading">
                  Original
                  <i
                    className="column-resizer"
                    onPointerDown={(event) =>
                      startColumnResize("original", event)
                    }
                  />
                </span>
                <span className="column-heading">
                  Episode title
                  <i
                    className="column-resizer"
                    onPointerDown={(event) =>
                      startColumnResize("episode", event)
                    }
                  />
                </span>
                <span className="column-heading">Renamed</span>
              </div>
              <div className="tbody">
                {!rows.length ? (
                  <div className="empty">
                    <FolderOpen />
                    <p>Add a folder to preview filenames</p>
                  </div>
                ) : (
                  rows.map((row, index) => (
                    <div className="tr" key={row.fullPath}>
                      <RadixCheck
                        checked={row.included}
                        label={`Include ${row.original}`}
                        onCheckedChange={(checked) =>
                          setRows(
                            rows.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, included: checked }
                                : item,
                            ),
                          )
                        }
                      />
                      <span>{index + 1}</span>
                      <span title={row.original}>{row.original}</span>
                      <span className="episode-title-cell">
                        <input
                          aria-label={`Episode title ${index + 1}`}
                          defaultValue={
                            row.episodeTitle || `Episode ${row.episode}`
                          }
                          key={`${row.fullPath}-${row.episodeTitle}`}
                          onBlur={(event) =>
                            void updateEpisodeTitle(
                              index,
                              event.currentTarget.value,
                            )
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter")
                              event.currentTarget.blur();
                          }}
                        />
                      </span>
                      <span title={row.newName}>{row.newName}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </main>

        <footer>
          <span
            className={`app-status app-status-${footerStatusTone(status)}`}
            aria-live="polite"
          >
            <i aria-hidden="true" />
            {status}
          </span>

          <span>Filenames only · Session undo</span>
        </footer>

        <Dialog.Root
          open={metadataDialogOpen}
          onOpenChange={setMetadataDialogOpen}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="overlay metadata-overlay" />
            <Dialog.Content className="metadata-dialog">
              <header className="metadata-dialog-header">
                <div>
                  <Dialog.Title>Select the correct show</Dialog.Title>
                  <Dialog.Description>
                    Review the poster and details before using metadata.
                  </Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <button className="icon close">
                    <X />
                  </button>
                </Dialog.Close>
              </header>
              <div className="metadata-search-row">
                <input
                  value={metadataQuery}
                  onChange={(e) => setMetadataQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void search(metadataQuery);
                  }}
                />
                <button
                  className="primary"
                  disabled={metadataSearching}
                  onClick={() => void search(metadataQuery)}
                >
                  <Search />
                  {metadataSearching ? "Searching..." : "Search again"}
                </button>
              </div>
              <div className="metadata-results">
                {metadataSearching ? (
                  <div className="metadata-empty">Searching metadata...</div>
                ) : hits.length ? (
                  hits.map((hit) => (
                    <button
                      type="button"
                      key={hit.id}
                      className={`metadata-result ${pendingHit?.id === hit.id ? "selected" : ""}`}
                      onClick={() => setPendingHit(hit)}
                    >
                      <div className="metadata-poster">
                        {hit.poster ? (
                          <img src={hit.poster} alt="" />
                        ) : (
                          <span>No poster</span>
                        )}
                      </div>
                      <div className="metadata-result-copy">
                        <strong>{hit.title}</strong>
                        <div className="metadata-chips">
                          <span>{hit.contentType || "TV series"}</span>

                          {hit.mediaType &&
                            hit.mediaType !== hit.contentType && (
                              <span>{hit.mediaType}</span>
                            )}

                          {hit.language && <span>{hit.language}</span>}
                        </div>

                        <div className="metadata-facts">
                          {releaseSummary(hit) && (
                            <span>{releaseSummary(hit)}</span>
                          )}

                          {productionSummary(hit) && (
                            <span>{productionSummary(hit)}</span>
                          )}
                        </div>

                        <p>
                          {hit.summary ||
                            "No description is available for this result."}
                        </p>

                        <small>
                          {[
                            ...(hit.genres || []),
                            `Source: ${hit.provider}`,
                          ].join(" · ")}
                        </small>
                      </div>
                      <span className="metadata-check">
                        {pendingHit?.id === hit.id ? <Check /> : null}
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="metadata-empty">
                    No matching shows found. Change the title and search again.
                  </div>
                )}
              </div>
              <footer className="metadata-actions">
                <Dialog.Close asChild>
                  <button>Cancel</button>
                </Dialog.Close>
                <button
                  className="primary"
                  disabled={!pendingHit}
                  onClick={() => void useMetadataHit()}
                >
                  Use this show
                </button>
              </footer>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <Dialog.Root
          open={renameConfirmOpen}
          onOpenChange={setRenameConfirmOpen}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="overlay rename-confirm-overlay" />
            <Dialog.Content
              className="rename-confirm-dialog"
              aria-describedby="rename-confirm-description"
            >
              <Dialog.Title>Confirm rename</Dialog.Title>
              <Dialog.Description id="rename-confirm-description">
                AniLoom will rename {ready} selected file
                {ready === 1 ? "" : "s"}. Only the outer filenames will change.
              </Dialog.Description>
              <div className="rename-confirm-summary">
                <strong>{title || "Selected show"}</strong>
                <span>
                  Season {String(season).padStart(2, "0")} · {ready} file
                  {ready === 1 ? "" : "s"}
                </span>
              </div>
              <div className="rename-confirm-actions">
                <Dialog.Close asChild>
                  <button>Cancel</button>
                </Dialog.Close>
                <button className="primary" onClick={() => void rename()}>
                  Rename files
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <Dialog.Root
          open={settingsOpen}
          onOpenChange={(open) => {
            if (!open) cancelSettings();
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="overlay" />
            <Dialog.Content
              className="settings-dialog"
              aria-labelledby="settings-heading"
            >
              <header className="settings-header">
                <div>
                  <Dialog.Title id="settings-heading">Settings</Dialog.Title>
                  <p>{settingsSubtitle[settingsTab]}</p>
                </div>
                <button
                  className="settings-close"
                  aria-label="Close settings"
                  onClick={cancelSettings}
                >
                  <X />
                </button>
              </header>

              <Tabs.Root
                className="settings-tabs-root"
                value={settingsTab}
                onValueChange={(value) => setSettingsTab(value as SettingsTab)}
              >
                <Tabs.List
                  className="settings-tabs"
                  aria-label="Settings sections"
                >
                  {(
                    [
                      "general",
                      "naming",
                      "providers",
                      "status",
                    ] as SettingsTab[]
                  ).map((tab) => (
                    <Tabs.Trigger
                      key={tab}
                      value={tab}
                      className="settings-tab"
                    >
                      {tab === "general" && <SlidersHorizontal />}
                      {tab === "naming" && <Tags />}
                      {tab === "providers" && <Database />}
                      {tab === "status" && <Activity />}
                      {tab[0].toUpperCase() + tab.slice(1)}
                    </Tabs.Trigger>
                  ))}
                </Tabs.List>
                <ScrollArea.Root className="settings-scroll-area">
                  <ScrollArea.Viewport className="settings-content">
                    {settingsTab === "general" && (
                      <div className="settings-section">
                        <div className="settings-heading">
                          <h3>Appearance</h3>
                          <p>
                            Choose the mode, accent, installed font and sound
                            feedback.
                          </p>
                        </div>

                        <div className="settings-general-layout">
                          <div className="settings-general-column">
                            <label className="settings-field compact-field">
                              <span>Mode</span>
                              <PolishedSelect
                                value={draft.theme}
                                options={[
                                  { value: "system", label: "Auto" },
                                  { value: "dark", label: "Dark" },
                                  { value: "black", label: "Pure black" },
                                  { value: "light", label: "Light" },
                                ]}
                                onChange={(nextValue) =>
                                  setDraft({ ...draft, theme: nextValue })
                                }
                              />
                            </label>

                            <label className="settings-field compact-field accent-field">
                              <span>Accent</span>
                              <PolishedSelect
                                value={draft.accent}
                                options={accentChoices.map((choice) => ({
                                  value: choice.value,
                                  label: choice.label,
                                  color: choice.color,
                                }))}
                                onChange={(accent) =>
                                  setDraft({ ...draft, accent })
                                }
                              />
                            </label>

                            <div className="settings-field font-setting-block">
                              <span>Font</span>
                              <div className="font-control-row">
                                <PolishedSelect
                                  className="font-radix-select"
                                  value={draft.font}
                                  options={[
                                    ...bundledFontChoices,
                                    ...addedFonts,
                                  ].map((fontName) => ({
                                    value: fontName,
                                    label: fontName,
                                    fontFamily: fontName,
                                  }))}
                                  onChange={(font) =>
                                    setDraft({ ...draft, font })
                                  }
                                />
                                <button
                                  type="button"
                                  className="add-font-button"
                                  onClick={() => setFontModalOpen(true)}
                                >
                                  <Plus /> Add Font
                                </button>
                              </div>
                            </div>

                            <div className="switch-label sound-switch">
                              <Switch.Root
                                className="radix-switch"
                                checked={draft.soundEffects}
                                onCheckedChange={(soundEffects) =>
                                  setDraft({ ...draft, soundEffects })
                                }
                              >
                                <Switch.Thumb className="radix-switch-thumb" />
                              </Switch.Root>
                              <span>Sound Effects</span>
                              <button
                                type="button"
                                disabled={!draft.soundEffects}
                                onClick={() => {
                                  playTone(720, 0.07, true);
                                  window.setTimeout(
                                    () => playTone(940, 0.08, true),
                                    70,
                                  );
                                }}
                              >
                                Test
                              </button>
                            </div>
                          </div>

                          <div
                            className="font-preview settings-preview-panel"
                            style={{
                              fontFamily:
                                draft.font === "custom"
                                  ? `"${draft.customFont}", "Inter", "Segoe UI", sans-serif`
                                  : `"${draft.font}", "Inter", "Segoe UI", sans-serif`,
                            }}
                          >
                            <strong>AniLoom typography preview</strong>
                            <span>Jujutsu Kaisen S01 E01 - Ryomen Sukuna</span>
                            <small>
                              Fonts are loaded from Windows. A font that is not
                              installed will use the fallback font.
                            </small>
                          </div>
                        </div>
                      </div>
                    )}

                    {settingsTab === "naming" && (
                      <div className="settings-section">
                        <div className="settings-heading">
                          <h3>Naming</h3>
                          <p>
                            Choose a preset or build a custom filename template.
                          </p>
                        </div>
                        <div className="naming-panel">
                          <label className="settings-field">
                            <span>Filename format</span>
                            <PolishedSelect
                              value={
                                formats.some((item) => item.value === format)
                                  ? format
                                  : "custom"
                              }
                              options={[
                                ...formats.map((item) => ({
                                  value: item.value,
                                  label: item.label,
                                })),
                                { value: "custom", label: "Custom" },
                              ]}
                              onChange={(nextValue) => {
                                setFormat(nextValue);
                                if (nextValue !== "custom") void rebuild();
                              }}
                            />
                          </label>
                          <label className="settings-field">
                            <span>Custom template</span>
                            <input
                              value={customNaming}
                              onChange={(event) => {
                                setCustomNaming(event.target.value);
                                setFormat("custom");
                              }}
                            />
                          </label>
                          <div className="naming-preview">
                            <small>PREVIEW</small>
                            <strong>{templatePreview}.mkv</strong>
                          </div>
                          <div className="token-list">
                            {[
                              "{title}",
                              "{season}",
                              "{episode}",
                              "{episodeTitle}",
                            ].map((token) => (
                              <button
                                type="button"
                                key={token}
                                onClick={() => {
                                  setCustomNaming((current) => current + token);
                                  setFormat("custom");
                                }}
                              >
                                {token}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {settingsTab === "providers" && (
                      <div className="settings-section">
                        <div className="settings-heading">
                          <h3>Provider credentials</h3>
                          <p>
                            Public providers do not need credentials. Saved
                            values remain on this computer.
                          </p>
                        </div>

                        <div className="credential-list">
                          {credentialItems.map((item) => (
                            <div className="credential-card" key={item.key}>
                              <label className="settings-field">
                                <span>{item.name}</span>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft[item.key]}
                                  placeholder={item.placeholder}
                                  onChange={(event) => {
                                    setDraft({
                                      ...draft,
                                      [item.key]: event.target.value,
                                    });
                                    setValid((current) => ({
                                      ...current,
                                      [item.key]: "",
                                    }));
                                  }}
                                />
                              </label>
                              <button
                                disabled={valid[item.key] === "Checking…"}
                                onClick={() => void validate(item.key)}
                              >
                                {valid[item.key] === "Checking…"
                                  ? "Checking..."
                                  : "Validate"}
                              </button>
                              <small
                                className={credentialResultClass(
                                  valid[item.key],
                                )}
                                aria-live="polite"
                              >
                                {valid[item.key] || " "}
                              </small>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {settingsTab === "status" && (
                      <div className="settings-section source-status-section">
                        <SourceStatusTab
                          sources={displaySourceStatuses}
                          checking={checkingSources}
                          onCheckAll={() => void checkAllSources()}
                        />
                      </div>
                    )}
                  </ScrollArea.Viewport>
                  <ScrollArea.Scrollbar
                    className="radix-scrollbar"
                    orientation="vertical"
                  >
                    <ScrollArea.Thumb className="radix-scroll-thumb" />
                  </ScrollArea.Scrollbar>
                </ScrollArea.Root>
              </Tabs.Root>

              <footer className="settings-footer">
                {settingsTab === "status" && !settingsDirty ? (
                  <button className="primary" onClick={cancelSettings}>
                    Close
                  </button>
                ) : (
                  <>
                    <button onClick={cancelSettings}>Cancel</button>

                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => void saveSettings()}
                    >
                      <Save />
                      {busy ? "Saving..." : "Save Changes"}
                    </button>
                  </>
                )}
              </footer>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <Dialog.Root
          open={fontModalOpen}
          onOpenChange={(open) => {
            setFontModalOpen(open);

            if (!open) {
              setFontUrl("");
            }
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="font-modal-overlay" />

            <Dialog.Content
              className="font-modal"
              aria-describedby="add-font-description"
            >
              <header className="font-modal-header">
                <Dialog.Title>Add Font</Dialog.Title>

                <a
                  href="https://fonts.google.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Google Fonts
                  <ExternalLink />
                </a>
              </header>

              <Dialog.Description
                id="add-font-description"
                className="font-modal-description"
              >
                Add a Google Font using its specimen URL or family name.
              </Dialog.Description>

              <label className="settings-field font-modal-field">
                <span>Google Font URL or family name</span>

                <input
                  autoFocus
                  value={fontUrl}
                  aria-invalid={showFontInputError ? true : undefined}
                  onChange={(event) => setFontUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && validFontInput) {
                      addGoogleFont();
                    }
                  }}
                  placeholder="Google Fonts URL or installed family name"
                />

                {showFontInputError && (
                  <small className="font-modal-error" aria-live="polite">
                    Enter a valid Google Fonts URL or installed family name.
                  </small>
                )}
              </label>

              <div
                className="font-modal-preview"
                style={
                  fontUrl.trim()
                    ? {
                        fontFamily: `"${fontUrl.trim()}", "Google Sans", "Inter", sans-serif`,
                      }
                    : undefined
                }
              >
                <small>Preview</small>
                <strong>Aa The quick brown fox</strong>
                <span>Jujutsu Kaisen - Hidden Inventory</span>
              </div>

              <footer className="font-modal-actions">
                <button
                  type="button"
                  onClick={() => {
                    setFontModalOpen(false);
                    setFontUrl("");
                  }}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="primary"
                  disabled={!validFontInput}
                  onClick={addGoogleFont}
                >
                  Add
                </button>
              </footer>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </Tooltip.Provider>
    </div>
  );
}

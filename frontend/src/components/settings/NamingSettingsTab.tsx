import { useRef, useState } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { AppCheckbox } from "../AppCheckbox";
import { PolishedSelect } from "../PolishedSelect";
import type { FormatChoice } from "../../types/settings";
import {
  FILENAME_TOKEN_DETAILS,
  templateValidationError,
} from "../../utils/filenameTemplate.js";

type TemplateSection = "series" | "movie" | "special";

const FOLDER_TEMPLATE_PRESETS = [
  {
    label: "Series folder / Season folder",
    value: "{series_title}/Season {season:02}",
  },
  {
    label: "Single Series Season folder",
    value: "{series_title} Season {season:02}",
  },
  {
    label: "Series folder / Titled Season folder",
    value: "{series_title}/{series_title} Season {season:02}",
  },
  {
    label: "Series folder only",
    value: "{series_title}",
  },
  {
    label: "Season folder only",
    value: "Season {season:02}",
  },
  {
    label: "Provider / Series / Season folders",
    value: "{provider}/{series_title}/Season {season:02}",
  },
];

function folderTemplateError(template: string) {
  const value = template.trim();
  if (!value) return "Enter a folder template.";
  if (/^(?:[\\/]|[A-Za-z]:)/.test(value)) {
    return "Use a path relative to the selected folder.";
  }
  if (value.replaceAll("\\", "/").split("/").includes("..")) {
    return "The folder template cannot leave the selected folder.";
  }
  const supported = new Set([
    "series_title",
    "title",
    "season",
    "year",
    "provider",
    "type",
    "language",
  ]);
  for (const match of value.matchAll(
    /\{([A-Za-z_][A-Za-z0-9_]*)(?::\d+)?\}/g,
  )) {
    if (!supported.has(match[1]))
      return `Unsupported folder token: {${match[1]}}`;
  }
  return "";
}

function renderFolderPreview(
  template: string,
  values: { title: string; season: number; provider: string },
) {
  return template
    .replaceAll("{series_title}", values.title)
    .replaceAll("{title}", values.title)
    .replace(/\{season(?::(\d+))?\}/g, (_, width: string | undefined) =>
      String(values.season).padStart(Number(width || 2), "0"),
    )
    .replaceAll("{year}", "2026")
    .replaceAll("{provider}", values.provider || "TVmaze")
    .replaceAll("{type}", "Series")
    .replaceAll("{language}", "English")
    .replaceAll("\\", "/");
}

function FolderOrganizationEditor({
  template,
  title,
  season,
  provider,
  filenamePreview,
  onTemplateChange,
}: {
  template: string;
  title: string;
  season: number;
  provider: string;
  filenamePreview: string;
  onTemplateChange: (value: string) => void;
}) {
  const matchedPreset = FOLDER_TEMPLATE_PRESETS.some(
    (item) => item.value === template,
  )
    ? template
    : "custom";
  const [customSelected, setCustomSelected] = useState(
    matchedPreset === "custom",
  );
  const preset = customSelected ? "custom" : matchedPreset;
  const error = folderTemplateError(template);
  const hasImportedMedia = title.trim() !== "" && title !== "Series Title";
  const displayedTitle = hasImportedMedia ? title : "Series Title";
  const displayedSeason = hasImportedMedia ? season : 1;
  const displayedProvider = hasImportedMedia ? provider : "TVmaze";
  const rendered = error
    ? "Folder template needs attention"
    : renderFolderPreview(template, {
        title: displayedTitle,
        season: displayedSeason,
        provider: displayedProvider,
      });
  const exampleFolder = error
    ? ""
    : renderFolderPreview(template, {
        title: "Jujutsu Kaisen",
        season: 1,
        provider: "TVmaze",
      });
  return (
    <div className="grid gap-2.5">
      <label className="grid gap-1.5 text-[11.5px] font-[650] text-[var(--secondary)]">
        Folder structure
        <PolishedSelect
          value={preset}
          options={[
            ...FOLDER_TEMPLATE_PRESETS,
            { label: "Custom", value: "custom" },
          ]}
          onChange={(value) => {
            if (value === "custom") {
              setCustomSelected(true);
              return;
            }
            setCustomSelected(false);
            onTemplateChange(value);
          }}
        />
      </label>
      {preset === "custom" ? (
        <label className="grid gap-1.5 text-[11.5px] font-[650] text-[var(--secondary)]">
          Custom folder template
          <input
            className={`h-8! min-h-8! w-full! rounded-md! border! bg-[var(--panel)]! px-2.5! font-mono! text-xs! ${
              error ? "border-[var(--danger)]!" : "border-[var(--border)]!"
            }`}
            value={template}
            aria-invalid={Boolean(error) || undefined}
            onChange={(event) => onTemplateChange(event.target.value)}
          />
        </label>
      ) : null}
      {error ? (
        <span className="text-[11px] leading-4 text-[var(--danger)]">
          {error}
        </span>
      ) : null}
      <div className="grid gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5">
        <small className="text-[10px] font-bold tracking-[.06em] text-[var(--muted)]">
          DESTINATION PREVIEW
        </small>
        <span className="break-all font-mono text-[12px] text-[var(--text)]">
          {rendered}/{filenamePreview}
        </span>
        {!hasImportedMedia && !error ? (
          <small className="break-all text-[10.5px] text-[var(--muted)]">
            {exampleFolder}/Jujutsu Kaisen S01 E01 - Ryomen Sukuna.mkv
          </small>
        ) : null}
      </div>
    </div>
  );
}

export function NamingSettingsTab({
  format,
  formats,
  customNaming,
  preview,
  folderPreviewTitle,
  folderPreviewSeason,
  folderPreviewProvider,
  folderPreviewFilename,
  customTemplateValid,
  specialFormat,
  specialCustomNaming,
  specialPreview,
  specialTemplateValid,
  movieFormat,
  movieCustomNaming,
  moviePreview,
  movieTemplateValid,
  quotes,
  useFullMetadataTitle,
  folderOrganizationEnabled,
  folderOrganizationTemplate,
  onFolderOrganizationEnabledChange,
  onFolderOrganizationTemplateChange,
  onFormatChange,
  onCustomNamingChange,
  onResetCustomNaming,
  onSpecialFormatChange,
  onSpecialCustomNamingChange,
  onResetSpecialCustomNaming,
  onMovieFormatChange,
  onMovieCustomNamingChange,
  onResetMovieCustomNaming,
  onQuotesChange,
  onUseFullMetadataTitleChange,
}: {
  format: string;
  formats: FormatChoice[];
  customNaming: string;
  preview: string;
  folderPreviewTitle: string;
  folderPreviewSeason: number;
  folderPreviewProvider: string;
  folderPreviewFilename: string;
  customTemplateValid: boolean;
  specialFormat: string;
  specialCustomNaming: string;
  specialPreview: string;
  specialTemplateValid: boolean;
  movieFormat: string;
  movieCustomNaming: string;
  moviePreview: string;
  movieTemplateValid: boolean;
  quotes: boolean;
  useFullMetadataTitle: boolean;
  folderOrganizationEnabled: boolean;
  folderOrganizationTemplate: string;
  onFolderOrganizationEnabledChange: (checked: boolean) => void;
  onFolderOrganizationTemplateChange: (value: string) => void;
  onFormatChange: (v: string) => void;
  onCustomNamingChange: (v: string) => void;
  onResetCustomNaming: () => void;
  onSpecialFormatChange: (v: string) => void;
  onSpecialCustomNamingChange: (v: string) => void;
  onResetSpecialCustomNaming: () => void;
  onMovieFormatChange: (v: string) => void;
  onMovieCustomNamingChange: (v: string) => void;
  onResetMovieCustomNaming: () => void;
  onQuotesChange: (checked: boolean) => void;
  onUseFullMetadataTitleChange: (checked: boolean) => void;
}) {
  const [templateSection, setTemplateSection] =
    useState<TemplateSection>("series");
  const editingMovies = templateSection === "movie";
  const editingSpecials = templateSection === "special";
  const tokens = FILENAME_TOKEN_DETAILS;
  const specialFormats = [
    {
      label: "Title - Special 01 - Special Title",
      value: "{series_title} - Special {episode:02} - {episode_title}",
    },
    ...formats,
  ];
  const movieFormats = [
    { label: "Title (Year)", value: "{series_title} ({year})" },
    { label: "Title - Year", value: "{series_title} - {year}" },
    { label: "Title [Year]", value: "{series_title} [{year}]" },
    { label: "Title", value: "{series_title}" },
  ];
  const selectedFormats = editingMovies
    ? movieFormats
    : editingSpecials
      ? specialFormats
      : formats;
  const selectedFormat = editingMovies
    ? movieFormat
    : editingSpecials
      ? specialFormat
      : format;
  const selectedCustomNaming = editingMovies
    ? movieCustomNaming
    : editingSpecials
      ? specialCustomNaming
      : customNaming;
  const selectedTemplateValid = editingMovies
    ? movieTemplateValid
    : editingSpecials
      ? specialTemplateValid
      : customTemplateValid;
  const customSelected = selectedFormat === "custom";
  const validationError = templateValidationError(
    selectedFormat,
    selectedCustomNaming,
  );
  const templateInputRef = useRef<HTMLInputElement>(null);

  const insertTemplateToken = (token: string) => {
    const input = templateInputRef.current;
    const start = input?.selectionStart ?? selectedCustomNaming.length;
    const end = input?.selectionEnd ?? start;
    const nextValue =
      selectedCustomNaming.slice(0, start) +
      token +
      selectedCustomNaming.slice(end);
    if (editingMovies) onMovieCustomNamingChange(nextValue);
    else if (editingSpecials) onSpecialCustomNamingChange(nextValue);
    else onCustomNamingChange(nextValue);
    window.requestAnimationFrame(() => {
      if (!input) return;
      const caret = start + token.length;
      input.focus();
      input.setSelectionRange(caret, caret);
    });
  };

  return (
    <section className="grid max-w-[650px] gap-4">
      <header>
        <h3 className="m-0 text-[15px] font-[650]">Naming</h3>
        <p className="mt-1 mb-0 text-[11.5px] text-[var(--muted)]">
          Choose a preset or build a custom filename template.
        </p>
      </header>
      <div
        className="inline-flex w-fit items-center rounded-[7px] border border-[var(--border)] bg-[var(--surface)] p-[3px]"
        role="group"
        aria-label="Template type"
      >
        {(["series", "movie", "special"] as const).map((section) => (
          <button
            key={section}
            type="button"
            className={`h-8! min-h-8! min-w-[104px]! rounded-[5px]! border! px-4! text-[12px]! font-[600]! ${
              templateSection === section
                ? "border-[var(--accent)]! bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))]! text-[var(--accent-text)]!"
                : "border-transparent! bg-transparent! text-[var(--muted)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]!"
            }`}
            aria-pressed={templateSection === section}
            onClick={() => setTemplateSection(section)}
          >
            {section === "series"
              ? "Series"
              : section === "movie"
                ? "Movies"
                : "Specials"}
          </button>
        ))}
      </div>
      <label className="grid gap-1.5 text-[11.5px] font-[550] text-[var(--secondary)]">
        <span>
          {editingMovies
            ? "Movies template"
            : editingSpecials
              ? "Specials template"
              : "Series template"}
        </span>
        <PolishedSelect
          value={
            selectedFormats.some((item) => item.value === selectedFormat)
              ? selectedFormat
              : "custom"
          }
          options={[...selectedFormats, { value: "custom", label: "Custom" }]}
          onChange={
            editingMovies
              ? onMovieFormatChange
              : editingSpecials
                ? onSpecialFormatChange
                : onFormatChange
          }
        />
      </label>
      {customSelected ? (
        <div className="grid gap-2">
          <div className="grid gap-1.5 text-[11.5px] font-[550] text-[var(--secondary)]">
            <span className="flex items-center justify-between gap-3">
              <span>Custom template</span>
              <button
                type="button"
                className="border-0! bg-transparent! p-0! text-[11px]! font-[600]! text-[var(--muted)]! hover:text-[var(--accent-text)]! hover:underline!"
                onClick={
                  editingMovies
                    ? onResetMovieCustomNaming
                    : editingSpecials
                      ? onResetSpecialCustomNaming
                      : onResetCustomNaming
                }
              >
                Reset to default
              </button>
            </span>
            <input
              ref={templateInputRef}
              className={`h-8! min-h-8! w-full! rounded-md! border! bg-[var(--surface)]! px-2.5! text-xs! ${
                selectedTemplateValid
                  ? "border-[var(--border)]!"
                  : "border-[var(--danger)]!"
              }`}
              value={selectedCustomNaming}
              aria-invalid={!selectedTemplateValid || undefined}
              onChange={(event) =>
                editingMovies
                  ? onMovieCustomNamingChange(event.target.value)
                  : editingSpecials
                    ? onSpecialCustomNamingChange(event.target.value)
                    : onCustomNamingChange(event.target.value)
              }
            />
            {!selectedTemplateValid ? (
              <span className="text-[11px] leading-4 text-[var(--danger)]">
                {validationError}
              </span>
            ) : null}
          </div>
          <Tooltip.Provider delayDuration={300}>
            <div className="flex flex-wrap gap-[7px]">
              {tokens.map(({ token, description, example }) => (
                <Tooltip.Root key={`${templateSection}-${token}`}>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      className="h-7! min-h-7! rounded-md! border! border-[var(--border)]! px-[9px]! font-mono! text-[10.5px]!"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertTemplateToken(token)}
                    >
                      {token}
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content className="radix-tooltip" sideOffset={6}>
                      <span>{description}</span>
                      <span className="ml-1 font-mono text-[10.5px] opacity-80">
                        Example: {example}
                      </span>
                      <Tooltip.Arrow className="radix-tooltip-arrow" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              ))}
            </div>
          </Tooltip.Provider>
        </div>
      ) : null}
      <div className="grid min-h-[66px] content-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-[15px] py-[13px]">
        <small className="text-[10px] font-bold tracking-[.06em] text-[var(--muted)]">
          {editingMovies
            ? "MOVIES PREVIEW"
            : editingSpecials
              ? "SPECIALS PREVIEW"
              : "SERIES PREVIEW"}
        </small>
        <strong className="font-mono text-[13px] font-medium">
          {editingMovies
            ? moviePreview
            : editingSpecials
              ? specialPreview
              : preview}
        </strong>
      </div>
      <div className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5">
        <span className="text-[11.5px] font-[650] text-[var(--secondary)]">
          Folder organization
        </span>
        <div className="flex items-start gap-2.5 text-[13px] font-[550] text-[var(--text)]">
          <AppCheckbox
            checked={folderOrganizationEnabled}
            label="Move renamed files into folders"
            onCheckedChange={onFolderOrganizationEnabledChange}
          />
          <span className="grid gap-1 leading-[17px]">
            <button
              type="button"
              className="h-auto! min-h-0! w-fit! border-0! bg-transparent! p-0! text-left! text-[13px]! font-[550]! text-[var(--text)]! shadow-none! hover:bg-transparent!"
              onClick={() =>
                onFolderOrganizationEnabledChange(!folderOrganizationEnabled)
              }
            >
              Move renamed files into folders
            </button>
            <span className="text-[11.5px] font-normal text-[var(--muted)]">
              When enabled, renamed videos and matched subtitles move into the
              folder structure below. When disabled, they stay in their current
              folders, including files loaded from subfolders.
            </span>
          </span>
        </div>
        {folderOrganizationEnabled ? (
          <FolderOrganizationEditor
            template={folderOrganizationTemplate}
            title={folderPreviewTitle}
            season={folderPreviewSeason}
            provider={folderPreviewProvider}
            filenamePreview={
              folderPreviewFilename ||
              (editingMovies
                ? moviePreview
                : editingSpecials
                  ? specialPreview
                  : preview)
            }
            onTemplateChange={onFolderOrganizationTemplateChange}
          />
        ) : null}
      </div>
      <div className="grid gap-3 pt-1">
        <span className="text-[11.5px] font-[650] text-[var(--secondary)]">
          Naming options
        </span>
        <label className="flex min-h-[42px] cursor-pointer items-start gap-2.5 py-1 text-[13px] font-[550] text-[var(--text)] [&_[role=checkbox]]:mt-px! [&_[role=checkbox]]:h-[19px]! [&_[role=checkbox]]:min-h-[19px]! [&_[role=checkbox]]:w-[19px]! [&_[role=checkbox]]:min-w-[19px]! [&_[role=checkbox]]:border-[var(--border-strong)]!">
          <AppCheckbox
            checked={quotes}
            label="Put episode title in quotes"
            onCheckedChange={onQuotesChange}
          />
          <span className="grid gap-1 leading-[17px]">
            <span>Put episode title in quotes</span>
            <span className="text-[11.5px] font-normal leading-[16px] text-[color-mix(in_srgb,var(--muted)_88%,var(--text))]">
              Wrap the episode title in quotation marks.
            </span>
          </span>
        </label>
        <label className="flex min-h-[42px] cursor-pointer items-start gap-2.5 py-1 text-[13px] font-[550] text-[var(--text)] [&_[role=checkbox]]:mt-px! [&_[role=checkbox]]:h-[19px]! [&_[role=checkbox]]:min-h-[19px]! [&_[role=checkbox]]:w-[19px]! [&_[role=checkbox]]:min-w-[19px]! [&_[role=checkbox]]:border-[var(--border-strong)]!">
          <AppCheckbox
            checked={useFullMetadataTitle}
            label="Use full metadata title in filenames"
            onCheckedChange={onUseFullMetadataTitleChange}
          />
          <span className="grid gap-1 leading-[17px]">
            <span>Use full metadata title in filenames</span>
            <span className="text-[11.5px] font-normal leading-[16px] text-[color-mix(in_srgb,var(--muted)_88%,var(--text))]">
              Keep season or release wording from the selected provider.
            </span>
          </span>
        </label>
      </div>
    </section>
  );
}

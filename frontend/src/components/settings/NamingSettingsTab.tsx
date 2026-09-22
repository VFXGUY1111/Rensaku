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

export function NamingSettingsTab({
  format,
  formats,
  customNaming,
  preview,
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
                ? "border-[var(--accent)]! bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))]! text-[var(--accent)]!"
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
                className="border-0! bg-transparent! p-0! text-[11px]! font-[600]! text-[var(--muted)]! hover:text-[var(--accent)]! hover:underline!"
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

import { useRef } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { AppCheckbox } from "../AppCheckbox";
import { PolishedSelect } from "../PolishedSelect";
import type { FormatChoice } from "../../types/settings";
import {
  FILENAME_TOKEN_DETAILS,
  templateValidationError,
} from "../../utils/filenameTemplate.js";

export function NamingSettingsTab({
  format,
  formats,
  customNaming,
  preview,
  customTemplateValid,
  quotes,
  useFullMetadataTitle,
  onFormatChange,
  onCustomNamingChange,
  onResetCustomNaming,
  onQuotesChange,
  onUseFullMetadataTitleChange,
}: {
  format: string;
  formats: FormatChoice[];
  customNaming: string;
  preview: string;
  customTemplateValid: boolean;
  quotes: boolean;
  useFullMetadataTitle: boolean;
  onFormatChange: (v: string) => void;
  onCustomNamingChange: (v: string) => void;
  onResetCustomNaming: () => void;
  onQuotesChange: (checked: boolean) => void;
  onUseFullMetadataTitleChange: (checked: boolean) => void;
}) {
  const tokens = FILENAME_TOKEN_DETAILS;
  const customSelected = format === "custom";
  const validationError = templateValidationError(format, customNaming);
  const templateInputRef = useRef<HTMLInputElement>(null);
  const insertTemplateToken = (token: string) => {
    const input = templateInputRef.current;
    const start = input?.selectionStart ?? customNaming.length;
    const end = input?.selectionEnd ?? start;
    const nextValue =
      customNaming.slice(0, start) + token + customNaming.slice(end);
    onCustomNamingChange(nextValue);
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

      <label className="grid gap-1.5 text-[11.5px] font-[550] text-[var(--secondary)]">
        <span>Filename format</span>
        <PolishedSelect
          value={
            formats.some((item) => item.value === format) ? format : "custom"
          }
          options={[...formats, { value: "custom", label: "Custom" }]}
          onChange={onFormatChange}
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
                onClick={onResetCustomNaming}
              >
                Reset to default
              </button>
            </span>
            <input
              ref={templateInputRef}
              className={`h-8! min-h-8! w-full! rounded-md! border! bg-[var(--surface)]! px-2.5! text-xs! ${
                customTemplateValid
                  ? "border-[var(--border)]!"
                  : "border-[var(--danger)]!"
              }`}
              value={customNaming}
              aria-invalid={!customTemplateValid || undefined}
              onChange={(event) => onCustomNamingChange(event.target.value)}
            />
            {!customTemplateValid ? (
              <span className="text-[11px] leading-4 text-[var(--danger)]">
                {validationError}
              </span>
            ) : null}
          </div>

          <Tooltip.Provider delayDuration={300}>
            <div className="flex flex-wrap gap-[7px]">
              {tokens.map(({ token, description, example }) => (
                <Tooltip.Root key={token}>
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
          PREVIEW
        </small>
        <strong className="font-mono text-[13px] font-medium">{preview}</strong>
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

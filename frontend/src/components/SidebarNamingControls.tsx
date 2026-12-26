import { Settings } from "lucide-react";
import { AppCheckbox } from "./AppCheckbox";
import { PolishedSelect, type SelectOption } from "./PolishedSelect";

type SidebarNamingControlsProps = {
  format: string;
  formatOptions: SelectOption[];
  customNaming: string;
  templatePreview: string;
  customTemplateValid: boolean;
  quotes: boolean;
  useFullMetadataTitle: boolean;
  onFormatChange: (format: string) => void;
  onCustomNamingChange: (format: string) => void;
  onCustomNamingBlur: () => void;
  onResetCustomNaming: () => void;
  onQuotesChange: (checked: boolean) => void;
  onUseFullMetadataTitleChange: (checked: boolean) => void;
  onOpenSettings: () => void;
};

const fieldClass =
  "grid min-w-0 w-full gap-[6px] text-[12px] font-[540] text-[var(--secondary)]";
const controlClass =
  "box-border! h-[31px]! min-h-[31px]! w-full! min-w-0! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-[13px]! py-[4px]! text-[12.5px]! leading-[1.2]! text-[var(--text)]! hover:border-[var(--border-strong)]! focus-visible:border-[var(--accent)]! focus-visible:outline-none! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! disabled:cursor-not-allowed! disabled:border-[var(--disabled-border)]! disabled:bg-[var(--disabled-bg)]! disabled:text-[var(--disabled-text)]!";
const buttonClass =
  "inline-flex! h-[31px]! min-h-[31px]! w-auto! items-center! justify-center! gap-[6px]! self-start! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-[11px]! py-[4px]! text-[12.5px]! font-[550]! leading-[1.2]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]! focus-visible:border-[var(--accent)]! focus-visible:outline-none! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! [&_svg]:h-[14px]! [&_svg]:w-[14px]!";

export function SidebarNamingControls({
  format,
  formatOptions,
  customNaming,
  templatePreview,
  customTemplateValid,
  quotes,
  useFullMetadataTitle,
  onFormatChange,
  onCustomNamingChange,
  onCustomNamingBlur,
  onResetCustomNaming,
  onQuotesChange,
  onUseFullMetadataTitleChange,
  onOpenSettings,
}: SidebarNamingControlsProps) {
  return (
    <>
      <div className={fieldClass}>
        <span className="text-[var(--secondary)]">Filename format</span>
        <PolishedSelect
          value={format}
          options={formatOptions}
          onChange={onFormatChange}
        />
        {format === "custom" && (
          <div className="mt-[2px]! grid gap-[5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--muted)]">
                Custom template
              </span>
              <button
                type="button"
                className="border-0! bg-transparent! p-0! text-[11px]! font-[600]! text-[var(--muted)]! hover:text-[var(--accent-text)]! hover:underline!"
                onClick={onResetCustomNaming}
              >
                Reset
              </button>
            </div>
            <input
              className={`${controlClass} ${
                customTemplateValid
                  ? ""
                  : "border-[var(--danger)]! focus-visible:border-[var(--danger)]!"
              }`}
              value={customNaming}
              aria-invalid={!customTemplateValid || undefined}
              onChange={(event) => onCustomNamingChange(event.target.value)}
              onBlur={onCustomNamingBlur}
              placeholder="{title} S{season} E{episode} - {episodeTitle}"
            />
            {!customTemplateValid ? (
              <span className="text-[11px] leading-4 text-[var(--danger)]">
                Enter a filename template or reset to the default.
              </span>
            ) : null}
          </div>
        )}
      </div>
      <div
        className="flex min-h-[36px] w-full min-w-0 items-center overflow-hidden text-ellipsis whitespace-nowrap rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-[13px] py-[6px] text-[12px] text-[var(--muted)]"
        title={templatePreview}
      >
        {templatePreview}
      </div>
      <label className="flex h-[28px] w-full min-w-0 items-center gap-[7px] text-[12px] font-[500] text-[var(--text)]">
        <AppCheckbox
          checked={quotes}
          label="Put episode title in quotes"
          onCheckedChange={onQuotesChange}
        />
        <span>Put episode title in quotes</span>
      </label>
      <label className="flex h-[28px] w-full min-w-0 items-center gap-[7px] text-[12px] font-[500] text-[var(--text)]">
        <AppCheckbox
          checked={useFullMetadataTitle}
          label="Use full metadata title in filenames"
          onCheckedChange={onUseFullMetadataTitleChange}
        />
        <span>Use full metadata title in filenames</span>
      </label>
      <div className="box-border w-full min-w-0 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-[13px] py-[11px] text-[11.5px] leading-[1.45] whitespace-normal text-[var(--muted)] [overflow-wrap:break-word]">
        Only filenames change. Video, audio, embedded subtitles, chapters, and
        metadata inside each media file remain untouched. Matching external
        subtitle files can optionally be renamed alongside their video.
      </div>
      <button className={buttonClass} onClick={onOpenSettings}>
        <Settings />
        Settings
      </button>
    </>
  );
}

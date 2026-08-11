import { PolishedSelect } from "../PolishedSelect";
import type { FormatChoice } from "../../types/settings";
export function NamingSettingsTab({
  format,
  formats,
  customNaming,
  preview,
  onFormatChange,
  onCustomNamingChange,
}: {
  format: string;
  formats: FormatChoice[];
  customNaming: string;
  preview: string;
  onFormatChange: (v: string) => void;
  onCustomNamingChange: (v: string) => void;
}) {
  const tokens = ["{title}", "{season}", "{episode}", "{episodeTitle}"];
  return (
    <section className="grid max-w-[650px] gap-3.5">
      <header>
        <h3 className="m-0 text-[15px] font-[650]">Naming</h3>
        <p className="mt-1 mb-0 text-[11.5px] text-[var(--muted)]">
          Choose a preset or build a custom filename template.
        </p>
      </header>
      <label className="grid gap-1.5 text-[11.5px] font-[550] text-[var(--secondary)]">
        <span>Filename format</span>
        <PolishedSelect
          value={formats.some((x) => x.value === format) ? format : "custom"}
          options={[...formats, { value: "custom", label: "Custom" }]}
          onChange={onFormatChange}
        />
      </label>
      <label className="grid gap-1.5 text-[11.5px] font-[550] text-[var(--secondary)]">
        <span>Custom template</span>
        <input
          className="h-8! min-h-8! w-full! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-2.5! text-xs!"
          value={customNaming}
          onChange={(e) => onCustomNamingChange(e.target.value)}
        />
      </label>
      <div className="grid min-h-[66px] content-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-[15px] py-[13px]">
        <small className="text-[10px] font-bold tracking-[.06em] text-[var(--muted)]">
          PREVIEW
        </small>
        <strong className="font-mono text-[13px] font-medium">
          {preview}.mkv
        </strong>
      </div>
      <div className="flex flex-wrap gap-[7px]">
        {tokens.map((token) => (
          <button
            type="button"
            key={token}
            className="h-7! min-h-7! rounded-md! border! border-[var(--border)]! px-[9px]! font-mono! text-[10.5px]!"
            onClick={() => onCustomNamingChange(customNaming + token)}
          >
            {token}
          </button>
        ))}
      </div>
    </section>
  );
}

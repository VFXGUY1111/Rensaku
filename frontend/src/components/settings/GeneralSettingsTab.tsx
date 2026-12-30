import { useEffect, useRef } from "react";
import * as Switch from "@radix-ui/react-switch";
import { Plus, X } from "lucide-react";
import { PolishedSelect } from "../PolishedSelect";
import type { AccentChoice, AppConfig } from "../../types/settings";
import { baseColorChoices, normalizeBaseColor } from "../../utils/baseColors";
import { formatCssFontStack } from "../../utils/googleFonts.js";
export function GeneralSettingsTab({
  draft,
  fonts,
  addedFonts = [],
  accents,
  onChange,
  onAddFont,
  onRemoveFont,
  selectCollisionBoundary,
}: {
  draft: AppConfig;
  fonts: string[];
  addedFonts?: string[];
  accents: AccentChoice[];
  onChange: (v: AppConfig) => void;
  onAddFont: () => void;
  onRemoveFont?: (font: string) => void;
  selectCollisionBoundary?: HTMLElement | null;
}) {
  const field =
    "grid min-w-0 gap-[5px] text-[11.5px] font-[550] text-[var(--secondary)]";
  const previewTimer = useRef<number | null>(null);
  const clearPreviewTimer = () => {
    if (previewTimer.current !== null) {
      window.clearTimeout(previewTimer.current);
      previewTimer.current = null;
    }
  };
  const preview = (kind: "baseColor" | "accent", value: string) => {
    clearPreviewTimer();
    previewTimer.current = window.setTimeout(() => {
      previewTimer.current = null;
      document.documentElement.dataset[kind] = value;
    }, 50);
  };
  const restorePreview = () => {
    clearPreviewTimer();
    document.documentElement.dataset.baseColor = normalizeBaseColor(
      draft.baseColor,
    );
    document.documentElement.dataset.accent = draft.accent;
  };
  useEffect(() => clearPreviewTimer, []);
  return (
    <section className="grid min-w-0 gap-4">
      <header>
        <h3 className="m-0 text-[15px] font-[650]">Appearance</h3>
        <p className="mt-1 mb-0 text-[11.5px] text-[var(--muted)]">
          Choose the mode, accent, font and sound feedback.
        </p>
      </header>
      <div className="grid grid-cols-[minmax(250px,330px)_minmax(220px,1fr)] items-start gap-[26px] max-[720px]:grid-cols-1">
        <div className="grid min-w-0 gap-[13px]">
          <div className="grid grid-cols-[128px_128px] gap-2.5">
            <label className={field}>
              <span>Mode</span>
              <PolishedSelect
                value={draft.theme}
                options={[
                  { value: "system", label: "Auto" },
                  { value: "dark", label: "Dark" },
                  { value: "black", label: "Pure black" },
                  { value: "light", label: "Light" },
                ]}
                onChange={(theme) => onChange({ ...draft, theme })}
                collisionBoundary={selectCollisionBoundary}
              />
            </label>
            <label className={field}>
              <span>Base Color</span>
              <PolishedSelect
                value={normalizeBaseColor(draft.baseColor)}
                options={baseColorChoices}
                onChange={(baseColor) => {
                  clearPreviewTimer();
                  onChange({
                    ...draft,
                    baseColor: normalizeBaseColor(baseColor),
                  });
                }}
                onPreview={(value) => preview("baseColor", value)}
                onPreviewEnd={restorePreview}
                collisionBoundary={selectCollisionBoundary}
              />
            </label>
          </div>
          <label className={`${field} max-w-[128px]`}>
            <span>Accent</span>
            <PolishedSelect
              value={draft.accent}
              options={accents}
              onChange={(accent) => {
                clearPreviewTimer();
                onChange({ ...draft, accent });
              }}
              onPreview={(value) => preview("accent", value)}
              onPreviewEnd={restorePreview}
              collisionBoundary={selectCollisionBoundary}
            />
          </label>
          <div className={field}>
            <span>Font</span>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <PolishedSelect
                value={draft.font}
                options={fonts.map((font) => ({
                  value: font,
                  label: font,
                  fontFamily: font,
                }))}
                onChange={(font) => onChange({ ...draft, font })}
                contentClassName="font-select-content"
                collisionBoundary={selectCollisionBoundary}
              />
              <button
                type="button"
                className="inline-flex h-[36px]! min-h-[36px]! w-[106px]! min-w-[106px]! items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[14px]!"
                onClick={onAddFont}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Font
              </button>
            </div>
            {addedFonts.length > 0 && onRemoveFont ? (
              <div
                className="mt-1 flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Added fonts"
              >
                {addedFonts.map((font) => (
                  <span
                    key={font}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] py-0.5 pr-1 pl-2.5 text-[11px] font-medium text-[var(--secondary)]"
                  >
                    <span className="max-w-[160px] truncate" title={font}>
                      {font}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove font ${font}`}
                      title={`Remove ${font}`}
                      onClick={() => onRemoveFont(font)}
                      className="grid! h-[20px]! min-h-[20px]! w-[20px]! min-w-[20px]! place-items-center! rounded-full! border-0! bg-transparent! p-0! text-[var(--muted)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]!"
                    >
                      <X aria-hidden="true" className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <label className={`${field} max-w-[330px]`}>
            <span>File conflict behavior</span>
            <PolishedSelect
              value={draft.renameConflictBehavior}
              triggerLabelOnly
              className="conflict-behavior-select [&_.polished-select-trigger\]:h-[36px]! [&_.polished-select-trigger\]:min-h-[36px]!"
              options={[
                {
                  value: "stop",
                  label: "Stop and report conflict",
                  detail:
                    "Safest. No files are renamed when a target already exists.",
                },
                {
                  value: "skip",
                  label: "Skip conflicting files",
                  detail:
                    "Rename the remaining files and leave conflicts unchanged.",
                },
                {
                  value: "suffix",
                  label: "Add numeric suffix",
                  detail: "Use names such as Episode Title (2).mkv.",
                },
              ]}
              onChange={(renameConflictBehavior) =>
                onChange({
                  ...draft,
                  renameConflictBehavior:
                    renameConflictBehavior as AppConfig["renameConflictBehavior"],
                })
              }
              collisionBoundary={selectCollisionBoundary}
            />
          </label>
          <div className="mt-1 grid gap-3 border-t border-[var(--border)] pt-3">
            <div className="flex items-center gap-2.5">
              <Switch.Root
                className="rensaku-switch relative! block! h-[22px]! min-h-[22px]! w-[38px]! min-w-[38px]! shrink-0! overflow-hidden! rounded-full! border! border-[var(--border)]! bg-[var(--surface-2)]! p-0! data-[state=checked]:border-[var(--accent)]! data-[state=checked]:bg-[var(--accent)]!"
                checked={draft.soundEffects}
                onCheckedChange={(soundEffects) =>
                  onChange({ ...draft, soundEffects })
                }
              >
                <Switch.Thumb className="rensaku-switch-thumb absolute! top-[1px]! left-[1px]! block! h-[18px]! rounded-full! bg-[var(--muted)]! data-[state=checked]:bg-[var(--switch-thumb-on,var(--on-accent))]!" />
              </Switch.Root>
              <span className="text-xs">Sound Effects</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Switch.Root
                className="rensaku-switch relative! block! h-[22px]! min-h-[22px]! w-[38px]! min-w-[38px]! shrink-0! overflow-hidden! rounded-full! border! border-[var(--border)]! bg-[var(--surface-2)]! p-0! data-[state=checked]:border-[var(--accent)]! data-[state=checked]:bg-[var(--accent)]!"
                checked={draft.updateNotifications}
                onCheckedChange={(updateNotifications) =>
                  onChange({ ...draft, updateNotifications })
                }
              >
                <Switch.Thumb className="rensaku-switch-thumb absolute! top-[1px]! left-[1px]! block! h-[18px]! rounded-full! bg-[var(--muted)]! data-[state=checked]:bg-[var(--switch-thumb-on,var(--on-accent))]!" />
              </Switch.Root>
              <span className="text-xs">Update notifications</span>
            </div>
          </div>
        </div>
        <div
          className="flex min-h-32 flex-col justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4"
          style={{ fontFamily: formatCssFontStack(draft.font) }}
        >
          <strong className="mb-2.5 text-sm">Rensaku typography preview</strong>
          <span className="mb-3 text-xs text-[var(--muted)]">
            Jujutsu Kaisen S01 E01 - Ryomen Sukuna
          </span>
          <small className="text-[10.5px] leading-[1.45] text-[var(--muted)]">
            Supports installed Windows fonts and Google Fonts URLs. Unavailable
            fonts use the fallback font.
          </small>
        </div>
      </div>
    </section>
  );
}

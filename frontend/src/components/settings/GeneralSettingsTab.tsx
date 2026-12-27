import * as Switch from "@radix-ui/react-switch";
import { Plus } from "lucide-react";
import { PolishedSelect } from "../PolishedSelect";
import type { AccentChoice, AppConfig } from "../../types/settings";
import { baseColorChoices, normalizeBaseColor } from "../../utils/baseColors";
export function GeneralSettingsTab({
  draft,
  fonts,
  accents,
  onChange,
  onAddFont,
  selectCollisionBoundary,
}: {
  draft: AppConfig;
  fonts: string[];
  accents: AccentChoice[];
  onChange: (v: AppConfig) => void;
  onAddFont: () => void;
  selectCollisionBoundary?: HTMLElement | null;
}) {
  const field =
    "grid min-w-0 gap-[5px] text-[11.5px] font-[550] text-[var(--secondary)]";
  const previewTimer = { current: 0 };
  const preview = (kind: "baseColor" | "accent", value: string) => {
    window.clearTimeout(previewTimer.current);
    previewTimer.current = window.setTimeout(() => {
      document.documentElement.dataset[kind] = value;
    }, 50);
  };
  const restorePreview = () => {
    window.clearTimeout(previewTimer.current);
    document.documentElement.dataset.baseColor = normalizeBaseColor(
      draft.baseColor,
    );
    document.documentElement.dataset.accent = draft.accent;
  };
  return (
    <section className="grid min-w-0 gap-4">
      <header>
        <h3 className="m-0 text-[15px] font-[650]">Appearance</h3>
        <p className="mt-1 mb-0 text-[11.5px] text-[var(--muted)]">
          Choose the mode, accent, installed font and sound feedback.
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
                onChange={(baseColor) =>
                  onChange({
                    ...draft,
                    baseColor: normalizeBaseColor(baseColor),
                  })
                }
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
              onChange={(accent) => onChange({ ...draft, accent })}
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
                className="relative! block! h-[22px]! min-h-[22px]! w-[38px]! min-w-[38px]! shrink-0! overflow-hidden! rounded-full! border! border-[var(--border)]! bg-[var(--surface-2)]! p-0! data-[state=checked]:border-[var(--accent)]! data-[state=checked]:bg-[var(--accent)]!"
                checked={draft.soundEffects}
                onCheckedChange={(soundEffects) =>
                  onChange({ ...draft, soundEffects })
                }
              >
                <Switch.Thumb className="absolute! top-[1px]! left-[1px]! block! h-[18px]! w-[18px]! rounded-full! bg-[var(--muted)]! transition-transform! duration-150! data-[state=checked]:translate-x-4! data-[state=checked]:bg-[var(--switch-thumb-on,var(--on-accent))]!" />
              </Switch.Root>
              <span className="text-xs">Sound Effects</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Switch.Root
                className="relative! block! h-[22px]! min-h-[22px]! w-[38px]! min-w-[38px]! shrink-0! overflow-hidden! rounded-full! border! border-[var(--border)]! bg-[var(--surface-2)]! p-0! data-[state=checked]:border-[var(--accent)]! data-[state=checked]:bg-[var(--accent)]!"
                checked={draft.updateNotifications}
                onCheckedChange={(updateNotifications) =>
                  onChange({ ...draft, updateNotifications })
                }
              >
                <Switch.Thumb className="absolute! top-[1px]! left-[1px]! block! h-[18px]! w-[18px]! rounded-full! bg-[var(--muted)]! transition-transform! duration-150! data-[state=checked]:translate-x-4! data-[state=checked]:bg-[var(--switch-thumb-on,var(--on-accent))]!" />
              </Switch.Root>
              <span className="text-xs">Update notifications</span>
            </div>
          </div>
        </div>
        <div
          className="flex min-h-32 flex-col justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4"
          style={{ fontFamily: `"${draft.font}", "Inter", sans-serif` }}
        >
          <strong className="mb-2.5 text-sm">Rensaku typography preview</strong>
          <span className="mb-3 text-xs text-[var(--muted)]">
            Jujutsu Kaisen S01 E01 - Ryomen Sukuna
          </span>
          <small className="text-[10.5px] leading-[1.45] text-[var(--muted)]">
            Fonts are loaded from Windows. A font that is not installed will use
            the fallback font.
          </small>
        </div>
      </div>
    </section>
  );
}

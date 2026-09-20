import * as Switch from "@radix-ui/react-switch";
import { RefreshCw, Plus } from "lucide-react";
import type { UpdateCheckState } from "../../types/updates";
import { PolishedSelect } from "../PolishedSelect";
import type { AccentChoice, AppConfig } from "../../types/settings";
export function GeneralSettingsTab({
  draft,
  fonts,
  accents,
  onChange,
  onAddFont,
  version,
  updateState,
  updateMessage,
  onCheckUpdates,
  selectCollisionBoundary,
}: {
  draft: AppConfig;
  fonts: string[];
  accents: AccentChoice[];
  onChange: (v: AppConfig) => void;
  onAddFont: () => void;
  version: string;
  updateState: UpdateCheckState;
  updateMessage: string;
  onCheckUpdates: () => void;
  selectCollisionBoundary?: HTMLElement | null;
}) {
  const field =
    "grid min-w-0 gap-[5px] text-[11.5px] font-[550] text-[var(--secondary)]";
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
          <label className={`${field} max-w-[220px]`}>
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
          <label className={`${field} max-w-[220px]`}>
            <span>Accent</span>
            <PolishedSelect
              value={draft.accent}
              options={accents}
              onChange={(accent) => onChange({ ...draft, accent })}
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
                collisionBoundary={selectCollisionBoundary}
              />
              <button
                type="button"
                className="inline-flex h-8 min-h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
                onClick={onAddFont}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Font
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Switch.Root
              className="relative! block! h-[22px]! min-h-[22px]! max-h-[22px]! w-[38px]! min-w-[38px]! max-w-[38px]! shrink-0! overflow-hidden! rounded-full! border! border-[var(--border)]! bg-[var(--surface-2)]! p-0! shadow-none! [box-sizing:border-box]! hover:transform-none! active:transform-none! data-[state=checked]:border-[var(--accent)]! data-[state=checked]:bg-[var(--accent)]!"
              checked={draft.soundEffects}
              onCheckedChange={(soundEffects) =>
                onChange({ ...draft, soundEffects })
              }
            >
              <Switch.Thumb className="absolute! top-[1px]! left-[1px]! block! h-[18px]! min-h-[18px]! w-[18px]! min-w-[18px]! rounded-full! bg-[var(--muted)]! shadow-[0_1px_2px_rgb(0_0_0/45%)]! transition-transform! duration-150! data-[state=unchecked]:translate-x-0! data-[state=checked]:translate-x-4! data-[state=checked]:bg-[color-mix(in_srgb,var(--on-accent)_72%,black)]!" />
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
              <Switch.Thumb className="absolute! top-[1px]! left-[1px]! block! h-[18px]! w-[18px]! rounded-full! bg-[var(--muted)]! transition-transform! duration-150! data-[state=checked]:translate-x-4! data-[state=checked]:bg-[var(--on-accent)]!" />
            </Switch.Root>
            <span className="text-xs">Update notifications</span>
          </div>
        </div>
        <div className="grid min-h-32 content-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
          <div>
            <strong className="text-sm">AniLoom updates</strong>
            <p className="mt-1 mb-0 text-[11px] text-[var(--muted)]">
              Current version: v{version}
            </p>
          </div>
          <div
            className={`text-[11px] ${updateState === "error" ? "text-[var(--danger)]" : updateState === "available" ? "text-[var(--success)]" : updateState === "checking" ? "text-[var(--accent)]" : "text-[var(--muted)]"}`}
          >
            {updateMessage || "Not checked"}
          </div>
          <button
            type="button"
            className="inline-flex! h-8! w-fit! items-center! gap-2! rounded-md! border! border-[var(--border)]! bg-[var(--panel)]! px-3! text-xs!"
            disabled={updateState === "checking"}
            onClick={onCheckUpdates}
          >
            <RefreshCw
              className={`h-3.5! w-3.5! ${updateState === "checking" ? "animate-spin" : ""}`}
            />
            {updateState === "checking" ? "Checking..." : "Check for updates"}
          </button>
        </div>
        <div
          className="flex min-h-32 flex-col justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4"
          style={{ fontFamily: `"${draft.font}", "Inter", sans-serif` }}
        >
          <strong className="mb-2.5 text-sm">AniLoom typography preview</strong>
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

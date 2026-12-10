import { EpisodeNumberInput } from "./EpisodeNumberInput";
import { SeasonSelect } from "./SeasonSelect";
import type { Hit, SeasonDetail } from "../types/metadata";

type SidebarEpisodeControlsProps = {
  season: number;
  seasons: SeasonDetail[];
  selectedShow: Hit | null;
  importedSeasonTotals: Record<number, number>;
  importedSeasonSelected: Record<number, number>;
  focusedHasImportedFiles: boolean;
  focusedFirstEpisode: number;
  firstEpisode: number;
  maxFirstEpisode: number;
  disabled: boolean;
  onSeasonChange: (season: number) => void;
  onFirstEpisodeChange: (episode: number) => void;
};

const fieldClass =
  "grid min-w-0 gap-[6px] text-[12px] font-[540] text-[var(--secondary)]";

export function SidebarEpisodeControls({
  season,
  seasons,
  selectedShow,
  importedSeasonTotals,
  importedSeasonSelected,
  focusedHasImportedFiles,
  focusedFirstEpisode,
  firstEpisode,
  maxFirstEpisode,
  disabled,
  onSeasonChange,
  onFirstEpisodeChange,
}: SidebarEpisodeControlsProps) {
  return (
    <>
      <hr className="my-[4px] w-full border-0 border-t border-[var(--border)]" />
      <div className="grid w-full min-w-0 grid-cols-1 gap-[12px] overflow-visible">
        <div className={fieldClass}>
          <span className="flex min-h-[16px] items-center justify-between gap-2">
            <span>Season</span>
            {Object.keys(importedSeasonTotals).length > 1 ? (
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] leading-none text-[var(--muted)]">
                {Object.keys(importedSeasonTotals).length} seasons imported
              </span>
            ) : null}
          </span>
          <SeasonSelect
            value={season}
            disabled={disabled}
            seasons={seasons}
            show={selectedShow}
            importedSeasonTotals={importedSeasonTotals}
            importedSeasonSelected={importedSeasonSelected}
            onChange={onSeasonChange}
          />
        </div>
        {Object.keys(importedSeasonTotals).length > 1 ? (
          <div
            className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-[9px] text-[12px] text-[var(--secondary)]"
            title={
              focusedHasImportedFiles
                ? `Derived from imported filenames for Season ${season}`
                : `Season ${season} has no imported files; metadata focus only`
            }
          >
            {focusedHasImportedFiles ? (
              <>
                <span className="grid min-w-0 gap-0.5 leading-4">
                  <span className="font-[540]">
                    Season {season} starts at episode
                  </span>
                  <small className="overflow-hidden text-ellipsis whitespace-nowrap text-[10px] leading-3 text-[var(--muted)]">
                    Derived from imported filenames
                  </small>
                </span>
                <output
                  aria-label={`Season ${season} starts at episode ${focusedFirstEpisode}`}
                  className="min-w-[34px] px-1 text-right text-[15px] font-semibold text-[var(--text)] [font-variant-numeric:tabular-nums]"
                >
                  {focusedFirstEpisode}
                </output>
              </>
            ) : (
              <span className="grid min-w-0 gap-0.5 leading-4">
                <span className="font-[540]">
                  No imported files for Season {season}
                </span>
                <small className="overflow-hidden text-ellipsis whitespace-nowrap text-[10px] leading-3 text-[var(--muted)]">
                  Metadata focus only; imported files are unchanged
                </small>
              </span>
            )}
          </div>
        ) : (
          <label className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-[7px] text-[12px] font-[540] text-[var(--secondary)]">
            <span className="min-w-0 leading-4">First episode</span>
            <EpisodeNumberInput
              value={firstEpisode}
              min={1}
              max={maxFirstEpisode}
              disabled={disabled}
              compact
              ariaLabel="First episode"
              title={
                disabled
                  ? "Add a folder to edit"
                  : `Maximum ${maxFirstEpisode} for the current files`
              }
              onChange={onFirstEpisodeChange}
            />
          </label>
        )}
      </div>
    </>
  );
}

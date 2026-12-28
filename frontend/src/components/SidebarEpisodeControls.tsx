import { EpisodeNumberInput } from "./EpisodeNumberInput";
import { PolishedSelect } from "./PolishedSelect";
import { SeasonSelect } from "./SeasonSelect";
import type { EpisodeGroupSummary, Hit, SeasonDetail } from "../types/metadata";
import {
  buildEpisodeGroupSelectOptions,
  episodeGroupSelectValue,
  normalizeEpisodeGroupSelection,
  type SeasonPartLabelMode,
} from "../utils/tmdbEpisodeGroups.js";
import {
  formatSidebarSeasonUnit,
  resolveMappedImportedCount,
} from "../utils/seasonSelector.js";

type SidebarEpisodeControlsProps = {
  season: number;
  seasons: SeasonDetail[];
  selectedShow: Hit | null;
  importedSeasonTotals: Record<number, number>;
  importedSeasonSelected: Record<number, number>;
  mappedSeasonLabels?: Record<number, string>;
  mappedSeasonHasFiles?: Record<number, boolean>;
  seasonPartLabelMode?: SeasonPartLabelMode;
  focusedHasImportedFiles: boolean;
  focusedFirstEpisode: number;
  firstEpisode: number;
  maxFirstEpisode: number;
  episodeGroups?: EpisodeGroupSummary[];
  episodeGroupId?: string;
  episodeGroupLoading?: boolean;
  originalSeasons?: SeasonDetail[];
  originalSpecialsCount?: number;
  disabled: boolean;
  onSeasonChange: (season: number) => void;
  onFirstEpisodeChange: (episode: number) => void;
  onEpisodeGroupChange?: (groupId: string) => void;
};

const fieldClass =
  "grid min-w-0 gap-[6px] text-[12px] font-[540] text-[var(--secondary)]";

export function SidebarEpisodeControls({
  season,
  seasons,
  selectedShow,
  importedSeasonTotals,
  importedSeasonSelected,
  mappedSeasonLabels,
  mappedSeasonHasFiles,
  seasonPartLabelMode = "season",
  focusedHasImportedFiles,
  focusedFirstEpisode,
  firstEpisode,
  maxFirstEpisode,
  episodeGroups = [],
  episodeGroupId = "",
  episodeGroupLoading = false,
  originalSeasons = [],
  originalSpecialsCount = 0,
  disabled,
  onSeasonChange,
  onFirstEpisodeChange,
  onEpisodeGroupChange,
}: SidebarEpisodeControlsProps) {
  const showEpisodeGroupSelect = Boolean(
    selectedShow?.provider === "TheMovieDB" &&
    episodeGroups.length > 0 &&
    onEpisodeGroupChange,
  );
  const unitLabel = formatSidebarSeasonUnit(seasonPartLabelMode);
  const seasonCounts = resolveMappedImportedCount(
    importedSeasonTotals,
    mappedSeasonHasFiles,
  );
  const seasonControlDisabled = disabled || episodeGroupLoading;
  return (
    <>
      <hr className="my-[4px] w-full border-0 border-t border-[var(--border)]" />
      <div className="grid w-full min-w-0 grid-cols-1 gap-[12px] overflow-visible">
        {showEpisodeGroupSelect ? (
          <div className={fieldClass}>
            <span className="flex min-h-[16px] items-center justify-between gap-2">
              <span>Season order</span>
              {episodeGroupLoading ? (
                <span className="text-[10.5px] text-[var(--muted)]">
                  Loading…
                </span>
              ) : null}
            </span>
            <PolishedSelect
              value={episodeGroupSelectValue(episodeGroupId)}
              disabled={disabled}
              placeholder="Original Seasons"
              ariaLabel="Season order"
              triggerLabelOnly
              options={buildEpisodeGroupSelectOptions(
                episodeGroups,
                originalSeasons,
                originalSpecialsCount,
              ).map((opt) => ({
                value: opt.value,
                group: opt.group,
                label: opt.displayName,
                detail: opt.metaDetail,
                title: opt.title,
                itemTitle: opt.itemTitle,
              }))}
              onChange={(nextValue) => {
                if (disabled) return;
                onEpisodeGroupChange?.(
                  normalizeEpisodeGroupSelection(nextValue),
                );
              }}
            />
          </div>
        ) : null}
        <div className={fieldClass}>
          <span className="flex min-h-[16px] items-center justify-between gap-2">
            <span>{unitLabel}</span>
            {seasonCounts.useMappedCount ? (
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] leading-none text-[var(--muted)]">
                {seasonCounts.displayCount} {unitLabel.toLowerCase()}s mapped
              </span>
            ) : Object.keys(importedSeasonTotals).length > 1 ? (
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] leading-none text-[var(--muted)]">
                {Object.keys(importedSeasonTotals).length} seasons imported
              </span>
            ) : null}
          </span>
          <SeasonSelect
            value={season}
            disabled={seasonControlDisabled}
            seasons={seasons}
            show={selectedShow}
            importedSeasonTotals={importedSeasonTotals}
            importedSeasonSelected={importedSeasonSelected}
            mappedSeasonLabels={mappedSeasonLabels}
            mappedSeasonHasFiles={mappedSeasonHasFiles}
            partLabelMode={seasonPartLabelMode}
            onChange={onSeasonChange}
          />
        </div>
        {seasonCounts.isMultiSeason ? (
          <div
            className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-[9px] text-[12px] text-[var(--secondary)]"
            title={
              focusedHasImportedFiles
                ? `Derived from imported filenames for ${unitLabel} ${season}`
                : `${unitLabel} ${season} has no imported files; metadata focus only`
            }
          >
            {focusedHasImportedFiles ? (
              <>
                <span className="grid min-w-0 gap-0.5 leading-4">
                  <span className="font-[540]">
                    {unitLabel} {season} starts at episode
                  </span>
                  <small className="overflow-hidden text-ellipsis whitespace-nowrap text-[10px] leading-3 text-[var(--muted)]">
                    Derived from imported filenames
                  </small>
                </span>
                <output
                  aria-label={`${unitLabel} ${season} starts at episode ${focusedFirstEpisode}`}
                  className="min-w-[34px] px-1 text-right text-[15px] font-semibold text-[var(--text)] [font-variant-numeric:tabular-nums]"
                >
                  {focusedFirstEpisode}
                </output>
              </>
            ) : (
              <span className="grid min-w-0 gap-0.5 leading-4">
                <span className="font-[540]">
                  No imported files for {unitLabel} {season}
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
              disabled={seasonControlDisabled}
              compact
              ariaLabel="First episode"
              title={
                disabled
                  ? "Add a folder to edit"
                  : episodeGroupLoading
                    ? "Updating season order…"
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

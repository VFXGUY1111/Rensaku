import { EpisodeNumberInput } from "./EpisodeNumberInput";
import { SeasonSelect } from "./SeasonSelect";
import type { Hit, SeasonDetail } from "../types/metadata";

type SidebarEpisodeControlsProps = {
  season: number;
  seasons: SeasonDetail[];
  selectedShow: Hit | null;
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
  firstEpisode,
  maxFirstEpisode,
  disabled,
  onSeasonChange,
  onFirstEpisodeChange,
}: SidebarEpisodeControlsProps) {
  return (
    <>
      <hr className="my-[4px] w-full border-0 border-t border-[var(--border)]" />
      <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_78px] items-end gap-[8px] overflow-visible">
        <div className={fieldClass}>
          <span className="flex min-h-[16px] items-center">Season</span>
          <SeasonSelect
            value={season}
            disabled={disabled}
            seasons={seasons}
            show={selectedShow}
            onChange={onSeasonChange}
          />
        </div>
        <label className={`${fieldClass} w-[78px] max-w-[78px]`}>
          <span className="flex min-h-[16px] items-center">First episode</span>
          <EpisodeNumberInput
            value={firstEpisode}
            min={1}
            max={maxFirstEpisode}
            disabled={disabled}
            title={
              disabled
                ? "Add a folder to edit"
                : `Maximum ${maxFirstEpisode} for the current files`
            }
            onChange={onFirstEpisodeChange}
          />
        </label>
      </div>
    </>
  );
}

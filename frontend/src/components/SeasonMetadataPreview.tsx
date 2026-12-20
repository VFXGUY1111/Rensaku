import { MetadataArtwork } from "./MetadataArtwork";
import {
  type Hit,
  type SeasonDetail,
  seasonDateSummary,
} from "../types/metadata";

type Props = { season: SeasonDetail; show: Hit };

export function SeasonMetadataPreview({ season, show }: Props) {
  const hasSeasonSummary = Boolean(season.summary?.trim());

  return (
    <aside className="box-border grid w-[365px] grid-cols-[76px_minmax(0,1fr)] gap-[14px] rounded-[11px] border border-[var(--border)] bg-[var(--panel)] p-[14px] text-[var(--text)] shadow-[0_20px_55px_rgb(0_0_0_/_55%),inset_0_1px_rgb(255_255_255_/_4%)]">
      <MetadataArtwork
        src={season.poster}
        fallbackSrc={show.poster}
        alt={`${show.title} season ${season.season} poster`}
        className="h-[108px] w-[76px]"
      />
      <div className="flex min-w-0 flex-col gap-[6px]">
        <strong className="text-[16px] leading-[20px]">
          {season.name || `Season ${season.season}`}
        </strong>
        <span className="text-[10.5px] leading-[14px] text-[var(--secondary)]">
          {seasonDateSummary(season)}
        </span>
        <span className="text-[10.5px] leading-[14px] text-[var(--secondary)]">
          {season.episodes > 0
            ? `${season.episodes} episode${season.episodes === 1 ? "" : "s"}`
            : season.episodeCountProvisional
              ? "Ongoing · Episode count unconfirmed"
              : "Episode count unavailable"}
        </span>
        <p className="mt-[2px] overflow-hidden text-[11px] leading-[16px] text-[var(--muted)] [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:3]">
          {hasSeasonSummary
            ? season.summary
            : "Season-specific summary unavailable."}
        </p>
        <small className="mt-auto overflow-hidden text-ellipsis whitespace-nowrap text-[9.5px] leading-[13px] text-[var(--secondary)]">
          {hasSeasonSummary ? "Season summary" : "Season artwork fallback"}
          {` · ${show.title} · Source: ${show.provider}`}
        </small>
      </div>
    </aside>
  );
}

import { MetadataArtwork } from "./MetadataArtwork";
import { type Hit, type SeasonDetail, seasonDateSummary } from "../types/metadata";

type Props = { season: SeasonDetail; show: Hit };

export function SeasonMetadataPreview({ season, show }: Props) {
  const hasSeasonSummary = Boolean(season.summary?.trim());

  return (
    <aside className="season-hover-card">
      <MetadataArtwork
        src={season.poster}
        fallbackSrc={show.poster}
        alt={`${show.title} season ${season.season} poster`}
        className="season-hover-poster"
      />
      <div className="season-hover-copy">
        <strong>{season.name || `Season ${season.season}`}</strong>
        <span>{seasonDateSummary(season)}</span>
        <span>{season.episodes} episode{season.episodes === 1 ? "" : "s"}</span>
        <p>{hasSeasonSummary ? season.summary : "Season-specific summary unavailable."}</p>
        <small>
          {hasSeasonSummary ? "Season summary" : "Season artwork fallback"}
          {` · ${show.title} · Source: ${show.provider}`}
        </small>
      </div>
    </aside>
  );
}

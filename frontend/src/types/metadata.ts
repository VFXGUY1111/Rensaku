export type Hit = {
  id: string;
  title: string;
  year: string;
  provider: string;
  poster?: string;
  summary?: string;
  contentType?: string;
  mediaType?: string;
  language?: string;
  genres?: string[];
  status?: string;
  premiered?: string;
  ended?: string;
  seasonCount?: number;
  episodeCount?: number;
  runtime?: number;
};

export type SeasonDetail = {
  id?: string;
  season: number;
  name?: string;
  title?: string;
  mediaType?: string;
  episodes: number;
  episodeCountProvisional?: boolean;
  absoluteVerified?: boolean;
  year?: string;
  premiered?: string;
  ended?: string;
  poster?: string;
  summary?: string;
};

export type EpisodeGroupSummary = {
  id: string;
  name: string;
  description?: string;
  type: number;
  typeLabel: string;
  groupCount: number;
  episodeCount: number;
  network?: string;
};

export type EpisodeGroupCatalog = {
  originalSeasons: SeasonDetail[];
  originalSpecialsCount?: number;
  groups: EpisodeGroupSummary[];
};

export function releaseSummary(hit: Hit) {
  const startYear = hit.premiered?.slice(0, 4) || hit.year || "";
  const endYear = hit.ended?.slice(0, 4) || "";
  const status = hit.status?.trim().toLowerCase() || "";

  if (endYear) return `${startYear || "Unknown"} to ${endYear} · Ended`;
  if (status === "running" || status === "in development") {
    return startYear
      ? `${startYear} to present · Running`
      : "Currently running";
  }
  if (status === "to be determined" || status === "upcoming") {
    return startYear ? `Premiering ${startYear} · Upcoming` : "Upcoming";
  }
  if (startYear && hit.status) return `${startYear} · ${hit.status}`;
  return startYear || hit.status || "";
}

export function productionSummary(hit: Hit) {
  const details: string[] = [];
  if (hit.seasonCount)
    details.push(
      `${hit.seasonCount} season${hit.seasonCount === 1 ? "" : "s"}`,
    );
  if (hit.episodeCount)
    details.push(
      `${hit.episodeCount} episode${hit.episodeCount === 1 ? "" : "s"}`,
    );
  else if (hit.provider === "AniDB" && hit.episodeCount === 0)
    details.push("Episodes TBC");
  if (hit.runtime) details.push(`${hit.runtime} min`);
  return details.join(" · ");
}

export function seasonDateSummary(season: SeasonDetail) {
  if (season.premiered && season.ended) {
    return `${season.premiered} to ${season.ended}`;
  }
  return season.premiered || season.ended || season.year || "Date unavailable";
}

import { Calendar, Clock, ExternalLink, Film, Tv } from "lucide-react";
import { useMemo } from "react";
import { BrowserOpenURL } from "../../wailsjs/wailsjs/runtime/runtime";
import type { metadata } from "../../wailsjs/wailsjs/go/models";
import {
  filterVerifiedStreamingEpisodes,
  formatDateRange,
  formatEpisodeDuration,
  formatEpisodesCoverage,
  formatNextAiringSummary,
  formatUnixDate,
  formatUnixUTCTimestamp,
  parseStreamingEpisodeTitle,
  safeShowHttpsUrl,
} from "../../utils/showDetails.js";

type Props = {
  details: metadata.ShowDetails;
};

export function ShowDetailsEpisodesTab({ details }: Props) {
  const streamingEpisodes = useMemo(
    () => filterVerifiedStreamingEpisodes(details),
    [details],
  );
  const airingSchedule = details.airingSchedule ?? [];

  const airDateByEpisode = useMemo(() => {
    const map = new Map<number, { date: string; timestamp: string }>();
    for (const node of airingSchedule) {
      if (node.episode > 0 && node.airingAt > 0) {
        const date = formatUnixDate(node.airingAt);
        if (date) {
          map.set(node.episode, {
            date,
            timestamp: formatUnixUTCTimestamp(node.airingAt),
          });
        }
      }
    }
    return map;
  }, [airingSchedule]);

  const nextAiring = useMemo(
    () => formatNextAiringSummary(details.nextAiring),
    [details.nextAiring],
  );

  const streamingSites = useMemo(() => {
    const sites = streamingEpisodes
      .map((ep) => ep.site?.trim())
      .filter((site): site is string => Boolean(site));
    return Array.from(new Set(sites));
  }, [streamingEpisodes]);

  const airedRange = formatDateRange(details.startDate, details.endDate);
  const coverage = useMemo(
    () =>
      formatEpisodesCoverage(
        details.episodes,
        streamingEpisodes.length,
        airingSchedule.length,
      ),
    [details.episodes, streamingEpisodes.length, airingSchedule.length],
  );

  const formattedNextAiringDate = useMemo(() => {
    if (!nextAiring) return "";
    try {
      return new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }).format(new Date(nextAiring.airingAtIso));
    } catch {
      return nextAiring.airingAtIso.slice(0, 10);
    }
  }, [nextAiring]);

  return (
    <div className="flex flex-col gap-5">
      {nextAiring ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--accent)_42%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 shrink-0 text-[color-mix(in_srgb,var(--accent)_78%,var(--text))]" />
            <div className="flex flex-col gap-0.5">
              <strong className="text-[12.5px] font-[650] text-[var(--text)]">
                Next Airing: Episode {nextAiring.episode} in{" "}
                {nextAiring.countdown}
              </strong>
              {formattedNextAiringDate ? (
                <span className="text-[11.5px] text-[var(--secondary)] tabular-nums">
                  Scheduled for {formattedNextAiringDate}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Clean Structured Release Summary Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10.5px] font-[600] tracking-[0.05em] text-[var(--muted)] uppercase">
              Total Episodes
            </span>
            <strong className="text-[13px] font-[650] text-[var(--text)] tabular-nums">
              {details.episodes ? details.episodes : "Unconfirmed"}
            </strong>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="text-[10.5px] font-[600] tracking-[0.05em] text-[var(--muted)] uppercase">
              Runtime
            </span>
            <strong className="text-[13px] font-[650] text-[var(--text)] tabular-nums">
              {formatEpisodeDuration(
                details.duration,
                details.format,
                details.episodes,
              ) || "Unavailable"}
            </strong>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="text-[10.5px] font-[600] tracking-[0.05em] text-[var(--muted)] uppercase">
              Broadcast Window
            </span>
            <strong className="text-[13px] font-[650] text-[var(--text)] tabular-nums">
              {airedRange || "Unavailable"}
            </strong>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="text-[10.5px] font-[600] tracking-[0.05em] text-[var(--muted)] uppercase">
              Episode Source
            </span>
            <strong className="text-[13px] font-[650] text-[var(--text)]">
              {streamingSites.length
                ? `${streamingSites.join(", ")} (AniList)`
                : airingSchedule.length > 0
                  ? "AniList Airing Schedule"
                  : "AniList"}
            </strong>
          </div>
        </div>

        <p className="border-t border-[var(--border)] pt-2.5 text-[11.5px] leading-[1.45] text-[var(--muted)]">
          {coverage.summaryNote}
        </p>
      </div>

      {/* Streaming Episodes Grid with Verified Air Date + Runtime */}
      {streamingEpisodes.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
            {coverage.streamingTitle}
          </h3>

          <div className="grid gap-3 md:grid-cols-2">
            {streamingEpisodes.map((ep, idx) => {
              const parsed = parseStreamingEpisodeTitle(ep.title);
              const thumbUrl = safeShowHttpsUrl(ep.thumbnail);
              const watchUrl = safeShowHttpsUrl(ep.url);
              const airDate =
                parsed.episodeNumber !== null
                  ? airDateByEpisode.get(parsed.episodeNumber)
                  : undefined;

              const cardBody = (
                <>
                  <div className="relative flex aspect-video w-[142px] shrink-0 items-center justify-center overflow-hidden rounded-md border border-[var(--border)] bg-[var(--panel)] max-[520px]:w-[112px]">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Tv className="h-5 w-5 text-[var(--muted)]" />
                    )}
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      {parsed.episodeLabel ? (
                        <span className="sd-episode-badge">
                          {parsed.episodeLabel}
                        </span>
                      ) : (
                        <span className="text-[10px] font-[600] tracking-[0.04em] text-[var(--muted)] uppercase">
                          Streaming Entry
                        </span>
                      )}
                      {watchUrl ? (
                        <ExternalLink className="h-3 w-3 shrink-0 text-[var(--muted)]" />
                      ) : null}
                    </div>

                    <strong
                      className="line-clamp-2 text-[12.5px] leading-[1.35] font-[600] text-[var(--text)]"
                      title={parsed.rawTitle}
                    >
                      {parsed.title}
                    </strong>

                    <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--muted)] tabular-nums">
                      {airDate ? (
                        <span
                          className="inline-flex items-center gap-1 text-[var(--secondary)]"
                          title={airDate.timestamp}
                        >
                          <Calendar className="h-3 w-3 text-[var(--muted)]" />
                          {airDate.date} UTC
                        </span>
                      ) : null}
                      {airDate && details.duration ? (
                        <span aria-hidden="true">·</span>
                      ) : null}
                      {details.duration ? (
                        <span>{details.duration} min</span>
                      ) : null}
                      {(airDate || details.duration) && ep.site ? (
                        <span aria-hidden="true">·</span>
                      ) : null}
                      {ep.site ? <span>{ep.site}</span> : null}
                    </div>
                  </div>
                </>
              );

              if (watchUrl) {
                return (
                  <button
                    key={`${parsed.rawTitle}-${idx}`}
                    type="button"
                    onClick={() => BrowserOpenURL(watchUrl)}
                    className="sd-card-btn items-stretch gap-3"
                  >
                    {cardBody}
                  </button>
                );
              }

              return (
                <div
                  key={`${parsed.rawTitle}-${idx}`}
                  className="flex items-stretch gap-3 rounded-[9px] border border-[var(--border)] bg-[var(--surface)] p-2.5"
                >
                  {cardBody}
                </div>
              );
            })}
          </div>
        </section>
      ) : airingSchedule.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
            {coverage.scheduleTitle}
          </h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {airingSchedule.map((node) => (
              <div
                key={node.episode}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-[12px] tabular-nums"
              >
                <span className="font-[600] text-[var(--text)]">
                  Episode {node.episode}
                </span>
                <span
                  className="text-[var(--secondary)]"
                  title={formatUnixUTCTimestamp(node.airingAt)}
                >
                  {formatUnixDate(node.airingAt)} UTC
                  {details.duration ? ` · ${details.duration} min` : ""}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div className="flex max-w-[680px] items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <Film className="mt-0.5 h-5 w-5 shrink-0 text-[var(--muted)]" />
          <div className="flex flex-col gap-1.5">
            <h3 className="text-[13.5px] font-[650] text-[var(--text)]">
              No Episode Entries Listed on AniList
            </h3>
            <p className="text-[12px] leading-[1.55] text-[var(--muted)]">
              Use Rensaku&apos;s{" "}
              <strong className="text-[var(--secondary)]">
                Load episode titles
              </strong>{" "}
              controls in the sidebar when matching and naming local files.
              Browsing Show Details never modifies selected metadata, focused
              season, imported files, or Undo state.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

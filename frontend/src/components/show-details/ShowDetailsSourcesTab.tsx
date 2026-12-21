import { ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";
import { BrowserOpenURL } from "../../wailsjs/wailsjs/runtime/runtime";
import type { metadata } from "../../wailsjs/wailsjs/go/models";
import {
  categorizeExternalLinks,
  formatExternalLinkQualifier,
  formatRankingParts,
  formatWatchStatusLabel,
  safeShowHttpsUrl,
  sortStatusDistribution,
} from "../../utils/showDetails.js";

type Props = {
  details: metadata.ShowDetails;
};

const STATUS_COLORS: Record<string, string> = {
  COMPLETED: "color-mix(in srgb, #22c55e 78%, var(--accent))",
  CURRENT: "var(--accent)",
  WATCHING: "var(--accent)",
  PLANNING: "color-mix(in srgb, #60a5fa 75%, var(--secondary))",
  PLAN_TO_WATCH: "color-mix(in srgb, #60a5fa 75%, var(--secondary))",
  PAUSED: "color-mix(in srgb, #f59e0b 80%, var(--secondary))",
  ON_HOLD: "color-mix(in srgb, #f59e0b 80%, var(--secondary))",
  DROPPED: "color-mix(in srgb, #ef4444 76%, var(--secondary))",
  REPEATING: "color-mix(in srgb, #a855f7 74%, var(--secondary))",
};

export function ShowDetailsSourcesTab({ details }: Props) {
  const scores = details.scoreDistribution ?? [];
  const statuses = useMemo(
    () => sortStatusDistribution(details.statusDistribution),
    [details.statusDistribution],
  );
  const rankings = details.rankings ?? [];
  const linkGroups = useMemo(
    () => categorizeExternalLinks(details.links),
    [details.links],
  );
  const streamingAndCommunity = useMemo(
    () => [...linkGroups.streaming, ...linkGroups.other],
    [linkGroups.streaming, linkGroups.other],
  );

  const [inspectedScore, setInspectedScore] =
    useState<metadata.ShowScoreBucket | null>(null);
  const maxScoreCount = useMemo(
    () => scores.reduce((max, b) => Math.max(max, b.amount), 0),
    [scores],
  );
  const totalScoreVotes = useMemo(
    () => scores.reduce((sum, b) => sum + b.amount, 0),
    [scores],
  );
  const totalStatusCount = useMemo(
    () => statuses.reduce((sum, b) => sum + b.amount, 0),
    [statuses],
  );

  const providerName = details.provider || "AniList";
  const isAniList = providerName.toLowerCase() === "anilist";
  const isMyAnimeList = providerName.toLowerCase() === "myanimelist";
  const isTMDB = providerName.toLowerCase() === "themoviedb";
  const isTVDB = providerName.toLowerCase() === "thetvdb";
  const isOMDb = providerName.toLowerCase() === "omdb";
  const isAniDB = providerName.toLowerCase() === "anidb";
  const hasEndorsementInLicenseNote = /endorsed/i.test(
    details.attribution?.licenseNote || "",
  );
  const hasExternalLinks =
    linkGroups.official.length > 0 || streamingAndCommunity.length > 0;
  const showScoreSection = isAniList || scores.length > 0;
  const showStatusSection = isAniList || statuses.length > 0;
  const showRankingsSection = isAniList || rankings.length > 0;
  const showExternalSection =
    isAniList || rankings.length > 0 || hasExternalLinks;
  const providerUrl = safeShowHttpsUrl(details.url);
  const attribution = details.attribution;
  const malUrl =
    !isMyAnimeList && details.idMal && details.idMal > 0
      ? `https://myanimelist.net/anime/${details.idMal}`
      : undefined;

  return (
    <div className="flex flex-col gap-5">
      {scores.length > 0 || statuses.length > 0 ? (
        <div
          className={
            showScoreSection && showStatusSection
              ? "grid gap-5 md:grid-cols-2"
              : "grid gap-5"
          }
        >
          {showScoreSection ? (
            <section className="flex flex-col gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
                  Score Distribution
                </h3>
                <span
                  aria-live="polite"
                  className={`text-[11.5px] font-[600] tabular-nums ${
                    inspectedScore
                      ? "text-[var(--secondary)]"
                      : "text-[var(--muted)]"
                  }`}
                >
                  {inspectedScore ? (
                    <>
                      Score {inspectedScore.score}:{" "}
                      <strong className="font-[650] text-[var(--text)]">
                        {inspectedScore.amount.toLocaleString()}
                      </strong>
                      {totalScoreVotes > 0
                        ? ` (${Math.round((inspectedScore.amount / totalScoreVotes) * 100)}%)`
                        : ""}
                    </>
                  ) : details.score ? (
                    <>
                      Avg {details.score}%
                      {details.meanScore ? ` · Mean ${details.meanScore}%` : ""}
                    </>
                  ) : null}
                </span>
              </div>
              {scores.length > 0 && maxScoreCount > 0 ? (
                <div
                  role="list"
                  aria-label="Community score distribution"
                  className="grid h-[126px] items-end gap-1.5 pt-2 tabular-nums"
                  style={{
                    gridTemplateColumns: `repeat(${scores.length}, minmax(0, 1fr))`,
                  }}
                >
                  {scores.map((bucket) => {
                    const pct = Math.max(
                      6,
                      Math.round((bucket.amount / maxScoreCount) * 100),
                    );
                    const sharePct =
                      totalScoreVotes > 0
                        ? Math.round((bucket.amount / totalScoreVotes) * 100)
                        : null;
                    const barLabel = `Score ${bucket.score}: ${bucket.amount.toLocaleString()} user${bucket.amount === 1 ? "" : "s"}${sharePct !== null ? ` (${sharePct}%)` : ""}`;
                    return (
                      <div
                        key={bucket.score}
                        role="listitem"
                        tabIndex={0}
                        aria-label={barLabel}
                        title={barLabel}
                        onMouseEnter={() => setInspectedScore(bucket)}
                        onMouseLeave={() =>
                          setInspectedScore((cur) =>
                            cur?.score === bucket.score ? null : cur,
                          )
                        }
                        onFocus={() => setInspectedScore(bucket)}
                        onBlur={() =>
                          setInspectedScore((cur) =>
                            cur?.score === bucket.score ? null : cur,
                          )
                        }
                        className="flex h-full flex-col items-center justify-end gap-1.5 rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <div className="flex w-full flex-1 items-end">
                          <div
                            aria-hidden="true"
                            className="w-full rounded-t-[4px]"
                            style={{
                              height: `${pct}%`,
                              background:
                                "color-mix(in srgb, var(--accent) 72%, var(--surface))",
                            }}
                          />
                        </div>
                        <span
                          aria-hidden="true"
                          className="text-[10px] font-[600] text-[var(--muted)]"
                        >
                          {bucket.score}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--muted)]">
                  No score distribution available.
                </p>
              )}
            </section>
          ) : null}

          {showStatusSection ? (
            <section className="flex flex-col gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
                  Status Distribution
                </h3>
                {totalStatusCount > 0 ? (
                  <span className="text-[11.5px] font-[600] text-[var(--muted)] tabular-nums">
                    {totalStatusCount.toLocaleString()} total
                  </span>
                ) : null}
              </div>
              {statuses.length > 0 && totalStatusCount > 0 ? (
                <div className="flex flex-col gap-3">
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--panel)]">
                    {statuses.map((bucket) => {
                      const widthPct = (bucket.amount / totalStatusCount) * 100;
                      if (widthPct <= 0) return null;
                      return (
                        <div
                          key={bucket.status}
                          title={`${formatWatchStatusLabel(bucket.status)}: ${bucket.amount.toLocaleString()}`}
                          style={{
                            width: `${widthPct}%`,
                            background:
                              STATUS_COLORS[bucket.status.toUpperCase()] ||
                              "var(--secondary)",
                          }}
                        />
                      );
                    })}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11.5px] tabular-nums">
                    {statuses.map((bucket) => {
                      const pct = Math.round(
                        (bucket.amount / totalStatusCount) * 100,
                      );
                      return (
                        <div
                          key={bucket.status}
                          className="flex items-center justify-between gap-2"
                        >
                          <dt className="flex items-center gap-1.5 text-[var(--secondary)]">
                            <span
                              className="inline-block h-2 w-2 shrink-0 rounded-full"
                              style={{
                                background:
                                  STATUS_COLORS[bucket.status.toUpperCase()] ||
                                  "var(--secondary)",
                              }}
                            />
                            <span className="truncate">
                              {formatWatchStatusLabel(bucket.status)}
                            </span>
                          </dt>
                          <dd className="font-[600] text-[var(--text)]">
                            {bucket.amount.toLocaleString()}{" "}
                            <span className="font-[400] text-[var(--muted)]">
                              ({pct}%)
                            </span>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </div>
              ) : (
                <p className="text-[12px] text-[var(--muted)]">
                  No status distribution available.
                </p>
              )}
            </section>
          ) : null}
        </div>
      ) : null}

      <div
        className={
          showExternalSection ? "grid gap-5 md:grid-cols-2" : "grid gap-5"
        }
      >
        <section className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
              Data Attribution
            </h3>
            {isTMDB ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL("https://www.themoviedb.org")}
                title="Open TheMovieDB"
                aria-label="Open TheMovieDB"
                className="inline-flex shrink-0 items-center rounded border border-transparent bg-transparent p-0.5 opacity-90 hover:opacity-100"
              >
                <img
                  src="/provider-logos/tmdb_short.svg"
                  alt="TMDB"
                  className="h-4 w-auto"
                />
              </button>
            ) : null}
          </div>
          <p className="text-[12.5px] leading-[1.55] text-[var(--secondary)]">
            Metadata shown in this window is provided by{" "}
            <strong className="text-[var(--text)]">{providerName}</strong> (ID{" "}
            <code>{details.id}</code>
            {!isMyAnimeList && details.idMal ? (
              <>
                {" "}
                · MyAnimeList ID <code>{details.idMal}</code>
              </>
            ) : null}
            {details.externalIds?.imdb ? (
              <>
                {" "}
                · IMDb <code>{details.externalIds.imdb}</code>
              </>
            ) : null}
            {details.externalIds?.thetvdb ? (
              <>
                {" "}
                · TheTVDB <code>{details.externalIds.thetvdb}</code>
              </>
            ) : null}
            {details.externalIds?.wikidata ? (
              <>
                {" "}
                · Wikidata <code>{details.externalIds.wikidata}</code>
              </>
            ) : null}
            ).
          </p>
          {attribution?.licenseNote ? (
            <p className="text-[11.5px] leading-[1.5] text-[var(--secondary)]">
              {attribution.licenseNote}
            </p>
          ) : null}
          {!hasEndorsementInLicenseNote || isOMDb ? (
            <p className="text-[11.5px] leading-[1.5] text-[var(--muted)]">
              Rensaku is an independent open-source project and is not
              affiliated with or endorsed by {providerName} or any metadata
              provider.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 pt-1">
            {providerUrl ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL(providerUrl)}
                className="sd-chip-btn"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                View {providerName} entry
              </button>
            ) : null}
            {isTMDB ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL("https://www.themoviedb.org")}
                className="sd-chip-btn"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                TheMovieDB
              </button>
            ) : null}
            {isTVDB ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL("https://thetvdb.com")}
                className="sd-chip-btn"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                TheTVDB.com
              </button>
            ) : null}
            {isOMDb ? (
              <>
                <button
                  type="button"
                  onClick={() => BrowserOpenURL("https://www.omdbapi.com/")}
                  className="sd-chip-btn"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  OMDb API
                </button>
                <button
                  type="button"
                  onClick={() =>
                    BrowserOpenURL(
                      "https://creativecommons.org/licenses/by-nc/4.0/",
                    )
                  }
                  className="sd-chip-btn"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  CC BY-NC 4.0
                </button>
              </>
            ) : null}
            {isAniDB ? (
              <>
                <button
                  type="button"
                  onClick={() => BrowserOpenURL("https://anidb.net/")}
                  className="sd-chip-btn"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  AniDB.net
                </button>
                <button
                  type="button"
                  onClick={() =>
                    BrowserOpenURL(
                      "https://creativecommons.org/licenses/by-nc-sa/4.0/",
                    )
                  }
                  className="sd-chip-btn"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  CC BY-NC-SA 4.0
                </button>
              </>
            ) : null}
            {malUrl ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL(malUrl)}
                className="sd-chip-btn"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                View MyAnimeList entry
              </button>
            ) : null}
          </div>
        </section>

        {showExternalSection ? (
          <section className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
              {showRankingsSection && (isAniList || hasExternalLinks)
                ? "Rankings & External Resources"
                : showRankingsSection
                  ? `${providerName} Rankings`
                  : "External Resources"}
            </h3>
            {showRankingsSection ? (
              rankings.length > 0 ? (
                <div className="flex flex-col gap-2 tabular-nums">
                  {rankings.map((rk, idx) => {
                    const { headline, scope } = formatRankingParts(rk);
                    return (
                      <div
                        key={`${rk.type}-${rk.rank}-${rk.year ?? 0}-${rk.season ?? ""}-${idx}`}
                        className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-2 text-[12px] last:border-b-0 last:pb-0"
                      >
                        <span className="font-[600] text-[var(--text)]">
                          {headline}
                        </span>
                        <span className="text-right text-[11.5px] text-[var(--muted)]">
                          {scope || rk.context || ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[12px] text-[var(--muted)]">
                  No {providerName} rankings recorded.
                </p>
              )
            ) : null}

            {linkGroups.official.length > 0 ? (
              <div
                className={`flex flex-col gap-2 ${showRankingsSection ? "border-t border-[var(--border)] pt-3" : ""}`}
              >
                <span className="text-[10.5px] font-[600] text-[var(--muted)] uppercase">
                  Official &amp; Info
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {linkGroups.official.map((lk) => {
                    const qualifier = formatExternalLinkQualifier(
                      lk,
                      linkGroups.official,
                    );
                    return (
                      <button
                        key={`${lk.site}-${lk.url}`}
                        type="button"
                        title={lk.url}
                        onClick={() => BrowserOpenURL(lk.url)}
                        className="sd-chip-btn"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>{lk.site}</span>
                        {qualifier ? (
                          <span className="text-[10px] text-[var(--muted)]">
                            ({qualifier})
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {streamingAndCommunity.length > 0 ? (
              <div
                className={`flex flex-col gap-2 ${showRankingsSection || linkGroups.official.length > 0 ? "border-t border-[var(--border)] pt-3" : ""}`}
              >
                <span className="text-[10.5px] font-[600] text-[var(--muted)] uppercase">
                  Streaming &amp; Community
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {streamingAndCommunity.map((lk) => {
                    const qualifier = formatExternalLinkQualifier(
                      lk,
                      streamingAndCommunity,
                    );
                    return (
                      <button
                        key={`${lk.site}-${lk.url}`}
                        type="button"
                        title={lk.url}
                        onClick={() => BrowserOpenURL(lk.url)}
                        className="sd-chip-btn"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>{lk.site}</span>
                        {qualifier ? (
                          <span className="text-[10px] text-[var(--muted)]">
                            ({qualifier})
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}

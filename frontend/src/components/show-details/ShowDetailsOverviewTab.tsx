import { ExternalLink, ShieldAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { MetadataArtwork } from "../MetadataArtwork";
import { ShowPersonAvatar } from "./ShowDetailsPeopleTabs";
import { BrowserOpenURL } from "../../wailsjs/wailsjs/runtime/runtime";
import type { metadata } from "../../wailsjs/wailsjs/go/models";
import {
  formatSeasonOverviewEpisodeLabel,
  categorizeExternalLinks,
  formatCountryOfOrigin,
  formatDateRange,
  formatEpisodeDuration,
  formatRankingSummary,
  formatShowEnumLabel,
  formatShowSeasonYear,
  partitionAndSortRelations,
  safeShowHttpsUrl,
  selectVisibleTags,
  splitSynopsisContent,
  splitSynopsisParagraphs,
} from "../../utils/showDetails.js";

type Props = {
  details: metadata.ShowDetails;
  onNavigateAnime: (id: string, title: string) => void;
  onSelectSeason?: (season: number) => void;
  onSelectTab: (tab: "related" | "characters" | "sources" | "episodes") => void;
};

export function ShowDetailsOverviewTab({
  details,
  onNavigateAnime,
  onSelectSeason,
  onSelectTab,
}: Props) {
  const [showFullSynopsis, setShowFullSynopsis] = useState(false);
  const [showSpoilerTags, setShowSpoilerTags] = useState(false);
  const [showAllSafeTags, setShowAllSafeTags] = useState(false);

  const synopsis = useMemo(
    () => splitSynopsisContent(details.description),
    [details.description],
  );
  const visibleBody =
    synopsis.shouldCollapse && !showFullSynopsis
      ? synopsis.previewParagraphs
      : synopsis.body;

  const tagState = useMemo(
    () =>
      selectVisibleTags(
        details.tags,
        showSpoilerTags,
        showAllSafeTags ? (details.tags?.length ?? 0) : 18,
      ),
    [details.tags, showSpoilerTags, showAllSafeTags],
  );

  const { anime: animeRelations } = useMemo(
    () => partitionAndSortRelations(details.related),
    [details.related],
  );

  const linkGroups = useMemo(
    () => categorizeExternalLinks(details.links),
    [details.links],
  );

  const formatLabel = formatShowEnumLabel(details.format);
  const statusLabel = formatShowEnumLabel(details.status);
  const seasonLabel = formatShowSeasonYear(
    details.season,
    details.seasonYear,
    details.startDate,
  );
  const airedLabel = formatDateRange(details.startDate, details.endDate);
  const sourceLabel = formatShowEnumLabel(details.source);
  const originLabel = formatCountryOfOrigin(details.countryOfOrigin);
  const providerUrl = safeShowHttpsUrl(details.url);
  const providerName = details.provider || "AniList";
  const isAniList = providerName.toLowerCase() === "anilist";
  const isMyAnimeList = providerName.toLowerCase() === "myanimelist";
  const seasons = details.seasons ?? [];
  const networks = details.networks ?? [];
  const confirmedEpisodesCount = seasons.reduce(
    (sum, s) => sum + (s.episodeCount || 0),
    0,
  );
  const episodesSummaryText = details.episodes
    ? String(details.episodes)
    : confirmedEpisodesCount > 0
      ? `${confirmedEpisodesCount}+`
      : "Unknown";
  const malUrl =
    !isMyAnimeList && details.idMal && details.idMal > 0
      ? `https://myanimelist.net/anime/${details.idMal}`
      : undefined;
  const backgroundParagraphs = useMemo(
    () => splitSynopsisParagraphs(details.background),
    [details.background],
  );

  const featuredCast = details.featuredCharacters ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.72fr)_minmax(275px,1fr)] lg:items-start">
      <div className="flex min-w-0 flex-col gap-6">
        <section className="flex flex-col gap-2.5">
          <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
            Synopsis
          </h3>
          {visibleBody.length || synopsis.notes.length ? (
            <div className="flex max-w-[68ch] flex-col gap-3 text-[13.5px] leading-[1.68] text-[var(--text)]">
              {visibleBody.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
              {synopsis.shouldCollapse ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowFullSynopsis((v) => !v)}
                    className="sd-link-btn"
                  >
                    {showFullSynopsis ? "Show less" : "Read more"}
                  </button>
                </div>
              ) : null}
              {(!synopsis.shouldCollapse || showFullSynopsis) &&
              synopsis.notes.length > 0 ? (
                <div className="flex flex-col gap-1 pt-0.5 text-[12px] leading-[1.55] text-[var(--muted)]">
                  {synopsis.notes.map((note, idx) => (
                    <p key={idx}>{note}</p>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-[13px] text-[var(--muted)]">
              No synopsis is available for this entry.
            </p>
          )}
        </section>

        {backgroundParagraphs.length > 0 ? (
          <section className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-5">
            <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
              Background
            </h3>
            <div className="flex max-w-[68ch] flex-col gap-3 text-[13px] leading-[1.64] text-[var(--secondary)]">
              {backgroundParagraphs.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
          </section>
        ) : null}

        {featuredCast.length > 0 ? (
          <section className="flex flex-col gap-3 border-t border-[var(--border)] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
                Main Cast
              </h3>
              <button
                type="button"
                onClick={() => onSelectTab("characters")}
                className="sd-link-btn"
              >
                View all characters →
              </button>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {featuredCast.slice(0, 6).map((person) => {
                const va = person.voiceActors?.[0];
                return (
                  <div
                    key={person.id}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 max-[520px]:grid-cols-1"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <ShowPersonAvatar
                        src={person.image}
                        alt={person.name}
                        className="h-[48px]! w-[34px]!"
                        iconClassName="h-4 w-4"
                      />
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <strong
                          className="truncate text-[12px] font-[600] text-[var(--text)]"
                          title={person.name}
                        >
                          {person.name}
                        </strong>
                        {person.role ? (
                          <span className="text-[10.5px] text-[var(--muted)]">
                            {formatShowEnumLabel(person.role)}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {va ? (
                      <div className="flex min-w-0 items-center justify-end gap-2 border-l border-[var(--border)] pl-2 text-right max-[520px]:justify-start max-[520px]:border-t max-[520px]:border-l-0 max-[520px]:pt-2 max-[520px]:pl-0 max-[520px]:text-left">
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <strong
                            className="truncate text-[11.5px] font-[550] text-[var(--text)]"
                            title={va.name}
                          >
                            {va.name}
                          </strong>
                          <span className="text-[10px] text-[var(--muted)]">
                            {va.performerLabel || "Japanese VA"}
                          </span>
                        </div>
                        <ShowPersonAvatar
                          src={va.image}
                          alt={va.name}
                          className="h-[48px]! w-[34px]!"
                          iconClassName="h-4 w-4"
                        />
                      </div>
                    ) : (
                      <div className="grid place-items-center border-l border-[var(--border)] pl-2 text-[10.5px] text-[var(--muted)] max-[520px]:border-t max-[520px]:border-l-0 max-[520px]:pt-2 max-[520px]:pl-0">
                        No JP VA listed
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {details.genres?.length ? (
          <section className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-5">
            <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
              Genres
            </h3>
            <div className="flex flex-wrap gap-2">
              {details.genres.map((genre) => (
                <span
                  key={genre}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[12px] font-[550] text-[var(--text)]"
                >
                  {genre}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        {seasons.length > 0 ? (
          <section className="flex flex-col gap-3 border-t border-[var(--border)] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
                Seasons ({seasons.length})
              </h3>
              <button
                type="button"
                onClick={() => onSelectTab("episodes")}
                className="sd-link-btn"
              >
                View episodes →
              </button>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {seasons.map((s) => (
                <button
                  key={s.id || s.season}
                  type="button"
                  onClick={() =>
                    onSelectSeason
                      ? onSelectSeason(s.season)
                      : onSelectTab("episodes")
                  }
                  className="sd-card-btn items-center gap-3"
                >
                  <MetadataArtwork
                    src={
                      safeShowHttpsUrl(s.poster) ||
                      safeShowHttpsUrl(details.poster)
                    }
                    alt=""
                    className="h-[58px]! w-[40px]!"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {s.season > 0 &&
                    s.name &&
                    !/^season\s+0*\d+\b/i.test(s.name.trim()) ? (
                      <span className="text-[10px] font-[650] tracking-[0.06em] text-[color-mix(in_srgb,var(--accent)_78%,var(--text))] uppercase">
                        Season {s.season}
                      </span>
                    ) : null}
                    <strong className="truncate text-[12.5px] font-[600] text-[var(--text)]">
                      {s.name || `Season ${s.season}`}
                    </strong>
                    <small className="text-[11px] text-[var(--muted)] tabular-nums">
                      {[
                        formatSeasonOverviewEpisodeLabel(s, details),
                        formatDateRange(s.premiereDate, s.endDate),
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Click to inspect episodes"}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {isAniList || (details.tags?.length ?? 0) > 0 ? (
          <section className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
                Tags
              </h3>
              {tagState.spoilerCount > 0 ? (
                <button
                  type="button"
                  aria-pressed={showSpoilerTags}
                  onClick={() => setShowSpoilerTags((v) => !v)}
                  className="sd-pill-btn"
                >
                  <ShieldAlert className="h-3 w-3" />
                  {showSpoilerTags
                    ? "Hide spoiler tags"
                    : `Show ${tagState.spoilerCount} spoiler tag${tagState.spoilerCount === 1 ? "" : "s"}`}
                </button>
              ) : null}
            </div>

            {tagState.visible.length > 0 ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {tagState.visible.map((tag) => (
                    <span
                      key={`${tag.name}-${tag.isSpoiler ? "spoiler" : "safe"}`}
                      title={
                        tag.category
                          ? `${tag.category}${tag.rank ? ` · ${tag.rank}%` : ""}`
                          : tag.rank
                            ? `${tag.rank}%`
                            : tag.name
                      }
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11.5px] ${
                        tag.isSpoiler
                          ? "border-[#df575766] bg-[#df575714] text-[color-mix(in_srgb,#df5757_80%,var(--text))]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--secondary)]"
                      }`}
                    >
                      {tag.isSpoiler ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-[700] tracking-[0.04em] uppercase">
                          <ShieldAlert className="h-3 w-3" />
                          Spoiler
                        </span>
                      ) : null}
                      <span>{tag.name}</span>
                      {tag.rank ? (
                        <span className="text-[10px] text-[var(--muted)] tabular-nums">
                          {tag.rank}%
                        </span>
                      ) : null}
                    </span>
                  ))}
                </div>
                {tagState.hiddenSafeCount > 0 ? (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowAllSafeTags(true)}
                      className="sd-link-btn"
                    >
                      Show {tagState.hiddenSafeCount} more tag
                      {tagState.hiddenSafeCount === 1 ? "" : "s"}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : tagState.spoilerCount > 0 ? (
              <p className="text-[12px] text-[var(--muted)]">
                All {tagState.spoilerCount} tag
                {tagState.spoilerCount === 1 ? " is" : "s are"} marked as
                spoilers and hidden by default.
              </p>
            ) : (
              <p className="text-[12px] text-[var(--muted)]">
                No tags available.
              </p>
            )}
          </section>
        ) : null}

        {animeRelations.length > 0 ? (
          <section className="flex flex-col gap-3 border-t border-[var(--border)] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
                Related in Franchise
              </h3>
              <button
                type="button"
                onClick={() => onSelectTab("related")}
                className="sd-link-btn"
              >
                View all ({details.related.length}) →
              </button>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {animeRelations.slice(0, 4).map((item) => (
                <button
                  key={`${item.relation}-${item.id}`}
                  type="button"
                  onClick={() => onNavigateAnime(item.id, item.title)}
                  className="sd-card-btn items-center gap-3"
                >
                  <MetadataArtwork
                    src={safeShowHttpsUrl(item.poster)}
                    alt=""
                    className="h-[60px]! w-[42px]!"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[10px] font-[650] tracking-[0.06em] text-[color-mix(in_srgb,var(--accent)_78%,var(--text))] uppercase">
                      {formatShowEnumLabel(item.relation)}
                    </span>
                    <strong className="truncate text-[12.5px] font-[600] text-[var(--text)]">
                      {item.title}
                    </strong>
                    <small className="text-[11px] text-[var(--muted)] tabular-nums">
                      {[
                        formatShowEnumLabel(item.format),
                        item.seasonYear || "",
                        item.episodes ? `${item.episodes} ep` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <aside className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <section className="flex flex-col gap-2.5">
          <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
            Release Details
          </h3>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5 text-[12px] leading-[1.48] tabular-nums">
            <dt className="text-[var(--muted)]">Format</dt>
            <dd className="text-right font-[550] text-[var(--text)]">
              {formatLabel || "Unavailable"}
            </dd>

            <dt className="text-[var(--muted)]">Status</dt>
            <dd className="text-right font-[550] text-[var(--text)]">
              {statusLabel || "Unavailable"}
            </dd>

            <dt className="text-[var(--muted)]">
              {details.season ? "Season" : "Year"}
            </dt>
            <dd className="text-right font-[550] text-[var(--text)]">
              {seasonLabel || "Unavailable"}
            </dd>

            <dt className="text-[var(--muted)]">
              {details.format?.toUpperCase() === "MOVIE" ? "Released" : "Aired"}
            </dt>
            <dd className="text-right font-[550] text-[var(--text)]">
              {airedLabel || "Unavailable"}
            </dd>

            {details.format?.toUpperCase() !== "MOVIE" ? (
              <>
                <dt className="text-[var(--muted)]">Episodes</dt>
                <dd className="text-right font-[550] text-[var(--text)]">
                  {episodesSummaryText}
                </dd>
              </>
            ) : null}

            <dt className="text-[var(--muted)]">Duration</dt>
            <dd className="text-right font-[550] text-[var(--text)]">
              {formatEpisodeDuration(
                details.duration,
                details.format,
                details.episodes,
              ) || "Unavailable"}
            </dd>

            {sourceLabel ? (
              <>
                <dt className="text-[var(--muted)]">Source</dt>
                <dd className="text-right font-[550] text-[var(--text)]">
                  {sourceLabel}
                </dd>
              </>
            ) : null}
            {details.schedule ? (
              <>
                <dt className="text-[var(--muted)]">Schedule</dt>
                <dd className="text-right font-[550] text-[var(--text)]">
                  {details.schedule}
                </dd>
              </>
            ) : null}

            {originLabel ? (
              <>
                <dt className="text-[var(--muted)]">Origin</dt>
                <dd className="text-right font-[550] text-[var(--text)]">
                  {originLabel}
                </dd>
              </>
            ) : null}

            {details.meanScore ? (
              <>
                <dt className="text-[var(--muted)]">Mean Score</dt>
                <dd className="text-right font-[550] text-[var(--text)]">
                  {details.meanScore}%
                </dd>
              </>
            ) : null}

            {details.rating ? (
              <>
                <dt className="text-[var(--muted)]">Rating</dt>
                <dd className="text-right font-[550] text-[var(--text)]">
                  {details.rating}
                </dd>
              </>
            ) : null}

            {details.scoringUsers ? (
              <>
                <dt className="text-[var(--muted)]">Scored By</dt>
                <dd className="text-right font-[550] text-[var(--text)]">
                  {details.scoringUsers.toLocaleString()} users
                </dd>
              </>
            ) : null}
          </dl>
        </section>

        {networks.length > 0 ? (
          <section className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-4">
            <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
              Network
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {networks.map((net) => (
                <span
                  key={net}
                  className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[11.5px] font-[550] text-[var(--text)]"
                >
                  {net}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        {isAniList || (details.studios?.length ?? 0) > 0 ? (
          <section className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-4">
            <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
              Main Studios
            </h3>
            {details.studios?.length ? (
              <div className="flex flex-wrap gap-1.5">
                {details.studios.map((studio) => (
                  <span
                    key={studio}
                    className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[11.5px] font-[550] text-[var(--text)]"
                  >
                    {studio}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-[var(--muted)]">
                No main studio listed.
              </p>
            )}
            {details.producers?.length ? (
              <div className="flex flex-col gap-1 pt-1">
                <span className="text-[10.5px] font-[600] text-[var(--muted)]">
                  Producers
                </span>
                <p className="text-[11.5px] leading-[1.5] text-[var(--secondary)]">
                  {details.producers.slice(0, 6).join(" · ")}
                </p>
              </div>
            ) : null}
          </section>
        ) : null}

        {details.englishTitle ||
        details.romajiTitle ||
        details.nativeTitle ||
        (details.synonyms?.length ?? 0) > 0 ? (
          <section className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-4">
            <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
              Titles
            </h3>
            <dl className="flex flex-col gap-2.5 text-[11.5px] leading-[1.45]">
              {details.englishTitle ? (
                <div className="flex flex-col gap-0.5">
                  <dt className="text-[10.5px] text-[var(--muted)]">English</dt>
                  <dd className="font-[550] text-[var(--text)]">
                    {details.englishTitle}
                  </dd>
                </div>
              ) : null}
              {details.romajiTitle ? (
                <div className="flex flex-col gap-0.5">
                  <dt className="text-[10.5px] text-[var(--muted)]">Romaji</dt>
                  <dd className="font-[550] text-[var(--text)]">
                    {details.romajiTitle}
                  </dd>
                </div>
              ) : null}
              {details.nativeTitle ? (
                <div className="flex flex-col gap-0.5">
                  <dt className="text-[10.5px] text-[var(--muted)]">
                    {isAniList ? "Japanese / Native" : "Original / Native"}
                  </dt>
                  <dd className="font-[550] text-[var(--text)]">
                    {details.nativeTitle}
                  </dd>
                </div>
              ) : null}
              {details.synonyms?.length ? (
                <div className="flex flex-col gap-0.5">
                  <dt className="text-[10.5px] text-[var(--muted)]">
                    Synonyms
                  </dt>
                  <dd className="text-[var(--secondary)]">
                    {details.synonyms.slice(0, 4).join(" · ")}
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>
        ) : null}

        {details.rankings?.length ? (
          <section className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
                {providerName} Rankings
              </h3>
              {details.rankings.length > 3 ? (
                <button
                  type="button"
                  onClick={() => onSelectTab("sources")}
                  className="sd-link-btn"
                >
                  All ({details.rankings.length})
                </button>
              ) : null}
            </div>
            <ul className="flex flex-col gap-2 p-0 text-[11.5px] leading-[1.45] text-[var(--secondary)] tabular-nums">
              {details.rankings.slice(0, 3).map((rk, idx) => (
                <li
                  key={`${rk.type}-${rk.rank}-${rk.year ?? 0}-${rk.season ?? ""}-${idx}`}
                  className="list-none font-[550]"
                >
                  {formatRankingSummary(rk)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
              Links
            </h3>
            {details.links?.length > 4 ? (
              <button
                type="button"
                onClick={() => onSelectTab("sources")}
                className="sd-link-btn"
              >
                All links ({details.links.length})
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {providerUrl ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL(providerUrl)}
                className="sd-chip-btn"
              >
                <ExternalLink className="h-3 w-3" />
                {providerName}
              </button>
            ) : null}
            {malUrl ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL(malUrl)}
                className="sd-chip-btn"
              >
                <ExternalLink className="h-3 w-3" />
                MyAnimeList
              </button>
            ) : null}
            {[...linkGroups.official, ...linkGroups.streaming]
              .slice(0, 4)
              .map((lk) => (
                <button
                  key={`${lk.site}-${lk.url}`}
                  type="button"
                  onClick={() => BrowserOpenURL(lk.url)}
                  className="sd-chip-btn"
                >
                  <ExternalLink className="h-3 w-3" />
                  {lk.site}
                </button>
              ))}
          </div>
        </section>
      </aside>
    </div>
  );
}

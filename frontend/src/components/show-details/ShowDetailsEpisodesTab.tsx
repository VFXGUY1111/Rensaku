import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Film,
  LoaderCircle,
  RefreshCw,
  Star,
  Tv,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { MetadataArtwork } from "../MetadataArtwork";
import { BrowserOpenURL } from "../../wailsjs/wailsjs/runtime/runtime";
import type { metadata } from "../../wailsjs/wailsjs/go/models";
import {
  resolveNativeEpisodesDisplayState,
  filterVerifiedStreamingEpisodes,
  formatDateRange,
  formatDisplayDate,
  formatEpisodeDuration,
  formatEpisodesCoverage,
  formatNextAiringSummary,
  hasReachedEpisodesPageLimit,
  nextEpisodesPageToLoad,
  formatUnixDate,
  formatUnixUTCTimestamp,
  parseStreamingEpisodeTitle,
  safeShowHttpsUrl,
  resolveSeasonPillBadge,
  resolveSeasonSummaryEpisodeText,
  showSectionSupported,
  type EpisodesSeasonState,
} from "../../utils/showDetails.js";
import {
  buildCanonicalEpisodeDisplayMap,
  buildEpisodeGroupSelectOptions,
  episodeGroupSelectValue,
  normalizeEpisodeGroupSelection,
  resolveEpisodeGroupCardBadges,
  showEpisodesSeasonCacheKey,
} from "../../utils/tmdbEpisodeGroups.js";
import {
  formatQuickJumpSeasonLabel,
  resolveHorizontalScrollMetrics,
  resolveHorizontalStepScrollLeft,
  resolveRevealScrollPosition,
  resolveTablistKeyNavigation,
  resolveTablistWheelScrollLeft,
  shouldShowSeasonQuickJump,
} from "../../utils/seasonSelector.js";

type Props = {
  details: metadata.ShowDetails;
  selectedSeason?: number;
  episodesState?: EpisodesSeasonState<metadata.ShowEpisode>;
  episodesBySeason?: Record<string, EpisodesSeasonState<metadata.ShowEpisode>>;
  episodesRequestExpected?: boolean;
  originalSeasons?: metadata.ShowSeasonSummary[];
  originalSpecialsCount?: number;
  resolvedEpisodeGroupsById?: Record<string, metadata.ShowEpisodeGroupDetails>;
  selectedEpisodeGroupId?: string;
  episodeGroupLoading?: boolean;
  awaitingEpisodeGroup?: boolean;
  onSelectEpisodeGroup?: (groupId: string) => void;
  onSelectSeason?: (season: number) => void;
  onLoadMoreEpisodes?: (nextPage: number) => void;
  onRetryEpisodes?: () => void;
};

export function ShowDetailsEpisodesTab({
  details,
  selectedSeason = 0,
  episodesState,
  episodesBySeason,
  episodesRequestExpected = false,
  originalSeasons = details.seasons,
  originalSpecialsCount = details.specialsCount ?? 0,
  resolvedEpisodeGroupsById,
  selectedEpisodeGroupId = "",
  episodeGroupLoading = false,
  awaitingEpisodeGroup = false,
  onSelectEpisodeGroup,
  onSelectSeason,
  onLoadMoreEpisodes,
  onRetryEpisodes,
}: Props) {
  const episodeGroups = details.episodeGroups ?? [];
  const episodeGroupOptions = useMemo(
    () =>
      buildEpisodeGroupSelectOptions(
        episodeGroups,
        originalSeasons?.map((s) => ({
          season: s.season,
          episodeCount: s.episodeCount,
        })),
        originalSpecialsCount,
        resolvedEpisodeGroupsById,
      ),
    [
      episodeGroups,
      originalSeasons,
      originalSpecialsCount,
      resolvedEpisodeGroupsById,
    ],
  );
  const groupedOptionBuckets = useMemo(() => {
    const canonical = episodeGroupOptions.filter(
      (opt) => opt.group === "Canonical",
    );
    const otherGroups = new Map<string, typeof episodeGroupOptions>();
    for (const opt of episodeGroupOptions) {
      if (opt.group === "Canonical") continue;
      const list = otherGroups.get(opt.group) ?? [];
      list.push(opt);
      otherGroups.set(opt.group, list);
    }
    return { canonical, otherGroups: Array.from(otherGroups.entries()) };
  }, [episodeGroupOptions]);
  const tabBaseId = useId();
  const tabPanelId = `${tabBaseId}-episodes-panel`;
  const anidbTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const seasonTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const seasonTablistRef = useRef<HTMLDivElement | null>(null);
  const isAniList = details.provider.toLowerCase() === "anilist";
  const seasons = useMemo(() => details.seasons ?? [], [details.seasons]);
  const hasActiveEpisodeGroup = Boolean(
    normalizeEpisodeGroupSelection(selectedEpisodeGroupId),
  );
  const activeEpisodeGroupIdClean = normalizeEpisodeGroupSelection(
    selectedEpisodeGroupId,
  );
  const canonicalDisplayMap = useMemo(() => {
    if (!hasActiveEpisodeGroup) return null;
    const resolved = resolvedEpisodeGroupsById?.[activeEpisodeGroupIdClean];
    return resolved
      ? buildCanonicalEpisodeDisplayMap(resolved, originalSeasons)
      : null;
  }, [
    hasActiveEpisodeGroup,
    resolvedEpisodeGroupsById,
    activeEpisodeGroupIdClean,
    originalSeasons,
  ]);
  const activeSeasonSummary = useMemo(
    () => seasons.find((s) => s.season === selectedSeason),
    [seasons, selectedSeason],
  );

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

  const episodesSupported =
    !isAniList && showSectionSupported(details, "episodes");
  const {
    isLoading: isEpisodesLoading,
    hasError: hasEpisodesError,
    hasEpisodes: hasNativeEpisodes,
    showEmpty: showEmptyEpisodes,
  } = resolveNativeEpisodesDisplayState({
    isAniList,
    episodesSupported,
    episodesState,
    episodesRequestExpected,
  });
  const shouldScheduleSpinner = isEpisodesLoading && !hasNativeEpisodes;
  const [showDelayedSpinner, setShowDelayedSpinner] = useState(false);

  useEffect(() => {
    setShowDelayedSpinner(false);
    if (!shouldScheduleSpinner) return;
    const timerId = window.setTimeout(() => {
      setShowDelayedSpinner(true);
    }, 350);
    return () => window.clearTimeout(timerId);
  }, [
    shouldScheduleSpinner,
    selectedSeason,
    activeEpisodeGroupIdClean,
    details.provider,
    details.id,
  ]);

  const [showDelayedGroupSpinner, setShowDelayedGroupSpinner] = useState(false);

  useEffect(() => {
    setShowDelayedGroupSpinner(false);
    if (!episodeGroupLoading) return;
    const timerId = window.setTimeout(() => {
      setShowDelayedGroupSpinner(true);
    }, 350);
    return () => window.clearTimeout(timerId);
  }, [
    episodeGroupLoading,
    activeEpisodeGroupIdClean,
    details.provider,
    details.id,
  ]);

  const [seasonScrollMetrics, setSeasonScrollMetrics] = useState({
    isOverflowing: false,
    canScrollLeft: false,
    canScrollRight: false,
    maxScroll: 0,
  });

  const syncSeasonScrollMetrics = () => {
    const rail = seasonTablistRef.current;
    if (!rail) {
      setSeasonScrollMetrics((prev) =>
        prev.isOverflowing ||
        prev.canScrollLeft ||
        prev.canScrollRight ||
        prev.maxScroll !== 0
          ? {
              isOverflowing: false,
              canScrollLeft: false,
              canScrollRight: false,
              maxScroll: 0,
            }
          : prev,
      );
      return;
    }
    const next = resolveHorizontalScrollMetrics({
      scrollLeft: rail.scrollLeft,
      clientWidth: rail.clientWidth,
      scrollWidth: rail.scrollWidth,
    });
    setSeasonScrollMetrics((prev) =>
      prev.isOverflowing === next.isOverflowing &&
      prev.canScrollLeft === next.canScrollLeft &&
      prev.canScrollRight === next.canScrollRight &&
      prev.maxScroll === next.maxScroll
        ? prev
        : next,
    );
  };

  const revealSeasonTabAtIndex = (idx: number) => {
    const rail = seasonTablistRef.current;
    const tabEl = seasonTabRefs.current[idx];
    if (!rail || !tabEl) return;
    const railRect = rail.getBoundingClientRect();
    const tabRect = tabEl.getBoundingClientRect();
    const nextScrollLeft = resolveRevealScrollPosition({
      scrollOffset: rail.scrollLeft,
      viewportSize: rail.clientWidth,
      contentSize: rail.scrollWidth,
      itemStart: tabRect.left - railRect.left + rail.scrollLeft,
      itemSize: tabRect.width,
      padding: 10,
    });
    if (nextScrollLeft !== null) {
      rail.scrollLeft = nextScrollLeft;
      syncSeasonScrollMetrics();
    }
  };

  useEffect(() => {
    if (isAniList || seasons.length === 0) {
      syncSeasonScrollMetrics();
      return;
    }
    const rail = seasonTablistRef.current;
    if (!rail) return;
    syncSeasonScrollMetrics();
    const frameId = window.requestAnimationFrame(syncSeasonScrollMetrics);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(syncSeasonScrollMetrics);
      observer.observe(rail);
    }
    const onWheel = (event: WheelEvent) => {
      const nextScroll = resolveTablistWheelScrollLeft({
        scrollLeft: rail.scrollLeft,
        clientWidth: rail.clientWidth,
        scrollWidth: rail.scrollWidth,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
      });
      if (nextScroll === null) return;
      event.preventDefault();
      rail.scrollLeft = nextScroll;
      syncSeasonScrollMetrics();
    };
    rail.addEventListener("scroll", syncSeasonScrollMetrics, { passive: true });
    rail.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.cancelAnimationFrame(frameId);
      observer?.disconnect();
      rail.removeEventListener("scroll", syncSeasonScrollMetrics);
      rail.removeEventListener("wheel", onWheel);
    };
  }, [
    isAniList,
    seasons,
    activeEpisodeGroupIdClean,
    details.provider,
    details.id,
  ]);

  useEffect(() => {
    if (isAniList || seasons.length === 0) return;
    const activeIdx = seasons.findIndex(
      (item) => item.season === selectedSeason,
    );
    if (activeIdx < 0) return;
    const frameId = window.requestAnimationFrame(() => {
      revealSeasonTabAtIndex(activeIdx);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [
    isAniList,
    seasons,
    selectedSeason,
    activeEpisodeGroupIdClean,
    details.provider,
    details.id,
  ]);

  if (!isAniList) {
    const isMyAnimeList = details.provider.toLowerCase() === "myanimelist";
    const isKitsu = details.provider.toLowerCase() === "kitsu";
    const isTVDB = details.provider.toLowerCase() === "thetvdb";
    const isOMDb = details.provider.toLowerCase() === "omdb";
    const isAniDB = details.provider.toLowerCase() === "anidb";
    const isPaginatedEpisodes = isKitsu || isTVDB || isAniDB;
    const malEntryUrl = safeShowHttpsUrl(details.url);
    const providerEntryUrl = safeShowHttpsUrl(details.url);
    const nativeEpisodes = episodesState?.items ?? [];
    const totalPaginatedEpisodes = isTVDB
      ? Number(episodesState?.total || 0)
      : isAniDB
        ? Number(episodesState?.total || 0) ||
          (selectedSeason === 0
            ? Number(details.specialsCount || 0)
            : Number(details.episodes || 0))
        : details.episodes && details.episodes > 0
          ? details.episodes
          : Number(episodesState?.total || 0);
    const nextEpisodePage = isPaginatedEpisodes
      ? nextEpisodesPageToLoad(episodesState)
      : null;
    const reachedPageLimit =
      isPaginatedEpisodes &&
      hasReachedEpisodesPageLimit(episodesState, totalPaginatedEpisodes);

    const nativeEpisodeCountText = isAniDB
      ? selectedSeason === 0
        ? Number(episodesState?.total || 0) > 0
          ? String(episodesState?.total ?? 0)
          : Number(details.specialsCount || 0) > 0
            ? String(details.specialsCount)
            : episodesState?.status === "ready"
              ? String(nativeEpisodes.length)
              : "Unavailable"
        : details.episodes && details.episodes > 0
          ? String(details.episodes)
          : Number(episodesState?.total || 0) > 0
            ? String(episodesState?.total ?? 0)
            : episodesState?.status === "ready"
              ? String(nativeEpisodes.length)
              : "Unknown"
      : isKitsu && !activeSeasonSummary
        ? totalPaginatedEpisodes > 0
          ? String(totalPaginatedEpisodes)
          : episodesState?.status === "ready"
            ? String(nativeEpisodes.length)
            : "Unknown"
        : (isTVDB || isOMDb) && activeSeasonSummary
          ? Number(episodesState?.total || 0) > 0
            ? String(episodesState?.total ?? 0)
            : episodesState?.status === "ready"
              ? String(nativeEpisodes.length)
              : episodesState?.status === "error"
                ? "Unavailable"
                : episodesRequestExpected || episodesState?.status === "loading"
                  ? "Loading…"
                  : "Unavailable"
          : !episodesSupported && !activeSeasonSummary
            ? details.episodes && details.episodes > 0
              ? String(details.episodes)
              : "Unknown"
            : awaitingEpisodeGroup
              ? "—"
              : resolveSeasonSummaryEpisodeText(
                  details,
                  activeSeasonSummary,
                  episodesState,
                  undefined,
                  episodesRequestExpected,
                );
    const seasonTitle = isAniDB
      ? selectedSeason === 0
        ? "Specials"
        : "Episodes"
      : activeSeasonSummary?.name?.trim()
        ? activeSeasonSummary.name
        : selectedSeason > 0
          ? `Season ${selectedSeason}`
          : "Episodes";
    const seasonAired = formatDateRange(
      activeSeasonSummary?.premiereDate,
      activeSeasonSummary?.endDate,
    );
    const showAniDBTablist =
      isAniDB &&
      seasons.length === 0 &&
      (details.specialsCount ?? 0) > 0 &&
      details.attribution?.sections?.episodes?.note !== "specials-only";
    const anidbTabs = showAniDBTablist
      ? [
          {
            season: 1,
            label: "Episodes",
            count:
              details.episodes && details.episodes > 0
                ? details.episodes
                : Number(
                    episodesBySeason?.[showEpisodesSeasonCacheKey("", 1)]
                      ?.total || 0,
                  ),
          },
          {
            season: 0,
            label: "Specials",
            count: details.specialsCount ?? 0,
          },
        ]
      : [];
    const showSeasonTablist = seasons.length > 0;
    const hasTablist = showAniDBTablist || showSeasonTablist;
    const anidbActiveIndex = Math.max(
      0,
      anidbTabs.findIndex((item) => item.season === selectedSeason),
    );
    const seasonActiveIndex = Math.max(
      0,
      seasons.findIndex((item) => item.season === selectedSeason),
    );
    const activeTabId = showSeasonTablist
      ? `${tabBaseId}-season-tab-${seasons[seasonActiveIndex].season}`
      : showAniDBTablist
        ? `${tabBaseId}-anidb-tab-${anidbTabs[anidbActiveIndex].season}`
        : undefined;
    seasonTabRefs.current.length = seasons.length;
    const resolveSeasonTabBadgeLabel = (item: metadata.ShowSeasonSummary) => {
      const cachedSeason =
        episodesBySeason?.[
          showEpisodesSeasonCacheKey(selectedEpisodeGroupId, item.season)
        ];
      const badgeInfo = resolveSeasonPillBadge(details, item, cachedSeason);
      return (isTVDB || isOMDb) &&
        !hasActiveEpisodeGroup &&
        (cachedSeason?.status === "ready" ||
          cachedSeason?.status === "loading" ||
          cachedSeason?.status === "error") &&
        Number(cachedSeason?.total || 0) > 0
        ? String(cachedSeason?.total ?? 0)
        : badgeInfo.label;
    };
    const scrollSeasonRail = (direction: "left" | "right") => {
      const rail = seasonTablistRef.current;
      if (!rail) return;
      const nextLeft = resolveHorizontalStepScrollLeft({
        scrollLeft: rail.scrollLeft,
        clientWidth: rail.clientWidth,
        scrollWidth: rail.scrollWidth,
        direction,
      });
      const prefersReduced =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (typeof rail.scrollTo === "function") {
        rail.scrollTo({
          left: nextLeft,
          behavior: prefersReduced ? "auto" : "smooth",
        });
      } else {
        rail.scrollLeft = nextLeft;
      }
    };

    return (
      <div className="flex flex-col gap-5">
        {nextAiring ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--accent)_42%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Clock className="h-4 w-4 shrink-0 text-[var(--accent-icon)]" />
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

        {episodeGroups.length > 0 && onSelectEpisodeGroup ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
            <span className="inline-flex items-center gap-2 text-[11.5px] font-[600] text-[var(--secondary)]">
              <span>Season order</span>
              {showDelayedGroupSpinner ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[var(--accent-icon)] motion-reduce:animate-none" />
              ) : null}
            </span>
            <div className="relative max-w-full min-w-[220px]">
              <select
                aria-label="Show Details season order"
                aria-busy={episodeGroupLoading || undefined}
                value={episodeGroupSelectValue(selectedEpisodeGroupId)}
                onChange={(event) =>
                  onSelectEpisodeGroup(
                    normalizeEpisodeGroupSelection(event.target.value),
                  )
                }
                className="peer h-[30px]! w-full! appearance-none! rounded-[6px]! border! border-[var(--border)]! bg-[var(--panel)]! py-0! pr-8! pl-2.5! text-[12px]! text-[var(--text)]! focus:border-[var(--accent)]! focus:outline-none! disabled:cursor-not-allowed! disabled:opacity-55!"
              >
                {groupedOptionBuckets.canonical.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                {groupedOptionBuckets.otherGroups.map(([grp, opts]) => (
                  <optgroup key={grp} label={grp}>
                    {opts.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)] peer-disabled:opacity-55"
              />
            </div>
          </div>
        ) : null}

        {showAniDBTablist ? (
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Select release episodes"
          >
            {anidbTabs.map((item, idx) => {
              const active = item.season === selectedSeason;
              return (
                <button
                  key={item.label}
                  ref={(el) => {
                    anidbTabRefs.current[idx] = el;
                  }}
                  id={`${tabBaseId}-anidb-tab-${item.season}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={tabPanelId}
                  tabIndex={idx === anidbActiveIndex ? 0 : -1}
                  onKeyDown={(event) => {
                    const nextIndex = resolveTablistKeyNavigation(
                      event.key,
                      idx,
                      anidbTabs.length,
                    );
                    if (nextIndex === null) return;
                    event.preventDefault();
                    anidbTabRefs.current[nextIndex]?.focus();
                  }}
                  onClick={() => onSelectSeason?.(item.season)}
                  className={`sd-season-tab inline-flex! h-[30px]! items-center! gap-1.5! rounded-lg! border! px-3! text-[12px]! font-[600]! tabular-nums! ${
                    active
                      ? "border-[var(--accent)]! bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))]! text-[var(--text)]!"
                      : "border-[var(--border)]! bg-[var(--surface)]! text-[var(--secondary)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]!"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.count > 0 ? (
                    <span className="text-[10.5px] text-[var(--muted)]">
                      ({item.count})
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {showSeasonTablist ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {seasonScrollMetrics.isOverflowing ? (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Scroll seasons left"
                  disabled={!seasonScrollMetrics.canScrollLeft}
                  onClick={() => scrollSeasonRail("left")}
                  className="sd-season-scroll-btn"
                >
                  <ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <div
                ref={seasonTablistRef}
                className={`sd-season-tablist flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto ${awaitingEpisodeGroup ? "opacity-60" : ""}`}
                role="tablist"
                aria-label="Select season"
              >
                {seasons.map((item, idx) => {
                  const active = item.season === selectedSeason;
                  const pillBadgeLabel = resolveSeasonTabBadgeLabel(item);
                  return (
                    <button
                      key={item.id || item.season}
                      ref={(el) => {
                        seasonTabRefs.current[idx] = el;
                      }}
                      id={`${tabBaseId}-season-tab-${item.season}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={tabPanelId}
                      tabIndex={idx === seasonActiveIndex ? 0 : -1}
                      title={
                        hasActiveEpisodeGroup && item.name?.trim()
                          ? item.name.trim()
                          : undefined
                      }
                      onKeyDown={(event) => {
                        const nextIndex = resolveTablistKeyNavigation(
                          event.key,
                          idx,
                          seasons.length,
                        );
                        if (nextIndex === null) return;
                        event.preventDefault();
                        seasonTabRefs.current[nextIndex]?.focus({
                          preventScroll: true,
                        });
                        revealSeasonTabAtIndex(nextIndex);
                      }}
                      onClick={() => onSelectSeason?.(item.season)}
                      className={`sd-season-tab inline-flex! h-[30px]! max-w-full! shrink-0! items-center! gap-1.5! rounded-lg! border! px-3! text-[12px]! font-[600]! tabular-nums! ${
                        active
                          ? "border-[var(--accent)]! bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))]! text-[var(--text)]!"
                          : "border-[var(--border)]! bg-[var(--surface)]! text-[var(--secondary)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]!"
                      }`}
                    >
                      <span className="max-w-[240px] truncate">
                        {isTVDB && !hasActiveEpisodeGroup && item.season === 0
                          ? item.name?.trim() || "Specials"
                          : hasActiveEpisodeGroup && item.name?.trim()
                            ? item.name.trim()
                            : `Season ${item.season}`}
                      </span>
                      {pillBadgeLabel ? (
                        <span className="shrink-0 text-[10.5px] text-[var(--muted)]">
                          ({pillBadgeLabel})
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              {seasonScrollMetrics.isOverflowing ? (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Scroll seasons right"
                  disabled={!seasonScrollMetrics.canScrollRight}
                  onClick={() => scrollSeasonRail("right")}
                  className="sd-season-scroll-btn"
                >
                  <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            {shouldShowSeasonQuickJump(seasons.length) ? (
              <div className="relative max-w-full min-w-[164px] shrink-0">
                <select
                  aria-label="Jump to season"
                  value={String(
                    seasons[seasonActiveIndex]?.season ?? selectedSeason,
                  )}
                  onChange={(event) =>
                    onSelectSeason?.(Number(event.target.value))
                  }
                  className="peer h-[30px]! w-full! appearance-none! rounded-[6px]! border! border-[var(--border)]! bg-[var(--panel)]! py-0! pr-8! pl-2.5! text-[12px]! text-[var(--text)]! focus:border-[var(--accent)]! focus:outline-none!"
                >
                  {seasons.map((item) => {
                    const badgeLabel = resolveSeasonTabBadgeLabel(item);
                    return (
                      <option key={item.id || item.season} value={item.season}>
                        {formatQuickJumpSeasonLabel(item, {
                          isTVDB,
                          hasActiveEpisodeGroup,
                          badgeLabel,
                        })}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]"
                />
              </div>
            ) : null}
          </div>
        ) : null}

        <div
          id={hasTablist ? tabPanelId : undefined}
          role={hasTablist ? "tabpanel" : undefined}
          aria-labelledby={activeTabId}
          className="flex flex-col gap-5"
        >
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-[10.5px] font-[600] tracking-[0.05em] text-[var(--muted)] uppercase">
                  {isAniDB && selectedSeason === 0
                    ? "Total Specials"
                    : !episodesSupported || seasonTitle === "Episodes"
                      ? "Total Episodes"
                      : `${seasonTitle} Episodes`}
                </span>
                <strong className="text-[13px] font-[650] text-[var(--text)] tabular-nums">
                  {nativeEpisodeCountText}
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
                  {!episodesSupported && details.schedule
                    ? "Broadcast Schedule"
                    : "Broadcast Window"}
                </span>
                <strong className="text-[13px] font-[650] text-[var(--text)] tabular-nums">
                  {!episodesSupported && details.schedule
                    ? details.schedule
                    : seasonAired || airedRange || "Unavailable"}
                </strong>
              </div>

              <div className="flex flex-col gap-0.5">
                <span className="text-[10.5px] font-[600] tracking-[0.05em] text-[var(--muted)] uppercase">
                  Episode Source
                </span>
                <strong className="text-[13px] font-[650] text-[var(--text)]">
                  {details.provider}
                </strong>
              </div>
            </div>

            {activeSeasonSummary?.summary ? (
              <p className="border-t border-[var(--border)] pt-2.5 text-[12px] leading-[1.5] text-[var(--secondary)]">
                {activeSeasonSummary.summary}
              </p>
            ) : null}
          </div>

          {!episodesSupported ? (
            <div className="flex max-w-[680px] items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <Film className="mt-0.5 h-5 w-5 shrink-0 text-[var(--muted)]" />
              <div className="flex flex-col gap-1.5">
                <h3 className="text-[13.5px] font-[650] text-[var(--text)]">
                  {isMyAnimeList
                    ? "Episode Titles Unavailable from MyAnimeList"
                    : "Episode Listings Unavailable"}
                </h3>
                {isMyAnimeList ? (
                  <>
                    <p className="text-[12px] leading-[1.55] text-[var(--muted)]">
                      MyAnimeList&apos;s official API v2 does not provide the
                      episode-title directory displayed on its website.
                      {airedRange ? ` Aired ${airedRange}.` : ""}
                    </p>
                    <p className="text-[12px] leading-[1.55] text-[var(--muted)]">
                      Rensaku supports verified{" "}
                      <strong className="text-[var(--secondary)]">
                        TVmaze
                      </strong>{" "}
                      episode-title fallback for renaming through the
                      sidebar&apos;s{" "}
                      <strong className="text-[var(--secondary)]">
                        Load episode titles
                      </strong>{" "}
                      workflow (episode numbering and season structures may
                      differ between providers). Browsing Show Details never
                      modifies selected metadata, season focus, imported files,
                      or Undo state.
                    </p>
                    {malEntryUrl ? (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => BrowserOpenURL(malEntryUrl)}
                          className="sd-btn"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open on MyAnimeList
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="text-[12px] leading-[1.55] text-[var(--muted)]">
                    {details.provider} does not provide episode entries for this
                    title. Browsing Show Details never modifies Rensaku&apos;s
                    selected metadata, season focus, imported files, or Undo
                    state.
                  </p>
                )}
              </div>
            </div>
          ) : nativeEpisodes.length > 0 ? (
            <>
              {hasEpisodesError && !isPaginatedEpisodes ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_10%,var(--surface))] px-4 py-3 text-[12.5px]"
                  role="alert"
                >
                  <span>
                    {episodesState?.error || "Failed to load episodes."}
                  </span>
                  {onRetryEpisodes ? (
                    <button
                      type="button"
                      onClick={onRetryEpisodes}
                      className="sd-btn"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : null}
              {isPaginatedEpisodes ? (
                <div className="flex items-center justify-between text-[11.5px] text-[var(--muted)] tabular-nums">
                  <span>
                    Showing {nativeEpisodes.length.toLocaleString()}
                    {totalPaginatedEpisodes > 0
                      ? ` of ${totalPaginatedEpisodes.toLocaleString()}`
                      : ""}{" "}
                    episode{nativeEpisodes.length === 1 ? "" : "s"}
                    {nextEpisodePage !== null ? " · More available" : ""}
                  </span>
                </div>
              ) : null}
              <div className="grid gap-3 md:grid-cols-2">
                {nativeEpisodes.map((ep, idx) => {
                  const thumbUrl = safeShowHttpsUrl(ep.thumbnail);
                  const epUrl = safeShowHttpsUrl(ep.url);
                  const groupBadges = resolveEpisodeGroupCardBadges({
                    episode: ep,
                    selectedSeason,
                    hasActiveEpisodeGroup,
                    originalSeasons,
                    canonicalDisplayMap,
                  });
                  const badge = isAniDB
                    ? ep.type === "special" || ep.season === 0
                      ? `S${ep.number}`
                      : `EP ${ep.number}`
                    : groupBadges.badge;
                  const canonicalLabel = isAniDB
                    ? ""
                    : groupBadges.canonicalLabel;
                  const airDateText = ep.airDate
                    ? formatDisplayDate(ep.airDate)
                    : ep.airingAt
                      ? formatUnixDate(ep.airingAt)
                      : "";
                  const airTimestamp = ep.airingAt
                    ? formatUnixUTCTimestamp(ep.airingAt)
                    : undefined;

                  const body = (
                    <>
                      <div className="relative flex aspect-video w-[142px] shrink-0 items-center justify-center overflow-hidden rounded-md border border-[var(--border)] bg-[var(--panel)] max-[520px]:w-[112px]">
                        <MetadataArtwork
                          src={thumbUrl}
                          alt=""
                          fallbackVariant="episode"
                          className="h-full! w-full! rounded-none! border-0! bg-transparent!"
                        />
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            <span className="sd-episode-badge">{badge}</span>
                            {canonicalLabel ? (
                              <span
                                className="rounded border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 text-[10px] font-[550] text-[var(--muted)] tabular-nums"
                                title="Canonical TMDB season and episode number"
                              >
                                {canonicalLabel}
                              </span>
                            ) : null}
                          </span>
                          <div className="flex items-center gap-2 text-[11px] text-[var(--muted)] tabular-nums">
                            {ep.score ? (
                              <span className="inline-flex items-center gap-1 text-[var(--secondary)]">
                                <Star className="h-3 w-3 text-[var(--muted)]" />
                                {ep.score}
                              </span>
                            ) : null}
                            {epUrl ? (
                              <ExternalLink className="h-3 w-3 shrink-0 text-[var(--muted)]" />
                            ) : null}
                          </div>
                        </div>

                        <strong
                          className="line-clamp-2 text-[12.5px] leading-[1.35] font-[600] text-[var(--text)]"
                          title={ep.title}
                        >
                          {ep.title || `Episode ${ep.number}`}
                        </strong>

                        {ep.summary ? (
                          <p className="line-clamp-2 text-[11.5px] leading-[1.45] text-[var(--muted)]">
                            {ep.summary}
                          </p>
                        ) : null}

                        <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--muted)] tabular-nums">
                          {airDateText ? (
                            <span
                              className="inline-flex items-center gap-1 text-[var(--secondary)]"
                              title={airTimestamp}
                            >
                              <Calendar className="h-3 w-3 text-[var(--muted)]" />
                              {airDateText}
                            </span>
                          ) : null}
                          {airDateText && ep.duration ? (
                            <span aria-hidden="true">·</span>
                          ) : null}
                          {ep.duration ? <span>{ep.duration} min</span> : null}
                        </div>
                      </div>
                    </>
                  );

                  if (epUrl) {
                    return (
                      <button
                        key={ep.id || `${badge}-${idx}`}
                        type="button"
                        onClick={() => BrowserOpenURL(epUrl)}
                        className="sd-card-btn items-stretch gap-3"
                      >
                        {body}
                      </button>
                    );
                  }
                  return (
                    <div
                      key={ep.id || `${badge}-${idx}`}
                      className="flex items-stretch gap-3 rounded-[9px] border border-[var(--border)] bg-[var(--surface)] p-2.5"
                    >
                      {body}
                    </div>
                  );
                })}
              </div>
              {isPaginatedEpisodes && isEpisodesLoading ? (
                <div
                  className="flex items-center gap-2 text-[12.5px] text-[var(--muted)]"
                  role="status"
                >
                  <LoaderCircle className="h-4 w-4 animate-spin text-[var(--accent-icon)] motion-reduce:animate-none" />
                  Loading more episodes…
                </div>
              ) : null}
              {isPaginatedEpisodes && hasEpisodesError ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_10%,var(--surface))] px-4 py-3 text-[12.5px]"
                  role="alert"
                >
                  <span>
                    {episodesState?.error || "Failed to load more episodes."}
                  </span>
                  {onRetryEpisodes ? (
                    <button
                      type="button"
                      onClick={onRetryEpisodes}
                      className="sd-btn"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : null}
              {isPaginatedEpisodes &&
              nextEpisodePage !== null &&
              !isEpisodesLoading &&
              !hasEpisodesError &&
              onLoadMoreEpisodes ? (
                <div>
                  <button
                    type="button"
                    onClick={() => onLoadMoreEpisodes(nextEpisodePage)}
                    className="sd-btn"
                  >
                    Load more episodes
                  </button>
                </div>
              ) : null}
              {reachedPageLimit ? (
                <div className="flex max-w-[680px] flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[12px] text-[var(--muted)]">
                  <span>
                    Showing the first {nativeEpisodes.length.toLocaleString()}{" "}
                    of {totalPaginatedEpisodes.toLocaleString()} episodes
                    (maximum 100 pages per dialog view).
                  </span>
                  {providerEntryUrl ? (
                    <button
                      type="button"
                      onClick={() => BrowserOpenURL(providerEntryUrl)}
                      className="sd-btn"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open on {details.provider}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : hasEpisodesError ? (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_10%,var(--surface))] px-4 py-3 text-[12.5px]"
              role="alert"
            >
              <span>{episodesState?.error || "Failed to load episodes."}</span>
              {onRetryEpisodes ? (
                <button
                  type="button"
                  onClick={onRetryEpisodes}
                  className="sd-btn"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
              ) : null}
            </div>
          ) : isEpisodesLoading && showDelayedSpinner ? (
            <div
              className="flex items-center gap-2 py-4 text-[12.5px] text-[var(--muted)]"
              role="status"
            >
              <LoaderCircle className="h-4 w-4 animate-spin text-[var(--accent-icon)] motion-reduce:animate-none" />
              Loading {seasonTitle} episodes from {details.provider}…
            </div>
          ) : showEmptyEpisodes ? (
            <div className="flex max-w-[680px] items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <Film className="mt-0.5 h-5 w-5 shrink-0 text-[var(--muted)]" />
              <div className="flex flex-col gap-1.5">
                <h3 className="text-[13.5px] font-[650] text-[var(--text)]">
                  No Episodes Listed for {seasonTitle}
                </h3>
                <p className="text-[12px] leading-[1.55] text-[var(--muted)]">
                  {details.provider} did not return episode entries for this
                  season. Browsing Show Details never modifies Rensaku&apos;s
                  selected metadata, season focus, imported files, or Undo
                  state.
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {nextAiring ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--accent)_42%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 shrink-0 text-[var(--accent-icon)]" />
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
                    <MetadataArtwork
                      src={thumbUrl}
                      alt=""
                      fallbackVariant="episode"
                      className="h-full! w-full! rounded-none! border-0! bg-transparent!"
                    />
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

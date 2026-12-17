import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import {
  BookOpen,
  Clapperboard,
  Info,
  Layers,
  RefreshCw,
  Tv,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type { metadata } from "../wailsjs/wailsjs/go/models";
import {
  beginEpisodesRequest,
  beginPeopleRequest,
  cancelPendingPeopleRequest,
  completeEpisodesRequest,
  completePeopleRequest,
  createEmptyPeopleState,
  createEmptyProviderShowEntry,
  failEpisodesRequest,
  failPeopleRequest,
  pickInitialShowSeason,
  popShowNav,
  pushProviderShowNav,
  resetEntryForRefresh,
  resolveEpisodesTabCount,
  retryPeoplePageTarget,
  showEntryKey,
  showPeopleLabels,
  showSectionSupported,
  updateProviderShowNavTitle,
  type EpisodesSeasonState,
  type ProviderShowCacheEntry,
  type ProviderShowNavEntry,
} from "../utils/showDetails.js";
import "./show-details/showDetails.css";
import {
  ShowDetailsHeader,
  ShowDetailsSkeleton,
} from "./show-details/ShowDetailsHeader";
import { ShowDetailsOverviewTab } from "./show-details/ShowDetailsOverviewTab";
import { ShowDetailsEpisodesTab } from "./show-details/ShowDetailsEpisodesTab";
import { ShowDetailsRelatedTab } from "./show-details/ShowDetailsRelatedTab";
import {
  ShowDetailsCharactersTab,
  ShowDetailsStaffTab,
} from "./show-details/ShowDetailsPeopleTabs";
import { ShowDetailsSourcesTab } from "./show-details/ShowDetailsSourcesTab";

type Tab =
  "overview" | "episodes" | "characters" | "staff" | "related" | "sources";

type EntryMap = Record<
  string,
  ProviderShowCacheEntry<
    metadata.ShowDetails,
    metadata.ShowPerson,
    metadata.ShowEpisode
  >
>;

function messageFromError(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^error:\s*/i, "").trim();
}

function cancelPendingEpisodesBySeason(
  map: Record<string, EpisodesSeasonState<metadata.ShowEpisode>> | undefined,
): Record<string, EpisodesSeasonState<metadata.ShowEpisode>> {
  if (!map) return {};
  const next: Record<string, EpisodesSeasonState<metadata.ShowEpisode>> = {};
  for (const [key, epState] of Object.entries(map)) {
    if (!epState) continue;
    if (epState.status === "loading") {
      next[key] = {
        ...epState,
        status: epState.items.length > 0 ? "ready" : "idle",
        requestId: epState.requestId + 1,
      };
    } else {
      next[key] = epState;
    }
  }
  return next;
}

export function ShowDetailsDialog({
  open,
  onOpenChange,
  provider = "AniList",
  id,
  title,
  focusedSeason = 0,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  provider?: string;
  id: string;
  title: string;
  focusedSeason?: number;
}) {
  const [navStack, setNavStack] = useState<ProviderShowNavEntry[]>(() =>
    id ? [{ provider, id, title }] : [],
  );
  const [tab, setTab] = useState<Tab>("overview");
  const [selectedEpisodeSeason, setSelectedEpisodeSeason] = useState<number>(0);
  const [entries, setEntries] = useState<EntryMap>({});

  const entriesRef = useRef<EntryMap>(entries);
  entriesRef.current = entries;

  const requestCounterRef = useRef(0);
  const mountedRef = useRef(true);
  const wasOpenRef = useRef(false);
  const rootKeyRef = useRef(showEntryKey(provider, id));
  const scrollBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const currentNav = navStack[navStack.length - 1];
  const activeProvider = currentNav?.provider || provider || "AniList";
  const activeID = currentNav?.id || id;
  const activeKey = showEntryKey(activeProvider, activeID);
  const fallbackTitle = currentNav?.title || title;
  const backTarget = navStack.length > 1 ? navStack[navStack.length - 2] : null;
  const tabRef = useRef<Tab>(tab);
  tabRef.current = tab;
  const activeKeyRef = useRef<string>(activeKey);
  activeKeyRef.current = activeKey;
  const selectedEpisodeSeasonRef = useRef<number>(selectedEpisodeSeason);
  selectedEpisodeSeasonRef.current = selectedEpisodeSeason;

  const activeEntry = useMemo(
    () =>
      activeKey
        ? (entries[activeKey] ??
          createEmptyProviderShowEntry<
            metadata.ShowDetails,
            metadata.ShowPerson,
            metadata.ShowEpisode
          >(activeProvider, activeID))
        : null,
    [entries, activeKey, activeProvider, activeID],
  );

  const loadDetailsFor = useCallback(
    (targetProvider: string, targetId: string, forceRefresh: boolean) => {
      const targetKey = showEntryKey(targetProvider, targetId);
      if (!targetKey || !targetId) return;
      const existing = entriesRef.current[targetKey];
      if (
        !forceRefresh &&
        existing &&
        (existing.detailsStatus === "ready" ||
          existing.detailsStatus === "loading")
      ) {
        return;
      }

      const reqId = ++requestCounterRef.current;
      const base =
        existing ??
        createEmptyProviderShowEntry<
          metadata.ShowDetails,
          metadata.ShowPerson,
          metadata.ShowEpisode
        >(targetProvider, targetId);
      const nextEntry = forceRefresh
        ? {
            ...resetEntryForRefresh(base, reqId),
            provider: targetProvider,
            episodesBySeason: cancelPendingEpisodesBySeason(
              base.episodesBySeason,
            ),
          }
        : {
            ...base,
            detailsStatus: "loading" as const,
            detailsError: "",
            detailsRequestId: reqId,
          };
      entriesRef.current = { ...entriesRef.current, [targetKey]: nextEntry };
      setEntries((prev) => {
        const cur = prev[targetKey];
        if (!cur && !existing) return { ...prev, [targetKey]: nextEntry };
        const latestBase =
          cur ??
          createEmptyProviderShowEntry<
            metadata.ShowDetails,
            metadata.ShowPerson,
            metadata.ShowEpisode
          >(targetProvider, targetId);
        const updated = forceRefresh
          ? {
              ...resetEntryForRefresh(latestBase, reqId),
              provider: targetProvider,
              episodesBySeason: cancelPendingEpisodesBySeason(
                latestBase.episodesBySeason,
              ),
            }
          : {
              ...latestBase,
              detailsStatus: "loading" as const,
              detailsError: "",
              detailsRequestId: reqId,
            };
        return { ...prev, [targetKey]: updated };
      });

      void api
        .showDetails(targetProvider, targetId, forceRefresh)
        .then((result) => {
          if (!mountedRef.current) return;
          setEntries((prev) => {
            const cur = prev[targetKey];
            if (!cur || cur.detailsRequestId !== reqId) return prev;
            return {
              ...prev,
              [targetKey]: {
                ...cur,
                detailsStatus: "ready",
                details: result,
                detailsError: "",
                characters: forceRefresh
                  ? createEmptyPeopleState<metadata.ShowPerson>()
                  : cur.characters,
                staff: forceRefresh
                  ? createEmptyPeopleState<metadata.ShowPerson>()
                  : cur.staff,
                episodesBySeason: (() => {
                  if (!forceRefresh) return cur.episodesBySeason;
                  const activeSeasonKey = String(
                    selectedEpisodeSeasonRef.current,
                  );
                  const prevSeason = cur.episodesBySeason?.[activeSeasonKey];
                  if (
                    tabRef.current === "episodes" &&
                    activeKeyRef.current === targetKey &&
                    prevSeason &&
                    prevSeason.items.length > 0
                  ) {
                    return {
                      [activeSeasonKey]: {
                        ...prevSeason,
                        status: "idle" as const,
                        error: "",
                        requestId: prevSeason.requestId + 1,
                      },
                    };
                  }
                  return {};
                })(),
              },
            };
          });
          setNavStack((prev) =>
            updateProviderShowNavTitle(
              prev,
              targetProvider,
              targetId,
              result.title,
            ),
          );
        })
        .catch((reason: unknown) => {
          if (!mountedRef.current) return;
          const errText = messageFromError(reason);
          setEntries((prev) => {
            const cur = prev[targetKey];
            if (!cur || cur.detailsRequestId !== reqId) return prev;
            return {
              ...prev,
              [targetKey]: {
                ...cur,
                detailsStatus: "error",
                detailsError: errText,
              },
            };
          });
        });
    },
    [],
  );

  const loadPeoplePageFor = useCallback(
    (
      targetProvider: string,
      targetId: string,
      kind: "characters" | "staff",
      page: number,
      forceRefresh = false,
    ) => {
      const targetKey = showEntryKey(targetProvider, targetId);
      if (!targetKey || !targetId || page < 1) return;
      const reqId = ++requestCounterRef.current;

      setEntries((prev) => {
        const base =
          prev[targetKey] ??
          createEmptyProviderShowEntry<
            metadata.ShowDetails,
            metadata.ShowPerson,
            metadata.ShowEpisode
          >(targetProvider, targetId);
        return {
          ...prev,
          [targetKey]: {
            ...base,
            [kind]: beginPeopleRequest(base[kind], page, reqId),
          },
        };
      });

      void api
        .showPeople(targetProvider, targetId, kind, page, forceRefresh)
        .then((result) => {
          if (!mountedRef.current) return;
          setEntries((prev) => {
            const cur = prev[targetKey];
            if (!cur) return prev;
            const nextPeople = completePeopleRequest(
              cur[kind],
              result,
              page,
              reqId,
              kind,
              targetId,
            );
            if (nextPeople === cur[kind]) return prev;
            return {
              ...prev,
              [targetKey]: {
                ...cur,
                [kind]: nextPeople,
              },
            };
          });
        })
        .catch((reason: unknown) => {
          if (!mountedRef.current) return;
          const errText = messageFromError(reason);
          setEntries((prev) => {
            const cur = prev[targetKey];
            if (!cur) return prev;
            const nextPeople = failPeopleRequest(cur[kind], errText, reqId);
            if (nextPeople === cur[kind]) return prev;
            return {
              ...prev,
              [targetKey]: {
                ...cur,
                [kind]: nextPeople,
              },
            };
          });
        });
    },
    [],
  );

  const loadEpisodesForSeason = useCallback(
    (
      targetProvider: string,
      targetId: string,
      seasonSummary: metadata.ShowSeasonSummary | undefined,
      seasonNumber: number,
      forceRefresh = false,
    ) => {
      const targetKey = showEntryKey(targetProvider, targetId);
      if (!targetKey || !targetId || seasonNumber < 0) return;
      const seasonKey = String(seasonNumber);
      const reqId = ++requestCounterRef.current;

      setEntries((prev) => {
        const base =
          prev[targetKey] ??
          createEmptyProviderShowEntry<
            metadata.ShowDetails,
            metadata.ShowPerson,
            metadata.ShowEpisode
          >(targetProvider, targetId);
        return {
          ...prev,
          [targetKey]: {
            ...base,
            episodesBySeason: {
              ...base.episodesBySeason,
              [seasonKey]: beginEpisodesRequest(
                base.episodesBySeason?.[seasonKey],
                reqId,
              ),
            },
          },
        };
      });

      let epRequest: Promise<metadata.ShowEpisodes> | undefined;
      try {
        epRequest = api.showEpisodes(
          targetProvider,
          targetId,
          seasonSummary?.id || "",
          seasonNumber,
          forceRefresh,
        );
      } catch {
        epRequest = undefined;
      }
      if (!epRequest || typeof epRequest.then !== "function") {
        setEntries((prev) => {
          const cur = prev[targetKey];
          const existingSeason = cur?.episodesBySeason?.[seasonKey];
          if (!cur || !existingSeason) return prev;
          const nextSeason = failEpisodesRequest(
            existingSeason,
            "Failed to load episodes.",
            reqId,
          );
          if (nextSeason === existingSeason) return prev;
          return {
            ...prev,
            [targetKey]: {
              ...cur,
              episodesBySeason: {
                ...cur.episodesBySeason,
                [seasonKey]: nextSeason,
              },
            },
          };
        });
        return;
      }
      void epRequest
        .then((result) => {
          if (!mountedRef.current) return;
          setEntries((prev) => {
            const cur = prev[targetKey];
            const existingSeason = cur?.episodesBySeason?.[seasonKey];
            if (!cur || !existingSeason) return prev;
            const nextSeason = completeEpisodesRequest(
              existingSeason,
              result,
              reqId,
              targetId,
              seasonNumber,
              targetProvider,
            );
            if (nextSeason === existingSeason) return prev;
            return {
              ...prev,
              [targetKey]: {
                ...cur,
                episodesBySeason: {
                  ...cur.episodesBySeason,
                  [seasonKey]: nextSeason,
                },
              },
            };
          });
        })
        .catch((reason: unknown) => {
          if (!mountedRef.current) return;
          const errText = messageFromError(reason);
          setEntries((prev) => {
            const cur = prev[targetKey];
            const existingSeason = cur?.episodesBySeason?.[seasonKey];
            if (!cur || !existingSeason) return prev;
            const nextSeason = failEpisodesRequest(
              existingSeason,
              errText,
              reqId,
            );
            if (nextSeason === existingSeason) return prev;
            return {
              ...prev,
              [targetKey]: {
                ...cur,
                episodesBySeason: {
                  ...cur.episodesBySeason,
                  [seasonKey]: nextSeason,
                },
              },
            };
          });
        });
    },
    [],
  );

  const cancelActivePeople = useCallback((targetKey: string) => {
    if (!targetKey) return;
    setEntries((prev) => {
      const cur = prev[targetKey];
      if (!cur) return prev;
      const nextChars = cancelPendingPeopleRequest(cur.characters);
      const nextStaff = cancelPendingPeopleRequest(cur.staff);
      if (nextChars === cur.characters && nextStaff === cur.staff) {
        return prev;
      }
      return {
        ...prev,
        [targetKey]: { ...cur, characters: nextChars, staff: nextStaff },
      };
    });
  }, []);

  useEffect(() => {
    const incomingKey = showEntryKey(provider, id);
    const justOpened = open && !wasOpenRef.current;
    const rootChangedWhileOpen = open && rootKeyRef.current !== incomingKey;
    wasOpenRef.current = open;
    rootKeyRef.current = incomingKey;

    if (!open) {
      if (activeKey) {
        cancelActivePeople(activeKey);
      }
      return;
    }

    if (justOpened || rootChangedWhileOpen) {
      setNavStack(id ? [{ provider, id, title }] : []);
      setTab("overview");
      setSelectedEpisodeSeason(0);
      if (id) {
        loadDetailsFor(provider, id, false);
      }
      return;
    }

    if (activeID) {
      loadDetailsFor(activeProvider, activeID, false);
    }
  }, [
    open,
    provider,
    id,
    title,
    activeKey,
    activeProvider,
    activeID,
    loadDetailsFor,
    cancelActivePeople,
  ]);

  useEffect(() => {
    if (
      !open ||
      !activeEntry?.details ||
      activeEntry.detailsStatus !== "ready"
    ) {
      return;
    }
    const seasons = activeEntry.details.seasons ?? [];
    if (!seasons.length) {
      setSelectedEpisodeSeason(0);
      return;
    }
    setSelectedEpisodeSeason((current) => {
      if (current > 0 && seasons.some((item) => item.season === current)) {
        return current;
      }
      return pickInitialShowSeason(seasons, focusedSeason);
    });
  }, [
    open,
    activeKey,
    activeEntry?.detailsStatus,
    activeEntry?.details,
    focusedSeason,
  ]);

  // Lazy-load Characters or Staff only when that tab opens.
  useEffect(() => {
    if (!open || !activeKey || !activeID) return;
    if (tab !== "characters" && tab !== "staff") return;
    const cur = entriesRef.current[activeKey];
    if (!cur?.details || cur.detailsStatus !== "ready") return;
    const peopleState = cur[tab];
    if (peopleState.status === "idle") {
      loadPeoplePageFor(activeProvider, activeID, tab, 1, false);
    }
  }, [
    open,
    activeKey,
    activeProvider,
    activeID,
    tab,
    activeEntry?.detailsStatus,
    loadPeoplePageFor,
  ]);

  // Lazy-load native provider episodes for the selected season only when Episodes tab opens.
  useEffect(() => {
    if (!open || !activeKey || !activeID || tab !== "episodes") return;
    const cur = entriesRef.current[activeKey];
    if (!cur?.details || cur.detailsStatus !== "ready") return;
    const usesLazyEpisodes =
      cur.details.provider.toLowerCase() !== "anilist" &&
      showSectionSupported(cur.details, "episodes");
    if (!usesLazyEpisodes) return;
    const seasons = cur.details.seasons ?? [];
    const targetSeason =
      selectedEpisodeSeason > 0
        ? selectedEpisodeSeason
        : pickInitialShowSeason(seasons, focusedSeason);
    const seasonSummary = seasons.find((s) => s.season === targetSeason);
    const seasonState = cur.episodesBySeason?.[String(targetSeason)];
    if (!seasonState || seasonState.status === "idle") {
      loadEpisodesForSeason(
        activeProvider,
        activeID,
        seasonSummary,
        targetSeason,
        false,
      );
    }
  }, [
    open,
    activeKey,
    activeProvider,
    activeID,
    tab,
    selectedEpisodeSeason,
    focusedSeason,
    activeEntry?.detailsStatus,
    loadEpisodesForSeason,
  ]);

  const details = activeEntry?.details ?? null;
  const isInitialLoading = activeEntry?.detailsStatus === "loading" && !details;
  const isRefreshing = activeEntry?.detailsStatus === "loading" && !!details;
  const detailsError = activeEntry?.detailsError ?? "";

  const peopleLabels = useMemo(() => showPeopleLabels(details), [details]);
  const showCastTab = !details || showSectionSupported(details, "characters");
  const showCrewTab = !details || showSectionSupported(details, "staff");
  const showRelatedTab = !details || showSectionSupported(details, "related");
  const showStatsTab = details
    ? showSectionSupported(details, "statistics")
    : activeProvider.toLowerCase() === "anilist";

  useEffect(() => {
    if (!details) return;
    if (
      (tab === "characters" && !showCastTab) ||
      (tab === "staff" && !showCrewTab) ||
      (tab === "related" && !showRelatedTab)
    ) {
      setTab("overview");
    }
  }, [details, tab, showCastTab, showCrewTab, showRelatedTab]);

  const handleTabChange = (nextTab: Tab) => {
    if (nextTab === tab) return;
    if (activeKey && (tab === "characters" || tab === "staff")) {
      const leavingKind = tab;
      setEntries((prev) => {
        const cur = prev[activeKey];
        if (!cur) return prev;
        const nextPeople = cancelPendingPeopleRequest(cur[leavingKind]);
        if (nextPeople === cur[leavingKind]) return prev;
        return {
          ...prev,
          [activeKey]: { ...cur, [leavingKind]: nextPeople },
        };
      });
    }
    setTab(nextTab);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  };

  const handleNavigateAnime = (nextId: string, nextTitle: string) => {
    const nextProvider = activeProvider;
    if (!nextId || showEntryKey(nextProvider, nextId) === activeKey) return;
    if (activeKey) {
      cancelActivePeople(activeKey);
    }
    setNavStack((prev) =>
      pushProviderShowNav(prev, nextProvider, nextId, nextTitle),
    );
    setTab("overview");
    setSelectedEpisodeSeason(0);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  };

  const handleBack = () => {
    const popped = popShowNav(navStack);
    if (!popped.previous) return;
    if (activeKey) {
      cancelActivePeople(activeKey);
    }
    setNavStack(popped.stack);
    setTab("overview");
    setSelectedEpisodeSeason(0);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  };

  const handleRefreshShow = () => {
    if (!activeID) return;
    loadDetailsFor(activeProvider, activeID, true);
  };

  const tabDefinitions = useMemo(() => {
    const epCount = resolveEpisodesTabCount(details);
    const exactChars =
      activeEntry?.characters.status === "ready" &&
      !activeEntry.characters.hasNextPage
        ? activeEntry.characters.items.length
        : 0;
    const exactStaff =
      activeEntry?.staff.status === "ready" && !activeEntry.staff.hasNextPage
        ? activeEntry.staff.items.length
        : 0;

    const list: Array<{
      key: Tab;
      label: string;
      Icon: typeof BookOpen;
    }> = [
      { key: "overview", label: "Overview", Icon: BookOpen },
      {
        key: "episodes",
        label: epCount > 0 ? `Episodes (${epCount})` : "Episodes",
        Icon: Tv,
      },
    ];
    if (showCastTab) {
      list.push({
        key: "characters",
        label:
          exactChars > 0
            ? `${peopleLabels.charactersTab} (${exactChars})`
            : peopleLabels.charactersTab,
        Icon: Users,
      });
    }
    if (showCrewTab) {
      list.push({
        key: "staff",
        label:
          exactStaff > 0
            ? `${peopleLabels.staffTab} (${exactStaff})`
            : peopleLabels.staffTab,
        Icon: Clapperboard,
      });
    }
    if (showRelatedTab) {
      list.push({
        key: "related",
        label: details?.related?.length
          ? `Related (${details.related.length})`
          : "Related",
        Icon: Layers,
      });
    }
    list.push({
      key: "sources",
      label: showStatsTab ? "Sources & Stats" : "Sources",
      Icon: Info,
    });
    return list;
  }, [
    details,
    peopleLabels,
    showCastTab,
    showCrewTab,
    showRelatedTab,
    showStatsTab,
    activeEntry?.characters.status,
    activeEntry?.characters.hasNextPage,
    activeEntry?.characters.items.length,
    activeEntry?.staff.status,
    activeEntry?.staff.hasNextPage,
    activeEntry?.staff.items.length,
  ]);

  const activeEpisodeSeasonState =
    activeEntry?.episodesBySeason?.[String(selectedEpisodeSeason)];
  const expectsEpisodesRequest = Boolean(
    details &&
    details.provider.toLowerCase() !== "anilist" &&
    showSectionSupported(details, "episodes") &&
    (activeEntry?.detailsStatus === "ready" ||
      activeEntry?.detailsStatus === "loading"),
  );
  const isActiveEpisodesLoading = Boolean(
    tab === "episodes" &&
    expectsEpisodesRequest &&
    (!activeEpisodeSeasonState ||
      activeEpisodeSeasonState.status === "idle" ||
      activeEpisodeSeasonState.status === "loading"),
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[47000]! bg-black/58!" />
        <Dialog.Content
          aria-describedby="show-details-description"
          className="rensaku-sd rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[47001]! grid! h-[min(860px,calc(100vh-34px))]! w-[min(1120px,calc(100vw-34px))]! -translate-x-1/2! -translate-y-1/2! grid-rows-[auto_auto_minmax(0,1fr)]! overflow-hidden! rounded-[13px]! border! border-[var(--border)]! bg-[var(--bg)]! text-[var(--text)]! shadow-[0_32px_100px_rgb(0_0_0/72%)]! outline-none!"
        >
          <Dialog.Description id="show-details-description" className="sr-only">
            Show details provided by {activeProvider} without modifying Rensaku
            selection, imported files, or rename plans.
          </Dialog.Description>

          <ShowDetailsHeader
            details={details}
            fallbackProvider={activeProvider}
            fallbackTitle={fallbackTitle}
            loading={
              isInitialLoading || isRefreshing || isActiveEpisodesLoading
            }
            backTarget={backTarget}
            onBack={handleBack}
            onRefresh={handleRefreshShow}
          />

          <Tabs.Root
            value={tab}
            onValueChange={(next) => handleTabChange(next as Tab)}
            className="contents"
          >
            <Tabs.List
              aria-label="Show details sections"
              className="sd-tabs-list relative z-10 flex shrink-0 items-end gap-1 bg-[var(--panel)] px-6"
            >
              {tabDefinitions.map(({ key, label, Icon }) => (
                <Tabs.Trigger
                  key={key}
                  value={key}
                  disabled={isInitialLoading}
                  className="sd-tab"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </Tabs.Trigger>
              ))}
            </Tabs.List>

            <div
              ref={scrollBodyRef}
              className="relative z-0 min-h-0 overflow-x-hidden overflow-y-auto bg-[var(--bg)] px-6 py-5 [scrollbar-gutter:stable]"
            >
              {details && detailsError ? (
                <div
                  className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#df575766] bg-[#df575714] px-4 py-2.5 text-[12px]"
                  role="alert"
                >
                  <span>Refresh failed: {detailsError}</span>
                  <button
                    type="button"
                    onClick={handleRefreshShow}
                    className="sd-btn"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry refresh
                  </button>
                </div>
              ) : null}

              {isInitialLoading ? (
                <ShowDetailsSkeleton />
              ) : !details && detailsError ? (
                <div
                  className="mx-auto my-8 flex max-w-[500px] flex-col items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center"
                  role="alert"
                >
                  <strong className="text-[15px] font-[650] text-[var(--danger)]">
                    Could not load Show Details
                  </strong>
                  <p className="text-[12.5px] leading-[1.55] text-[var(--muted)]">
                    {detailsError}
                  </p>
                  <button
                    type="button"
                    onClick={handleRefreshShow}
                    className="sd-btn-accent mt-1"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Try again
                  </button>
                </div>
              ) : details && activeEntry ? (
                <>
                  <Tabs.Content value="overview" className="outline-none">
                    <ShowDetailsOverviewTab
                      key={activeKey}
                      details={details}
                      onNavigateAnime={handleNavigateAnime}
                      onSelectSeason={(targetSeason) => {
                        setSelectedEpisodeSeason(targetSeason);
                        handleTabChange("episodes");
                      }}
                      onSelectTab={(targetTab) => handleTabChange(targetTab)}
                    />
                  </Tabs.Content>

                  <Tabs.Content value="episodes" className="outline-none">
                    <ShowDetailsEpisodesTab
                      key={activeKey}
                      details={details}
                      selectedSeason={selectedEpisodeSeason}
                      episodesState={activeEpisodeSeasonState}
                      episodesBySeason={activeEntry?.episodesBySeason}
                      episodesRequestExpected={expectsEpisodesRequest}
                      onSelectSeason={(nextSeason) =>
                        setSelectedEpisodeSeason(nextSeason)
                      }
                      onRetryEpisodes={() => {
                        const seasonSummary = details.seasons?.find(
                          (item) => item.season === selectedEpisodeSeason,
                        );
                        loadEpisodesForSeason(
                          activeProvider,
                          activeID,
                          seasonSummary,
                          selectedEpisodeSeason,
                          true,
                        );
                      }}
                    />
                  </Tabs.Content>

                  {showCastTab ? (
                    <Tabs.Content value="characters" className="outline-none">
                      <ShowDetailsCharactersTab
                        state={activeEntry.characters}
                        itemNoun={
                          details.provider.toLowerCase() === "anilist"
                            ? "character"
                            : "cast member"
                        }
                        defaultPerformerLabel={peopleLabels.defaultPerformer}
                        emptyMessage={peopleLabels.emptyCharacters}
                        onLoadMore={(nextPage) =>
                          loadPeoplePageFor(
                            activeProvider,
                            activeID,
                            "characters",
                            nextPage,
                          )
                        }
                        onRetry={() =>
                          loadPeoplePageFor(
                            activeProvider,
                            activeID,
                            "characters",
                            retryPeoplePageTarget(activeEntry.characters),
                          )
                        }
                      />
                    </Tabs.Content>
                  ) : null}

                  {showCrewTab ? (
                    <Tabs.Content value="staff" className="outline-none">
                      <ShowDetailsStaffTab
                        state={activeEntry.staff}
                        itemNoun={
                          details.provider.toLowerCase() === "anilist"
                            ? "staff credit"
                            : "crew credit"
                        }
                        emptyMessage={peopleLabels.emptyStaff}
                        onLoadMore={(nextPage) =>
                          loadPeoplePageFor(
                            activeProvider,
                            activeID,
                            "staff",
                            nextPage,
                          )
                        }
                        onRetry={() =>
                          loadPeoplePageFor(
                            activeProvider,
                            activeID,
                            "staff",
                            retryPeoplePageTarget(activeEntry.staff),
                          )
                        }
                      />
                    </Tabs.Content>
                  ) : null}

                  {showRelatedTab ? (
                    <Tabs.Content value="related" className="outline-none">
                      <ShowDetailsRelatedTab
                        key={activeKey}
                        details={details}
                        onNavigateAnime={handleNavigateAnime}
                      />
                    </Tabs.Content>
                  ) : null}

                  <Tabs.Content value="sources" className="outline-none">
                    <ShowDetailsSourcesTab key={activeKey} details={details} />
                  </Tabs.Content>
                </>
              ) : null}
            </div>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

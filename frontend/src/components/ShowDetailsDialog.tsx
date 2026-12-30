import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import {
  AlertCircle,
  BookOpen,
  Clapperboard,
  Clock,
  Info,
  KeyRound,
  Layers,
  RefreshCw,
  Settings,
  Tv,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type { metadata } from "../wailsjs/wailsjs/go/models";
import type { CredentialKey } from "../types/settings";
import {
  beginEpisodesRequest,
  beginPeopleRequest,
  beginShowDetailsLoad,
  canAcceptShowDetailsResponse,
  classifyShowDetailsError,
  clearShowEntriesForProvider,
  cancelPendingPeopleRequest,
  completeEpisodesRequest,
  completePeopleRequest,
  createEmptyPeopleState,
  createEmptyProviderShowEntry,
  failEpisodesRequest,
  failPeopleRequest,
  formatCleanShowDetailsError,
  pickInitialShowSeason,
  popShowNav,
  providerCredentialKeyForShow,
  pruneUnloadedShowErrors,
  pushProviderShowNav,
  resolveEpisodesTabBadgeCount,
  resolveShowDetailsRetryBusy,
  SHOW_DETAILS_BUSY_DELAY_MS,
  SHOW_DETAILS_RETRY_FEEDBACK_MIN_MS,
  retryEpisodesPageTarget,
  retryPeoplePageTarget,
  showEntryKey,
  showPeopleLabels,
  showSectionSupported,
  updateProviderShowNavTitle,
  type EpisodesSeasonState,
  type ProviderShowCacheEntry,
  type ProviderShowNavEntry,
} from "../utils/showDetails.js";
import {
  clearAllTMDBEpisodeGroupsCache,
  clearAllTMDBShowEntries,
  clearEpisodeGroupsCacheForShow,
  normalizeEpisodeGroupSelection,
  populateGroupEpisodesIntoEntry,
  resolveEffectiveShowDetailsForGroup,
  resolveGroupEpisodesTabState,
  showEpisodesSeasonCacheKey,
} from "../utils/tmdbEpisodeGroups.js";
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
  focusedEpisodeGroupId = "",
  tmdbCredentialEpoch = 0,
  malCredentialEpoch = 0,
  tvdbCredentialEpoch = 0,
  omdbCredentialEpoch = 0,
  anidbCredentialEpoch = 0,
  onOpenProviderSettings,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  provider?: string;
  id: string;
  title: string;
  focusedSeason?: number;
  focusedEpisodeGroupId?: string;
  tmdbCredentialEpoch?: number;
  malCredentialEpoch?: number;
  tvdbCredentialEpoch?: number;
  omdbCredentialEpoch?: number;
  anidbCredentialEpoch?: number;
  onOpenProviderSettings?: (credential: CredentialKey) => void;
}) {
  const [navStack, setNavStack] = useState<ProviderShowNavEntry[]>(() =>
    id ? [{ provider, id, title }] : [],
  );
  const [tab, setTab] = useState<Tab>("overview");
  const [selectedEpisodeSeason, setSelectedEpisodeSeason] = useState<number>(0);
  const [selectedEpisodeGroupId, setSelectedEpisodeGroupId] = useState<string>(
    () => normalizeEpisodeGroupSelection(focusedEpisodeGroupId),
  );
  const [episodeGroupsCache, setEpisodeGroupsCache] = useState<
    Record<string, metadata.ShowEpisodeGroupDetails>
  >({});
  const [episodeGroupStatus, setEpisodeGroupStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const episodeGroupStatusRef = useRef(episodeGroupStatus);
  episodeGroupStatusRef.current = episodeGroupStatus;
  const [episodeGroupError, setEpisodeGroupError] = useState("");
  const episodeGroupRequestRef = useRef(0);
  const inFlightGroupRef = useRef<{
    reqId: number;
    showKey: string;
    groupId: string;
    forceRefresh: boolean;
  } | null>(null);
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
  const selectedEpisodeGroupIdRef = useRef<string>(selectedEpisodeGroupId);
  selectedEpisodeGroupIdRef.current = selectedEpisodeGroupId;
  const episodeGroupsCacheRef = useRef(episodeGroupsCache);
  episodeGroupsCacheRef.current = episodeGroupsCache;
  const openRef = useRef<boolean>(open);
  openRef.current = open;
  const tmdbCredentialEpochRef = useRef<number>(tmdbCredentialEpoch);
  tmdbCredentialEpochRef.current = tmdbCredentialEpoch;
  const prevTmdbCredentialEpochRef = useRef<number>(tmdbCredentialEpoch);
  const malCredentialEpochRef = useRef<number>(malCredentialEpoch);
  malCredentialEpochRef.current = malCredentialEpoch;
  const prevMalCredentialEpochRef = useRef<number>(malCredentialEpoch);
  const tvdbCredentialEpochRef = useRef<number>(tvdbCredentialEpoch);
  tvdbCredentialEpochRef.current = tvdbCredentialEpoch;
  const prevTvdbCredentialEpochRef = useRef<number>(tvdbCredentialEpoch);
  const omdbCredentialEpochRef = useRef<number>(omdbCredentialEpoch);
  omdbCredentialEpochRef.current = omdbCredentialEpoch;
  const prevOmdbCredentialEpochRef = useRef<number>(omdbCredentialEpoch);
  const anidbCredentialEpochRef = useRef<number>(anidbCredentialEpoch);
  anidbCredentialEpochRef.current = anidbCredentialEpoch;
  const prevAnidbCredentialEpochRef = useRef<number>(anidbCredentialEpoch);
  const specialsSelectedRef = useRef<boolean>(false);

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
    (
      targetProvider: string,
      targetId: string,
      forceRefresh: boolean,
      revalidateSession = false,
    ) => {
      const targetKey = showEntryKey(targetProvider, targetId);
      if (!targetKey || !targetId) return;
      const existing = entriesRef.current[targetKey];
      if (
        !forceRefresh &&
        !revalidateSession &&
        existing &&
        (existing.detailsStatus === "ready" ||
          existing.detailsStatus === "loading")
      )
        return;
      if (forceRefresh) {
        episodeGroupRequestRef.current += 1;
        inFlightGroupRef.current = null;
        setEpisodeGroupsCache((prev) =>
          clearEpisodeGroupsCacheForShow(prev, targetKey),
        );
      }

      const reqId = ++requestCounterRef.current;
      const targetLower = targetProvider.toLowerCase();
      const activeEpochFor = (pName: string) => {
        const pl = pName.toLowerCase();
        if (pl === "themoviedb") return tmdbCredentialEpochRef.current;
        if (pl === "anidb") return anidbCredentialEpochRef.current;
        if (pl === "omdb") return omdbCredentialEpochRef.current;
        if (pl === "thetvdb") return tvdbCredentialEpochRef.current;
        if (pl === "myanimelist") return malCredentialEpochRef.current;
        return 0;
      };
      const capturedEpoch = activeEpochFor(targetLower);
      const base =
        existing ??
        createEmptyProviderShowEntry<
          metadata.ShowDetails,
          metadata.ShowPerson,
          metadata.ShowEpisode
        >(targetProvider, targetId);
      const startedBase = beginShowDetailsLoad(base, reqId, forceRefresh);
      const nextEntry: EntryMap[string] = {
        ...startedBase,
        provider: targetProvider,
        episodesBySeason: forceRefresh
          ? cancelPendingEpisodesBySeason(base.episodesBySeason)
          : base.episodesBySeason,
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
        const latestStarted = beginShowDetailsLoad(
          latestBase,
          reqId,
          forceRefresh,
        );
        const updated: EntryMap[string] = {
          ...latestStarted,
          provider: targetProvider,
          episodesBySeason: forceRefresh
            ? cancelPendingEpisodesBySeason(latestBase.episodesBySeason)
            : latestBase.episodesBySeason,
        };
        return { ...prev, [targetKey]: updated };
      });

      void api
        .showDetails(targetProvider, targetId, forceRefresh)
        .then((result) => {
          if (!mountedRef.current || !openRef.current) return;
          if (
            activeEpochFor(targetProvider) !== capturedEpoch ||
            !canAcceptShowDetailsResponse({
              open: openRef.current,
              activeRequestId: entriesRef.current[targetKey]?.detailsRequestId,
              responseRequestId: reqId,
              provider: targetProvider,
              activeCredentialEpoch: activeEpochFor(targetProvider),
              responseCredentialEpoch: capturedEpoch,
            })
          ) {
            return;
          }
          setEntries((prev) => {
            const cur = prev[targetKey];
            if (
              !cur ||
              activeEpochFor(targetProvider) !== capturedEpoch ||
              !canAcceptShowDetailsResponse({
                open: openRef.current,
                activeRequestId: cur.detailsRequestId,
                responseRequestId: reqId,
                provider: targetProvider,
                activeCredentialEpoch: activeEpochFor(targetProvider),
                responseCredentialEpoch: capturedEpoch,
              })
            ) {
              return prev;
            }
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
                  const activeSeasonKey = showEpisodesSeasonCacheKey(
                    selectedEpisodeGroupIdRef.current,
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
                        loadedPage: 0,
                        pendingPage: 0,
                        hasNextPage: false,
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
          if (
            activeEpochFor(targetProvider) === capturedEpoch &&
            canAcceptShowDetailsResponse({
              open: openRef.current,
              activeRequestId: entriesRef.current[targetKey]?.detailsRequestId,
              responseRequestId: reqId,
              provider: targetProvider,
              activeCredentialEpoch: activeEpochFor(targetProvider),
              responseCredentialEpoch: capturedEpoch,
            })
          ) {
            setNavStack((prev) =>
              updateProviderShowNavTitle(
                prev,
                targetProvider,
                targetId,
                result.title,
              ),
            );
          }
        })
        .catch((reason: unknown) => {
          if (!mountedRef.current || !openRef.current) return;
          if (
            activeEpochFor(targetProvider) !== capturedEpoch ||
            !canAcceptShowDetailsResponse({
              open: openRef.current,
              activeRequestId: entriesRef.current[targetKey]?.detailsRequestId,
              responseRequestId: reqId,
              provider: targetProvider,
              activeCredentialEpoch: activeEpochFor(targetProvider),
              responseCredentialEpoch: capturedEpoch,
            })
          ) {
            return;
          }
          const errText = messageFromError(reason);
          setEntries((prev) => {
            const cur = prev[targetKey];
            if (
              !cur ||
              activeEpochFor(targetProvider) !== capturedEpoch ||
              !canAcceptShowDetailsResponse({
                open: openRef.current,
                activeRequestId: cur.detailsRequestId,
                responseRequestId: reqId,
                provider: targetProvider,
                activeCredentialEpoch: activeEpochFor(targetProvider),
                responseCredentialEpoch: capturedEpoch,
              })
            ) {
              return prev;
            }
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
      const peopleEpochFor = (pName: string) => {
        const pl = pName.toLowerCase();
        if (pl === "themoviedb") return tmdbCredentialEpochRef.current;
        if (pl === "anidb") return anidbCredentialEpochRef.current;
        if (pl === "omdb") return omdbCredentialEpochRef.current;
        if (pl === "thetvdb") return tvdbCredentialEpochRef.current;
        return 0;
      };
      const capturedPeopleEpoch = peopleEpochFor(targetProvider);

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
          if (!mountedRef.current || !openRef.current) return;
          if (peopleEpochFor(targetProvider) !== capturedPeopleEpoch) {
            return;
          }
          setEntries((prev) => {
            if (
              !openRef.current ||
              peopleEpochFor(targetProvider) !== capturedPeopleEpoch
            ) {
              return prev;
            }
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
          if (!mountedRef.current || !openRef.current) return;
          if (peopleEpochFor(targetProvider) !== capturedPeopleEpoch) {
            return;
          }
          const errText = messageFromError(reason);
          setEntries((prev) => {
            if (
              !openRef.current ||
              peopleEpochFor(targetProvider) !== capturedPeopleEpoch
            ) {
              return prev;
            }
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
      page = 1,
    ) => {
      const targetKey = showEntryKey(targetProvider, targetId);
      if (!targetKey || !targetId || seasonNumber < 0 || page < 1) return;
      const seasonKey = showEpisodesSeasonCacheKey("", seasonNumber);
      const reqId = ++requestCounterRef.current;
      const episodesEpochFor = (pName: string) => {
        const pl = pName.toLowerCase();
        if (pl === "themoviedb") return tmdbCredentialEpochRef.current;
        if (pl === "anidb") return anidbCredentialEpochRef.current;
        if (pl === "omdb") return omdbCredentialEpochRef.current;
        if (pl === "thetvdb") return tvdbCredentialEpochRef.current;
        return 0;
      };
      const capturedEpisodesEpoch = episodesEpochFor(targetProvider);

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
                page,
              ),
            },
          },
        };
      });

      let epRequest: Promise<metadata.ShowEpisodes> | undefined;
      try {
        epRequest =
          targetProvider.toLowerCase() === "kitsu" ||
          targetProvider.toLowerCase() === "thetvdb" ||
          targetProvider.toLowerCase() === "anidb"
            ? api.showEpisodesPage(
                targetProvider,
                targetId,
                seasonSummary?.id || "",
                seasonNumber,
                page,
                forceRefresh,
              )
            : api.showEpisodes(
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
          if (!mountedRef.current || !openRef.current) return;
          if (episodesEpochFor(targetProvider) !== capturedEpisodesEpoch) {
            return;
          }
          setEntries((prev) => {
            if (
              !openRef.current ||
              episodesEpochFor(targetProvider) !== capturedEpisodesEpoch
            ) {
              return prev;
            }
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
              page,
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
          if (!mountedRef.current || !openRef.current) return;
          if (episodesEpochFor(targetProvider) !== capturedEpisodesEpoch) {
            return;
          }
          const errText = messageFromError(reason);
          setEntries((prev) => {
            if (
              !openRef.current ||
              episodesEpochFor(targetProvider) !== capturedEpisodesEpoch
            ) {
              return prev;
            }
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
      requestCounterRef.current += 1;
      episodeGroupRequestRef.current += 1;
      inFlightGroupRef.current = null;
      specialsSelectedRef.current = false;
      if (activeKey) cancelActivePeople(activeKey);
      const nextEntries = pruneUnloadedShowErrors(
        clearShowEntriesForProvider(
          clearShowEntriesForProvider(
            clearShowEntriesForProvider(
              clearShowEntriesForProvider(
                clearShowEntriesForProvider(
                  clearAllTMDBShowEntries(entriesRef.current),
                  "myanimelist",
                ),
                "kitsu",
              ),
              "thetvdb",
            ),
            "omdb",
          ),
          "anidb",
        ),
      );
      entriesRef.current = nextEntries;
      setEntries((prev) =>
        pruneUnloadedShowErrors(
          clearShowEntriesForProvider(
            clearShowEntriesForProvider(
              clearShowEntriesForProvider(
                clearShowEntriesForProvider(
                  clearShowEntriesForProvider(
                    clearAllTMDBShowEntries(prev),
                    "myanimelist",
                  ),
                  "kitsu",
                ),
                "thetvdb",
              ),
              "omdb",
            ),
            "anidb",
          ),
        ),
      );
      const nextGroups = clearAllTMDBEpisodeGroupsCache(
        episodeGroupsCacheRef.current,
      );
      episodeGroupsCacheRef.current = nextGroups;
      setEpisodeGroupsCache((prev) => clearAllTMDBEpisodeGroupsCache(prev));
      setEpisodeGroupStatus("idle");
      setEpisodeGroupError("");
      return;
    }
    if (justOpened || rootChangedWhileOpen) {
      episodeGroupRequestRef.current += 1;
      inFlightGroupRef.current = null;
      specialsSelectedRef.current = false;
      setNavStack(id ? [{ provider, id, title }] : []);
      setTab("overview");
      setSelectedEpisodeSeason(0);
      setSelectedEpisodeGroupId(
        provider.toLowerCase() === "themoviedb"
          ? normalizeEpisodeGroupSelection(focusedEpisodeGroupId)
          : "",
      );
      setEpisodeGroupStatus("idle");
      setEpisodeGroupError("");
      if (justOpened && provider.toLowerCase() === "themoviedb") {
        const nextEntries = clearAllTMDBShowEntries(entriesRef.current);
        entriesRef.current = nextEntries;
        setEntries((prev) => clearAllTMDBShowEntries(prev));
        const nextGroups = clearAllTMDBEpisodeGroupsCache(
          episodeGroupsCacheRef.current,
        );
        episodeGroupsCacheRef.current = nextGroups;
        setEpisodeGroupsCache((prev) => clearAllTMDBEpisodeGroupsCache(prev));
        if (id) loadDetailsFor(provider, id, false, true);
      } else if (justOpened && provider.toLowerCase() === "myanimelist") {
        const nextEntries = clearShowEntriesForProvider(
          entriesRef.current,
          "myanimelist",
        );
        entriesRef.current = nextEntries;
        setEntries((prev) => clearShowEntriesForProvider(prev, "myanimelist"));
        if (id) loadDetailsFor(provider, id, false, true);
      } else if (justOpened && provider.toLowerCase() === "kitsu") {
        const nextEntries = clearShowEntriesForProvider(
          entriesRef.current,
          "kitsu",
        );
        entriesRef.current = nextEntries;
        setEntries((prev) => clearShowEntriesForProvider(prev, "kitsu"));
        if (id) loadDetailsFor(provider, id, false, true);
      } else if (justOpened && provider.toLowerCase() === "thetvdb") {
        const nextEntries = clearShowEntriesForProvider(
          entriesRef.current,
          "thetvdb",
        );
        entriesRef.current = nextEntries;
        setEntries((prev) => clearShowEntriesForProvider(prev, "thetvdb"));
        if (id) loadDetailsFor(provider, id, false, true);
      } else if (justOpened && provider.toLowerCase() === "omdb") {
        const nextEntries = clearShowEntriesForProvider(
          entriesRef.current,
          "omdb",
        );
        entriesRef.current = nextEntries;
        setEntries((prev) => clearShowEntriesForProvider(prev, "omdb"));
        if (id) loadDetailsFor(provider, id, false, true);
      } else if (justOpened && provider.toLowerCase() === "anidb") {
        const nextEntries = clearShowEntriesForProvider(
          entriesRef.current,
          "anidb",
        );
        entriesRef.current = nextEntries;
        setEntries((prev) => clearShowEntriesForProvider(prev, "anidb"));
        if (id) loadDetailsFor(provider, id, false, true);
      } else {
        if (rootChangedWhileOpen) {
          const nextEntries = clearShowEntriesForProvider(
            clearShowEntriesForProvider(
              clearShowEntriesForProvider(
                clearShowEntriesForProvider(
                  clearShowEntriesForProvider(
                    entriesRef.current,
                    "myanimelist",
                  ),
                  "kitsu",
                ),
                "thetvdb",
              ),
              "omdb",
            ),
            "anidb",
          );
          entriesRef.current = nextEntries;
          setEntries((prev) =>
            clearShowEntriesForProvider(
              clearShowEntriesForProvider(
                clearShowEntriesForProvider(
                  clearShowEntriesForProvider(
                    clearShowEntriesForProvider(prev, "myanimelist"),
                    "kitsu",
                  ),
                  "thetvdb",
                ),
                "omdb",
              ),
              "anidb",
            ),
          );
          setEpisodeGroupsCache((prev) =>
            clearEpisodeGroupsCacheForShow(prev, incomingKey),
          );
        }
        if (id) loadDetailsFor(provider, id, false);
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
    focusedEpisodeGroupId,
    loadDetailsFor,
    cancelActivePeople,
  ]);

  useEffect(() => {
    if (prevTmdbCredentialEpochRef.current === tmdbCredentialEpoch) return;
    prevTmdbCredentialEpochRef.current = tmdbCredentialEpoch;
    requestCounterRef.current += 1;
    episodeGroupRequestRef.current += 1;
    inFlightGroupRef.current = null;
    const nextEntries = clearAllTMDBShowEntries(entriesRef.current);
    entriesRef.current = nextEntries;
    setEntries((prev) => clearAllTMDBShowEntries(prev));
    const nextGroups = clearAllTMDBEpisodeGroupsCache(
      episodeGroupsCacheRef.current,
    );
    episodeGroupsCacheRef.current = nextGroups;
    setEpisodeGroupsCache((prev) => clearAllTMDBEpisodeGroupsCache(prev));
    setEpisodeGroupStatus("idle");
    setEpisodeGroupError("");
    if (
      openRef.current &&
      activeProvider.toLowerCase() === "themoviedb" &&
      activeID
    ) {
      loadDetailsFor(activeProvider, activeID, true);
    }
  }, [tmdbCredentialEpoch, activeProvider, activeID, loadDetailsFor]);

  useEffect(() => {
    if (prevMalCredentialEpochRef.current === malCredentialEpoch) return;
    prevMalCredentialEpochRef.current = malCredentialEpoch;
    requestCounterRef.current += 1;
    const nextEntries = clearShowEntriesForProvider(
      entriesRef.current,
      "myanimelist",
    );
    entriesRef.current = nextEntries;
    setEntries((prev) => clearShowEntriesForProvider(prev, "myanimelist"));
    if (
      openRef.current &&
      activeProvider.toLowerCase() === "myanimelist" &&
      activeID
    ) {
      loadDetailsFor(activeProvider, activeID, true);
    }
  }, [malCredentialEpoch, activeProvider, activeID, loadDetailsFor]);

  useEffect(() => {
    if (prevTvdbCredentialEpochRef.current === tvdbCredentialEpoch) return;
    prevTvdbCredentialEpochRef.current = tvdbCredentialEpoch;
    requestCounterRef.current += 1;
    const nextEntries = clearShowEntriesForProvider(
      entriesRef.current,
      "thetvdb",
    );
    entriesRef.current = nextEntries;
    setEntries((prev) => clearShowEntriesForProvider(prev, "thetvdb"));
    if (
      openRef.current &&
      activeProvider.toLowerCase() === "thetvdb" &&
      activeID
    ) {
      loadDetailsFor(activeProvider, activeID, true);
    }
  }, [tvdbCredentialEpoch, activeProvider, activeID, loadDetailsFor]);

  useEffect(() => {
    if (prevOmdbCredentialEpochRef.current === omdbCredentialEpoch) return;
    prevOmdbCredentialEpochRef.current = omdbCredentialEpoch;
    requestCounterRef.current += 1;
    const nextEntries = clearShowEntriesForProvider(entriesRef.current, "omdb");
    entriesRef.current = nextEntries;
    setEntries((prev) => clearShowEntriesForProvider(prev, "omdb"));
    if (
      openRef.current &&
      activeProvider.toLowerCase() === "omdb" &&
      activeID
    ) {
      loadDetailsFor(activeProvider, activeID, true);
    }
  }, [omdbCredentialEpoch, activeProvider, activeID, loadDetailsFor]);

  useEffect(() => {
    if (prevAnidbCredentialEpochRef.current === anidbCredentialEpoch) return;
    prevAnidbCredentialEpochRef.current = anidbCredentialEpoch;
    requestCounterRef.current += 1;
    const nextEntries = clearShowEntriesForProvider(
      entriesRef.current,
      "anidb",
    );
    entriesRef.current = nextEntries;
    setEntries((prev) => clearShowEntriesForProvider(prev, "anidb"));
    if (
      openRef.current &&
      activeProvider.toLowerCase() === "anidb" &&
      activeID
    ) {
      loadDetailsFor(activeProvider, activeID, true);
    }
  }, [anidbCredentialEpoch, activeProvider, activeID, loadDetailsFor]);

  const activeGroupKey =
    activeKey && selectedEpisodeGroupId
      ? `${activeKey}:eg:${selectedEpisodeGroupId}`
      : "";
  const activeGroupDetails = activeGroupKey
    ? (episodeGroupsCache[activeGroupKey] ?? null)
    : null;

  const loadEpisodeGroupFor = useCallback(
    (
      targetProvider: string,
      targetId: string,
      groupId: string,
      forceRefresh = false,
    ) => {
      const cleanGroup = normalizeEpisodeGroupSelection(groupId);
      const tKey = showEntryKey(targetProvider, targetId);
      if (!tKey || !targetId || !cleanGroup) return;
      const gKey = `${tKey}:eg:${cleanGroup}`;
      const existingFlight = inFlightGroupRef.current;
      if (
        !forceRefresh &&
        existingFlight &&
        existingFlight.reqId === episodeGroupRequestRef.current &&
        existingFlight.showKey === tKey &&
        existingFlight.groupId === cleanGroup
      )
        return;
      const cachedGroup = episodeGroupsCacheRef.current[gKey];
      if (!forceRefresh && cachedGroup) {
        ++episodeGroupRequestRef.current;
        inFlightGroupRef.current = null;
        setEntries((prev) =>
          prev[tKey]
            ? {
                ...prev,
                [tKey]: populateGroupEpisodesIntoEntry(
                  prev[tKey],
                  cleanGroup,
                  cachedGroup,
                ),
              }
            : prev,
        );
        setEpisodeGroupStatus("ready");
        setEpisodeGroupError("");
        return;
      }
      if (forceRefresh)
        setEpisodeGroupsCache((prev) =>
          clearEpisodeGroupsCacheForShow(prev, tKey),
        );
      const isTMDBGroup = targetProvider.toLowerCase() === "themoviedb";
      const capturedGroupEpoch = isTMDBGroup
        ? tmdbCredentialEpochRef.current
        : 0;
      const req = ++episodeGroupRequestRef.current;
      inFlightGroupRef.current = {
        reqId: req,
        showKey: tKey,
        groupId: cleanGroup,
        forceRefresh,
      };
      setEpisodeGroupStatus("loading");
      setEpisodeGroupError("");
      void api
        .showEpisodeGroup(targetProvider, targetId, cleanGroup, forceRefresh)
        .then((res) => {
          if (inFlightGroupRef.current?.reqId === req)
            inFlightGroupRef.current = null;
          if (
            !mountedRef.current ||
            !openRef.current ||
            req !== episodeGroupRequestRef.current ||
            (isTMDBGroup &&
              tmdbCredentialEpochRef.current !== capturedGroupEpoch)
          )
            return;
          setEpisodeGroupsCache((prev) =>
            !openRef.current ||
            req !== episodeGroupRequestRef.current ||
            (isTMDBGroup &&
              tmdbCredentialEpochRef.current !== capturedGroupEpoch)
              ? prev
              : { ...prev, [gKey]: res },
          );
          setEntries((prev) =>
            !openRef.current ||
            req !== episodeGroupRequestRef.current ||
            (isTMDBGroup &&
              tmdbCredentialEpochRef.current !== capturedGroupEpoch) ||
            !prev[tKey]
              ? prev
              : {
                  ...prev,
                  [tKey]: populateGroupEpisodesIntoEntry(
                    prev[tKey],
                    cleanGroup,
                    res,
                  ),
                },
          );
          if (
            openRef.current &&
            req === episodeGroupRequestRef.current &&
            (!isTMDBGroup ||
              tmdbCredentialEpochRef.current === capturedGroupEpoch) &&
            activeKeyRef.current === tKey &&
            selectedEpisodeGroupIdRef.current === cleanGroup
          ) {
            setEpisodeGroupStatus("ready");
            setEpisodeGroupError("");
          }
        })
        .catch((reason: unknown) => {
          if (inFlightGroupRef.current?.reqId === req)
            inFlightGroupRef.current = null;
          if (
            !mountedRef.current ||
            req !== episodeGroupRequestRef.current ||
            !openRef.current ||
            (isTMDBGroup &&
              tmdbCredentialEpochRef.current !== capturedGroupEpoch) ||
            activeKeyRef.current !== tKey ||
            selectedEpisodeGroupIdRef.current !== cleanGroup
          )
            return;
          setEpisodeGroupStatus("error");
          setEpisodeGroupError(messageFromError(reason));
        });
    },
    [],
  );

  useEffect(() => {
    if (
      !open ||
      !activeEntry?.details ||
      activeEntry.detailsStatus !== "ready" ||
      activeProvider.toLowerCase() !== "themoviedb" ||
      !selectedEpisodeGroupId
    ) {
      return;
    }
    if (
      episodeGroupStatusRef.current === "ready" &&
      Boolean(
        episodeGroupsCacheRef.current[
          `${activeKey}:eg:${selectedEpisodeGroupId}`
        ],
      )
    ) {
      return;
    }
    loadEpisodeGroupFor(
      activeProvider,
      activeID,
      selectedEpisodeGroupId,
      false,
    );
  }, [
    open,
    activeKey,
    activeEntry?.details,
    activeEntry?.detailsStatus,
    activeProvider,
    activeID,
    selectedEpisodeGroupId,
    loadEpisodeGroupFor,
  ]);

  const effectiveDetails = useMemo(
    () =>
      resolveEffectiveShowDetailsForGroup(
        activeEntry?.details ?? null,
        selectedEpisodeGroupId ? activeGroupDetails : null,
      ),
    [activeEntry?.details, selectedEpisodeGroupId, activeGroupDetails],
  );

  useEffect(() => {
    if (!open || !effectiveDetails || activeEntry?.detailsStatus !== "ready") {
      return;
    }
    const seasons = effectiveDetails.seasons ?? [];
    if (!seasons.length) {
      if (effectiveDetails.provider.toLowerCase() === "anidb") {
        const specialsOnly =
          effectiveDetails.attribution?.sections?.episodes?.note ===
          "specials-only";
        if (specialsOnly && (effectiveDetails.specialsCount ?? 0) > 0) {
          specialsSelectedRef.current = true;
          setSelectedEpisodeSeason(0);
        } else {
          setSelectedEpisodeSeason((current) =>
            current === 0 &&
            specialsSelectedRef.current &&
            (effectiveDetails.specialsCount ?? 0) > 0
              ? 0
              : 1,
          );
        }
      } else {
        setSelectedEpisodeSeason(0);
      }
      return;
    }
    setSelectedEpisodeSeason((current) => {
      if (
        current === 0 &&
        specialsSelectedRef.current &&
        seasons.some((item) => item.season === 0)
      ) {
        return 0;
      }
      if (current > 0 && seasons.some((item) => item.season === current)) {
        return current;
      }
      specialsSelectedRef.current = false;
      return pickInitialShowSeason(seasons, focusedSeason);
    });
  }, [
    open,
    activeKey,
    activeEntry?.detailsStatus,
    effectiveDetails,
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
    if (
      cur.details.provider.toLowerCase() === "themoviedb" &&
      selectedEpisodeGroupId
    ) {
      return;
    }
    const usesLazyEpisodes =
      cur.details.provider.toLowerCase() !== "anilist" &&
      showSectionSupported(cur.details, "episodes");
    if (!usesLazyEpisodes) return;
    const seasons = cur.details.seasons ?? [];
    const isAniDB = cur.details.provider.toLowerCase() === "anidb";
    const hasSpecialsSeason =
      selectedEpisodeSeason === 0 &&
      specialsSelectedRef.current &&
      (seasons.some((s) => s.season === 0) ||
        (isAniDB && (cur.details.specialsCount ?? 0) > 0));
    const targetSeason = hasSpecialsSeason
      ? 0
      : selectedEpisodeSeason > 0
        ? selectedEpisodeSeason
        : isAniDB
          ? 1
          : pickInitialShowSeason(seasons, focusedSeason);
    const seasonSummary = seasons.find((s) => s.season === targetSeason);
    const seasonState =
      cur.episodesBySeason?.[
        showEpisodesSeasonCacheKey(selectedEpisodeGroupId, targetSeason)
      ];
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
    selectedEpisodeGroupId,
    loadEpisodesForSeason,
  ]);

  const details = effectiveDetails ?? null;
  const detailsError = activeEntry?.detailsError ?? "";
  const hasPreloadError = !details && Boolean(detailsError);
  const isInitialLoading =
    activeEntry?.detailsStatus === "loading" && !details && !detailsError;
  const isErrorRetrying =
    hasPreloadError && activeEntry?.detailsStatus === "loading";
  const isRefreshing = activeEntry?.detailsStatus === "loading" && !!details;

  const [showInitialSkeleton, setShowInitialSkeleton] = useState(false);
  useEffect(() => {
    if (!open || !isInitialLoading) {
      setShowInitialSkeleton(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowInitialSkeleton(true);
    }, SHOW_DETAILS_BUSY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [open, isInitialLoading, activeKey]);

  const [retryFeedbackHold, setRetryFeedbackHold] = useState(false);
  const retryFeedbackTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (retryFeedbackTimerRef.current !== null) {
      window.clearTimeout(retryFeedbackTimerRef.current);
      retryFeedbackTimerRef.current = null;
    }
    setRetryFeedbackHold(false);
  }, [open, activeKey]);
  useEffect(() => {
    if (details || !detailsError) {
      if (retryFeedbackTimerRef.current !== null) {
        window.clearTimeout(retryFeedbackTimerRef.current);
        retryFeedbackTimerRef.current = null;
      }
      setRetryFeedbackHold(false);
    }
  }, [details, detailsError]);
  useEffect(() => {
    return () => {
      if (retryFeedbackTimerRef.current !== null) {
        window.clearTimeout(retryFeedbackTimerRef.current);
        retryFeedbackTimerRef.current = null;
      }
    };
  }, []);

  const showErrorRetryBusy = resolveShowDetailsRetryBusy({
    retrying: isErrorRetrying,
    feedbackHoldActive: retryFeedbackHold,
    hasDetails: Boolean(details),
  });

  const errorPresentation = useMemo(
    () =>
      detailsError
        ? classifyShowDetailsError(detailsError, activeProvider)
        : null,
    [detailsError, activeProvider],
  );
  const providerCredentialKey = useMemo(
    () => providerCredentialKeyForShow(activeProvider) as CredentialKey | null,
    [activeProvider],
  );

  const peopleLabels = useMemo(() => showPeopleLabels(details), [details]);
  const activeProviderLower = activeProvider.toLowerCase();
  const showCastTab = details
    ? showSectionSupported(details, "characters")
    : activeProviderLower !== "myanimelist";
  const showCrewTab = details
    ? showSectionSupported(details, "staff")
    : activeProviderLower !== "myanimelist";
  const showEpisodesTab = details
    ? showSectionSupported(details, "episodes") ||
      details.provider.toLowerCase() === "myanimelist"
    : true;
  const showRelatedTab = details
    ? showSectionSupported(details, "related")
    : activeProviderLower === "anilist" ||
      activeProviderLower === "kitsu" ||
      activeProviderLower === "myanimelist" ||
      activeProviderLower === "anidb";
  const showStatsTab = details
    ? showSectionSupported(details, "statistics")
    : activeProviderLower === "anilist" ||
      activeProviderLower === "myanimelist" ||
      activeProviderLower === "kitsu";

  useEffect(() => {
    if (!details) {
      if (tab !== "overview") setTab("overview");
      return;
    }
    if (
      (tab === "episodes" && !showEpisodesTab) ||
      (tab === "characters" && !showCastTab) ||
      (tab === "staff" && !showCrewTab) ||
      (tab === "related" && !showRelatedTab)
    ) {
      setTab("overview");
    }
  }, [details, tab, showEpisodesTab, showCastTab, showCrewTab, showRelatedTab]);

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
    episodeGroupRequestRef.current += 1;
    inFlightGroupRef.current = null;
    specialsSelectedRef.current = false;
    setTab("overview");
    setSelectedEpisodeSeason(0);
    setSelectedEpisodeGroupId("");
    setEpisodeGroupStatus("idle");
    setEpisodeGroupError("");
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
    episodeGroupRequestRef.current += 1;
    inFlightGroupRef.current = null;
    specialsSelectedRef.current = false;
    setNavStack(popped.stack);
    setTab("overview");
    setSelectedEpisodeSeason(0);
    setSelectedEpisodeGroupId("");
    setEpisodeGroupStatus("idle");
    setEpisodeGroupError("");
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  };

  const handleRefreshShow = () => {
    if (!activeID) return;
    if (
      entriesRef.current[activeKey]?.detailsStatus === "loading" ||
      retryFeedbackHold
    ) {
      return;
    }
    if (!details && detailsError) {
      if (retryFeedbackTimerRef.current !== null) {
        window.clearTimeout(retryFeedbackTimerRef.current);
      }
      setRetryFeedbackHold(true);
      retryFeedbackTimerRef.current = window.setTimeout(() => {
        retryFeedbackTimerRef.current = null;
        setRetryFeedbackHold(false);
      }, SHOW_DETAILS_RETRY_FEEDBACK_MIN_MS);
    }
    episodeGroupRequestRef.current += 1;
    inFlightGroupRef.current = null;
    if (activeKey)
      setEpisodeGroupsCache((prev) =>
        clearEpisodeGroupsCacheForShow(prev, activeKey),
      );
    loadDetailsFor(activeProvider, activeID, true);
    if (
      selectedEpisodeGroupId &&
      activeProvider.toLowerCase() === "themoviedb"
    ) {
      loadEpisodeGroupFor(
        activeProvider,
        activeID,
        selectedEpisodeGroupId,
        true,
      );
    }
  };

  const tabDefinitions = useMemo(() => {
    const epCount = resolveEpisodesTabBadgeCount(details);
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
    }> = [{ key: "overview", label: "Overview", Icon: BookOpen }];
    if (showEpisodesTab) {
      list.push({
        key: "episodes",
        label: epCount > 0 ? `Episodes (${epCount})` : "Episodes",
        Icon: Tv,
      });
    }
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
    showEpisodesTab,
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

  const rawActiveEpisodeSeasonState =
    activeEntry?.episodesBySeason?.[
      showEpisodesSeasonCacheKey(selectedEpisodeGroupId, selectedEpisodeSeason)
    ];
  const activeEpisodeSeasonState = resolveGroupEpisodesTabState(
    rawActiveEpisodeSeasonState,
    {
      selectedEpisodeGroupId,
      episodeGroupStatus,
      episodeGroupError,
      activeDetailsSeasonsCount: details?.seasons?.length ?? 0,
    },
  );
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
      activeEpisodeSeasonState.status === "loading" ||
      (Boolean(selectedEpisodeGroupId) && episodeGroupStatus === "loading")),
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
              showInitialSkeleton || isRefreshing || isActiveEpisodesLoading
            }
            showSkeleton={showInitialSkeleton}
            hasError={hasPreloadError}
            errorSubtitle={hasPreloadError ? errorPresentation?.subtitle : ""}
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
                  disabled={!details && key !== tab}
                  className="sd-tab disabled:cursor-default! disabled:opacity-45!"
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
                  className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_10%,var(--panel))] px-4 py-2.5 text-[12px]"
                  role="alert"
                >
                  <span>
                    Refresh failed:{" "}
                    {formatCleanShowDetailsError(detailsError, activeProvider)}
                  </span>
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
                showInitialSkeleton ? (
                  <ShowDetailsSkeleton />
                ) : null
              ) : hasPreloadError && errorPresentation ? (
                <div className="flex min-h-full items-center justify-center py-4">
                  <div
                    className="mx-auto flex w-full max-w-[520px] flex-col items-center gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-7 text-center shadow-[0_12px_34px_rgb(0_0_0/18%)]"
                    role="alert"
                  >
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-full border ${
                        errorPresentation.kind === "missing-credentials" ||
                        errorPresentation.kind === "rate-limited"
                          ? "border-[color-mix(in_srgb,var(--warning)_42%,var(--border))] bg-[color-mix(in_srgb,var(--warning)_12%,var(--panel))] text-[var(--warning)]"
                          : "border-[color-mix(in_srgb,var(--danger)_38%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_12%,var(--panel))] text-[var(--danger)]"
                      }`}
                    >
                      {errorPresentation.kind === "missing-credentials" ||
                      errorPresentation.kind === "invalid-credentials" ? (
                        <KeyRound className="h-5 w-5" />
                      ) : errorPresentation.kind === "rate-limited" ? (
                        <Clock className="h-5 w-5" />
                      ) : (
                        <AlertCircle className="h-5 w-5" />
                      )}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <strong className="text-[15.5px] font-[650] tracking-[-0.01em] text-[var(--text)]">
                        {errorPresentation.title}
                      </strong>
                      <p className="max-w-[46ch] text-[12.5px] leading-[1.6] text-balance text-[var(--secondary)]">
                        {errorPresentation.summary}
                      </p>
                    </div>

                    {errorPresentation.detail ? (
                      <div className="max-w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-[11.5px] leading-[1.45] break-words text-[var(--muted)]">
                        {errorPresentation.detail}
                      </div>
                    ) : null}

                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                      {errorPresentation.canConfigureSettings &&
                      providerCredentialKey &&
                      onOpenProviderSettings ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onOpenChange(false);
                              onOpenProviderSettings(providerCredentialKey);
                            }}
                            className="sd-btn-accent"
                          >
                            <Settings className="h-3.5 w-3.5" />
                            Open {activeProvider} settings
                          </button>
                          <button
                            type="button"
                            disabled={showErrorRetryBusy}
                            onClick={handleRefreshShow}
                            className="sd-btn disabled:cursor-progress! disabled:opacity-90!"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${showErrorRetryBusy ? "animate-spin motion-reduce:animate-none" : ""}`}
                            />
                            <span className="inline-grid place-items-center whitespace-nowrap">
                              <span className="col-start-1 row-start-1">
                                {showErrorRetryBusy
                                  ? "Checking..."
                                  : "Try again"}
                              </span>
                              <span
                                aria-hidden="true"
                                className="invisible col-start-1 row-start-1"
                              >
                                Checking...
                              </span>
                              <span
                                aria-hidden="true"
                                className="invisible col-start-1 row-start-1"
                              >
                                Try again
                              </span>
                            </span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={showErrorRetryBusy}
                          onClick={handleRefreshShow}
                          className="sd-btn-accent disabled:cursor-progress! disabled:opacity-90!"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${showErrorRetryBusy ? "animate-spin motion-reduce:animate-none" : ""}`}
                          />
                          <span className="inline-grid place-items-center whitespace-nowrap">
                            <span className="col-start-1 row-start-1">
                              {showErrorRetryBusy ? "Retrying..." : "Try again"}
                            </span>
                            <span
                              aria-hidden="true"
                              className="invisible col-start-1 row-start-1"
                            >
                              Retrying...
                            </span>
                            <span
                              aria-hidden="true"
                              className="invisible col-start-1 row-start-1"
                            >
                              Try again
                            </span>
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenChange(false)}
                        className="sd-btn"
                      >
                        Close
                      </button>
                    </div>

                    <p className="w-full border-t border-[var(--border)] pt-3 text-[11px] leading-[1.45] text-[var(--muted)]">
                      Your selected metadata, season focus, imported files, and
                      rename plan are unchanged.
                    </p>
                  </div>
                </div>
              ) : details && activeEntry ? (
                <>
                  <Tabs.Content value="overview" className="outline-none">
                    <ShowDetailsOverviewTab
                      key={activeKey}
                      details={details}
                      onNavigateAnime={handleNavigateAnime}
                      onSelectSeason={(targetSeason) => {
                        specialsSelectedRef.current = targetSeason === 0;
                        setSelectedEpisodeSeason(targetSeason);
                        handleTabChange("episodes");
                      }}
                      onSelectTab={(targetTab) => handleTabChange(targetTab)}
                    />
                  </Tabs.Content>

                  {showEpisodesTab ? (
                    <Tabs.Content value="episodes" className="outline-none">
                      <ShowDetailsEpisodesTab
                        key={activeKey}
                        details={details}
                        originalSeasons={activeEntry?.details?.seasons}
                        originalSpecialsCount={
                          activeEntry?.details?.specialsCount ?? 0
                        }
                        resolvedEpisodeGroupsById={(() => {
                          const map: Record<
                            string,
                            metadata.ShowEpisodeGroupDetails
                          > = {};
                          const prefix = `${activeKey}:eg:`;
                          for (const [k, v] of Object.entries(
                            episodeGroupsCache,
                          )) {
                            if (k.startsWith(prefix) && v?.groupId)
                              map[v.groupId] = v;
                          }
                          return map;
                        })()}
                        selectedSeason={selectedEpisodeSeason}
                        episodesState={activeEpisodeSeasonState}
                        episodesBySeason={activeEntry?.episodesBySeason}
                        episodesRequestExpected={expectsEpisodesRequest}
                        selectedEpisodeGroupId={selectedEpisodeGroupId}
                        episodeGroupLoading={episodeGroupStatus === "loading"}
                        awaitingEpisodeGroup={Boolean(
                          selectedEpisodeGroupId &&
                          !activeGroupDetails &&
                          episodeGroupStatus !== "error",
                        )}
                        onSelectEpisodeGroup={(nextGroupId) => {
                          const cleanNext =
                            normalizeEpisodeGroupSelection(nextGroupId);
                          if (cleanNext === selectedEpisodeGroupId) return;
                          episodeGroupRequestRef.current += 1;
                          inFlightGroupRef.current = null;
                          specialsSelectedRef.current = false;
                          setSelectedEpisodeGroupId(cleanNext);
                          setEpisodeGroupError("");
                          const baseDetails = activeEntry?.details ?? null;
                          if (!cleanNext) {
                            episodeGroupStatusRef.current = "idle";
                            setEpisodeGroupStatus("idle");
                            setSelectedEpisodeSeason(
                              pickInitialShowSeason(
                                baseDetails?.seasons ?? [],
                                focusedSeason,
                              ),
                            );
                            return;
                          }
                          const nextCacheKey = activeKey
                            ? `${activeKey}:eg:${cleanNext}`
                            : "";
                          const cachedGroup = nextCacheKey
                            ? episodeGroupsCacheRef.current[nextCacheKey]
                            : undefined;
                          if (cachedGroup && baseDetails) {
                            const nextEffective =
                              resolveEffectiveShowDetailsForGroup(
                                baseDetails,
                                cachedGroup,
                              );
                            setEntries((prev) =>
                              prev[activeKey]
                                ? {
                                    ...prev,
                                    [activeKey]: populateGroupEpisodesIntoEntry(
                                      prev[activeKey],
                                      cleanNext,
                                      cachedGroup,
                                    ),
                                  }
                                : prev,
                            );
                            episodeGroupStatusRef.current = "ready";
                            setEpisodeGroupStatus("ready");
                            setSelectedEpisodeSeason(
                              pickInitialShowSeason(
                                nextEffective?.seasons ?? [],
                                focusedSeason,
                              ),
                            );
                            return;
                          }
                          episodeGroupStatusRef.current = "loading";
                          setEpisodeGroupStatus("loading");
                          setSelectedEpisodeSeason(0);
                        }}
                        onSelectSeason={(nextSeason) => {
                          specialsSelectedRef.current = nextSeason === 0;
                          setSelectedEpisodeSeason(nextSeason);
                        }}
                        onLoadMoreEpisodes={(nextPage) => {
                          const seasonSummary = details.seasons?.find(
                            (item) => item.season === selectedEpisodeSeason,
                          );
                          loadEpisodesForSeason(
                            activeProvider,
                            activeID,
                            seasonSummary,
                            selectedEpisodeSeason,
                            false,
                            nextPage,
                          );
                        }}
                        onRetryEpisodes={() => {
                          if (selectedEpisodeGroupId) {
                            loadEpisodeGroupFor(
                              activeProvider,
                              activeID,
                              selectedEpisodeGroupId,
                              true,
                            );
                            return;
                          }
                          const seasonSummary = details.seasons?.find(
                            (item) => item.season === selectedEpisodeSeason,
                          );
                          const retryPage =
                            activeProvider.toLowerCase() === "kitsu" ||
                            activeProvider.toLowerCase() === "thetvdb" ||
                            activeProvider.toLowerCase() === "anidb"
                              ? retryEpisodesPageTarget(
                                  activeEpisodeSeasonState,
                                )
                              : 1;
                          loadEpisodesForSeason(
                            activeProvider,
                            activeID,
                            seasonSummary,
                            selectedEpisodeSeason,
                            retryPage === 1,
                            retryPage,
                          );
                        }}
                      />
                    </Tabs.Content>
                  ) : null}

                  {showCastTab ? (
                    <Tabs.Content value="characters" className="outline-none">
                      {details.provider.toLowerCase() === "omdb" ? (
                        <ShowDetailsStaffTab
                          state={activeEntry.characters}
                          itemNoun="cast member"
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
                      ) : (
                        <ShowDetailsCharactersTab
                          state={activeEntry.characters}
                          itemNoun={
                            details.provider.toLowerCase() === "anilist" ||
                            details.provider.toLowerCase() === "kitsu" ||
                            details.provider.toLowerCase() === "anidb"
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
                      )}
                    </Tabs.Content>
                  ) : null}

                  {showCrewTab ? (
                    <Tabs.Content value="staff" className="outline-none">
                      <ShowDetailsStaffTab
                        state={activeEntry.staff}
                        itemNoun={
                          details.provider.toLowerCase() === "anilist" ||
                          details.provider.toLowerCase() === "kitsu" ||
                          details.provider.toLowerCase() === "anidb"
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

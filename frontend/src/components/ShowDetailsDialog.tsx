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
  beginPeopleRequest,
  cancelPendingPeopleRequest,
  completePeopleRequest,
  createEmptyPeopleState,
  createEmptyShowEntry,
  failPeopleRequest,
  resolveEpisodesTabCount,
  popShowNav,
  pushShowNav,
  resetEntryForRefresh,
  retryPeoplePageTarget,
  updateShowNavTitle,
  type ShowCacheEntry,
  type ShowNavEntry,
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
  ShowCacheEntry<metadata.ShowDetails, metadata.ShowPerson>
>;

function messageFromError(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^error:\s*/i, "").trim();
}

export function ShowDetailsDialog({
  open,
  onOpenChange,
  id,
  title,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  id: string;
  title: string;
}) {
  const [navStack, setNavStack] = useState<ShowNavEntry[]>(() =>
    id ? [{ id, title }] : [],
  );
  const [tab, setTab] = useState<Tab>("overview");
  const [entries, setEntries] = useState<EntryMap>({});

  const entriesRef = useRef<EntryMap>(entries);
  entriesRef.current = entries;

  const requestCounterRef = useRef(0);
  const mountedRef = useRef(true);
  const wasOpenRef = useRef(false);
  const rootIdRef = useRef(id);
  const scrollBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const currentNav = navStack[navStack.length - 1];
  const activeID = currentNav?.id || id;
  const fallbackTitle = currentNav?.title || title;
  const backTarget = navStack.length > 1 ? navStack[navStack.length - 2] : null;

  const activeEntry = useMemo(
    () =>
      activeID
        ? (entries[activeID] ??
          createEmptyShowEntry<metadata.ShowDetails, metadata.ShowPerson>(
            activeID,
          ))
        : null,
    [entries, activeID],
  );

  const loadDetailsFor = useCallback(
    (targetId: string, forceRefresh: boolean) => {
      if (!targetId) return;
      const existing = entriesRef.current[targetId];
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
        createEmptyShowEntry<metadata.ShowDetails, metadata.ShowPerson>(
          targetId,
        );
      const nextEntry = forceRefresh
        ? resetEntryForRefresh(base, reqId)
        : {
            ...base,
            detailsStatus: "loading" as const,
            detailsError: "",
            detailsRequestId: reqId,
          };
      entriesRef.current = { ...entriesRef.current, [targetId]: nextEntry };
      setEntries((prev) => {
        const cur = prev[targetId];
        if (!cur && !existing) return { ...prev, [targetId]: nextEntry };
        const latestBase =
          cur ??
          createEmptyShowEntry<metadata.ShowDetails, metadata.ShowPerson>(
            targetId,
          );
        const updated = forceRefresh
          ? resetEntryForRefresh(latestBase, reqId)
          : {
              ...latestBase,
              detailsStatus: "loading" as const,
              detailsError: "",
              detailsRequestId: reqId,
            };
        return { ...prev, [targetId]: updated };
      });

      void api
        .showDetails("AniList", targetId, forceRefresh)
        .then((result) => {
          if (!mountedRef.current) return;
          setEntries((prev) => {
            const cur = prev[targetId];
            if (!cur || cur.detailsRequestId !== reqId) return prev;
            return {
              ...prev,
              [targetId]: {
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
              },
            };
          });
          setNavStack((prev) =>
            updateShowNavTitle(prev, targetId, result.title),
          );
        })
        .catch((reason: unknown) => {
          if (!mountedRef.current) return;
          const errText = messageFromError(reason);
          setEntries((prev) => {
            const cur = prev[targetId];
            if (!cur || cur.detailsRequestId !== reqId) return prev;
            return {
              ...prev,
              [targetId]: {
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
      targetId: string,
      kind: "characters" | "staff",
      page: number,
      forceRefresh = false,
    ) => {
      if (!targetId || page < 1) return;
      const reqId = ++requestCounterRef.current;

      setEntries((prev) => {
        const base =
          prev[targetId] ??
          createEmptyShowEntry<metadata.ShowDetails, metadata.ShowPerson>(
            targetId,
          );
        return {
          ...prev,
          [targetId]: {
            ...base,
            [kind]: beginPeopleRequest(base[kind], page, reqId),
          },
        };
      });

      void api
        .showPeople("AniList", targetId, kind, page, forceRefresh)
        .then((result) => {
          if (!mountedRef.current) return;
          setEntries((prev) => {
            const cur = prev[targetId];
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
              [targetId]: {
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
            const cur = prev[targetId];
            if (!cur) return prev;
            const nextPeople = failPeopleRequest(cur[kind], errText, reqId);
            if (nextPeople === cur[kind]) return prev;
            return {
              ...prev,
              [targetId]: {
                ...cur,
                [kind]: nextPeople,
              },
            };
          });
        });
    },
    [],
  );

  const cancelActivePeople = useCallback((targetId: string) => {
    if (!targetId) return;
    setEntries((prev) => {
      const cur = prev[targetId];
      if (!cur) return prev;
      const nextChars = cancelPendingPeopleRequest(cur.characters);
      const nextStaff = cancelPendingPeopleRequest(cur.staff);
      if (nextChars === cur.characters && nextStaff === cur.staff) {
        return prev;
      }
      return {
        ...prev,
        [targetId]: { ...cur, characters: nextChars, staff: nextStaff },
      };
    });
  }, []);

  // Coordinate open/close lifecycle, root-show transitions, and initial/in-modal loading
  // without issuing duplicate IPC calls or clearing navStack during the close animation.
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    const rootChangedWhileOpen = open && rootIdRef.current !== id;
    wasOpenRef.current = open;
    rootIdRef.current = id;

    if (!open) {
      if (activeID) {
        cancelActivePeople(activeID);
      }
      return;
    }

    if (justOpened || rootChangedWhileOpen) {
      setNavStack(id ? [{ id, title }] : []);
      setTab("overview");
      if (id) {
        loadDetailsFor(id, false);
      }
      return;
    }

    if (activeID) {
      loadDetailsFor(activeID, false);
    }
  }, [open, id, title, activeID, loadDetailsFor, cancelActivePeople]);

  // Lazy-load page 1 of Characters or Staff only when that tab is active and details are ready.
  useEffect(() => {
    if (!open || !activeID) return;
    if (tab !== "characters" && tab !== "staff") return;
    const cur = entriesRef.current[activeID];
    if (!cur?.details || cur.detailsStatus !== "ready") return;
    const peopleState = cur[tab];
    if (peopleState.status === "idle") {
      loadPeoplePageFor(activeID, tab, 1, false);
    }
  }, [open, activeID, tab, activeEntry?.detailsStatus, loadPeoplePageFor]);

  const handleTabChange = (nextTab: Tab) => {
    if (nextTab === tab) return;
    if (activeID && (tab === "characters" || tab === "staff")) {
      const leavingKind = tab;
      setEntries((prev) => {
        const cur = prev[activeID];
        if (!cur) return prev;
        const nextPeople = cancelPendingPeopleRequest(cur[leavingKind]);
        if (nextPeople === cur[leavingKind]) return prev;
        return {
          ...prev,
          [activeID]: { ...cur, [leavingKind]: nextPeople },
        };
      });
    }
    setTab(nextTab);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  };

  const handleNavigateAnime = (nextId: string, nextTitle: string) => {
    if (!nextId || nextId === activeID) return;
    if (activeID) {
      cancelActivePeople(activeID);
    }
    setNavStack((prev) => pushShowNav(prev, nextId, nextTitle));
    setTab("overview");
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  };

  const handleBack = () => {
    const popped = popShowNav(navStack);
    if (!popped.previous) return;
    if (activeID) {
      cancelActivePeople(activeID);
    }
    setNavStack(popped.stack);
    setTab("overview");
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  };

  const handleRefreshShow = () => {
    if (!activeID) return;
    loadDetailsFor(activeID, true);
  };

  const details = activeEntry?.details ?? null;
  const isInitialLoading = activeEntry?.detailsStatus === "loading" && !details;
  const isRefreshing = activeEntry?.detailsStatus === "loading" && !!details;
  const detailsError = activeEntry?.detailsError ?? "";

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

    return [
      { key: "overview" as const, label: "Overview", Icon: BookOpen },
      {
        key: "episodes" as const,
        label: epCount > 0 ? `Episodes (${epCount})` : "Episodes",
        Icon: Tv,
      },
      {
        key: "characters" as const,
        label: exactChars > 0 ? `Characters (${exactChars})` : "Characters",
        Icon: Users,
      },
      {
        key: "staff" as const,
        label: exactStaff > 0 ? `Staff (${exactStaff})` : "Staff",
        Icon: Clapperboard,
      },
      {
        key: "related" as const,
        label: details?.related?.length
          ? `Related (${details.related.length})`
          : "Related",
        Icon: Layers,
      },
      { key: "sources" as const, label: "Sources & Stats", Icon: Info },
    ];
  }, [
    details,
    activeEntry?.characters.status,
    activeEntry?.characters.hasNextPage,
    activeEntry?.characters.items.length,
    activeEntry?.staff.status,
    activeEntry?.staff.hasNextPage,
    activeEntry?.staff.items.length,
  ]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[47000]! bg-black/58!" />
        <Dialog.Content
          aria-describedby="show-details-description"
          className="rensaku-sd rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[47001]! grid! h-[min(860px,calc(100vh-34px))]! w-[min(1120px,calc(100vw-34px))]! -translate-x-1/2! -translate-y-1/2! grid-rows-[auto_auto_minmax(0,1fr)]! overflow-hidden! rounded-[13px]! border! border-[var(--border)]! bg-[var(--bg)]! text-[var(--text)]! shadow-[0_32px_100px_rgb(0_0_0/72%)]! outline-none!"
        >
          <Dialog.Description id="show-details-description" className="sr-only">
            Anime details provided by AniList without modifying Rensaku
            selection, imported files, or rename plans.
          </Dialog.Description>

          <ShowDetailsHeader
            details={details}
            fallbackTitle={fallbackTitle}
            loading={isInitialLoading || isRefreshing}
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
              {/* Inline refresh error banner when cached details remain visible */}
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
                      key={details.id}
                      details={details}
                      onNavigateAnime={handleNavigateAnime}
                      onSelectTab={(targetTab) => handleTabChange(targetTab)}
                    />
                  </Tabs.Content>

                  <Tabs.Content value="episodes" className="outline-none">
                    <ShowDetailsEpisodesTab
                      key={details.id}
                      details={details}
                    />
                  </Tabs.Content>

                  <Tabs.Content value="characters" className="outline-none">
                    <ShowDetailsCharactersTab
                      state={activeEntry.characters}
                      onLoadMore={(nextPage) =>
                        loadPeoplePageFor(activeID, "characters", nextPage)
                      }
                      onRetry={() =>
                        loadPeoplePageFor(
                          activeID,
                          "characters",
                          retryPeoplePageTarget(activeEntry.characters),
                        )
                      }
                    />
                  </Tabs.Content>

                  <Tabs.Content value="staff" className="outline-none">
                    <ShowDetailsStaffTab
                      state={activeEntry.staff}
                      onLoadMore={(nextPage) =>
                        loadPeoplePageFor(activeID, "staff", nextPage)
                      }
                      onRetry={() =>
                        loadPeoplePageFor(
                          activeID,
                          "staff",
                          retryPeoplePageTarget(activeEntry.staff),
                        )
                      }
                    />
                  </Tabs.Content>

                  <Tabs.Content value="related" className="outline-none">
                    <ShowDetailsRelatedTab
                      key={details.id}
                      details={details}
                      onNavigateAnime={handleNavigateAnime}
                    />
                  </Tabs.Content>

                  <Tabs.Content value="sources" className="outline-none">
                    <ShowDetailsSourcesTab key={details.id} details={details} />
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

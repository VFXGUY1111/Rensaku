import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Info, Search, X } from "lucide-react";
import { MetadataArtwork } from "./MetadataArtwork";
import { SeasonMetadataPreview } from "./SeasonMetadataPreview";
import type { Hit, SeasonDetail } from "../types/metadata";
import {
  formatSeasonSecondaryLine,
  type SeasonPartLabelMode,
} from "../utils/tmdbEpisodeGroups.js";
import {
  filterSeasonOptions,
  formatSidebarSeasonUnit,
  resolveComboboxActiveSeason,
  resolveListboxKeyNavigation,
  resolveRevealScrollPosition,
  shouldEnableSeasonSearch,
  shouldShowImportedOnlyFilter,
} from "../utils/seasonSelector.js";

type Props = {
  disabled?: boolean;
  value: number;
  seasons: SeasonDetail[];
  show: Hit | null;
  importedSeasonTotals?: Record<number, number>;
  importedSeasonSelected?: Record<number, number>;
  mappedSeasonLabels?: Record<number, string>;
  mappedSeasonHasFiles?: Record<number, boolean>;
  partLabelMode?: SeasonPartLabelMode;
  onChange: (season: number) => void;
};

type PopupPosition = {
  left: number;
  width: number;
  availableHeight: number;
  side: "top" | "bottom";
  top?: number;
  bottom?: number;
};

const OPEN_DELAY = 300;
const CLOSE_DELAY = 180;
const PREVIEW_WIDTH = 365;
const PREVIEW_HEIGHT_ESTIMATE = 320;
const PREVIEW_NARROW_BREAKPOINT = 900;
const POPUP_VIEWPORT_PADDING = 12;
const POPUP_SIDE_OFFSET = 6;
const POPUP_FLIP_MIN_SPACE = 200;

function hasSeasonMetadata(show: Hit | null, item: SeasonDetail | null) {
  return Boolean(
    show &&
    item &&
    (item.poster ||
      item.year ||
      item.premiered ||
      item.ended ||
      item.summary ||
      item.episodes > 0),
  );
}

function compactSeasonName(
  name: string | undefined,
  showTitle: string | undefined,
  season: number,
) {
  if (!name) return `Season ${season}`;
  if (!showTitle) return name;
  const prefix = `${showTitle}:`;
  return name.toLowerCase().startsWith(prefix.toLowerCase())
    ? name.slice(prefix.length).trim()
    : name;
}

export function SeasonSelect({
  value,
  seasons,
  show,
  importedSeasonTotals = {},
  importedSeasonSelected = {},
  mappedSeasonLabels,
  mappedSeasonHasFiles,
  partLabelMode = "season",
  onChange,
  disabled = false,
}: Props) {
  const baseId = useId();
  const popupId = `${baseId}-season-popup`;
  const listboxId = `${baseId}-season-listbox`;
  const optionDomId = (targetSeason: number) =>
    `${baseId}-season-opt-${targetSeason}`;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const infoButtonRef = useRef<HTMLButtonElement>(null);
  const previewPortalRef = useRef<HTMLDivElement>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const typeaheadRef = useRef("");
  const typeaheadTimer = useRef<number | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewPinned, setPreviewPinned] = useState(false);
  const [selectOpen, setSelectOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [importedOnly, setImportedOnly] = useState(false);
  const [highlightedSeason, setHighlightedSeason] = useState<number | null>(
    null,
  );
  const [previewStyle, setPreviewStyle] = useState<CSSProperties>({});
  const [popupPos, setPopupPos] = useState<PopupPosition>({
    left: 12,
    width: 300,
    availableHeight: 272,
    side: "bottom",
    top: 12,
  });

  const selected = seasons.find((item) => item.season === value) || null;
  const importedSeasonTotal = Object.keys(importedSeasonTotals).length;
  const hasMappedLabels = Boolean(
    mappedSeasonLabels && Object.keys(mappedSeasonLabels).length > 0,
  );
  const showImportedMeta = importedSeasonTotal > 1 || hasMappedLabels;
  const hasFilesForSeason = useCallback(
    (targetSeason: number) =>
      mappedSeasonHasFiles &&
      Object.prototype.hasOwnProperty.call(mappedSeasonHasFiles, targetSeason)
        ? Boolean(mappedSeasonHasFiles[targetSeason])
        : (importedSeasonTotals[targetSeason] ?? 0) > 0,
    [mappedSeasonHasFiles, importedSeasonTotals],
  );
  const importedFileCount = hasFilesForSeason(value) ? 1 : 0;
  const unitLabel = formatSidebarSeasonUnit(partLabelMode);
  const isSearchEnabled = shouldEnableSeasonSearch(seasons.length);
  const showImportedFilterToggle = useMemo(
    () =>
      isSearchEnabled &&
      shouldShowImportedOnlyFilter(seasons, hasFilesForSeason),
    [isSearchEnabled, seasons, hasFilesForSeason],
  );
  const filteredSeasons = useMemo(
    () =>
      isSearchEnabled
        ? filterSeasonOptions(seasons, {
            query,
            importedOnly,
            showTitle: show?.title ?? "",
            unitLabel,
            hasFilesForSeason,
            mappedSeasonLabels,
          })
        : seasons,
    [
      isSearchEnabled,
      seasons,
      query,
      importedOnly,
      show?.title,
      unitLabel,
      hasFilesForSeason,
      mappedSeasonLabels,
    ],
  );
  const activeSeason = useMemo(
    () =>
      resolveComboboxActiveSeason(filteredSeasons, highlightedSeason, value),
    [filteredSeasons, highlightedSeason, value],
  );
  const activeOptionId =
    activeSeason !== null ? optionDomId(activeSeason) : undefined;

  const isSplitReleaseSegment = (label: string) =>
    /(?:\b(?:season\s+\d+|final\s+season)\b.*\bpart\s+\d+\b|\bthe\s+final\s+chapters\b)/i.test(
      label,
    );
  const secondaryLine = (
    item: SeasonDetail,
    episodesText: string,
    year: string | undefined,
  ) => {
    const label = compactSeasonName(item.name, show?.title, item.season);
    if (unitLabel === "Season" && isSplitReleaseSegment(label)) {
      return [year, episodesText].filter(Boolean).join(" · ");
    }
    return formatSeasonSecondaryLine({
      displayName: label,
      unitLabel,
      number: item.season,
      year,
      episodesText,
    });
  };
  const selectedCountLabel = (targetSeason: number) => {
    if (
      mappedSeasonLabels &&
      Object.prototype.hasOwnProperty.call(mappedSeasonLabels, targetSeason)
    ) {
      return mappedSeasonLabels[targetSeason];
    }
    const total = importedSeasonTotals[targetSeason] ?? 0;
    const selectedCount = importedSeasonSelected[targetSeason] ?? 0;
    if (total === 0) return "No local files";
    return selectedCount === total
      ? `${selectedCount} file${selectedCount === 1 ? "" : "s"} selected`
      : `${selectedCount} of ${total} files selected`;
  };
  const hasRealMetadata = hasSeasonMetadata(show, selected);

  const clearTimers = () => {
    if (openTimer.current !== null) {
      window.clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const clearTypeahead = () => {
    typeaheadRef.current = "";
    if (typeaheadTimer.current !== null) {
      window.clearTimeout(typeaheadTimer.current);
      typeaheadTimer.current = null;
    }
  };

  const computePopupPosition = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const maxAllowedWidth = Math.max(
      180,
      window.innerWidth - POPUP_VIEWPORT_PADDING * 2,
    );
    const width = Math.min(rect.width, maxAllowedWidth);
    const left = Math.max(
      POPUP_VIEWPORT_PADDING,
      Math.min(rect.left, window.innerWidth - width - POPUP_VIEWPORT_PADDING),
    );
    const spaceBelow = Math.max(
      0,
      window.innerHeight -
        rect.bottom -
        POPUP_SIDE_OFFSET -
        POPUP_VIEWPORT_PADDING,
    );
    const spaceAbove = Math.max(
      0,
      rect.top - POPUP_SIDE_OFFSET - POPUP_VIEWPORT_PADDING,
    );
    const preferTop =
      spaceBelow < POPUP_FLIP_MIN_SPACE && spaceAbove > spaceBelow;
    const side: "top" | "bottom" = preferTop ? "top" : "bottom";
    const availableHeight = Math.max(120, preferTop ? spaceAbove : spaceBelow);
    setPopupPos(
      side === "bottom"
        ? {
            left,
            width,
            availableHeight,
            side,
            top: rect.bottom + POPUP_SIDE_OFFSET,
          }
        : {
            left,
            width,
            availableHeight,
            side,
            bottom: Math.max(
              POPUP_VIEWPORT_PADDING,
              window.innerHeight - rect.top + POPUP_SIDE_OFFSET,
            ),
          },
    );
  };

  const revealSeasonOption = (targetSeason: number | null) => {
    if (targetSeason === null) return;
    const viewport = viewportRef.current;
    const optionEl = optionRefs.current[targetSeason];
    if (!viewport || !optionEl) return;
    const vpRect = viewport.getBoundingClientRect();
    const optRect = optionEl.getBoundingClientRect();
    const nextTop = resolveRevealScrollPosition({
      scrollOffset: viewport.scrollTop,
      viewportSize: viewport.clientHeight,
      contentSize: viewport.scrollHeight,
      itemStart: optRect.top - vpRect.top + viewport.scrollTop,
      itemSize: optRect.height,
      padding: 6,
    });
    if (nextTop !== null) {
      viewport.scrollTop = nextTop;
    }
  };

  const openPopup = (highlightEdge: "selected" | "last" = "selected") => {
    if (disabled) return;
    clearTimers();
    clearTypeahead();
    setPreviewOpen(false);
    setPreviewPinned(false);
    setQuery("");
    setImportedOnly(false);
    const initialSeason =
      highlightEdge === "last" && !isSearchEnabled && seasons.length > 0
        ? seasons[seasons.length - 1].season
        : resolveComboboxActiveSeason(seasons, null, value);
    setHighlightedSeason(initialSeason);
    computePopupPosition();
    setSelectOpen(true);
  };

  const closePopup = ({ restoreFocus = false } = {}) => {
    clearTimers();
    clearTypeahead();
    setSelectOpen(false);
    setPreviewOpen(false);
    setPreviewPinned(false);
    setQuery("");
    setImportedOnly(false);
    setHighlightedSeason(null);
    if (restoreFocus) {
      triggerRef.current?.focus({ preventScroll: true });
    }
  };

  const commitSelection = (targetSeason: number) => {
    closePopup({ restoreFocus: true });
    onChange(targetSeason);
  };

  useEffect(() => {
    if (!hasRealMetadata) {
      setPreviewOpen(false);
      setPreviewPinned(false);
    }
  }, [hasRealMetadata]);

  useEffect(() => {
    if (disabled) {
      setSelectOpen(false);
      setPreviewOpen(false);
      setPreviewPinned(false);
      setQuery("");
      setImportedOnly(false);
      setHighlightedSeason(null);
      clearTimers();
      clearTypeahead();
    }
  }, [disabled]);

  useEffect(() => {
    setSelectOpen(false);
    setQuery("");
    setImportedOnly(false);
    setHighlightedSeason(null);
    clearTypeahead();
  }, [show?.provider, show?.id]);

  const positionPreview = () => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = PREVIEW_WIDTH;
    const sidebar = wrapperRef.current
      ?.closest(".sidebar")
      ?.getBoundingClientRect();
    const anchorRight = sidebar?.right ?? rect.right;
    const left =
      anchorRight + 14 + width <= window.innerWidth
        ? anchorRight + 14
        : Math.max(12, window.innerWidth - width - 12);
    const top = Math.max(
      12,
      Math.min(rect.top - 24, window.innerHeight - PREVIEW_HEIGHT_ESTIMATE),
    );
    setPreviewStyle({ left, top, width });
  };

  useEffect(() => {
    return () => {
      clearTimers();
      clearTypeahead();
    };
  }, []);

  useEffect(() => {
    if (!selectOpen) return;
    computePopupPosition();
    const frameId = window.requestAnimationFrame(() => {
      computePopupPosition();
      if (isSearchEnabled) {
        searchInputRef.current?.focus({ preventScroll: true });
      } else {
        listboxRef.current?.focus({ preventScroll: true });
      }
      revealSeasonOption(activeSeason);
    });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        wrapperRef.current?.contains(target) ||
        popupRef.current?.contains(target)
      ) {
        return;
      }
      closePopup({ restoreFocus: false });
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (
        wrapperRef.current?.contains(target) ||
        popupRef.current?.contains(target)
      ) {
        return;
      }
      closePopup({ restoreFocus: false });
    };
    const onResize = () => {
      computePopupPosition();
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && popupRef.current?.contains(target)) {
        return;
      }
      computePopupPosition();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePopup({ restoreFocus: true });
      }
    };
    const sidebarEl = wrapperRef.current?.closest(".sidebar") ?? null;
    let sidebarObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && sidebarEl) {
      sidebarObserver = new ResizeObserver(onResize);
      sidebarObserver.observe(sidebarEl);
    }
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.cancelAnimationFrame(frameId);
      sidebarObserver?.disconnect();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [selectOpen, isSearchEnabled]);

  useEffect(() => {
    if (!selectOpen || activeSeason === null) return;
    revealSeasonOption(activeSeason);
  }, [selectOpen, activeSeason]);

  useEffect(() => {
    if (!previewOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !selectOpen) {
        const wasPinned = previewPinned;
        setPreviewOpen(false);
        setPreviewPinned(false);
        if (wasPinned) {
          infoButtonRef.current?.focus();
        }
      }
    };
    const onResize = () => {
      if (window.innerWidth <= PREVIEW_NARROW_BREAKPOINT) {
        setPreviewOpen(false);
        setPreviewPinned(false);
        return;
      }
      positionPreview();
    };
    const sidebarEl = wrapperRef.current?.closest(".sidebar") ?? null;
    let sidebarObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && sidebarEl) {
      sidebarObserver = new ResizeObserver(onResize);
      sidebarObserver.observe(sidebarEl);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", positionPreview, true);
    return () => {
      sidebarObserver?.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", positionPreview, true);
    };
  }, [previewOpen, previewPinned, selectOpen]);

  useEffect(() => {
    if (!previewOpen || !previewPinned) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        wrapperRef.current?.contains(target) ||
        previewPortalRef.current?.contains(target)
      ) {
        return;
      }
      setPreviewOpen(false);
      setPreviewPinned(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [previewOpen, previewPinned]);

  const showPreview = (pinned = false, allowForce = false) => {
    if (
      !show ||
      !selected ||
      !hasRealMetadata ||
      (!allowForce && selectOpen) ||
      window.innerWidth <= PREVIEW_NARROW_BREAKPOINT
    ) {
      return;
    }
    clearTimers();
    positionPreview();
    setPreviewOpen(true);
    setPreviewPinned(pinned);
  };

  const scheduleOpen = () => {
    if (!hasRealMetadata || selectOpen || previewPinned) return;
    clearTimers();
    openTimer.current = window.setTimeout(() => showPreview(false), OPEN_DELAY);
  };

  const scheduleClose = () => {
    if (previewPinned) return;
    clearTimers();
    closeTimer.current = window.setTimeout(
      () => setPreviewOpen(false),
      CLOSE_DELAY,
    );
  };

  const handlePopupKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      if (!isSearchEnabled) {
        event.preventDefault();
        closePopup({ restoreFocus: true });
        return;
      }
      const focusables = Array.from(
        popupRef.current?.querySelectorAll<HTMLElement>(
          "input:not([disabled]), button:not([disabled])",
        ) ?? [],
      );
      const currentEl = document.activeElement as HTMLElement | null;
      const pos = currentEl ? focusables.indexOf(currentEl) : -1;
      if (
        focusables.length === 0 ||
        (!event.shiftKey && (pos === -1 || pos >= focusables.length - 1)) ||
        (event.shiftKey && pos <= 0)
      ) {
        event.preventDefault();
        closePopup({ restoreFocus: true });
      }
    }
  };

  const handleSearchInputKeyDown = (
    event: ReactKeyboardEvent<HTMLInputElement>,
  ) => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      ((event.key === "Home" || event.key === "End") && query === "")
    ) {
      if (filteredSeasons.length === 0) return;
      event.preventDefault();
      const currentIndex = filteredSeasons.findIndex(
        (item) => item.season === activeSeason,
      );
      const nextIndex = resolveListboxKeyNavigation(
        event.key,
        currentIndex,
        filteredSeasons.length,
      );
      if (nextIndex !== null && filteredSeasons[nextIndex]) {
        setHighlightedSeason(filteredSeasons[nextIndex].season);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (activeSeason !== null) {
        commitSelection(activeSeason);
      }
    }
  };

  const handleCompactListboxKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    if (isSearchEnabled) return;
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      if (filteredSeasons.length === 0) return;
      event.preventDefault();
      const currentIndex = filteredSeasons.findIndex(
        (item) => item.season === activeSeason,
      );
      const nextIndex = resolveListboxKeyNavigation(
        event.key,
        currentIndex,
        filteredSeasons.length,
      );
      if (nextIndex !== null && filteredSeasons[nextIndex]) {
        setHighlightedSeason(filteredSeasons[nextIndex].season);
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (activeSeason !== null) {
        commitSelection(activeSeason);
      }
      return;
    }
    if (
      event.key.length === 1 &&
      event.key !== " " &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      const nextBuf = typeaheadRef.current + event.key.toLowerCase();
      typeaheadRef.current = nextBuf;
      if (typeaheadTimer.current !== null) {
        window.clearTimeout(typeaheadTimer.current);
      }
      typeaheadTimer.current = window.setTimeout(() => {
        typeaheadRef.current = "";
        typeaheadTimer.current = null;
      }, 550);

      const len = filteredSeasons.length;
      if (len === 0) return;
      const startIdx = Math.max(
        0,
        filteredSeasons.findIndex((item) => item.season === activeSeason),
      );
      const findMatch = (needle: string) => {
        for (let offset = 1; offset <= len; offset++) {
          const cand = filteredSeasons[(startIdx + offset) % len];
          const label = compactSeasonName(
            cand.name,
            show?.title,
            cand.season,
          ).toLowerCase();
          if (
            label.startsWith(needle) ||
            String(cand.season).startsWith(needle)
          ) {
            return cand;
          }
        }
        return null;
      };
      const match =
        findMatch(nextBuf) ??
        (nextBuf.length > 1 ? findMatch(event.key.toLowerCase()) : null);
      if (match) {
        setHighlightedSeason(match.season);
      }
    }
  };

  const resetFilters = () => {
    setQuery("");
    setImportedOnly(false);
    setHighlightedSeason(null);
    searchInputRef.current?.focus({ preventScroll: true });
  };

  const popupContentStyle = {
    position: "fixed",
    left: popupPos.left,
    ...(popupPos.top !== undefined ? { top: popupPos.top } : {}),
    ...(popupPos.bottom !== undefined ? { bottom: popupPos.bottom } : {}),
    "--season-select-trigger-width": `${popupPos.width}px`,
    "--season-select-available-height": `${popupPos.availableHeight}px`,
  } as CSSProperties;

  return (
    <div
      ref={wrapperRef}
      className="relative block min-w-0"
      onMouseEnter={scheduleOpen}
      onMouseLeave={scheduleClose}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        data-state={selectOpen ? "open" : "closed"}
        className={`season-select-trigger relative grid w-full! min-w-0! box-border! items-center rounded-[8px]! border! border-[var(--border)]! bg-[var(--surface)]! text-left! text-[var(--text)]! hover:border-[var(--border-strong)]! focus:border-[var(--accent)]! focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_16%,transparent)]! aria-expanded:border-[var(--accent)]! aria-expanded:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_16%,transparent)]! disabled:cursor-default! disabled:opacity-[0.58]! ${
          hasRealMetadata
            ? "h-auto! min-h-[62px]! grid-cols-[27px_minmax(0,1fr)]! gap-[6px]! py-[5px]! pr-[46px]! pl-[5px]!"
            : "h-auto! min-h-[62px]! grid-cols-[minmax(0,1fr)]! px-[10px]! py-[7px]!"
        }`}
        aria-label={unitLabel}
        aria-haspopup={isSearchEnabled ? "dialog" : "listbox"}
        aria-expanded={selectOpen}
        aria-controls={
          selectOpen ? (isSearchEnabled ? popupId : listboxId) : undefined
        }
        onClick={() => {
          if (disabled) return;
          if (selectOpen) {
            closePopup({ restoreFocus: false });
          } else {
            openPopup("selected");
          }
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (
            event.key === "Enter" ||
            event.key === " " ||
            event.key === "ArrowDown"
          ) {
            event.preventDefault();
            openPopup("selected");
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            openPopup("last");
          }
        }}
      >
        {hasRealMetadata && selected ? (
          <>
            <MetadataArtwork
              src={selected.poster}
              fallbackSrc={show?.poster}
              alt=""
              className="h-[43px]! w-[27px]!"
            />
            <span className="grid w-full min-w-0 gap-0.5! overflow-hidden">
              <strong className="overflow-hidden text-ellipsis whitespace-nowrap text-[12px]! leading-[14px]!">
                {compactSeasonName(selected.name, show?.title, selected.season)}
              </strong>
              <small className="max-w-full! overflow-hidden! text-ellipsis! whitespace-nowrap text-[11px]! leading-[14px]! text-[var(--muted)]!">
                {secondaryLine(
                  selected,
                  selected.episodes > 0
                    ? `${selected.episodes} eps`
                    : selected.episodeCountProvisional
                      ? "Ongoing"
                      : "Count TBD",
                  selected.year || "Year TBD",
                )}
              </small>
              {showImportedMeta ? (
                <small
                  className="max-w-full! overflow-hidden! text-ellipsis! whitespace-nowrap text-[10.5px]! leading-[14px]! text-[var(--muted)]!"
                  title={
                    importedFileCount > 0
                      ? selectedCountLabel(value)
                      : "No local files"
                  }
                >
                  {importedFileCount > 0
                    ? selectedCountLabel(value)
                    : "No local files"}
                </small>
              ) : null}
            </span>
          </>
        ) : (
          <span className="grid w-full min-w-0 gap-0.5 overflow-hidden pl-[2px]! text-left!">
            <span className="w-full! min-w-0! justify-self-stretch! overflow-hidden! text-ellipsis! whitespace-nowrap! text-[11px]! font-[650]!">
              {partLabelMode === "part"
                ? `Part ${value} (P${String(value).padStart(2, "0")})`
                : `Season ${value} (S${String(value).padStart(2, "0")})`}
            </span>
            {showImportedMeta ? (
              <small
                className="max-w-full! overflow-hidden! text-ellipsis! whitespace-nowrap text-[10.5px]! leading-[14px]! text-[var(--muted)]!"
                title={
                  importedFileCount > 0
                    ? selectedCountLabel(value)
                    : "No local files"
                }
              >
                {importedFileCount > 0
                  ? selectedCountLabel(value)
                  : "No local files"}
              </small>
            ) : null}
          </span>
        )}
        <ChevronDown
          aria-hidden="true"
          className="absolute! right-2! h-[15px]! w-[15px]! text-[var(--muted)]!"
        />
      </button>

      {selectOpen && !disabled
        ? createPortal(
            <div
              ref={popupRef}
              id={isSearchEnabled ? popupId : undefined}
              role={isSearchEnabled ? "dialog" : undefined}
              aria-label={
                isSearchEnabled
                  ? `Select ${unitLabel.toLowerCase()}`
                  : undefined
              }
              data-side={popupPos.side}
              className="polished-select-content season-select-content"
              style={popupContentStyle}
              onKeyDown={handlePopupKeyDown}
            >
              {isSearchEnabled ? (
                <div className="season-select-search-header shrink-0 border-b border-[var(--border)] bg-[var(--panel)] p-2">
                  <div className="relative flex items-center">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--muted)]"
                    />
                    <input
                      ref={searchInputRef}
                      type="text"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={true}
                      aria-controls={listboxId}
                      aria-activedescendant={activeOptionId}
                      aria-label={`Search ${unitLabel.toLowerCase()}s`}
                      placeholder={`Filter ${unitLabel.toLowerCase()}s…`}
                      value={query}
                      onChange={(event) => {
                        setQuery(event.target.value);
                        setHighlightedSeason(null);
                      }}
                      onKeyDown={handleSearchInputKeyDown}
                      className="h-[30px]! min-h-[30px]! w-full! rounded-[6px]! border! border-[var(--border)]! bg-[var(--surface)]! py-0! pr-7! pl-7! text-[12px]! font-normal! text-[var(--text)]! placeholder:text-[var(--muted)]! focus:border-[var(--accent)]! focus:outline-none!"
                    />
                    {query.length > 0 ? (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => {
                          setQuery("");
                          setHighlightedSeason(null);
                          searchInputRef.current?.focus({
                            preventScroll: true,
                          });
                        }}
                        className="absolute! right-1! grid! h-[22px]! min-h-[22px]! w-[22px]! min-w-[22px]! place-items-center! rounded-[4px]! border-0! bg-transparent! p-0! text-[var(--muted)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]!"
                      >
                        <X aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                  {showImportedFilterToggle || query.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                      {showImportedFilterToggle ? (
                        <button
                          type="button"
                          aria-pressed={importedOnly}
                          onClick={() => {
                            setImportedOnly((prev) => !prev);
                            setHighlightedSeason(null);
                          }}
                          className={`inline-flex! h-[22px]! min-h-[22px]! items-center! gap-1.5! rounded-full! border! px-2! py-0! text-[10.5px]! font-[550]! leading-none! ${
                            importedOnly
                              ? "border-[var(--accent)]! bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))]! text-[var(--text)]!"
                              : "border-[var(--border)]! bg-[var(--surface)]! text-[var(--secondary)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]!"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                          />
                          Imported only
                        </button>
                      ) : (
                        <span />
                      )}
                      <span className="text-[10.5px] text-[var(--muted)] tabular-nums">
                        {filteredSeasons.length === seasons.length
                          ? `${seasons.length} total`
                          : `${filteredSeasons.length} of ${seasons.length}`}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div
                ref={(el) => {
                  viewportRef.current = el;
                  if (!isSearchEnabled) {
                    listboxRef.current = el;
                  }
                }}
                id={listboxId}
                role="listbox"
                tabIndex={isSearchEnabled ? undefined : -1}
                aria-label={unitLabel}
                aria-activedescendant={
                  isSearchEnabled ? undefined : activeOptionId
                }
                onKeyDown={handleCompactListboxKeyDown}
                className="polished-select-viewport max-h-[min(272px,calc(100vh-36px))]! overflow-x-hidden! overflow-y-auto!"
              >
                {filteredSeasons.length === 0 ? (
                  <div
                    role="status"
                    className="flex flex-col items-center gap-2 px-3 py-5 text-center text-[12px] text-[var(--muted)]"
                  >
                    <span>No matching {unitLabel.toLowerCase()}s</span>
                    {query.length > 0 || importedOnly ? (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="inline-flex! h-[26px]! min-h-[26px]! items-center! rounded-[6px]! border! border-[var(--border)]! bg-[var(--surface)]! px-2.5! py-0! text-[11px]! font-[550]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]!"
                      >
                        Clear filters
                      </button>
                    ) : null}
                  </div>
                ) : (
                  filteredSeasons.map((item) => {
                    const richItem = hasSeasonMetadata(show, item);
                    const imported = hasFilesForSeason(item.season);
                    const isSelected = item.season === value;
                    const isHighlighted = item.season === activeSeason;
                    const compactName = compactSeasonName(
                      item.name,
                      show?.title,
                      item.season,
                    );
                    return (
                      <div
                        key={item.season}
                        ref={(el) => {
                          if (el) {
                            optionRefs.current[item.season] = el;
                          } else {
                            delete optionRefs.current[item.season];
                          }
                        }}
                        id={optionDomId(item.season)}
                        role="option"
                        aria-selected={isSelected}
                        data-imported={imported ? "true" : "false"}
                        data-highlighted={isHighlighted ? "" : undefined}
                        data-state={isSelected ? "checked" : "unchecked"}
                        onPointerMove={() => {
                          if (highlightedSeason !== item.season) {
                            setHighlightedSeason(item.season);
                          }
                        }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => commitSelection(item.season)}
                        className={`polished-select-item w-full! box-border! ${
                          richItem
                            ? "min-h-[56px]! grid! grid-cols-[28px_minmax(0,1fr)]! items-center! gap-[9px]! py-[6px]! pl-2! pr-[32px]!"
                            : "min-h-[40px]! grid! grid-cols-[minmax(0,1fr)]! items-center! py-[7px]! pl-[9px]! pr-[32px]!"
                        }`}
                      >
                        {richItem && (
                          <MetadataArtwork
                            src={item.poster}
                            fallbackSrc={show?.poster}
                            alt=""
                            className="h-[42px]! w-[28px]!"
                          />
                        )}
                        <span className="polished-select-copy min-w-0!">
                          <strong
                            className="overflow-hidden! text-ellipsis! whitespace-nowrap! text-[12px]!"
                            title={compactName}
                          >
                            {compactName}
                          </strong>
                          <small className="overflow-hidden! text-ellipsis! whitespace-nowrap! text-[11px]! leading-[14px]!">
                            {richItem
                              ? secondaryLine(
                                  item,
                                  item.episodes > 0
                                    ? `${item.episodes} episodes`
                                    : item.episodeCountProvisional
                                      ? "Ongoing · Episodes TBD"
                                      : "Episode count unavailable",
                                  item.year,
                                )
                              : partLabelMode === "part"
                                ? `P${String(item.season).padStart(2, "0")}`
                                : `S${String(item.season).padStart(2, "0")}`}
                          </small>
                          {showImportedMeta && imported ? (
                            <small className="flex! min-w-0 items-center! gap-1.5! overflow-hidden! whitespace-nowrap! text-[10px]! leading-[13px]! text-[var(--muted)]!">
                              <span
                                aria-hidden="true"
                                className="inline-block! h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                              />
                              <span
                                className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
                                title={selectedCountLabel(item.season)}
                              >
                                {selectedCountLabel(item.season)}
                              </span>
                            </small>
                          ) : null}
                        </span>
                        {isSelected ? (
                          <span
                            aria-hidden="true"
                            className="polished-select-indicator"
                          >
                            <Check />
                          </span>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        : null}

      {hasRealMetadata && selected && show && (
        <button
          ref={infoButtonRef}
          type="button"
          className="absolute! top-1/2! right-[25px]! z-[2]! grid! h-[30px]! min-h-[30px]! w-[22px]! min-w-[22px]! -translate-y-1/2! place-items-center! rounded-[5px]! border-0! bg-transparent! p-0! text-[var(--muted)]! hover:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]! hover:text-[var(--accent-icon)]! aria-pressed:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]! aria-pressed:text-[var(--accent-icon)]! [&_svg]:h-[14px]! [&_svg]:w-[14px]! max-[900px]:hidden!"
          disabled={disabled}
          aria-label={`Show details for ${unitLabel.toLowerCase()} ${selected.season}`}
          aria-pressed={previewPinned}
          title="Show season details"
          onClick={(event) => {
            event.stopPropagation();
            if (selectOpen) {
              setSelectOpen(false);
              setQuery("");
              setImportedOnly(false);
              setHighlightedSeason(null);
            }
            if (previewOpen && previewPinned) {
              setPreviewOpen(false);
              setPreviewPinned(false);
            } else showPreview(true, true);
          }}
        >
          <Info />
        </button>
      )}

      {previewOpen &&
        !selectOpen &&
        !disabled &&
        hasRealMetadata &&
        selected &&
        show &&
        createPortal(
          <div
            ref={previewPortalRef}
            className="pointer-events-auto fixed z-[45000] max-[900px]:hidden"
            style={previewStyle}
            onMouseEnter={clearTimers}
            onMouseLeave={scheduleClose}
          >
            <SeasonMetadataPreview season={selected} show={show} />
          </div>,
          document.body,
        )}
    </div>
  );
}

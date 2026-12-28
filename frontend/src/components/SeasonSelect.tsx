import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, Info } from "lucide-react";
import { MetadataArtwork } from "./MetadataArtwork";
import { SeasonMetadataPreview } from "./SeasonMetadataPreview";
import type { Hit, SeasonDetail } from "../types/metadata";
import {
  formatSeasonSecondaryLine,
  type SeasonPartLabelMode,
} from "../utils/tmdbEpisodeGroups.js";
import { formatSidebarSeasonUnit } from "../utils/seasonSelector.js";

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

const OPEN_DELAY = 300;
const CLOSE_DELAY = 180;
const PREVIEW_WIDTH = 365;
const PREVIEW_HEIGHT_ESTIMATE = 320;
const PREVIEW_NARROW_BREAKPOINT = 900;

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
  const wrapperRef = useRef<HTMLDivElement>(null);
  const infoButtonRef = useRef<HTMLButtonElement>(null);
  const previewPortalRef = useRef<HTMLDivElement>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewPinned, setPreviewPinned] = useState(false);
  const [selectOpen, setSelectOpen] = useState(false);
  const [previewStyle, setPreviewStyle] = useState<CSSProperties>({});
  const selected = seasons.find((item) => item.season === value) || null;
  const importedSeasonTotal = Object.keys(importedSeasonTotals).length;
  const hasMappedLabels = Boolean(
    mappedSeasonLabels && Object.keys(mappedSeasonLabels).length > 0,
  );
  const showImportedMeta = importedSeasonTotal > 1 || hasMappedLabels;
  const hasFilesForSeason = (targetSeason: number) =>
    mappedSeasonHasFiles &&
    Object.prototype.hasOwnProperty.call(mappedSeasonHasFiles, targetSeason)
      ? Boolean(mappedSeasonHasFiles[targetSeason])
      : (importedSeasonTotals[targetSeason] ?? 0) > 0;
  const importedFileCount = hasFilesForSeason(value) ? 1 : 0;
  const unitLabel = formatSidebarSeasonUnit(partLabelMode);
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
    const selected = importedSeasonSelected[targetSeason] ?? 0;
    if (total === 0) return "No local files";
    return selected === total
      ? `${selected} file${selected === 1 ? "" : "s"} selected`
      : `${selected} of ${total} files selected`;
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
      clearTimers();
    }
  }, [disabled]);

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
    };
  }, []);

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

  const showPreview = (pinned = false) => {
    if (
      !show ||
      !selected ||
      !hasRealMetadata ||
      selectOpen ||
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

  return (
    <div
      ref={wrapperRef}
      className="relative block min-w-0"
      onMouseEnter={scheduleOpen}
      onMouseLeave={scheduleClose}
    >
      <Select.Root
        open={selectOpen}
        disabled={disabled}
        value={String(value)}
        onValueChange={(next) => {
          setSelectOpen(false);
          setPreviewOpen(false);
          setPreviewPinned(false);
          clearTimers();
          onChange(Number(next));
        }}
        onOpenChange={(open) => {
          setSelectOpen(open);
          clearTimers();
          setPreviewOpen(false);
          setPreviewPinned(false);
        }}
      >
        <Select.Trigger
          className={`season-select-trigger relative grid w-full! min-w-0! box-border! items-center rounded-[8px]! border! border-[var(--border)]! bg-[var(--surface)]! text-left! text-[var(--text)]! hover:border-[var(--border-strong)]! focus:border-[var(--accent)]! focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_16%,transparent)]! disabled:cursor-default! disabled:opacity-[0.58]! ${
            hasRealMetadata
              ? "h-auto! min-h-[62px]! grid-cols-[27px_minmax(0,1fr)]! gap-[6px]! py-[5px]! pr-[46px]! pl-[5px]!"
              : "h-auto! min-h-[62px]! grid-cols-[minmax(0,1fr)]! px-[10px]! py-[7px]!"
          }`}
          aria-label={unitLabel}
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
                  {compactSeasonName(
                    selected.name,
                    show?.title,
                    selected.season,
                  )}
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
          <Select.Icon asChild>
            <ChevronDown className="absolute! right-2! h-[15px]! w-[15px]! text-[var(--muted)]!" />
          </Select.Icon>
        </Select.Trigger>

        <Select.Portal>
          <Select.Content
            className="polished-select-content season-select-content w-[var(--radix-select-trigger-width)]! min-w-[var(--radix-select-trigger-width)]! max-w-[min(var(--radix-select-trigger-width),calc(100vw-24px))]!"
            position="popper"
            sideOffset={6}
            collisionPadding={12}
            avoidCollisions
          >
            <Select.Viewport className="polished-select-viewport max-h-[min(272px,calc(100vh-36px))]! overflow-x-hidden! overflow-y-auto!">
              {seasons.map((item) => {
                const richItem = hasSeasonMetadata(show, item);
                const imported = hasFilesForSeason(item.season);
                const compactName = compactSeasonName(
                  item.name,
                  show?.title,
                  item.season,
                );
                return (
                  <Select.Item
                    key={item.season}
                    value={String(item.season)}
                    textValue={compactName}
                    data-imported={imported ? "true" : "false"}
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
                    <Select.ItemText>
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
                    </Select.ItemText>
                    <Select.ItemIndicator className="polished-select-indicator">
                      <Check />
                    </Select.ItemIndicator>
                  </Select.Item>
                );
              })}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>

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
            if (previewOpen && previewPinned) {
              setPreviewOpen(false);
              setPreviewPinned(false);
            } else showPreview(true);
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

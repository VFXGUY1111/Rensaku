import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import * as Select from "@radix-ui/react-select";
import { BookOpen, Check, ChevronDown, Info, LoaderCircle } from "lucide-react";
import { MetadataArtwork } from "./MetadataArtwork";
import { ShowDetailsDialog } from "./ShowDetailsDialog";
import { type Hit, productionSummary, releaseSummary } from "../types/metadata";
import type { CredentialKey } from "../types/settings";
import { isShowDetailsSupportedForHit } from "../utils/showDetails.js";

type Props = {
  disabled?: boolean;
  hits: Hit[];
  value: string;
  selectedHit: Hit | null;
  applyingHit?: Hit | null;
  supportsShowDetails?: boolean;
  focusedSeason?: number;
  focusedEpisodeGroupId?: string;
  tmdbCredentialEpoch?: number;
  malCredentialEpoch?: number;
  tvdbCredentialEpoch?: number;
  omdbCredentialEpoch?: number;
  anidbCredentialEpoch?: number;
  onOpenProviderSettings?: (credential: CredentialKey) => void;
  onChange: (id: string) => void;
};
const OPEN_DELAY = 300;
const CLOSE_DELAY = 180;

function metadataTitle(hit: Hit) {
  const title = hit.title.trim();
  const year = hit.year?.trim() || "";
  if (!year || title.endsWith(`(${year})`)) return title;
  return `${title} (${year})`;
}

function metadataDisplayKind(hit: Hit) {
  const anime = (hit.genres ?? []).some(
    (genre) => genre.trim().toLowerCase() === "anime",
  );
  return anime ? "Anime" : hit.mediaType || hit.contentType || "";
}
function metadataSubtitle(hit: Hit) {
  const parts = [hit.provider];
  if (hit.year) parts.push(hit.year);
  const displayKind = metadataDisplayKind(hit);
  if (displayKind) parts.push(displayKind);
  if (hit.episodeCount) {
    if (hit.mediaType?.toLowerCase() === "music") {
      parts.push(
        `${hit.episodeCount} video${hit.episodeCount === 1 ? "" : "s"}`,
      );
    } else {
      parts.push(`${hit.episodeCount} ep${hit.episodeCount === 1 ? "" : "s"}`);
    }
  } else if (hit.seasonCount) {
    parts.push(`${hit.seasonCount} season${hit.seasonCount === 1 ? "" : "s"}`);
  }

  return parts.join(" · ");
}

export function SelectedMetadataPreview({
  hits,
  value,
  selectedHit,
  applyingHit = null,
  supportsShowDetails: supportsShowDetailsProp,
  focusedSeason = 0,
  focusedEpisodeGroupId = "",
  tmdbCredentialEpoch = 0,
  malCredentialEpoch = 0,
  tvdbCredentialEpoch = 0,
  omdbCredentialEpoch = 0,
  anidbCredentialEpoch = 0,
  onOpenProviderSettings,
  onChange,
  disabled = false,
}: Props) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const infoButtonRef = useRef<HTMLButtonElement>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewPinned, setPreviewPinned] = useState(false);
  const [showDetailsOpen, setShowDetailsOpen] = useState(false);
  const [selectOpen, setSelectOpen] = useState(false);
  const [previewStyle, setPreviewStyle] = useState<CSSProperties>({});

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
    if (!selectedHit) {
      setPreviewOpen(false);
      setPreviewPinned(false);
    }
  }, [selectedHit]);

  useEffect(() => {
    if (disabled || applyingHit || showDetailsOpen) {
      setSelectOpen(false);
      setPreviewOpen(false);
      setPreviewPinned(false);
      clearTimers();
    }
  }, [disabled, applyingHit, showDetailsOpen]);

  const previewVisible = Boolean(
    previewOpen &&
    selectedHit &&
    !selectOpen &&
    !applyingHit &&
    !showDetailsOpen,
  );

  useEffect(() => clearTimers, []);

  const positionPreview = useCallback(() => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    const previewRect = previewRef.current?.getBoundingClientRect();
    const width = previewRect?.width || 350;
    const height = previewRect?.height || 220;
    const margin = 12;
    const sidebar = wrapperRef.current
      ?.closest(".sidebar")
      ?.getBoundingClientRect();
    const anchorRight = sidebar?.right ?? rect.right;
    const maxLeft = Math.max(margin, window.innerWidth - width - margin);
    const left =
      anchorRight + 14 + width + margin <= window.innerWidth
        ? anchorRight + 14
        : maxLeft;
    const maxTop = Math.max(margin, window.innerHeight - height - margin);
    const top = Math.max(margin, Math.min(rect.top - 26, maxTop));
    setPreviewStyle({ left, top });
  }, []);

  useEffect(() => {
    if (!previewVisible) return;
    positionPreview();
    const frameId = window.requestAnimationFrame(positionPreview);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(positionPreview);
      if (wrapperRef.current) observer.observe(wrapperRef.current);
      const sidebarEl = wrapperRef.current?.closest(".sidebar");
      if (sidebarEl) observer.observe(sidebarEl);
      if (previewRef.current) observer.observe(previewRef.current);
    }
    window.addEventListener("resize", positionPreview);
    window.addEventListener("scroll", positionPreview, true);
    return () => {
      window.cancelAnimationFrame(frameId);
      observer?.disconnect();
      window.removeEventListener("resize", positionPreview);
      window.removeEventListener("scroll", positionPreview, true);
    };
  }, [previewVisible, selectedHit?.id, positionPreview]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !previewVisible) return;
      const shouldRestoreFocus =
        previewPinned ||
        Boolean(
          previewRef.current &&
          document.activeElement &&
          previewRef.current.contains(document.activeElement),
        );
      clearTimers();
      setPreviewOpen(false);
      setPreviewPinned(false);
      if (shouldRestoreFocus) {
        infoButtonRef.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewVisible, previewPinned]);

  const showPreview = (pinned = false) => {
    if (!selectedHit || selectOpen || showDetailsOpen) return;
    clearTimers();
    positionPreview();
    setPreviewOpen(true);
    setPreviewPinned(pinned);
  };
  const scheduleOpen = () => {
    if (!selectedHit || selectOpen || previewPinned || showDetailsOpen) return;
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

  const supportsFullShowDetails = Boolean(
    selectedHit &&
    (supportsShowDetailsProp ?? isShowDetailsSupportedForHit(selectedHit)),
  );

  const openFullShowDetails = () => {
    if (!supportsFullShowDetails || disabled || applyingHit) return;
    clearTimers();
    setPreviewOpen(false);
    setPreviewPinned(false);
    setSelectOpen(false);
    setShowDetailsOpen(true);
  };

  return (
    <div ref={wrapperRef} className="grid min-w-0 gap-[6px]">
      <div
        className="relative block min-w-0"
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            scheduleClose();
        }}
      >
        <Select.Root
          open={selectOpen}
          disabled={disabled}
          value={value || undefined}
          onValueChange={(nextValue) => {
            setSelectOpen(false);
            setPreviewOpen(false);
            setPreviewPinned(false);
            clearTimers();
            onChange(nextValue);
          }}
          onOpenChange={(open) => {
            setSelectOpen(open);
            clearTimers();
            if (open) {
              setPreviewOpen(false);
              setPreviewPinned(false);
            }
          }}
        >
          <Select.Trigger
            className={`relative grid w-full! min-w-0! box-border! items-center text-left! text-[var(--text)]! bg-[var(--surface)]! border! border-[var(--border)]! rounded-[8px]! hover:border-[var(--border-strong)]! focus:border-[var(--accent)]! focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_16%,transparent)]! disabled:cursor-default! disabled:opacity-[0.58]! ${
              selectedHit
                ? "h-[62px]! min-h-[62px]! grid-cols-[38px_minmax(0,1fr)_16px]! gap-[8px]! py-[5px]! pr-[53px]! pl-[6px]!"
                : "h-[62px]! min-h-[62px]! grid-cols-[minmax(0,1fr)_auto]! py-[7px]! px-[12px]!"
            }`}
            aria-label="Select a search result"
          >
            {selectedHit ? (
              <>
                <MetadataArtwork
                  src={selectedHit.poster}
                  alt={`${selectedHit.title} poster`}
                  className="h-[52px] w-[38px]"
                />
                <span className="grid w-full min-w-0 gap-[3px]">
                  <strong
                    className="block max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-[12px] leading-[16px]"
                    title={selectedHit.title}
                  >
                    {selectedHit.title}
                  </strong>

                  <small className="block max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-[10px] leading-[14px] text-[var(--muted)]">
                    {applyingHit ? (
                      <span className="flex! min-w-0! items-center! gap-1.5!">
                        <LoaderCircle className="h-3! w-3! shrink-0! animate-spin! text-[var(--accent-icon)]! motion-reduce:animate-none!" />
                        <span
                          className="min-w-0! overflow-hidden! text-ellipsis! whitespace-nowrap!"
                          title={`Applying ${applyingHit.title}`}
                        >
                          Applying {applyingHit.title}...
                        </span>
                      </span>
                    ) : (
                      metadataSubtitle(selectedHit)
                    )}
                  </small>
                </span>
              </>
            ) : (
              <span className="w-full! min-w-0! justify-self-stretch! overflow-hidden! text-left! text-ellipsis! whitespace-nowrap! text-[11px]! text-[var(--muted)]!">
                Select a search result
              </span>
            )}
            <Select.Icon asChild>
              <ChevronDown className="absolute! right-[8px]! h-[15px]! w-[15px]! text-[var(--muted)]!" />
            </Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Content
              className="polished-select-content w-[var(--radix-select-trigger-width)]! min-w-[var(--radix-select-trigger-width)]! max-w-[min(360px,calc(100vw-24px))]!"
              position="popper"
              sideOffset={6}
              collisionPadding={12}
              avoidCollisions
            >
              <Select.Viewport className="polished-select-viewport metadata-results-select-viewport">
                {hits.map((hit) => (
                  <Select.Item
                    key={hit.id}
                    value={hit.id}
                    className="polished-select-item grid-cols-[auto_minmax(0,1fr)_20px]! min-h-[58px]! w-full! box-border!"
                  >
                    <MetadataArtwork
                      src={hit.poster}
                      alt=""
                      className="h-[44px] w-[32px]"
                    />
                    <Select.ItemText>
                      <span className="polished-select-copy">
                        <strong>{metadataTitle(hit)}</strong>
                        <small>{metadataSubtitle(hit)}</small>
                      </span>
                    </Select.ItemText>
                    <Select.ItemIndicator className="polished-select-indicator">
                      <Check />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))}
              </Select.Viewport>
            </Select.Content>
          </Select.Portal>
        </Select.Root>

        {selectedHit && (
          <button
            ref={infoButtonRef}
            type="button"
            className="absolute! top-1/2! right-[25px]! z-[2]! grid! h-[30px]! min-h-[30px]! w-[22px]! min-w-[22px]! -translate-y-1/2! place-items-center! rounded-[5px]! border-0! bg-transparent! p-0! text-[var(--muted)]! hover:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]! hover:text-[var(--accent-icon)]! aria-pressed:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]! aria-pressed:text-[var(--accent-icon)]! [&_svg]:h-[14px]! [&_svg]:w-[14px]!"
            disabled={disabled || Boolean(applyingHit)}
            aria-label={`Quick preview for ${selectedHit.title}`}
            aria-pressed={previewPinned}
            title="Quick preview"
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
      </div>

      {supportsFullShowDetails && selectedHit ? (
        <>
          <button
            type="button"
            disabled={disabled || Boolean(applyingHit)}
            onClick={openFullShowDetails}
            aria-label={`Open full details for ${selectedHit.title}`}
            className="inline-flex! h-[28px]! min-h-[28px]! w-full! items-center! justify-center! gap-1.5! rounded-[6px]! border! border-[var(--border)]! bg-[var(--surface)]! px-2.5! py-0! text-[11.5px]! font-[550]! text-[var(--secondary)]! hover:border-[color-mix(in_srgb,var(--accent)_55%,var(--border))]! hover:text-[var(--text)]!"
          >
            <BookOpen className="h-3.5! w-3.5! text-[var(--accent-icon)]!" />
            <span>Open full Show Details</span>
          </button>
          <ShowDetailsDialog
            open={showDetailsOpen}
            onOpenChange={setShowDetailsOpen}
            provider={selectedHit.provider}
            id={selectedHit.id}
            title={selectedHit.title}
            focusedSeason={focusedSeason}
            focusedEpisodeGroupId={focusedEpisodeGroupId}
            tmdbCredentialEpoch={tmdbCredentialEpoch}
            malCredentialEpoch={malCredentialEpoch}
            tvdbCredentialEpoch={tvdbCredentialEpoch}
            omdbCredentialEpoch={omdbCredentialEpoch}
            anidbCredentialEpoch={anidbCredentialEpoch}
            onOpenProviderSettings={onOpenProviderSettings}
          />
        </>
      ) : null}

      {previewOpen &&
        selectedHit &&
        !selectOpen &&
        !applyingHit &&
        !showDetailsOpen &&
        createPortal(
          <aside
            ref={previewRef}
            className="pointer-events-auto fixed z-[45000] box-border grid w-[350px]! grid-cols-[76px_minmax(0,1fr)]! gap-[15px] rounded-[11px] border border-[var(--border)] bg-[var(--panel)] p-[14px] text-[var(--text)] shadow-[0_20px_55px_rgb(0_0_0_/_55%),inset_0_1px_rgb(255_255_255_/_4%)] max-[900px]:hidden!"
            style={previewStyle}
            onMouseEnter={clearTimers}
            onMouseLeave={scheduleClose}
          >
            <MetadataArtwork
              src={selectedHit.poster}
              alt={`${selectedHit.title} poster`}
              className="h-[108px]! w-[76px]!"
            />
            <div className="flex min-w-0 flex-col gap-[6px]">
              <strong className="text-[16px] leading-[20px]">
                {selectedHit.title}
              </strong>
              <span className="text-[10.5px] leading-[14px] text-[var(--secondary)]">
                {releaseSummary(selectedHit)}
              </span>
              <span className="flex flex-wrap gap-1.5">
                {[
                  selectedHit.contentType,
                  metadataDisplayKind(selectedHit),
                  selectedHit.language,
                ]
                  .filter(
                    (item, index, list): item is string =>
                      Boolean(item) &&
                      list.findIndex(
                        (candidate) =>
                          candidate?.trim().toLowerCase() ===
                          item?.trim().toLowerCase(),
                      ) === index,
                  )
                  .map((item) => (
                    <span
                      key={item}
                      className="rounded-full border border-[color-mix(in_srgb,var(--text)_14%,var(--border))] bg-[color-mix(in_srgb,var(--text)_8%,var(--surface))] px-2.5 py-1 text-[10.5px] font-[650] leading-[13px] text-[var(--text)]"
                    >
                      {item}
                    </span>
                  ))}
              </span>
              <span className="text-[10.5px] leading-[14px] text-[var(--secondary)]">
                {productionSummary(selectedHit)}
              </span>
              <p className="mt-[2px] overflow-hidden text-[11px] leading-[16px] text-[var(--muted)] [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:3]">
                {selectedHit.summary ||
                  "No description is available for this result."}
              </p>
              <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                <small className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[9.5px] leading-[13px] text-[var(--secondary)]">
                  {[
                    ...(selectedHit.genres || []),
                    `Source: ${selectedHit.provider}`,
                  ].join(" · ")}
                </small>
                {supportsFullShowDetails ? (
                  <button
                    type="button"
                    onClick={openFullShowDetails}
                    className="h-auto! min-h-0! shrink-0! border-0! bg-transparent! p-0! text-[10.5px]! font-[600]! text-[var(--accent-text)]! hover:underline [&&]:hover:bg-transparent! [&&]:hover:border-transparent! [&&]:active:bg-transparent! [&&]:active:transform-none!"
                  >
                    Full details
                  </button>
                ) : null}
              </div>
            </div>
          </aside>,
          document.body,
        )}
    </div>
  );
}

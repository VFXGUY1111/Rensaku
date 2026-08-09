import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, Info } from "lucide-react";
import { MetadataArtwork } from "./MetadataArtwork";
import { SeasonMetadataPreview } from "./SeasonMetadataPreview";
import type { Hit, SeasonDetail } from "../types/metadata";

type Props = {
  disabled?: boolean;
  value: number;
  seasons: SeasonDetail[];
  show: Hit | null;
  onChange: (season: number) => void;
};
const OPEN_DELAY = 300;
const CLOSE_DELAY = 180;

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
  onChange,
  disabled = false,
}: Props) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewPinned, setPreviewPinned] = useState(false);
  const [selectOpen, setSelectOpen] = useState(false);
  const [previewStyle, setPreviewStyle] = useState<CSSProperties>({});
  const selected = seasons.find((item) => item.season === value) || null;
  const hasRealMetadata = Boolean(
    show &&
    selected &&
    (selected.poster ||
      selected.year ||
      selected.premiered ||
      selected.ended ||
      selected.summary ||
      selected.episodes > 0),
  );

  const clearTimers = () => {
    if (openTimer.current) window.clearTimeout(openTimer.current);
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
  };

  useEffect(() => {
    if (!hasRealMetadata) {
      setPreviewOpen(false);
      setPreviewPinned(false);
    }
  }, [hasRealMetadata]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPreviewOpen(false);
        setPreviewPinned(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimers();
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const positionPreview = () => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 410;
    const sidebar = wrapperRef.current
      ?.closest(".sidebar")
      ?.getBoundingClientRect();
    const anchorRight = sidebar?.right ?? rect.right;
    const left =
      anchorRight + 14 + width <= window.innerWidth
        ? anchorRight + 14
        : Math.max(12, window.innerWidth - width - 12);
    const top = Math.min(Math.max(12, rect.top - 24), window.innerHeight - 320);
    setPreviewStyle({ left, top, width });
  };

  const showPreview = (pinned = false) => {
    if (!show || !selected || !hasRealMetadata || selectOpen) return;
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
      className={`season-select-control ${hasRealMetadata ? "has-metadata" : "is-basic"}`}
      onMouseEnter={scheduleOpen}
      onMouseLeave={scheduleClose}
      onFocusCapture={scheduleOpen}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          scheduleClose();
      }}
    >
      <Select.Root
        disabled={disabled}
        value={String(value)}
        onValueChange={(next) => onChange(Number(next))}
        onOpenChange={(open) => {
          setSelectOpen(open);
          clearTimers();
          setPreviewOpen(false);
          setPreviewPinned(false);
        }}
      >
        <Select.Trigger className="season-select-trigger" aria-label="Season">
          {hasRealMetadata && selected ? (
            <>
              <MetadataArtwork
                src={selected.poster}
                fallbackSrc={show?.poster}
                alt=""
                className="season-select-thumbnail"
              />
              <span className="season-select-copy">
                <strong>S{String(selected.season).padStart(2, "0")}</strong>
                <small>
                  {[selected.year, `${selected.episodes} eps`]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
            </>
          ) : (
            <span className="season-select-basic-label">
              Season {value} (S{String(value).padStart(2, "0")})
            </span>
          )}
          <Select.Icon asChild>
            <ChevronDown />
          </Select.Icon>
        </Select.Trigger>

        <Select.Portal>
          <Select.Content
            className={`polished-select-content season-select-menu ${
              hasRealMetadata ? "has-metadata" : "is-basic"
            }`}
            position="popper"
            sideOffset={6}
            collisionPadding={12}
            avoidCollisions
          >
            <Select.Viewport className="polished-select-viewport season-select-viewport">
              {seasons.map((item) => {
                const richItem = Boolean(
                  show &&
                  (item.poster ||
                    item.year ||
                    item.premiered ||
                    item.ended ||
                    item.summary ||
                    item.episodes > 0),
                );
                return (
                  <Select.Item
                    key={item.season}
                    value={String(item.season)}
                    className={`polished-select-item season-select-option ${richItem ? "has-metadata" : "is-basic"}`}
                  >
                    {richItem && (
                      <MetadataArtwork
                        src={item.poster}
                        fallbackSrc={show?.poster}
                        alt=""
                        className="season-option-poster"
                      />
                    )}
                    <Select.ItemText>
                      <span className="polished-select-copy season-option-copy">
                        <strong
                          title={compactSeasonName(
                            item.name,
                            show?.title,
                            item.season,
                          )}
                        >
                          {compactSeasonName(
                            item.name,
                            show?.title,
                            item.season,
                          )}
                        </strong>
                        <small>
                          {richItem
                            ? [
                                `Season ${item.season}`,
                                item.year,
                                `${item.episodes} episodes`,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                            : `S${String(item.season).padStart(2, "0")}`}
                        </small>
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
          type="button"
          className="selector-info-button season-select-info"
          aria-label={`Show details for season ${selected.season}`}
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
        hasRealMetadata &&
        selected &&
        show &&
        createPortal(
          <div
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

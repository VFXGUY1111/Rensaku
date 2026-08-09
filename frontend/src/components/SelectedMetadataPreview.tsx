import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, Info } from "lucide-react";
import { MetadataArtwork } from "./MetadataArtwork";
import { type Hit, productionSummary, releaseSummary } from "../types/metadata";

type Props = {
  disabled?: boolean;
  hits: Hit[];
  value: string;
  selectedHit: Hit | null;
  onChange: (id: string) => void;
};
const OPEN_DELAY = 300;
const CLOSE_DELAY = 180;

export function SelectedMetadataPreview({
  hits,
  value,
  selectedHit,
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

  const clearTimers = () => {
    if (openTimer.current) window.clearTimeout(openTimer.current);
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
  };

  useEffect(() => {
    if (!selectedHit) {
      setPreviewOpen(false);
      setPreviewPinned(false);
    }
  }, [selectedHit]);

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
    const width = 390;
    const sidebar = wrapperRef.current
      ?.closest(".sidebar")
      ?.getBoundingClientRect();
    const anchorRight = sidebar?.right ?? rect.right;
    const left =
      anchorRight + 14 + width <= window.innerWidth
        ? anchorRight + 14
        : Math.max(12, window.innerWidth - width - 12);
    const top = Math.min(Math.max(12, rect.top - 26), window.innerHeight - 330);
    setPreviewStyle({ left, top, width });
  };

  const showPreview = (pinned = false) => {
    if (!selectedHit || selectOpen) return;
    clearTimers();
    positionPreview();
    setPreviewOpen(true);
    setPreviewPinned(pinned);
  };
  const scheduleOpen = () => {
    if (!selectedHit || selectOpen || previewPinned) return;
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
      className={`selected-metadata-control ${selectedHit ? "has-selection" : "is-empty"}`}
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
        value={value || undefined}
        onValueChange={onChange}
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
          className="selected-metadata-trigger"
          aria-label="Select a search result"
        >
          {selectedHit ? (
            <>
              <MetadataArtwork
                src={selectedHit.poster}
                alt={`${selectedHit.title} poster`}
                className="selected-show-thumbnail"
              />
              <span className="selected-metadata-copy">
                <strong title={selectedHit.title}>{selectedHit.title}</strong>

                <small>
                  {selectedHit.provider}

                  {selectedHit.year ? ` · ${selectedHit.year}` : ""}

                  {selectedHit.seasonCount
                    ? ` · ${selectedHit.seasonCount} season${
                        selectedHit.seasonCount === 1 ? "" : "s"
                      }`
                    : ""}
                </small>
              </span>
            </>
          ) : (
            <span className="selected-metadata-placeholder">
              Select a search result
            </span>
          )}
          <Select.Icon asChild>
            <ChevronDown />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            className="polished-select-content selected-metadata-menu"
            position="popper"
            sideOffset={6}
            collisionPadding={12}
            avoidCollisions
          >
            <Select.Viewport className="polished-select-viewport">
              {hits.map((hit) => (
                <Select.Item
                  key={hit.id}
                  value={hit.id}
                  className="polished-select-item selected-metadata-option"
                >
                  <MetadataArtwork
                    src={hit.poster}
                    alt=""
                    className="selected-show-option-poster"
                  />
                  <Select.ItemText>
                    <span className="polished-select-copy">
                      <strong>
                        {hit.title}
                        {hit.year ? ` (${hit.year})` : ""}
                      </strong>
                      <small>
                        {hit.provider}
                        {hit.seasonCount ? ` · ${hit.seasonCount} seasons` : ""}
                      </small>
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
          type="button"
          className="selector-info-button selected-metadata-info"
          aria-label={`Show details for ${selectedHit.title}`}
          aria-pressed={previewPinned}
          title="Show details"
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
        selectedHit &&
        !selectOpen &&
        createPortal(
          <aside
            className="metadata-hover-card"
            style={previewStyle}
            onMouseEnter={clearTimers}
            onMouseLeave={scheduleClose}
          >
            <MetadataArtwork
              src={selectedHit.poster}
              alt={`${selectedHit.title} poster`}
              className="metadata-hover-poster"
            />
            <div className="metadata-hover-copy">
              <strong>{selectedHit.title}</strong>
              <span>{releaseSummary(selectedHit)}</span>
              <span>
                {[
                  selectedHit.contentType,
                  selectedHit.mediaType,
                  selectedHit.language,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span>{productionSummary(selectedHit)}</span>
              <p>
                {selectedHit.summary ||
                  "No description is available for this result."}
              </p>
              <small>
                {[
                  ...(selectedHit.genres || []),
                  `Source: ${selectedHit.provider}`,
                ].join(" · ")}
              </small>
            </div>
          </aside>,
          document.body,
        )}
    </div>
  );
}

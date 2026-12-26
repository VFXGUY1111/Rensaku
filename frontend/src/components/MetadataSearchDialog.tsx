import * as Dialog from "@radix-ui/react-dialog";
import {
  Check,
  ChevronDown,
  Grid2X2,
  List,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { MetadataArtwork } from "./MetadataArtwork";
import { type Hit, productionSummary, releaseSummary } from "../types/metadata";
import { useEffect, useMemo, useState, type CSSProperties } from "react";

type MetadataSearchDialogProps = {
  open: boolean;
  query: string;
  searching: boolean;
  searchError: string;
  applying: boolean;
  previewingHit: Hit | null;
  previewProgress: { completed: number; total: number } | null;
  hits: Hit[];
  pendingHit: Hit | null;
  onOpenChange: (open: boolean) => void;
  onQueryChange: (query: string) => void;
  onSearch: (query: string) => void;
  onPendingHitChange: (hit: Hit) => void;
  onUseSelected: () => void;
};

const neutralButtonClass =
  "inline-flex! h-[38px]! min-h-[38px]! items-center! justify-center! gap-[7px]! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-[12px]! py-[4px]! text-[12.5px]! font-[550]! leading-[1.2]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]! focus-visible:border-[var(--accent)]! focus-visible:outline-none! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! disabled:cursor-not-allowed! disabled:border-[var(--disabled-border)]! disabled:bg-[var(--disabled-bg)]! disabled:text-[var(--disabled-text)]! disabled:opacity-100!";

const primaryButtonClass = `${neutralButtonClass} [&&]:border-[var(--accent)]! [&&]:bg-[var(--accent)]! [&&]:font-[600]! [&&]:text-[var(--on-accent)]! [&&]:hover:border-[var(--accent-hover)]! [&&]:hover:bg-[var(--accent-hover)]! [&&]:disabled:border-[var(--disabled-border)]! [&&]:disabled:bg-[var(--disabled-bg)]! [&&]:disabled:text-[var(--disabled-text)]!`;

const searchInputClass =
  "box-border! h-[38px]! min-h-[38px]! w-full! min-w-0! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-[10px]! py-[4px]! text-[12.5px]! leading-[1.2]! text-[var(--text)]! hover:border-[var(--border-strong)]! focus:border-[var(--accent)]! focus:outline-none! focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_18%,transparent)]!";

type ResultLayout = "list" | "grid";
type MediaFilter = "all" | "tv" | "movie" | "ova" | "ona" | "special" | "other";
const mediaFilterOptions: Array<{ value: MediaFilter; label: string }> = [
  { value: "all", label: "All types" },
  { value: "tv", label: "TV Series" },
  { value: "movie", label: "Movie" },
  { value: "ova", label: "OVA" },
  { value: "ona", label: "ONA / Web" },
  { value: "special", label: "TV Special" },
  { value: "other", label: "Other" },
];
const resultLayoutStorageKey = "aniloom.metadataSearch.resultLayout";

function initialResultLayout(): ResultLayout {
  try {
    return sessionStorage.getItem(resultLayoutStorageKey) === "grid"
      ? "grid"
      : "list";
  } catch {
    return "list";
  }
}

function metadataSearchDisplayKind(hit: Hit) {
  const anime = (hit.genres ?? []).some(
    (genre) => genre.trim().toLowerCase() === "anime",
  );
  return anime ? "Anime" : hit.mediaType || "";
}
export function MetadataSearchDialog({
  open,
  query,
  searching,
  searchError,
  applying,
  previewingHit,
  previewProgress,
  hits,
  pendingHit,
  onOpenChange,
  onQueryChange,
  onSearch,
  onPendingHitChange,
  onUseSelected,
}: MetadataSearchDialogProps) {
  const [resultLayout, setResultLayout] =
    useState<ResultLayout>(initialResultLayout);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("all");
  const gridLayout = resultLayout === "grid";
  const selectedDetailsFailed = Boolean(
    pendingHit?.summary?.startsWith("Release details could not be loaded."),
  );
  const filteredHits = useMemo(() => {
    if (mediaFilter === "all") return hits;
    return hits.filter((hit) => {
      const type = (hit.mediaType || "").trim().toLowerCase();
      const pending =
        !type &&
        (!hit.summary ||
          hit.summary === "Select this result to load AniDB release details." ||
          hit.summary === "Loading AniDB release details...");
      if (pending) return true;
      if (mediaFilter === "tv") return type === "tv series" || type === "tv";
      if (mediaFilter === "movie") return type === "movie";
      if (mediaFilter === "ova") return type === "ova";
      if (mediaFilter === "ona") return type === "ona" || type === "web";
      if (mediaFilter === "special")
        return type === "tv special" || type === "special";
      return ![
        "tv series",
        "tv",
        "movie",
        "ova",
        "ona",
        "web",
        "tv special",
        "special",
      ].includes(type);
    });
  }, [hits, mediaFilter]);
  const selectedVisible =
    !pendingHit || filteredHits.some((hit) => hit.id === pendingHit.id);

  useEffect(() => {
    if (searching) setMediaFilter("all");
  }, [searching, query]);

  const selectResultLayout = (layout: ResultLayout) => {
    setResultLayout(layout);
    try {
      sessionStorage.setItem(resultLayoutStorageKey, layout);
    } catch {
      // In-memory selection remains available if session storage is unavailable.
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[24000]! bg-black/50!" />

        <Dialog.Content className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[24001]! grid! max-h-[min(760px,calc(100vh-44px))]! w-[min(880px,calc(100vw-44px))]! -translate-x-1/2! -translate-y-1/2! grid-rows-[auto_auto_minmax(0,1fr)_auto]! gap-4! overflow-hidden! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! p-[22px]! text-[var(--text)]! shadow-[0_28px_90px_#000a]! focus:outline-none! max-[760px]:w-[calc(100vw-24px)]! max-[760px]:p-4!">
          <style>{`
            @keyframes rensaku-skeleton-pulse {
              0%,
              100% {
                background-color: color-mix(
                  in srgb,
                  var(--surface-2) 80%,
                  var(--surface)
                );
                opacity: 0.72;
              }

              50% {
                background-color: color-mix(
                  in srgb,
                  var(--surface-2) 90%,
                  white
                );
                opacity: 0.88;
              }
            }

            .rensaku-skeleton-shape {
              background-color: color-mix(
                in srgb,
                var(--surface-2) 80%,
                var(--surface)
              );
              animation: rensaku-skeleton-pulse 1.55s ease-in-out infinite;
              animation-delay: var(--rensaku-skeleton-delay, 0ms);
            }

            @media (prefers-reduced-motion: reduce) {
              .rensaku-skeleton-shape {
                animation: none;
                background-color: var(--surface-2);
                opacity: 0.82;
              }
            }
          `}</style>

          <header className="flex! items-start! justify-between! gap-5!">
            <div className="min-w-0!">
              <Dialog.Title className="m-0! text-[22px]! leading-tight! font-[650]! text-[var(--text)]!">
                Select the correct title
              </Dialog.Title>
              <Dialog.Description className="mt-[5px]! mb-0! text-[12.5px]! leading-[1.4]! text-[var(--muted)]!">
                Review the poster and details before using metadata.
              </Dialog.Description>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                disabled={applying}
                className="inline-grid! h-[30px]! min-h-[30px]! w-[30px]! min-w-[30px]! shrink-0! place-items-center! rounded-[5px]! border-transparent! bg-transparent! p-0! text-[var(--muted)]! hover:border-[var(--border)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]! focus-visible:border-[var(--accent)]! focus-visible:outline-none! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! [&_svg]:h-[15px]! [&_svg]:w-[15px]!"
                aria-label="Close metadata search"
              >
                <X />
              </button>
            </Dialog.Close>
          </header>

          <div className="grid! grid-cols-[minmax(0,1fr)_auto]! gap-[10px]! max-[760px]:grid-cols-1!">
            <input
              className={searchInputClass}
              value={query}
              aria-label="Metadata search query"
              disabled={applying}
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  onSearch(query);
                }
              }}
            />
            <button
              type="button"
              className={`${primaryButtonClass} whitespace-nowrap! px-[14px]! [&_svg]:h-[18px]! [&_svg]:w-[18px]! [&_svg]:shrink-0! [&_svg]:stroke-[2.4]!`}
              disabled={searching || applying}
              onClick={() => onSearch(query)}
            >
              {searching ? (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Search />
              )}
              {searching ? "Searching..." : "Search again"}
            </button>
          </div>

          <section className="flex! h-full! min-h-0! flex-col! gap-[10px]!">
            <div className="flex! items-center! justify-between! gap-3!">
              <span className="text-[11.5px]! leading-4! text-[var(--muted)]!">
                {searching
                  ? "Finding matching shows..."
                  : searchError
                    ? "Search unavailable"
                    : previewProgress
                      ? `Loading AniDB details ${previewProgress.completed} of ${previewProgress.total}`
                      : `${filteredHits.length} matching ${filteredHits.length === 1 ? "title" : "titles"}`}
              </span>
              <div className="flex! shrink-0! items-center! gap-2!">
                <div className="relative! shrink-0!">
                  <select
                    className="peer h-[34px]! min-w-[126px]! appearance-none! rounded-[6px]! border! border-[var(--border)]! bg-[var(--surface)]! py-0! pr-9! pl-3! text-[11.5px]! text-[var(--text)]! focus:border-[var(--accent)]! focus:outline-none! disabled:cursor-not-allowed! disabled:opacity-55!"
                    aria-label="Filter results by media type"
                    value={mediaFilter}
                    disabled={searching || applying}
                    onChange={(event) =>
                      setMediaFilter(event.target.value as MediaFilter)
                    }
                  >
                    {mediaFilterOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none! absolute! top-1/2! right-2.5! h-3.5! w-3.5! -translate-y-1/2! text-[var(--muted)]! peer-disabled:opacity-55!"
                  />
                </div>
                <div
                  className="inline-flex! shrink-0! items-center! gap-1! rounded-[6px]! border! border-[var(--border)]! bg-[var(--surface)]! p-[3px]!"
                  role="group"
                  aria-label="Search result layout"
                >
                  <button
                    type="button"
                    className={`inline-grid! h-7! w-[30px]! place-items-center! rounded-[4px]! border! p-0! focus-visible:border-[var(--accent)]! focus-visible:outline-none! [&_svg]:h-[15px]! [&_svg]:w-[15px]! ${!gridLayout ? "border-[var(--accent)]! bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))]! text-[var(--accent-icon)]!" : "border-transparent! bg-transparent! text-[var(--muted)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]!"}`}
                    aria-label="List view"
                    title="List view"
                    aria-pressed={!gridLayout}
                    disabled={searching || applying}
                    onClick={() => selectResultLayout("list")}
                  >
                    <List />
                  </button>
                  <button
                    type="button"
                    className={`inline-grid! h-7! w-[30px]! place-items-center! rounded-[4px]! border! p-0! focus-visible:border-[var(--accent)]! focus-visible:outline-none! [&_svg]:h-[15px]! [&_svg]:w-[15px]! ${gridLayout ? "border-[var(--accent)]! bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))]! text-[var(--accent-icon)]!" : "border-transparent! bg-transparent! text-[var(--muted)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]!"}`}
                    aria-label="Two-column view"
                    title="Two-column view"
                    aria-pressed={gridLayout}
                    disabled={searching || applying}
                    onClick={() => selectResultLayout("grid")}
                  >
                    <Grid2X2 />
                  </button>
                </div>
              </div>
            </div>
            <div className="min-h-0! flex-1! overflow-x-hidden! overflow-y-auto! py-[2px]! pr-2! pb-2! [scrollbar-gutter:stable]!">
              {searching ? (
                <div
                  className="flex! min-h-full! w-full! flex-col! items-center! gap-4! py-[2px]! pr-2! pb-2! text-[var(--muted)]!"
                  role="status"
                  aria-live="polite"
                  aria-label="Searching metadata"
                >
                  <div
                    className={`grid! w-full! min-w-0! gap-[10px]! ${gridLayout ? "grid-cols-2! max-[760px]:grid-cols-1!" : "grid-cols-1!"}`}
                    aria-hidden="true"
                  >
                    {(gridLayout ? [0, 1, 2, 3, 4, 5] : [0, 1, 2]).map(
                      (item) => (
                        <div
                          key={item}
                          className={`grid! w-full! min-w-0! items-start! overflow-hidden! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! p-[11px]! ${gridLayout ? "h-[176px]! grid-cols-[96px_minmax(0,1fr)_20px]! gap-[10px]! max-[760px]:grid-cols-[88px_minmax(0,1fr)_22px]!" : "h-[176px]! grid-cols-[96px_minmax(0,1fr)_24px]! gap-[14px]! max-[760px]:grid-cols-[88px_minmax(0,1fr)_22px]!"}`}
                          style={
                            {
                              "--rensaku-skeleton-delay": `${item * 120}ms`,
                            } as CSSProperties
                          }
                        >
                          <span
                            className={`rensaku-skeleton-shape block! rounded-[7px]! ${gridLayout ? "h-[152px]! w-[96px]! min-w-[96px]! max-[760px]:h-[132px]! max-[760px]:w-[88px]! max-[760px]:min-w-[88px]!" : "h-[152px]! w-[96px]! min-w-[96px]! max-[760px]:h-[132px]! max-[760px]:w-[88px]! max-[760px]:min-w-[88px]!"}`}
                          />

                          <span
                            className={`flex! min-w-0! flex-col! items-start! gap-[7px]! overflow-hidden! py-px! ${gridLayout ? "h-[152px]! max-[760px]:h-[132px]!" : "h-[152px]! max-[760px]:h-[132px]!"}`}
                          >
                            <span className="rensaku-skeleton-shape h-[17px]! w-[38%]! min-w-[150px]! rounded-full!" />

                            <span className="flex! min-h-[22px]! w-full! items-center! gap-[6px]!">
                              <span className="rensaku-skeleton-shape h-[20px]! w-[58px]! rounded-full!" />
                              <span className="rensaku-skeleton-shape h-[20px]! w-[42px]! rounded-full!" />
                            </span>

                            <span className="flex! w-full! items-center! gap-[14px]!">
                              <span className="rensaku-skeleton-shape h-[10px]! w-[150px]! rounded-full!" />
                              <span className="rensaku-skeleton-shape h-[10px]! w-[120px]! rounded-full!" />
                            </span>

                            <span className="mt-[2px]! grid! w-full! gap-[7px]!">
                              <span className="rensaku-skeleton-shape h-[10px]! w-[92%]! rounded-full!" />
                              <span className="rensaku-skeleton-shape h-[10px]! w-[76%]! rounded-full!" />
                            </span>

                            <span className="rensaku-skeleton-shape mt-auto! h-[9px]! w-[92px]! rounded-full!" />
                          </span>

                          <span className="rensaku-skeleton-shape mt-[3px]! h-[18px]! w-[18px]! rounded-full!" />
                        </div>
                      ),
                    )}
                  </div>
                </div>
              ) : searchError ? (
                <div
                  className="grid! min-h-[220px]! place-items-center! px-6! text-center!"
                  role="alert"
                  aria-live="assertive"
                >
                  <div className="max-w-[520px]!">
                    <strong className="block! text-[15px]! font-[650]! text-[var(--danger)]!">
                      Search could not be completed
                    </strong>
                    <p className="mt-2! mb-0! text-[12.5px]! leading-[1.6]! text-[var(--muted)]!">
                      {searchError}
                    </p>
                    <p className="mt-2! mb-0! text-[11.5px]! leading-[1.5]! text-[var(--secondary)]!">
                      Keep the current title and use Search again to retry.
                    </p>
                  </div>
                </div>
              ) : filteredHits.length ? (
                <div
                  className={`grid! min-w-0! gap-[10px]! ${gridLayout ? "grid-cols-2! max-[760px]:grid-cols-1!" : "grid-cols-1!"}`}
                >
                  {filteredHits.map((hit) => {
                    const selected = pendingHit?.id === hit.id;
                    const previewing =
                      previewingHit?.provider === hit.provider &&
                      previewingHit.id === hit.id;
                    const release = releaseSummary(hit);
                    const production = productionSummary(hit);

                    return (
                      <button
                        type="button"
                        key={hit.id}
                        className={`relative! grid! w-full! min-w-0! items-start! overflow-hidden! rounded-lg! border! p-[11px]! text-left! ${gridLayout ? "h-[176px]! grid-cols-[96px_minmax(0,1fr)_20px]! gap-[10px]! max-[760px]:grid-cols-[88px_minmax(0,1fr)_22px]!" : "h-[176px]! grid-cols-[96px_minmax(0,1fr)_24px]! gap-[14px]! max-[760px]:grid-cols-[88px_minmax(0,1fr)_22px]!"} ${
                          selected
                            ? "border-[var(--accent)]! bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]!"
                            : "border-[var(--border)]! bg-[var(--surface)]! hover:border-[color-mix(in_srgb,var(--accent)_65%,var(--border))]! hover:bg-[color-mix(in_srgb,var(--accent)_6%,var(--surface))]!"
                        }`}
                        disabled={applying}
                        onClick={() => onPendingHitChange(hit)}
                      >
                        <MetadataArtwork
                          src={hit.poster}
                          alt=""
                          className={`text-[11px]! ${gridLayout ? "h-[152px]! w-[96px]! min-w-[96px]! max-[760px]:h-[132px]! max-[760px]:w-[88px]! max-[760px]:min-w-[88px]!" : "h-[152px]! w-[96px]! min-w-[96px]! max-[760px]:h-[132px]! max-[760px]:w-[88px]! max-[760px]:min-w-[88px]!"}`}
                        />

                        <div
                          className={`flex! min-w-0! flex-col! items-start! gap-[7px]! overflow-hidden! py-px! ${gridLayout ? "h-[152px]! max-[760px]:h-[132px]!" : "h-[152px]! max-[760px]:h-[132px]!"}`}
                        >
                          <strong className="block! w-full! min-w-0! overflow-hidden! text-[17px]! leading-[21px]! font-[650]! text-ellipsis! whitespace-nowrap! text-[var(--text)]!">
                            {hit.title}
                          </strong>

                          <div className="flex! min-h-[22px]! w-full! flex-nowrap! items-center! gap-[6px]! overflow-hidden!">
                            <span className="max-w-[150px]! min-w-0! overflow-hidden! rounded-full! border! border-[color-mix(in_srgb,var(--text)_14%,var(--border))]! bg-[color-mix(in_srgb,var(--text)_8%,var(--surface))]! px-[8px]! py-[3px]! text-[10.5px]! leading-[14px]! font-[650]! text-ellipsis! whitespace-nowrap! text-[var(--text)]!">
                              {hit.contentType || "TV series"}
                            </span>
                            {metadataSearchDisplayKind(hit) &&
                              metadataSearchDisplayKind(hit).toLowerCase() !==
                                (hit.contentType || "").toLowerCase() && (
                                <span className="max-w-[150px]! min-w-0! overflow-hidden! rounded-full! border! border-[color-mix(in_srgb,var(--text)_14%,var(--border))]! bg-[color-mix(in_srgb,var(--text)_8%,var(--surface))]! px-[8px]! py-[3px]! text-[10.5px]! leading-[14px]! font-[650]! text-ellipsis! whitespace-nowrap! text-[var(--text)]!">
                                  {metadataSearchDisplayKind(hit)}
                                </span>
                              )}
                            {hit.language && (
                              <span className="max-w-[150px]! min-w-0! overflow-hidden! rounded-full! border! border-[color-mix(in_srgb,var(--text)_14%,var(--border))]! bg-[color-mix(in_srgb,var(--text)_8%,var(--surface))]! px-[8px]! py-[3px]! text-[10.5px]! leading-[14px]! font-[650]! text-ellipsis! whitespace-nowrap! text-[var(--text)]!">
                                {hit.language}
                              </span>
                            )}
                          </div>

                          {(release || production) && (
                            <div className="flex! w-full! min-w-0! flex-wrap! items-center! gap-x-[14px]! gap-y-[5px]! text-[11px]! leading-[15px]! text-[var(--secondary)]!">
                              {release && (
                                <span className="min-w-0! overflow-hidden! text-ellipsis! whitespace-nowrap!">
                                  {release}
                                </span>
                              )}
                              {production && (
                                <span className="min-w-0! overflow-hidden! text-ellipsis! whitespace-nowrap!">
                                  {production}
                                </span>
                              )}
                            </div>
                          )}

                          <p className="m-0! line-clamp-2! w-full! min-w-0! overflow-hidden! text-[12px]! leading-[17px]! text-[var(--muted)]!">
                            {previewing
                              ? "Loading AniDB release details..."
                              : hit.summary ||
                                "No description is available for this result."}
                          </p>

                          <small className="mt-auto! block! w-full! min-w-0! overflow-hidden! text-[10.5px]! leading-[14px]! text-ellipsis! whitespace-nowrap! text-[var(--secondary)]!">
                            {[
                              ...(hit.genres || []).filter(
                                (genre) =>
                                  metadataSearchDisplayKind(hit) !== "Anime" ||
                                  genre.trim().toLowerCase() !== "anime",
                              ),
                              `Source: ${hit.provider}`,
                            ].join(" · ")}
                          </small>
                        </div>

                        <span className="grid! h-6! w-6! place-items-center! self-start! text-[var(--accent-icon)]! [&_svg]:h-[18px]! [&_svg]:w-[18px]! [&_svg]:stroke-[2.5]!">
                          {previewing ? (
                            <LoaderCircle className="animate-spin! motion-reduce:animate-none!" />
                          ) : selected ? (
                            <Check />
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="grid! min-h-[220px]! place-items-center! text-center! text-[var(--muted)]!">
                  No matching titles found. Change the title and search again.
                </div>
              )}
            </div>
          </section>

          <footer className="flex! items-center! justify-end! gap-[10px]! border-t! border-[var(--border)]! pt-4!">
            <Dialog.Close asChild>
              <button
                type="button"
                className={neutralButtonClass}
                disabled={applying}
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              className={primaryButtonClass}
              disabled={
                !pendingHit ||
                !selectedVisible ||
                selectedDetailsFailed ||
                applying ||
                (previewingHit?.provider === pendingHit?.provider &&
                  previewingHit.id === pendingHit.id)
              }
              onClick={onUseSelected}
            >
              {applying ? "Applying..." : "Use this title"}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

import { LoaderCircle, User } from "lucide-react";
import { MetadataArtwork } from "../MetadataArtwork";
import type { metadata } from "../../wailsjs/wailsjs/go/models";
import {
  formatShowEnumLabel,
  nextPeoplePageToLoad,
  safeShowPortraitUrl,
  type PeopleTabState,
} from "../../utils/showDetails.js";

export function ShowPersonAvatar({
  src,
  alt,
  className,
  iconClassName = "h-5 w-5",
}: {
  src?: string;
  alt: string;
  className: string;
  iconClassName?: string;
}) {
  const safeSrc = safeShowPortraitUrl(src);
  if (safeSrc) {
    return <MetadataArtwork src={safeSrc} alt={alt} className={className} />;
  }
  return (
    <div
      role="img"
      aria-label={alt ? `${alt} portrait unavailable` : "Portrait unavailable"}
      className={`grid shrink-0 place-items-center rounded-[6px] border border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] ${className}`}
    >
      <User className={`${iconClassName} opacity-70`} />
    </div>
  );
}

type Props = {
  state: PeopleTabState<metadata.ShowPerson>;
  defaultPerformerLabel?: string;
  itemNoun?: string;
  emptyMessage?: string;
  onLoadMore: (nextPage: number) => void;
  onRetry: () => void;
};

export function ShowDetailsCharactersTab({
  state,
  defaultPerformerLabel = "Japanese VA",
  itemNoun = "character",
  emptyMessage = "No character entries were returned.",
  onLoadMore,
  onRetry,
}: Props) {
  const nextPage = nextPeoplePageToLoad(state);
  const isLoading = state.status === "loading";
  const sectionNoun = itemNoun === "character" ? "characters" : "cast";

  return (
    <div className="flex flex-col gap-4">
      {state.status === "error" && state.error ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_10%,var(--surface))] px-4 py-3 text-[12.5px]"
          role="alert"
        >
          <span>{state.error}</span>
          <button type="button" onClick={onRetry} className="sd-btn">
            Retry
          </button>
        </div>
      ) : null}

      {state.items.length > 0 ? (
        <div className="flex items-center justify-between text-[11.5px] text-[var(--muted)] tabular-nums">
          <span>
            Showing {state.items.length} {itemNoun}
            {state.items.length === 1 ? "" : "s"}
            {state.hasNextPage ? " · More available" : ""}
          </span>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {state.items.map((person) => {
          const va = person.voiceActors?.[0];
          const extraVaCount = Math.max(
            0,
            (person.voiceActors?.length ?? 0) - 1,
          );
          const allVaNames = (person.voiceActors ?? [])
            .map((actor) => actor.name)
            .filter(Boolean)
            .join(", ");

          return (
            <div
              key={person.id}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 max-[560px]:grid-cols-1"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <ShowPersonAvatar
                  src={person.image}
                  alt={person.name}
                  className="h-[64px]! w-[46px]!"
                />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <strong
                    className="truncate text-[12.5px] font-[600] text-[var(--text)]"
                    title={person.name}
                  >
                    {person.name}
                  </strong>
                  {person.nativeName ? (
                    <span className="truncate text-[11px] text-[var(--muted)]">
                      {person.nativeName}
                    </span>
                  ) : null}
                  {person.role ? (
                    <span className="mt-0.5 inline-block self-start rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[10px] font-[600] text-[var(--secondary)]">
                      {formatShowEnumLabel(person.role)}
                    </span>
                  ) : null}
                </div>
              </div>

              {va ? (
                <div className="flex min-w-0 items-center justify-end gap-2.5 border-l border-[var(--border)] pl-3 text-right max-[560px]:justify-start max-[560px]:border-t max-[560px]:border-l-0 max-[560px]:pt-2.5 max-[560px]:pl-0 max-[560px]:text-left">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <strong
                      className="truncate text-[12px] font-[550] text-[var(--text)]"
                      title={va.name}
                    >
                      {va.name}
                    </strong>
                    {va.nativeName ? (
                      <span className="truncate text-[11px] text-[var(--muted)]">
                        {va.nativeName}
                      </span>
                    ) : null}
                    <span
                      className="text-[10px] text-[var(--muted)]"
                      title={allVaNames}
                    >
                      {va.performerLabel || defaultPerformerLabel}
                      {extraVaCount > 0 ? ` (+${extraVaCount} more)` : ""}
                    </span>
                  </div>
                  <ShowPersonAvatar
                    src={va.image}
                    alt={va.name}
                    className="h-[64px]! w-[46px]!"
                  />
                </div>
              ) : (
                <div className="grid place-items-center border-l border-[var(--border)] pl-3 text-[11px] text-[var(--muted)] max-[560px]:border-t max-[560px]:border-l-0 max-[560px]:pt-2.5 max-[560px]:pl-0">
                  {defaultPerformerLabel === "Japanese VA"
                    ? "No JP VA listed"
                    : "No performer listed"}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isLoading ? (
        <div
          className="flex items-center gap-2 text-[12.5px] text-[var(--muted)]"
          role="status"
        >
          <LoaderCircle className="h-4 w-4 animate-spin text-[var(--accent-icon)] motion-reduce:animate-none" />
          Loading {sectionNoun}…
        </div>
      ) : null}

      {state.status === "ready" && state.items.length === 0 ? (
        <p className="text-[12.5px] text-[var(--muted)]">{emptyMessage}</p>
      ) : null}

      {nextPage !== null ? (
        <div>
          <button
            type="button"
            onClick={() => onLoadMore(nextPage)}
            className="sd-btn"
          >
            Load more {sectionNoun}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function ShowDetailsStaffTab({
  state,
  itemNoun = "staff credit",
  emptyMessage = "No staff entries were returned.",
  onLoadMore,
  onRetry,
}: Props) {
  const nextPage = nextPeoplePageToLoad(state);
  const isLoading = state.status === "loading";
  const sectionNoun = itemNoun === "staff credit" ? "staff" : "crew";

  return (
    <div className="flex flex-col gap-4">
      {state.status === "error" && state.error ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_10%,var(--surface))] px-4 py-3 text-[12.5px]"
          role="alert"
        >
          <span>{state.error}</span>
          <button type="button" onClick={onRetry} className="sd-btn">
            Retry
          </button>
        </div>
      ) : null}

      {state.items.length > 0 ? (
        <div className="flex items-center justify-between text-[11.5px] text-[var(--muted)] tabular-nums">
          <span>
            Showing {state.items.length} {itemNoun}
            {state.items.length === 1 ? "" : "s"}
            {state.hasNextPage ? " · More available" : ""}
          </span>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {state.items.map((person, index) => (
          <div
            key={`${person.id}-${person.role ?? ""}-${index}`}
            className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5"
          >
            <ShowPersonAvatar
              src={person.image}
              alt={person.name}
              className="h-[64px]! w-[46px]!"
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <strong
                className="truncate text-[12.5px] font-[600] text-[var(--text)]"
                title={person.name}
              >
                {person.name}
              </strong>
              {person.nativeName ? (
                <span className="truncate text-[11px] text-[var(--muted)]">
                  {person.nativeName}
                </span>
              ) : null}
              {person.role ? (
                <span
                  className="mt-0.5 truncate text-[11.5px] text-[var(--secondary)]"
                  title={person.role}
                >
                  {person.role}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {isLoading ? (
        <div
          className="flex items-center gap-2 text-[12.5px] text-[var(--muted)]"
          role="status"
        >
          <LoaderCircle className="h-4 w-4 animate-spin text-[var(--accent-icon)] motion-reduce:animate-none" />
          Loading {sectionNoun}…
        </div>
      ) : null}

      {state.status === "ready" && state.items.length === 0 ? (
        <p className="text-[12.5px] text-[var(--muted)]">{emptyMessage}</p>
      ) : null}

      {nextPage !== null ? (
        <div>
          <button
            type="button"
            onClick={() => onLoadMore(nextPage)}
            className="sd-btn"
          >
            Load more {sectionNoun}
          </button>
        </div>
      ) : null}
    </div>
  );
}

import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, X } from "lucide-react";
import type { EpisodeGroupWarningDetails } from "../utils/tmdbEpisodeGroups.js";

type SeasonOverrideDetails = {
  importedSeason: number;
  selectedSeason: number;
  firstEpisode: number;
  lastEpisode: number;
  episodeCount: number;
  selectedFileCount: number;
  excessFileCount: number;
  unavailableFirstEpisode: number;
  unavailableLastEpisode: number;
  maximumFirstEpisode: number;
};

type SeasonOverrideDetailsDialogProps = {
  open: boolean;
  details: SeasonOverrideDetails | null;
  warningDetails?: EpisodeGroupWarningDetails | null;
  onOpenChange: (open: boolean) => void;
};

function episodeRange(first: number, last: number) {
  return first === last ? `Episode ${first}` : `Episodes ${first}–${last}`;
}

export function SeasonOverrideDetailsDialog({
  open,
  details,
  warningDetails = null,
  onOpenChange,
}: SeasonOverrideDetailsDialogProps) {
  if (!details && warningDetails) {
    const hasOverflows = warningDetails.overflows.length > 0;
    const hasConflicts = warningDetails.conflictSamples.length > 0;
    return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[52000]! bg-black/50!" />
          <Dialog.Content className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[52001]! flex! max-h-[min(76vh,560px)]! w-[min(640px,calc(100vw-32px))]! -translate-x-1/2! -translate-y-1/2! flex-col! overflow-hidden! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! p-0! text-[var(--text)]! shadow-[0_28px_90px_#000a]! focus:outline-none!">
            <header className="flex! shrink-0! items-start! gap-3! border-b! border-[var(--border)]! px-5! py-3.5!">
              <span className="grid! h-8! w-8! shrink-0! place-items-center! rounded-full! bg-[color-mix(in_srgb,var(--warning)_14%,var(--panel))]! text-[var(--warning)]! [&_svg]:h-4! [&_svg]:w-4!">
                <AlertTriangle />
              </span>
              <div className="min-w-0! flex-1!">
                <Dialog.Title className="m-0! text-[16px]! leading-5! font-[650]!">
                  {warningDetails.title}
                </Dialog.Title>
                <Dialog.Description className="mt-0.5! mb-0! text-[12px]! leading-[17px]! text-[var(--muted)]!">
                  {warningDetails.description}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="inline-grid! h-7! w-7! shrink-0! place-items-center! rounded-[5px]! border! border-transparent! bg-transparent! p-0! text-[var(--muted)]! hover:border-[var(--border)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]! [&_svg]:h-4! [&_svg]:w-4!"
                  aria-label="Close warning details"
                >
                  <X />
                </button>
              </Dialog.Close>
            </header>
            <div className="grid! min-h-0! flex-1! gap-3! overflow-y-auto! px-5! py-3.5!">
              <section className="grid! grid-cols-1! gap-2.5! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! px-3.5! py-2.5! text-[12px]! sm:grid-cols-[minmax(0,1.6fr)_minmax(0,0.7fr)_minmax(0,0.7fr)]!">
                <div className="min-w-0!">
                  <span className="block! text-[10.5px]! text-[var(--muted)]!">
                    Selected Episode Group
                  </span>
                  <strong className="block! truncate! font-[600]!">
                    {warningDetails.selectedGroupName} (
                    {warningDetails.selectedGroupTypeLabel})
                  </strong>
                </div>
                <div>
                  <span className="block! text-[10.5px]! text-[var(--muted)]!">
                    Imported seasons
                  </span>
                  <strong>{warningDetails.importedSeasonCount}</strong>
                </div>
                <div>
                  <span className="block! text-[10.5px]! text-[var(--muted)]!">
                    Selected group parts
                  </span>
                  <strong>{warningDetails.selectedGroupPartCount}</strong>
                </div>
              </section>
              {hasOverflows || hasConflicts ? (
                <div
                  className={`grid! gap-3! ${hasOverflows && hasConflicts ? "grid-cols-1! sm:grid-cols-2!" : "grid-cols-1!"}`}
                >
                  {hasOverflows ? (
                    <section className="grid! content-start! gap-1.5! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! px-3.5! py-2.5! text-[11.5px]! leading-[17px]!">
                      <h3 className="m-0! text-[10.5px]! font-[650]! tracking-[0.06em]! text-[var(--secondary)]! uppercase!">
                        Episode count mismatches
                      </h3>
                      <ul className="m-0! grid! gap-1! p-0!">
                        {warningDetails.overflows.map((item) => (
                          <li
                            key={item.season}
                            className="list-none! font-[600]! text-[var(--warning)]!"
                          >
                            {item.text}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                  {hasConflicts ? (
                    <section className="grid! content-start! gap-1.5! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! px-3.5! py-2.5! text-[11.5px]! leading-[17px]!">
                      <h3 className="m-0! text-[10.5px]! font-[650]! tracking-[0.06em]! text-[var(--secondary)]! uppercase!">
                        Conflicting title examples
                      </h3>
                      <ul className="m-0! grid! gap-1! p-0!">
                        {warningDetails.conflictSamples.map((sample) => (
                          <li
                            key={sample}
                            className="list-none! break-words text-[var(--secondary)]!"
                          >
                            {sample}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                </div>
              ) : null}
              <section className="grid! gap-1.5! text-[12px]! leading-[18px]! text-[var(--secondary)]!">
                <p className="m-0!">{warningDetails.explanation}</p>
                <p className="m-0! font-[600]! text-[var(--text)]!">
                  {warningDetails.preservedMessage}
                </p>
              </section>
              <section>
                <h3 className="m-0! text-[10.5px]! font-[650]! tracking-[0.06em]! text-[var(--secondary)]! uppercase!">
                  Recommended action
                </h3>
                <ul className="mt-1.5! mb-0! grid! gap-1.5! p-0!">
                  {warningDetails.recommendations.map((action) => (
                    <li
                      key={action}
                      className="flex! list-none! items-start! gap-2! text-[12px]! leading-[17px]!"
                    >
                      <span className="mt-[6px]! h-1.5! w-1.5! shrink-0! rounded-full! bg-[var(--accent)]!" />
                      {action}
                    </li>
                  ))}
                </ul>
              </section>
            </div>
            <footer className="flex! shrink-0! justify-end! border-t! border-[var(--border)]! px-5! py-3!">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="inline-flex! h-8! items-center! justify-center! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-4! text-[12px]! font-[600]! text-[var(--text)]! hover:bg-[var(--surface-hover)]!"
                >
                  Close
                </button>
              </Dialog.Close>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  if (!details) return null;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[52000]! bg-black/50!" />
        <Dialog.Content className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[52001]! w-[min(520px,calc(100vw-32px))]! -translate-x-1/2! -translate-y-1/2! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! p-0! text-[var(--text)]! shadow-[0_28px_90px_#000a]! focus:outline-none!">
          <header className="flex! items-start! gap-3! border-b! border-[var(--border)]! px-5! py-4!">
            <span className="grid! h-9! w-9! shrink-0! place-items-center! rounded-full! bg-[color-mix(in_srgb,var(--warning)_14%,var(--panel))]! text-[var(--warning)]! [&_svg]:h-[18px]! [&_svg]:w-[18px]!">
              <AlertTriangle />
            </span>
            <div className="min-w-0! flex-1!">
              <Dialog.Title className="m-0! text-[17px]! leading-6! font-[650]!">
                Season override details
              </Dialog.Title>
              <Dialog.Description className="mt-1! mb-0! text-[12.5px]! leading-[19px]! text-[var(--muted)]!">
                Renaming is blocked because the selected episode range exceeds
                the chosen season.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="inline-grid! h-8! w-8! shrink-0! place-items-center! rounded-[5px]! border! border-transparent! bg-transparent! p-0! text-[var(--muted)]! hover:border-[var(--border)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]! [&_svg]:h-4! [&_svg]:w-4!"
                aria-label="Close season override details"
              >
                <X />
              </button>
            </Dialog.Close>
          </header>
          <div className="grid! gap-4! px-5! py-4!">
            <section className="grid! grid-cols-[auto_minmax(0,1fr)]! gap-x-4! gap-y-2! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! p-3.5! text-[12px]! leading-[18px]!">
              <span className="text-[var(--muted)]!">Imported season</span>
              <strong>Season {details.importedSeason}</strong>
              <span className="text-[var(--muted)]!">Selected season</span>
              <strong>Season {details.selectedSeason}</strong>
              <span className="text-[var(--muted)]!">Selected range</span>
              <strong>
                {episodeRange(details.firstEpisode, details.lastEpisode)}
              </strong>
              <span className="text-[var(--muted)]!">Available range</span>
              <strong>Episodes 1–{details.episodeCount}</strong>
              <span className="text-[var(--muted)]!">Unavailable</span>
              <strong className="text-[var(--warning)]!">
                {episodeRange(
                  details.unavailableFirstEpisode,
                  details.unavailableLastEpisode,
                )}
              </strong>
            </section>
            <section>
              <h3 className="m-0! text-[11px]! font-[650]! uppercase! tracking-[0.07em]! text-[var(--secondary)]!">
                How to fix
              </h3>
              <ul className="mt-2! mb-0! grid! gap-2! p-0!">
                {details.excessFileCount > 0 ? (
                  <>
                    <li className="flex! list-none! items-start! gap-2! text-[12.5px]! leading-[18px]!">
                      <span className="mt-[6px]! h-1.5! w-1.5! shrink-0! rounded-full! bg-[var(--accent)]!" />
                      Select Season {details.importedSeason}.
                    </li>
                    <li className="flex! list-none! items-start! gap-2! text-[12.5px]! leading-[18px]!">
                      <span className="mt-[6px]! h-1.5! w-1.5! shrink-0! rounded-full! bg-[var(--accent)]!" />
                      Exclude {details.excessFileCount} file
                      {details.excessFileCount === 1 ? "" : "s"} so no more than{" "}
                      {details.episodeCount} episodes remain.
                    </li>
                    <li className="flex! list-none! items-start! gap-2! text-[12.5px]! leading-[18px]!">
                      <span className="mt-[6px]! h-1.5! w-1.5! shrink-0! rounded-full! bg-[var(--accent)]!" />
                      Choose another season with at least{" "}
                      {details.selectedFileCount} episodes.
                    </li>
                  </>
                ) : (
                  <>
                    <li className="flex! list-none! items-start! gap-2! text-[12.5px]! leading-[18px]!">
                      <span className="mt-[6px]! h-1.5! w-1.5! shrink-0! rounded-full! bg-[var(--accent)]!" />
                      Change First episode to {details.maximumFirstEpisode} or
                      lower.
                    </li>
                    <li className="flex! list-none! items-start! gap-2! text-[12.5px]! leading-[18px]!">
                      <span className="mt-[6px]! h-1.5! w-1.5! shrink-0! rounded-full! bg-[var(--accent)]!" />
                      Select Season {details.importedSeason}.
                    </li>
                    <li className="flex! list-none! items-start! gap-2! text-[12.5px]! leading-[18px]!">
                      <span className="mt-[6px]! h-1.5! w-1.5! shrink-0! rounded-full! bg-[var(--accent)]!" />
                      Exclude files beyond Episode {details.episodeCount}.
                    </li>
                  </>
                )}
              </ul>
            </section>
          </div>
          <footer className="flex! justify-end! border-t! border-[var(--border)]! px-5! py-3.5!">
            <Dialog.Close asChild>
              <button
                type="button"
                className="inline-flex! h-9! items-center! justify-center! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-4! text-[12.5px]! font-[600]! text-[var(--text)]! hover:bg-[var(--surface-hover)]!"
              >
                Close
              </button>
            </Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

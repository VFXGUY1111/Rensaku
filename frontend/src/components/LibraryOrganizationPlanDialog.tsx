import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  FolderTree,
  Loader2,
  RotateCcw,
  X,
} from "lucide-react";
import type { LibraryOrganizationPlan } from "../utils/libraryOrganizationPlan.js";

const actionLabels = {
  rename: "Rename",
  move: "Move",
  "rename-and-move": "Rename + move",
  unchanged: "Unchanged",
  skipped: "Skipped",
  blocked: "Blocked",
} as const;

function formatOrganizationDestinationLabel(value: string) {
  return String(value || ".")
    .split(/[\\/]+/)
    .filter(Boolean)
    .join(" › ");
}

export function LibraryOrganizationPlanDialog({
  open,
  plan,
  root,
  onClose,
  executing,
  canUndo,
  resultMessage,
  recoveryWarning,
  watcherWarning,
  onApply,
  onUndo,
}: {
  open: boolean;
  plan: LibraryOrganizationPlan | null;
  root: string;
  onClose: () => void;
  executing: boolean;
  canUndo: boolean;
  resultMessage: string;
  recoveryWarning: string;
  watcherWarning: string;
  onApply: () => void;
  onUndo: () => void;
}) {
  const counts = plan?.counts;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="aniloom-dialog-overlay fixed! inset-0! z-[41000]! bg-black/55!" />
        <Dialog.Content
          className="aniloom-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[41001]! grid! max-h-[min(820px,calc(100vh-36px))]! w-[min(980px,calc(100vw-36px))]! -translate-x-1/2! -translate-y-1/2! grid-rows-[auto_auto_minmax(0,1fr)_auto]! overflow-hidden! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! text-[var(--text)]! shadow-[0_28px_90px_#000b]! outline-none!"
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <header className="flex! items-start! gap-3! border-b! border-[var(--border)]! px-5! py-4!">
            <div className="min-w-0! flex-1!">
              <Dialog.Title className="m-0! text-[18px]! font-[650]!">
                Review file changes
              </Dialog.Title>
              <Dialog.Description
                className="mt-1! mb-0! truncate! text-[12px]! text-[var(--muted)]!"
                title={root}
              >
                Check how each video and subtitle will be renamed or moved
                before continuing.
              </Dialog.Description>
            </div>
            <button
              type="button"
              className="grid! h-8! w-8! place-items-center! border-0! bg-transparent! text-[var(--muted)]!"
              onClick={onClose}
              aria-label="Close file review"
            >
              <X className="h-4! w-4!" />
            </button>
          </header>

          <div className="grid! grid-cols-7! gap-2! border-b! border-[var(--border)]! px-5! py-3! text-center! text-[11.5px]! max-[820px]:grid-cols-3!">
            {[
              ["Selected", counts?.total ?? 0],
              ["Rename", counts?.rename ?? 0],
              ["Move", counts?.move ?? 0],
              ["Rename + move", counts?.renameAndMove ?? 0],
              ["Unchanged", counts?.unchanged ?? 0],
              ["Skipped", counts?.skipped ?? 0],
              ["Blocked", counts?.blocked ?? 0],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! px-2! py-2!"
              >
                <strong className="block! text-[15px]! text-[var(--text)]!">
                  {value}
                </strong>
                <span className="text-[var(--muted)]!">{label}</span>
              </div>
            ))}
          </div>

          <div className="min-h-0! overflow-y-auto! px-5! py-4!">
            <div className="grid! gap-2.5!">
              {(plan?.rows ?? []).map((row) => (
                <section
                  key={row.sourcePath}
                  className={`grid! gap-2! rounded-lg! border! bg-[var(--surface)]! px-4! py-3! ${row.action === "blocked" ? "border-[#c58a32]!" : "border-[var(--border)]!"}`}
                >
                  <div className="flex! min-w-0! items-center! gap-2!">
                    {row.action === "blocked" ? (
                      <AlertTriangle className="h-4! w-4! shrink-0! text-[#d39a43]!" />
                    ) : (
                      <CheckCircle2 className="h-4! w-4! shrink-0! text-[#21ce9f]!" />
                    )}
                    <strong
                      className="min-w-0! flex-1! truncate! text-[12.5px]!"
                      title={row.sourceName}
                    >
                      {row.sourceName}
                    </strong>
                    <span className="rounded-full! border! border-[var(--border)]! px-2! py-0.5! text-[10.5px]! text-[var(--muted)]!">
                      {actionLabels[row.action]}
                    </span>
                    <span className="text-[10.5px]! text-[var(--muted)]!">
                      {row.effectiveSeason
                        ? `Season ${String(row.effectiveSeason).padStart(2, "0")}`
                        : "Season unresolved"}{" "}
                      ·{" "}
                      {row.seasonSource === "both"
                        ? "Filename + folder"
                        : row.seasonSource === "filename"
                          ? "Filename"
                          : row.seasonSource === "folder"
                            ? "Folder"
                            : "Unresolved"}
                    </span>
                  </div>
                  <div className="grid! min-w-0! grid-cols-[92px_minmax(0,1fr)]! gap-x-3! gap-y-1.5! text-[11.5px]!">
                    <span className="text-[var(--muted)]!">Proposed name</span>
                    <span
                      className="truncate! text-[var(--text)]!"
                      title={row.proposedName}
                    >
                      {row.proposedName}
                    </span>
                    <span className="text-[var(--muted)]!">Destination</span>
                    <span className="inline-flex! min-w-0! items-center! gap-1.5!">
                      <FolderTree className="h-3.5! w-3.5! shrink-0! text-[var(--muted)]!" />
                      <code
                        className="truncate!"
                        title={row.relativeDestination}
                      >
                        {formatOrganizationDestinationLabel(
                          row.relativeDestination,
                        )}
                      </code>
                    </span>
                  </div>
                  {row.subtitlePlans.length ? (
                    <p className="m-0! text-[11px]! text-[var(--muted)]!">
                      {row.subtitlePlans.length} matched subtitle file
                      {row.subtitlePlans.length === 1 ? "" : "s"} will follow
                      this destination.
                    </p>
                  ) : null}
                  {row.conflicts.length ? (
                    <ul className="m-0! grid! gap-1! pl-5! text-[11px]! text-[#d39a43]!">
                      {row.conflicts.map((conflict) => (
                        <li key={conflict}>{conflict}</li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              ))}
            </div>
          </div>

          <footer className="grid! gap-3! border-t! border-[var(--border)]! px-5! py-3.5!">
            {resultMessage ? (
              <p className="m-0! text-[11.5px]! text-[var(--text)]!">
                {resultMessage}
              </p>
            ) : null}
            {recoveryWarning ? (
              <p className="m-0! text-[11.5px]! text-[#d39a43]!">
                {recoveryWarning}
              </p>
            ) : null}
            {watcherWarning ? (
              <p className="m-0! text-[11.5px]! text-[#d39a43]!">
                Watcher warning: {watcherWarning}
              </p>
            ) : null}
            <div className="flex! items-center! justify-between! gap-3!">
              <span className="text-[11.5px]! text-[var(--muted)]!">
                AniLoom will use exactly the filenames and folders shown above.
              </span>
              <div className="flex! items-center! gap-2!">
                {canUndo ? (
                  <button
                    type="button"
                    className="inline-flex! h-9! items-center! gap-2! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-4! text-[12.5px]!"
                    onClick={onUndo}
                    disabled={executing}
                  >
                    <RotateCcw className="h-4! w-4!" /> Undo file changes
                  </button>
                ) : null}
                <button
                  type="button"
                  className="h-9! rounded-md! border! border-[var(--border)]! bg-transparent! px-4! text-[12.5px]!"
                  onClick={onClose}
                  disabled={executing}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="inline-flex! h-9! items-center! gap-2! rounded-md! border! border-[var(--accent)]! bg-[var(--accent)]! px-4! text-[12.5px]! font-[600]! text-[var(--on-accent)]! disabled:cursor-not-allowed! disabled:opacity-50!"
                  onClick={onApply}
                  disabled={
                    executing ||
                    canUndo ||
                    Boolean(plan?.hasBlockingConflicts) ||
                    !plan ||
                    plan.counts.rename +
                      plan.counts.move +
                      plan.counts.renameAndMove ===
                      0
                  }
                >
                  {executing ? (
                    <Loader2 className="h-4! w-4! animate-spin!" />
                  ) : null}
                  {executing
                    ? "Applying changes..."
                    : plan && plan.counts.move + plan.counts.renameAndMove > 0
                      ? "Rename and move files"
                      : "Rename files"}
                </button>
              </div>
            </div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

import * as Dialog from "@radix-ui/react-dialog";
import { useRef } from "react";
import { StatefulActionButton } from "./StatefulActionButton";
import type { ActionButtonState } from "../utils/dialogActionMotion.js";

const actionButtonBase =
  "inline-flex! h-[31px]! min-h-[31px]! min-w-28! items-center! justify-center! gap-1.5! rounded-[5px]! border! px-[9px]! py-1! text-[12.5px]! leading-[1.2]! font-[550]! focus-visible:border-[var(--accent)]! focus-visible:outline-none! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]!";

const actionButton = `${actionButtonBase} transition-[background-color,border-color,color,transform]! duration-120! active:scale-[0.985]!`;

type RenameConfirmDialogProps = {
  open: boolean;
  ready: number;
  selectedCount: number;
  actionLabel: string;
  subtitleCount: number;
  subtitleOnly: boolean;
  title: string;
  season: number;
  seasonLabel?: string;
  duplicateTargets: Array<{
    target: string;
    sources: string[];
    existingTarget?: string;
  }>;
  onOpenChange: (open: boolean) => void;
  conflictBehavior: "stop" | "skip" | "suffix";
  folderOrganizationEnabled: boolean;
  folderOrganizationDestination: string;
  confirmState?: ActionButtonState;
  onConfirm: () => void;
};

export function RenameConfirmDialog({
  open,
  ready,
  selectedCount,
  actionLabel,
  subtitleCount,
  subtitleOnly,
  title,
  season,
  seasonLabel,
  duplicateTargets,
  onOpenChange,
  conflictBehavior,
  folderOrganizationEnabled,
  folderOrganizationDestination,
  confirmState = "idle",
  onConfirm,
}: RenameConfirmDialogProps) {
  const frozenRef = useRef({
    ready,
    selectedCount,
    actionLabel,
    subtitleCount,
    subtitleOnly,
    title,
    season,
    seasonLabel,
    folderOrganizationEnabled,
    folderOrganizationDestination,
  });
  if (open && confirmState === "idle") {
    frozenRef.current = {
      ready,
      selectedCount,
      actionLabel,
      subtitleCount,
      subtitleOnly,
      title,
      season,
      seasonLabel,
      folderOrganizationEnabled,
      folderOrganizationDestination,
    };
  }
  const view =
    confirmState === "idle"
      ? {
          ready,
          selectedCount,
          actionLabel,
          subtitleCount,
          subtitleOnly,
          title,
          season,
          seasonLabel,
          folderOrganizationEnabled,
          folderOrganizationDestination,
        }
      : frozenRef.current;
  const moveOnly =
    view.folderOrganizationEnabled &&
    view.ready === 0 &&
    view.subtitleCount === 0;
  const totalRenameCount = moveOnly
    ? view.selectedCount
    : view.ready + view.subtitleCount;
  const matchedSubtitleOnlyRename =
    !view.subtitleOnly && view.ready === 0 && view.subtitleCount > 0;
  const selectedSubtitleOnlyRename = view.subtitleOnly && view.ready > 0;
  const summaryCountLabel = moveOnly
    ? `${view.selectedCount} file${view.selectedCount === 1 ? "" : "s"}`
    : selectedSubtitleOnlyRename
      ? `${view.ready} subtitle file${view.ready === 1 ? "" : "s"}`
      : matchedSubtitleOnlyRename
        ? `${view.subtitleCount} subtitle file${view.subtitleCount === 1 ? "" : "s"}`
        : `${view.ready} file${view.ready === 1 ? "" : "s"}${
            view.subtitleCount
              ? ` + ${view.subtitleCount} subtitle file${view.subtitleCount === 1 ? "" : "s"}`
              : ""
          }`;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[20000]! bg-black/50! p-0!" />
        <Dialog.Content
          className={`rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[20002]! ${duplicateTargets.length > 0 ? "w-[min(540px,calc(100vw-40px))]!" : "w-[min(500px,calc(100vw-40px))]!"} -translate-x-1/2! -translate-y-1/2! box-border! rounded-[10px]! border! border-[var(--border)]! bg-[var(--bg)]! p-6! text-[var(--text)]! shadow-[0_24px_80px_rgb(0_0_0/58%)]! outline-none!`}
          aria-describedby="rename-confirm-description"
          aria-label={`Confirm rename of ${totalRenameCount} file${totalRenameCount === 1 ? "" : "s"}`}
        >
          <Dialog.Title className="m-0! mb-2! text-[21px]! font-semibold! leading-tight!">
            {moveOnly ? "Confirm organization" : "Confirm rename"}
          </Dialog.Title>
          <Dialog.Description
            id="rename-confirm-description"
            className="m-0! text-[var(--muted)]! leading-6!"
          >
            {moveOnly
              ? `Rensaku will move ${view.selectedCount} selected file${view.selectedCount === 1 ? "" : "s"}.`
              : selectedSubtitleOnlyRename
                ? `Rensaku will rename ${view.ready} selected subtitle file${view.ready === 1 ? "" : "s"}.`
                : matchedSubtitleOnlyRename
                  ? `Rensaku will rename ${view.subtitleCount} matched subtitle file${view.subtitleCount === 1 ? "" : "s"}.`
                  : `Rensaku will rename ${view.ready} selected file${view.ready === 1 ? "" : "s"}${
                      view.subtitleCount
                        ? ` and ${view.subtitleCount} matched subtitle file${view.subtitleCount === 1 ? "" : "s"}`
                        : ""
                    }.`}{" "}
            {view.folderOrganizationEnabled
              ? `Files and matched subtitles will move into ${view.folderOrganizationDestination}.`
              : "Only filenames will change."}
          </Dialog.Description>

          <div className="my-[18px]! mb-[22px]! grid! gap-[5px]! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! px-4! py-3.5!">
            <strong className="min-w-0! overflow-hidden! text-ellipsis! whitespace-nowrap!">
              {view.title || "Selected show"}
            </strong>
            <span className="text-[var(--muted)]!">
              {view.seasonLabel ||
                `Season ${String(view.season).padStart(2, "0")}`}{" "}
              · {summaryCountLabel}
            </span>
          </div>

          {duplicateTargets.length ? (
            <div className="mb-4! grid! gap-3! rounded-lg! border! border-[var(--border)]! border-l-[3px]! border-l-[var(--warning)]! bg-[color-mix(in_srgb,var(--warning)_6%,var(--surface))]! px-4! py-3! shadow-[0_1px_2px_rgb(0_0_0/12%)]!">
              <strong className="text-[12.5px]! text-[var(--warning)]!">
                {duplicateTargets.length} duplicate target
                {duplicateTargets.length === 1 ? "" : "s"} detected
              </strong>

              {duplicateTargets.map((duplicate) => (
                <div
                  key={duplicate.target}
                  className="grid! min-w-0! grid-cols-[86px_minmax(0,1fr)]! items-start! gap-x-3! gap-y-2!"
                >
                  <span className="text-[11px]! font-semibold! text-[var(--secondary)]!">
                    Target
                  </span>
                  <code
                    className="block! min-w-0! overflow-hidden! text-ellipsis! whitespace-nowrap! text-[11px]! text-[var(--text)]!"
                    title={duplicate.target}
                  >
                    {duplicate.target}
                  </code>

                  <span className="text-[11px]! font-semibold! text-[var(--secondary)]!">
                    {duplicate.sources.length === 1
                      ? "File to rename"
                      : "Files to rename"}
                  </span>
                  <ul className="m-0! grid! min-w-0! gap-1! p-0! text-[11px]! text-[var(--muted)]!">
                    {duplicate.sources.map((source) => (
                      <li
                        key={source}
                        className="min-w-0! list-none! overflow-hidden! text-ellipsis! whitespace-nowrap!"
                        title={source}
                      >
                        {source}
                      </li>
                    ))}
                  </ul>

                  {duplicate.existingTarget ? (
                    <>
                      <span className="text-[11px]! font-semibold! text-[var(--secondary)]!">
                        Existing file
                      </span>
                      <code
                        className="block! min-w-0! overflow-hidden! text-ellipsis! whitespace-nowrap! text-[11px]! text-[var(--muted)]!"
                        title={duplicate.existingTarget}
                      >
                        {duplicate.existingTarget}
                      </code>
                    </>
                  ) : null}
                </div>
              ))}

              <small className="text-[11px]! leading-5! text-[var(--muted)]!">
                {conflictBehavior === "stop"
                  ? "Rename will stop before changing any files."
                  : conflictBehavior === "skip"
                    ? duplicateTargets.some(
                        (duplicate) => duplicate.existingTarget,
                      )
                      ? "Source files targeting existing filenames will be skipped."
                      : "The first source keeps the target; later duplicates will be skipped."
                    : duplicateTargets.some(
                          (duplicate) => duplicate.existingTarget,
                        )
                      ? "Source files targeting existing filenames will receive the next available numeric suffix."
                      : "The first source keeps the target; later duplicates receive (2), (3), and so on."}
              </small>
            </div>
          ) : null}
          {duplicateTargets.length > 0 ? (
            <p className="mt-0! mb-4! text-[11.5px]! text-[var(--muted)]!">
              Conflict handling:{" "}
              {conflictBehavior === "stop"
                ? "Stop and report"
                : conflictBehavior === "skip"
                  ? "Skip conflicting files"
                  : "Add numeric suffix"}
            </p>
          ) : null}
          <div className="flex! justify-end! gap-2.5!">
            {!(conflictBehavior === "stop" && duplicateTargets.length > 0) ? (
              <Dialog.Close asChild>
                <button
                  type="button"
                  disabled={confirmState === "loading"}
                  className={`${actionButton} border-[var(--border)]! bg-[var(--surface)]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]! disabled:cursor-not-allowed! disabled:opacity-50!`}
                >
                  Cancel
                </button>
              </Dialog.Close>
            ) : null}
            {conflictBehavior === "stop" && duplicateTargets.length > 0 ? (
              <button
                type="button"
                className={`${actionButton} border-[var(--accent)]! bg-[var(--accent)]! text-[var(--on-accent)]! hover:border-[var(--accent-hover)]! hover:bg-[var(--accent-hover)]! active:border-[var(--accent-pressed)]! active:bg-[var(--accent-pressed)]!`}
                onClick={() => onOpenChange(false)}
              >
                Close
              </button>
            ) : (
              <StatefulActionButton
                state={confirmState}
                variant="primary"
                idleLabel={view.actionLabel}
                loadingLabel={moveOnly ? "Organizing..." : "Renaming..."}
                successLabel={
                  moveOnly
                    ? "Organized"
                    : view.folderOrganizationEnabled
                      ? "Done"
                      : "Renamed"
                }
                className={`${actionButtonBase} min-w-[144px]!`}
                onClick={onConfirm}
              />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  CircleSlash2,
  FolderInput,
  FolderTree,
  PencilLine,
  RotateCcw,
  X,
} from "lucide-react";
import { StatefulActionButton } from "./StatefulActionButton";
import type { ActionButtonState } from "../utils/dialogActionMotion.js";
import type {
  LibraryOrganizationPlan,
  LibraryOrganizationPlanRow,
  OrganizationPlanAction,
} from "../utils/libraryOrganizationPlan.js";

const actionLabels = {
  rename: "Rename",
  move: "Move",
  "rename-and-move": "Rename + move",
  unchanged: "Unchanged",
  skipped: "Skipped",
  blocked: "Blocked",
} as const;

function videoActionLabel(row: LibraryOrganizationPlanRow) {
  if (
    row.action === "unchanged" &&
    row.subtitlePlans.some((subtitle) => subtitle.action !== "unchanged")
  ) {
    return "Video unchanged";
  }
  return actionLabels[row.action];
}

type PlanRowGroup = "blocked" | "change" | "skipped" | "unchanged";

const changedPlanActions = new Set<OrganizationPlanAction>([
  "rename",
  "move",
  "rename-and-move",
]);

const groupPriority: Record<PlanRowGroup, number> = {
  blocked: 0,
  change: 1,
  skipped: 2,
  unchanged: 3,
};

function rowDisplayGroup(row: LibraryOrganizationPlanRow): PlanRowGroup {
  if (
    row.action === "blocked" ||
    row.subtitlePlans.some((subtitle) => subtitle.action === "blocked")
  ) {
    return "blocked";
  }
  if (row.action === "skipped") {
    return "skipped";
  }
  if (
    changedPlanActions.has(row.action) ||
    row.subtitlePlans.some((subtitle) =>
      changedPlanActions.has(subtitle.action),
    )
  ) {
    return "change";
  }
  if (row.subtitlePlans.some((subtitle) => subtitle.action === "skipped")) {
    return "skipped";
  }
  return "unchanged";
}

function groupDividerStyle(group: PlanRowGroup, count: number) {
  switch (group) {
    case "blocked":
      return {
        label: `${count} blocked`,
        textClass: "text-[var(--danger)]!",
        lineClass: "bg-[color-mix(in_srgb,var(--danger)_25%,var(--border))]!",
      };
    case "change":
      return {
        label: `${count} ${count === 1 ? "item with changes" : "items with changes"}`,
        textClass: "text-[var(--accent-text)]!",
        lineClass: "bg-[color-mix(in_srgb,var(--accent)_25%,var(--border))]!",
      };
    case "skipped":
      return {
        label: `${count} skipped`,
        textClass: "text-[var(--warning)]!",
        lineClass: "bg-[color-mix(in_srgb,var(--warning)_25%,var(--border))]!",
      };
    case "unchanged":
      return {
        label: `${count} unchanged`,
        textClass: "text-[var(--muted)]!",
        lineClass: "bg-[var(--border)]!",
      };
  }
}

function actionBadgeClass(action: OrganizationPlanAction) {
  switch (action) {
    case "unchanged":
      return "border-[var(--border)]! bg-transparent! text-[var(--muted)]!";
    case "blocked":
      return "border-[color-mix(in_srgb,var(--danger)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--danger)_12%,var(--surface))]! text-[var(--danger)]! font-[600]!";
    case "skipped":
      return "border-[color-mix(in_srgb,var(--warning)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--warning)_12%,var(--surface))]! text-[var(--warning)]! font-[600]!";
    case "move":
    case "rename-and-move":
      return "border-[color-mix(in_srgb,var(--move)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--move)_12%,var(--surface))]! text-[var(--move)]! font-[600]!";
    case "rename":
      return "border-[color-mix(in_srgb,var(--accent)_50%,transparent)]! bg-[color-mix(in_srgb,var(--accent)_15%,transparent)]! text-[var(--accent-text)]! font-[600]!";
  }
}

function videoCardClass(action: OrganizationPlanAction) {
  switch (action) {
    case "unchanged":
      return "border-[var(--border)]! bg-[color-mix(in_srgb,var(--surface)_55%,var(--bg))]!";
    case "blocked":
      return "border-[color-mix(in_srgb,var(--danger)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--danger)_7%,var(--surface))]!";
    case "skipped":
      return "border-[color-mix(in_srgb,var(--warning)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--warning)_7%,var(--surface))]!";
    case "move":
    case "rename-and-move":
      return "border-[color-mix(in_srgb,var(--move)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--move)_8%,var(--surface))]!";
    case "rename":
      return "border-[color-mix(in_srgb,var(--accent)_48%,var(--border))]! bg-[color-mix(in_srgb,var(--accent)_7%,var(--surface))]!";
  }
}

function VideoActionIcon({ action }: { action: OrganizationPlanAction }) {
  switch (action) {
    case "blocked":
      return (
        <AlertTriangle className="h-4! w-4! shrink-0! text-[var(--danger)]!" />
      );
    case "skipped":
      return (
        <CircleSlash2 className="h-4! w-4! shrink-0! text-[var(--warning)]!" />
      );
    case "move":
      return (
        <FolderInput className="h-4! w-4! shrink-0! text-[var(--move)]!" />
      );
    case "rename-and-move":
      return (
        <ArrowRightLeft className="h-4! w-4! shrink-0! text-[var(--move)]!" />
      );
    case "rename":
      return (
        <PencilLine className="h-4! w-4! shrink-0! text-[var(--accent-icon)]!" />
      );
    case "unchanged":
      return (
        <CheckCircle2 className="h-4! w-4! shrink-0! text-[var(--muted)]! opacity-75!" />
      );
  }
}

type BannerTone = "danger" | "warning" | "success";

function resultBannerTone(message: string): BannerTone {
  const clean = String(message ?? "").trim();
  if (/^(?:could not\b|failed\b)|\b(?:incomplete|unavailable)\b/i.test(clean)) {
    return "danger";
  }
  if (/\bwarning(?:s)?\b|\bskipped\b/i.test(clean)) {
    return "warning";
  }
  return "success";
}

function calloutBoxClass(tone: BannerTone) {
  switch (tone) {
    case "danger":
      return "border-[color-mix(in_srgb,var(--danger)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--danger)_10%,var(--surface))]! text-[var(--danger)]!";
    case "warning":
      return "border-[color-mix(in_srgb,var(--warning)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--warning)_10%,var(--surface))]! text-[var(--warning)]!";
    case "success":
      return "border-[color-mix(in_srgb,var(--success)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--success)_10%,var(--surface))]! text-[var(--success)]!";
  }
}

function formatOrganizationDestinationLabel(value: string) {
  const parts = String(value ?? "")
    .trim()
    .split(/[\\/]+/)
    .filter((part) => part && part !== ".");
  return parts.length ? parts.join(" › ") : "Current folder";
}

export function LibraryOrganizationPlanDialog({
  open,
  plan,
  root,
  onClose,
  executing,
  applyState = "idle",
  undoState = "idle",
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
  applyState?: ActionButtonState;
  undoState?: ActionButtonState;
  canUndo: boolean;
  resultMessage: string;
  recoveryWarning: string;
  watcherWarning: string;
  onApply: () => void;
  onUndo: () => void;
}) {
  const counts = plan?.counts;
  const videoChanges =
    (counts?.rename ?? 0) + (counts?.move ?? 0) + (counts?.renameAndMove ?? 0);
  const subtitleChanges =
    (counts?.subtitleRename ?? 0) +
    (counts?.subtitleMove ?? 0) +
    (counts?.subtitleRenameAndMove ?? 0);
  const matchedSubtitles = subtitleChanges + (counts?.subtitleUnchanged ?? 0);
  const groupedRows = [...(plan?.rows ?? [])]
    .map((row) => ({ row, group: rowDisplayGroup(row) }))
    .sort(
      (left, right) => groupPriority[left.group] - groupPriority[right.group],
    );
  const groupCounts: Record<PlanRowGroup, number> = {
    blocked: 0,
    change: 0,
    skipped: 0,
    unchanged: 0,
  };
  for (const item of groupedRows) {
    groupCounts[item.group] += 1;
  }
  const showGroupHeaders =
    Object.values(groupCounts).filter((count) => count > 0).length > 1;
  const summaryItems = [
    ["Selected videos", counts?.total ?? 0],
    ["Video changes", videoChanges],
    ["Videos unchanged", counts?.unchanged ?? 0],
    ["Matched subtitles", matchedSubtitles],
    ["Subtitle changes", subtitleChanges],
    ["Subtitles unchanged", counts?.subtitleUnchanged ?? 0],
    ["Skipped", counts?.skipped ?? 0],
    ["Blocked", counts?.blocked ?? 0],
  ] as const;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[41000]! bg-black/55!" />
        <Dialog.Content
          className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[41001]! grid! max-h-[min(820px,calc(100vh-36px))]! w-[min(980px,calc(100vw-36px))]! -translate-x-1/2! -translate-y-1/2! grid-rows-[auto_auto_minmax(0,1fr)_auto]! overflow-hidden! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! text-[var(--text)]! shadow-[0_28px_90px_#000b]! outline-none!"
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

          <div className="grid! grid-cols-4! gap-2! border-b! border-[var(--border)]! px-5! py-3! text-center! text-[11.5px]! max-[820px]:grid-cols-2!">
            {summaryItems.map(([label, value]) => (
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
              {groupedRows.map(({ row, group }, index) => {
                const previousGroup = groupedRows[index - 1]?.group;
                const startsGroup = showGroupHeaders && previousGroup !== group;
                const divider = startsGroup
                  ? groupDividerStyle(group, groupCounts[group])
                  : null;
                const showFilenameDiff =
                  row.action === "rename" || row.action === "rename-and-move";
                const showProposedOnly =
                  !showFilenameDiff &&
                  (row.action === "blocked" || row.action === "skipped") &&
                  row.proposedName !== row.sourceName;
                const movesFolder =
                  row.action === "move" || row.action === "rename-and-move";
                return (
                  <div key={row.sourcePath} className="grid! gap-2.5!">
                    {divider ? (
                      <div
                        className={`flex! items-center! gap-2! ${index === 0 ? "pt-0.5!" : "pt-1.5!"} text-[10.5px]! font-[650]! uppercase! tracking-[0.08em]! ${divider.textClass}`}
                      >
                        <span>{divider.label}</span>
                        <span
                          className={`h-px! flex-1! ${divider.lineClass}`}
                        />
                      </div>
                    ) : null}
                    <section
                      className={`grid! gap-2! rounded-lg! border! px-4! py-3! ${videoCardClass(row.action)}`}
                    >
                      <div className="flex! min-w-0! items-center! gap-2!">
                        <VideoActionIcon action={row.action} />
                        <strong
                          className={`min-w-0! flex-1! truncate! text-[12.5px]! ${
                            row.action === "unchanged"
                              ? "font-[550]! text-[var(--secondary)]!"
                              : "text-[var(--text)]!"
                          }`}
                          title={row.sourceName}
                        >
                          {row.sourceName}
                        </strong>
                        <span
                          className={`inline-flex! min-h-6! min-w-[82px]! items-center! justify-center! whitespace-nowrap! rounded-full! border! px-2.5! py-1! text-center! text-[10px]! leading-none! ${actionBadgeClass(row.action)}`}
                        >
                          {videoActionLabel(row)}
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
                        {showFilenameDiff ? (
                          <>
                            <span className="text-[var(--muted)]!">
                              Current
                            </span>
                            <span
                              className="truncate! text-[var(--secondary)]!"
                              title={row.sourceName}
                            >
                              {row.sourceName}
                            </span>
                            <span className="text-[var(--muted)]!">
                              Proposed
                            </span>
                            <span
                              className="truncate! font-[600]! text-[var(--text)]!"
                              title={row.proposedName}
                            >
                              {row.proposedName}
                            </span>
                          </>
                        ) : showProposedOnly ? (
                          <>
                            <span className="text-[var(--muted)]!">
                              Proposed
                            </span>
                            <span
                              className="truncate! text-[var(--secondary)]!"
                              title={row.proposedName}
                            >
                              {row.proposedName}
                            </span>
                          </>
                        ) : null}
                        <span className="text-[var(--muted)]!">
                          Destination
                        </span>
                        <span
                          className={`inline-flex! min-w-0! items-center! gap-1.5! ${
                            movesFolder
                              ? "font-[600]! text-[var(--text)]!"
                              : "text-[var(--muted)]!"
                          }`}
                        >
                          <FolderTree className="h-3.5! w-3.5! shrink-0!" />
                          <code
                            className="truncate!"
                            title={row.relativeDestination || "Current folder"}
                          >
                            {formatOrganizationDestinationLabel(
                              row.relativeDestination,
                            )}
                          </code>
                        </span>
                      </div>
                      {row.subtitlePlans.length ? (
                        <div className="grid! gap-1.5! border-t! border-[var(--border)]! pt-2!">
                          {row.subtitlePlans.map((subtitle) => {
                            const showSubtitleProposed =
                              subtitle.action === "rename" ||
                              subtitle.action === "rename-and-move" ||
                              ((subtitle.action === "blocked" ||
                                subtitle.action === "skipped") &&
                                subtitle.proposedName !== subtitle.sourceName);
                            return (
                              <div
                                key={subtitle.sourcePath}
                                className={`grid! min-w-0! grid-cols-[78px_minmax(0,1fr)_90px]! items-center! gap-x-2! gap-y-1! rounded-md! border! px-2.5! ${showSubtitleProposed ? "py-2!" : "py-1.5!"} text-[11px]! ${
                                  subtitle.action === "unchanged"
                                    ? "border-transparent! bg-[var(--bg)]!"
                                    : subtitle.action === "blocked"
                                      ? "border-[color-mix(in_srgb,var(--danger)_35%,var(--border))]! bg-[color-mix(in_srgb,var(--danger)_6%,var(--bg))]!"
                                      : subtitle.action === "skipped"
                                        ? "border-[color-mix(in_srgb,var(--warning)_35%,var(--border))]! bg-[color-mix(in_srgb,var(--warning)_6%,var(--bg))]!"
                                        : subtitle.action === "move" ||
                                            subtitle.action ===
                                              "rename-and-move"
                                          ? "border-[color-mix(in_srgb,var(--move)_35%,var(--border))]! bg-[color-mix(in_srgb,var(--move)_6%,var(--bg))]!"
                                          : "border-[color-mix(in_srgb,var(--accent)_40%,transparent)]! bg-[color-mix(in_srgb,var(--accent)_7%,var(--bg))]!"
                                }`}
                              >
                                <span className="text-[var(--muted)]!">
                                  Subtitle
                                </span>
                                <span
                                  className={`truncate! ${
                                    subtitle.action === "unchanged"
                                      ? "text-[var(--secondary)]!"
                                      : "text-[var(--text)]!"
                                  }`}
                                  title={subtitle.sourceName}
                                >
                                  {subtitle.sourceName}
                                </span>
                                <span
                                  className={`${showSubtitleProposed ? "row-span-2! min-h-7!" : "min-h-6!"} inline-flex! min-w-[82px]! self-center! justify-self-end! items-center! justify-center! whitespace-nowrap! rounded-full! border! px-2.5! py-1! text-center! text-[10px]! leading-none! ${actionBadgeClass(subtitle.action)}`}
                                >
                                  {actionLabels[subtitle.action]}
                                </span>
                                {showSubtitleProposed ? (
                                  <>
                                    <span className="text-[var(--muted)]!">
                                      Proposed
                                    </span>
                                    <span
                                      className={`truncate! ${
                                        subtitle.action === "rename" ||
                                        subtitle.action === "rename-and-move"
                                          ? "font-[550]! text-[var(--text)]!"
                                          : "text-[var(--secondary)]!"
                                      }`}
                                      title={subtitle.proposedName}
                                    >
                                      {subtitle.proposedName}
                                    </span>
                                  </>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                      {row.conflicts.length ? (
                        <ul
                          className={`m-0! grid! gap-1! pl-5! text-[11px]! ${
                            row.action === "blocked"
                              ? "text-[var(--danger)]!"
                              : "text-[var(--warning)]!"
                          }`}
                        >
                          {row.conflicts.map((conflict) => (
                            <li key={conflict}>{conflict}</li>
                          ))}
                        </ul>
                      ) : null}
                    </section>
                  </div>
                );
              })}
            </div>
          </div>

          <footer className="grid! gap-3! border-t! border-[var(--border)]! px-5! py-3.5!">
            {recoveryWarning ? (
              <div
                role="alert"
                className={`flex! items-start! gap-2.5! rounded-lg! border! px-3! py-2! text-[11.5px]! leading-[1.45]! ${calloutBoxClass("warning")}`}
              >
                <AlertTriangle className="mt-0.5! h-4! w-4! shrink-0!" />
                <span className="min-w-0! flex-1!">{recoveryWarning}</span>
              </div>
            ) : null}
            {watcherWarning ? (
              <div
                role="alert"
                className={`flex! items-start! gap-2.5! rounded-lg! border! px-3! py-2! text-[11.5px]! leading-[1.45]! ${calloutBoxClass("warning")}`}
              >
                <AlertTriangle className="mt-0.5! h-4! w-4! shrink-0!" />
                <span className="min-w-0! flex-1!">
                  Watcher warning: {watcherWarning}
                </span>
              </div>
            ) : null}
            {resultMessage
              ? (() => {
                  const tone = resultBannerTone(resultMessage);
                  const Icon =
                    tone === "success" ? CheckCircle2 : AlertTriangle;
                  return (
                    <div
                      role={tone === "success" ? "status" : "alert"}
                      aria-live="polite"
                      className={`flex! items-start! gap-2.5! rounded-lg! border! px-3! py-2! text-[11.5px]! leading-[1.45]! ${calloutBoxClass(tone)}`}
                    >
                      <Icon className="mt-0.5! h-4! w-4! shrink-0!" />
                      <span className="min-w-0! flex-1! text-[var(--text)]!">
                        {resultMessage}
                      </span>
                    </div>
                  );
                })()
              : null}
            <div className="flex! items-center! justify-between! gap-3!">
              <span
                className="min-w-0! flex-1! text-[11.5px]! text-[var(--muted)]!"
                aria-live="polite"
              >
                {plan && (plan.counts.blocked > 0 || plan.hasBlockingConflicts)
                  ? "Resolve the blocked items above before applying changes."
                  : plan && plan.counts.actionable === 0
                    ? "No video or subtitle changes are needed."
                    : "Rensaku will use exactly the video and subtitle changes shown above."}
              </span>
              <div className="flex! items-center! gap-2!">
                {(canUndo && applyState === "idle") || undoState !== "idle" ? (
                  <StatefulActionButton
                    state={undoState}
                    variant="secondary"
                    idleIcon={<RotateCcw className="h-4! w-4!" />}
                    idleLabel="Undo file changes"
                    loadingLabel="Undoing..."
                    successLabel="Undone"
                    className="inline-flex! h-9! min-w-[152px]! items-center! justify-center! gap-2! rounded-md! border! px-4! text-[12.5px]!"
                    onClick={onUndo}
                    disabled={executing || applyState !== "idle"}
                  />
                ) : null}
                <button
                  type="button"
                  className="h-9! rounded-md! border! border-[var(--border)]! bg-transparent! px-4! text-[12.5px]!"
                  onClick={onClose}
                  disabled={executing}
                >
                  Close
                </button>
                {(() => {
                  const hasMoves = Boolean(
                    plan &&
                    plan.counts.move +
                      plan.counts.renameAndMove +
                      plan.counts.subtitleMove +
                      plan.counts.subtitleRenameAndMove >
                      0,
                  );
                  const subtitleOnlyChanges = Boolean(
                    plan && videoChanges === 0 && subtitleChanges > 0,
                  );
                  const idleLabel = hasMoves
                    ? "Rename and move files"
                    : subtitleOnlyChanges
                      ? "Rename subtitles"
                      : "Rename files";
                  const successLabel = hasMoves ? "Renamed & moved" : "Renamed";
                  const minWidth = hasMoves
                    ? "min-w-[186px]!"
                    : "min-w-[142px]!";
                  return (
                    <StatefulActionButton
                      state={applyState}
                      variant="primary"
                      idleLabel={idleLabel}
                      loadingLabel="Applying..."
                      successLabel={successLabel}
                      className={`inline-flex! h-9! ${minWidth} items-center! justify-center! gap-2! rounded-md! border! px-4! text-[12.5px]!`}
                      onClick={onApply}
                      disabled={
                        executing ||
                        undoState !== "idle" ||
                        (applyState === "idle" &&
                          (canUndo ||
                            Boolean(recoveryWarning) ||
                            Boolean(plan?.hasBlockingConflicts) ||
                            !plan ||
                            plan.counts.actionable === 0))
                      }
                    />
                  );
                })()}
              </div>
            </div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

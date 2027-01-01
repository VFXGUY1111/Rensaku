import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";

const REVIEW_LOADING_INDICATOR_DELAY_MS = 150;

type SidebarActionsProps = {
  message: string;
  hasPendingRenames: boolean;
  actionLabel: string;
  canUndo: boolean;
  showOrganizationPlan: boolean;
  organizationPlanLoading: boolean;
  onPreviewOrganizationPlan: () => void;
  onRename: () => void;
  onUndo: () => void;
};

const buttonClass =
  "inline-flex! h-[32px]! min-h-[32px]! w-full! items-center! justify-center! gap-[6px]! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-[9px]! py-[4px]! text-[12.5px]! font-[550]! leading-[1.2]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]! focus-visible:border-[var(--accent)]! focus-visible:outline-none! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! disabled:cursor-not-allowed! disabled:border-[var(--disabled-border)]! disabled:bg-[var(--disabled-bg)]! disabled:text-[var(--disabled-text)]! [&_svg]:h-[14px]! [&_svg]:w-[14px]!";
const primaryClass = `${buttonClass} [&&]:border-[var(--accent)]! [&&]:bg-[var(--accent)]! [&&]:font-[600]! [&&]:text-[var(--on-accent)]! [&&]:hover:border-[var(--accent-hover)]! [&&]:hover:bg-[var(--accent-hover)]! [&&]:disabled:border-[var(--disabled-border)]! [&&]:disabled:bg-[var(--disabled-bg)]! [&&]:disabled:text-[var(--disabled-text)]!`;

export function SidebarActions({
  message,
  hasPendingRenames,
  actionLabel,
  canUndo,
  showOrganizationPlan,
  organizationPlanLoading,
  onPreviewOrganizationPlan,
  onRename,
  onUndo,
}: SidebarActionsProps) {
  const [showCheckingState, setShowCheckingState] = useState(false);

  useEffect(() => {
    if (!organizationPlanLoading) {
      setShowCheckingState(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowCheckingState(true);
    }, REVIEW_LOADING_INDICATOR_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [organizationPlanLoading]);

  const messageClass = hasPendingRenames
    ? "text-[var(--accent-text)]!"
    : canUndo
      ? "text-[var(--success)]!"
      : "text-[var(--muted)]!";

  return (
    <div className="app-canvas-bg grid min-w-0 content-end grid-rows-[auto_auto_auto_auto] gap-[10px] border-t border-[var(--border)] bg-[var(--bg)] px-[14px] pt-[8px] pb-[10px]">
      <p
        className={`m-0 mb-[2px]! text-[12px] ${messageClass}`}
        aria-live="polite"
      >
        {message}
      </p>
      {showOrganizationPlan ? (
        <button
          className={primaryClass}
          aria-busy={organizationPlanLoading ? "true" : undefined}
          disabled={showCheckingState}
          onClick={() => {
            if (!organizationPlanLoading) onPreviewOrganizationPlan();
          }}
        >
          {showCheckingState
            ? "Checking file changes..."
            : "Review file changes"}
        </button>
      ) : null}
      <button
        className={showOrganizationPlan ? buttonClass : primaryClass}
        disabled={!hasPendingRenames}
        onClick={onRename}
      >
        {actionLabel}
      </button>
      <button className={buttonClass} disabled={!canUndo} onClick={onUndo}>
        <RotateCcw />
        Undo last rename
      </button>
    </div>
  );
}

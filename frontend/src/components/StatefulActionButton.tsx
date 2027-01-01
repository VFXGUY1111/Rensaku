import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { ActionButtonState } from "../utils/dialogActionMotion.js";

type StatefulActionButtonProps = {
  state: ActionButtonState;
  variant?: "primary" | "secondary";
  idleLabel: string;
  loadingLabel: string;
  successLabel: string;
  idleIcon?: ReactNode;
  className?: string;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  onClick: () => void;
};

export function StatefulActionButton({
  state,
  variant = "primary",
  idleLabel,
  loadingLabel,
  successLabel,
  idleIcon,
  className = "",
  disabled = false,
  type = "button",
  onClick,
}: StatefulActionButtonProps) {
  const isLoading = state === "loading";
  const isSuccess = state === "success";
  const opacityClass = isLoading
    ? "opacity-85! cursor-wait!"
    : "disabled:cursor-not-allowed! disabled:opacity-50!";
  const toneClass = isSuccess
    ? "border-[color-mix(in_srgb,var(--success)_60%,var(--border))]! bg-[color-mix(in_srgb,var(--success)_18%,var(--surface))]! text-[var(--success)]! font-[600]! pointer-events-none!"
    : variant === "primary"
      ? `border-[var(--accent)]! bg-[var(--accent)]! font-[600]! text-[var(--on-accent)]! hover:border-[var(--accent-hover)]! hover:bg-[var(--accent-hover)]! active:border-[var(--accent-pressed)]! active:bg-[var(--accent-pressed)]! ${opacityClass}`
      : `border-[var(--border)]! bg-[var(--surface)]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]! ${opacityClass}`;
  const activeLabel = isLoading
    ? loadingLabel
    : isSuccess
      ? successLabel
      : idleLabel;

  return (
    <button
      type={type}
      data-state={state}
      className={`rensaku-stateful-btn ${className} ${toneClass}`}
      aria-busy={isLoading ? "true" : undefined}
      disabled={disabled || isLoading}
      onClick={() => {
        if (isLoading || isSuccess) return;
        onClick();
      }}
    >
      <span className="sr-only" aria-live="polite">
        {state === "idle" ? "" : activeLabel}
      </span>
      {isLoading ? (
        <span
          key="loading"
          className="rensaku-state-label inline-flex! items-center! justify-center! gap-1.5!"
        >
          <Loader2 className="h-4! w-4! shrink-0! animate-spin!" />
          <span>{loadingLabel}</span>
        </span>
      ) : isSuccess ? (
        <span
          key="success"
          className="rensaku-state-label inline-flex! items-center! justify-center! gap-1.5!"
        >
          <svg
            viewBox="0 0 16 16"
            className="h-4! w-4! shrink-0!"
            fill="none"
            aria-hidden="true"
          >
            <path
              className="rensaku-check-path"
              d="M3.25 8.5L6.5 11.75L12.75 4.75"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{successLabel}</span>
        </span>
      ) : (
        <span
          key="idle"
          className="inline-flex! items-center! justify-center! gap-1.5!"
        >
          {idleIcon}
          <span>{idleLabel}</span>
        </span>
      )}
    </button>
  );
}

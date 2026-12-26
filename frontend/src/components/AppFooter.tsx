type FooterStatusTone = "info" | "success" | "warning" | "error";

type AppFooterProps = {
  status: string;
  onDetails?: () => void;
};

function footerStatusTone(message: string): FooterStatusTone {
  const normalized = message.trim().toLowerCase();

  if (
    normalized.startsWith("loaded ") &&
    normalized.includes("returned no titles")
  ) {
    return "warning";
  }

  if (
    normalized.includes("failed") ||
    normalized.includes("error") ||
    normalized.includes("could not") ||
    normalized.includes("rejected") ||
    normalized.includes("timed out")
  ) {
    return "error";
  }

  if (
    normalized.includes("no filenames needed changing") ||
    normalized.includes("not configured") ||
    normalized.includes("no matching") ||
    normalized.includes("nothing to") ||
    normalized.includes("episode range invalid") ||
    normalized.includes("numbering mismatch") ||
    normalized.includes("verify story arc numbering") ||
    normalized.includes("episode titles not applied")
  ) {
    return "warning";
  }

  if (
    normalized.includes("successfully") ||
    normalized.includes("undone") ||
    normalized.includes("settings saved") ||
    normalized.includes("credential is valid") ||
    (normalized.startsWith("loaded ") &&
      normalized.includes("titles") &&
      !normalized.includes("returned no titles") &&
      !normalized.includes("not applied"))
  ) {
    return "success";
  }

  return "info";
}

const toneClasses: Record<FooterStatusTone, string> = {
  info: "text-[var(--muted)]",
  success: "text-[var(--success)]",
  warning: "text-[var(--warning)]",
  error: "text-[var(--danger)]",
};

export function AppFooter({ status, onDetails }: AppFooterProps) {
  const tone = footerStatusTone(status);

  return (
    <div className="app-canvas-bg flex min-w-0 items-center justify-between overflow-hidden whitespace-nowrap border-t border-[var(--border)] bg-[var(--bg)] px-3.5 text-[11.5px] text-[var(--muted)]">
      <span
        className={`flex min-w-0 items-center gap-1.5 overflow-hidden ${toneClasses[tone]}`}
        aria-live="polite"
      >
        <i
          className="block size-2 min-w-2 flex-none rounded-full bg-current"
          aria-hidden="true"
        />
        <span className="min-w-0 truncate" title={status}>
          {status}
        </span>
        {onDetails ? (
          <button
            type="button"
            className="ml-1! h-auto! min-h-0! flex-none! shrink-0! appearance-none! whitespace-nowrap! rounded-none! border-0! bg-transparent! p-0! text-[10.5px]! font-[600]! text-[var(--secondary)]! underline! decoration-current/60! underline-offset-2! shadow-none! outline-none! hover:bg-transparent! hover:text-[var(--text)]! focus-visible:rounded-[2px]! focus-visible:outline-1! focus-visible:outline-offset-2! focus-visible:outline-[var(--accent)]!"
            aria-label={`More details: ${status}`}
            onClick={onDetails}
          >
            More details
          </button>
        ) : null}
      </span>

      <span className="ml-4 flex-none">Filenames only | Session undo</span>
    </div>
  );
}

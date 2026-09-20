type FooterStatusTone = "info" | "success" | "warning" | "error";

type AppFooterProps = {
  status: string;
};

function footerStatusTone(message: string): FooterStatusTone {
  const normalized = message.trim().toLowerCase();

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
    normalized.includes("nothing to")
  ) {
    return "warning";
  }

  if (
    normalized.includes("successfully") ||
    normalized.includes("undone") ||
    normalized.includes("settings saved") ||
    normalized.includes("credential is valid") ||
    (normalized.startsWith("loaded ") && normalized.includes("episode titles"))
  ) {
    return "success";
  }

  return "info";
}

const toneClasses: Record<FooterStatusTone, string> = {
  info: "text-[var(--muted)]",
  success: "text-[#21ce9f]",
  warning: "text-[#e8b449]",
  error: "text-[#ff7772]",
};

export function AppFooter({ status }: AppFooterProps) {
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
        <span className="overflow-hidden text-ellipsis">{status}</span>
      </span>

      <span className="ml-4 flex-none">Filenames only | Session undo</span>
    </div>
  );
}

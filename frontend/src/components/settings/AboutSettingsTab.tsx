import {
  CircleAlert,
  CircleCheck,
  Clock3,
  Download,
  FolderOpen,
  RefreshCw,
  Upload,
  Copy,
  FileWarning,
  Trash2,
} from "lucide-react";
import type { UpdateCheckState } from "../../types/updates";

export function AboutSettingsTab({
  version,
  updateState,
  updateMessage,
  onCheckUpdates,
  onViewUpdate,
  settingsDataBusy,
  onExportSettings,
  onRestoreSettings,
  onOpenConfigFolder,
  diagnostics,
  onCopyDiagnostics,
  onExportDiagnostics,
  onClearDiagnostics,
  onVersionClick,
}: {
  version: string;
  updateState: UpdateCheckState;
  updateMessage: string;
  onCheckUpdates: () => void;
  onViewUpdate?: () => void;
  settingsDataBusy: boolean;
  onExportSettings: () => void;
  onRestoreSettings: () => void;
  onOpenConfigFolder: () => void;
  diagnostics: Array<{
    id: string;
    timestamp: string;
    operation: string;
    reason: string;
  }>;
  onCopyDiagnostics: () => void;
  onExportDiagnostics: () => void;
  onClearDiagnostics: () => void;
  onVersionClick: () => void;
}) {
  const statusTone =
    updateState === "error"
      ? "text-[var(--danger)]"
      : updateState === "available"
        ? "text-[var(--success)]"
        : updateState === "checking"
          ? "text-[var(--accent-text)]"
          : "text-[var(--muted)]";
  const StatusIcon =
    updateState === "error"
      ? CircleAlert
      : updateState === "available" || updateState === "current"
        ? CircleCheck
        : Clock3;

  return (
    <section className="grid min-w-0 gap-5">
      <header className="flex min-w-0 items-center gap-4 border-b border-[var(--border)] pb-5">
        <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm">
          <img
            src="/rensaku-logo-rounded.svg"
            alt="Rensaku"
            className="h-11 w-11 object-contain"
          />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="m-0 text-xl font-[650]">Rensaku</h3>
            <button
              type="button"
              className="inline-flex! h-auto! min-h-0! items-center! rounded-full! border! border-[var(--border)]! bg-[var(--surface)]! px-2! py-1! text-[10.5px]! font-[600]! text-[var(--secondary)]! hover:border-[var(--accent)]! hover:text-[var(--text)]!"
              title="Open release information"
              aria-label={`Open release information for Rensaku version ${version}`}
              onClick={onVersionClick}
            >
              v{version}
            </button>
          </div>
          <p className="mt-1.5 mb-0 max-w-[62ch] text-[11.5px] leading-[1.55] text-[var(--muted)]">
            Organize anime and television episode files with provider metadata,
            clear filename previews and safe batch renaming.
          </p>
        </div>
      </header>

      <div className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <div>
          <strong className="text-sm">Updates</strong>
          <p className="mt-1 mb-0 text-[11px] text-[var(--muted)]">
            Check whether a newer published version is available.
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3.5 py-3">
          <div className={`flex min-w-0 items-center gap-2.5 ${statusTone}`}>
            <StatusIcon className="h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <span className="block text-[10px] font-[650] tracking-[0.06em] uppercase">
                Update status
              </span>
              <span className="block truncate text-[11.5px] text-[var(--secondary)]">
                {updateMessage || "Not checked"}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {updateState === "available" && onViewUpdate ? (
              <button
                type="button"
                className="inline-flex! h-8! shrink-0! items-center! gap-1.5! rounded-md! border! border-[var(--accent)]! bg-[var(--accent)]! px-3! text-xs! font-[600]! text-[var(--on-accent)]! hover:border-[var(--accent-hover)]! hover:bg-[var(--accent-hover)]!"
                onClick={onViewUpdate}
              >
                <Download className="h-3.5! w-3.5!" />
                View update
              </button>
            ) : null}
            <button
              type="button"
              className="inline-flex! h-8! shrink-0! items-center! gap-2! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-3! text-xs!"
              disabled={updateState === "checking"}
              onClick={onCheckUpdates}
            >
              <RefreshCw
                className={`h-3.5! w-3.5! ${
                  updateState === "checking" ? "animate-spin" : ""
                }`}
              />
              {updateState === "checking"
                ? "Checking..."
                : updateState === "available"
                  ? "Check again"
                  : "Check for updates"}
            </button>
          </div>
        </div>
      </div>
      <div className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <div>
          <strong className="text-sm">Settings data</strong>
          <p className="mt-1 mb-0 text-[11px] text-[var(--muted)]">
            Export or restore non-secret preferences. Provider credentials and
            the saved AniDB password are never included in backups.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <button
            type="button"
            className="inline-flex! h-9! items-center! justify-center! gap-2!"
            disabled={settingsDataBusy}
            onClick={onExportSettings}
          >
            <Download className="h-3.5 w-3.5" />
            Export Backup
          </button>
          <button
            type="button"
            className="inline-flex! h-9! items-center! justify-center! gap-2!"
            disabled={settingsDataBusy}
            onClick={onRestoreSettings}
          >
            <Upload className="h-3.5 w-3.5" />
            Restore Backup
          </button>
          <button
            type="button"
            className="inline-flex! h-9! items-center! justify-center! gap-2!"
            disabled={settingsDataBusy}
            onClick={onOpenConfigFolder}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Open Config Folder
          </button>
        </div>
      </div>
      <div className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <strong className="text-sm">Debug logs</strong>
            <p className="mt-1 mb-0 text-[11px] text-[var(--muted)]">
              Failed operations from this session only. Export the sanitized
              report when creating a GitHub issue.
            </p>
          </div>
          <span className="rounded-full border border-[var(--border)] px-2 py-1 text-[10px] text-[var(--muted)]">
            {diagnostics.length} failed
          </span>
        </div>
        <div className="max-h-40 overflow-auto rounded-md border border-[var(--border)] bg-[var(--panel)] p-3 font-mono text-[10.5px] leading-5 text-[var(--muted)]">
          {diagnostics.length
            ? diagnostics.map((entry) => (
                <div
                  key={entry.id}
                  className="border-b border-[var(--border)] py-1.5 last:border-0"
                >
                  <span className="text-[var(--secondary)]">
                    {new Date(entry.timestamp).toLocaleString()} ·{" "}
                    {entry.operation}
                  </span>
                  <div>{entry.reason}</div>
                </div>
              ))
            : "No failed operations recorded in this session."}
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <button
            type="button"
            className="inline-flex! h-9! items-center! justify-center! gap-2!"
            disabled={!diagnostics.length || settingsDataBusy}
            onClick={onExportDiagnostics}
          >
            <FileWarning className="h-3.5 w-3.5" />
            Export Failed
          </button>
          <button
            type="button"
            className="inline-flex! h-9! items-center! justify-center! gap-2!"
            disabled={!diagnostics.length || settingsDataBusy}
            onClick={onCopyDiagnostics}
          >
            <Copy className="h-3.5 w-3.5" />
            Copy
          </button>
          <button
            type="button"
            className="inline-flex! h-9! items-center! justify-center! gap-2! text-[var(--danger)]!"
            disabled={!diagnostics.length || settingsDataBusy}
            onClick={onClearDiagnostics}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </div>
    </section>
  );
}

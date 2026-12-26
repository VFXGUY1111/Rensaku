import {
  AlertTriangle,
  Captions,
  FolderTree,
  Link2Off,
  Video,
} from "lucide-react";
import type { LibraryScanSummary as Summary } from "../types/filename";
export function LibraryScanSummary({
  summary,
  detectedSeasons,
  subtitleState,
}: {
  summary: Summary;
  detectedSeasons: number[];
  subtitleState: "none" | "pending" | "ignored" | "resolved";
}) {
  const seasonLabel =
    detectedSeasons.length > 1
      ? "Multiple seasons"
      : detectedSeasons.length === 1
        ? `Season ${detectedSeasons[0]}`
        : "Library preview";
  const subtitleLabel =
    subtitleState === "pending"
      ? `${summary.subtitleMatched} detected · Choice pending`
      : subtitleState === "ignored"
        ? "Subtitles ignored"
        : `${summary.subtitleMatched} matched · ${summary.subtitleUnmatched} unmatched`;
  const items = [
    [
      FolderTree,
      `${summary.directoriesScanned} source folder${summary.directoriesScanned === 1 ? "" : "s"}`,
    ],
    [Video, `${summary.videosFound} videos`],
    [Captions, subtitleLabel],
    [Link2Off, `${summary.skippedDirectories + summary.linksSkipped} skipped`],
  ] as const;
  return (
    <section
      className="flex min-w-0 items-center gap-3 rounded-[7px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[11.5px] text-[var(--muted)]"
      aria-label="Recursive library scan summary"
    >
      <strong className="shrink-0 text-[var(--text)]">{seasonLabel}</strong>
      {items.map(([Icon, label]) => (
        <span key={label} className="inline-flex items-center gap-1">
          <Icon className="h-[13px]! w-[13px]!" />
          {label}
        </span>
      ))}
      {summary.warnings?.length ? (
        <span
          className="ml-auto inline-flex items-center gap-1 text-[var(--warning)]"
          title={summary.warnings.join(" • ")}
        >
          <AlertTriangle className="h-[13px]! w-[13px]!" />
          {summary.warnings.length} warning
          {summary.warnings.length === 1 ? "" : "s"}
        </span>
      ) : null}
    </section>
  );
}

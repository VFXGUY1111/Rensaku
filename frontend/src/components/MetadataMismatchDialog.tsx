import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle } from "lucide-react";
import { MetadataArtwork } from "./MetadataArtwork";
import type { Hit } from "../types/metadata";

type ImportedEvidence = {
  title: string;
  season: number;
  firstEpisode: number;
  lastEpisode: number;
  fileCount: number;
};

type Props = {
  open: boolean;
  imported: ImportedEvidence | null;
  selected: Hit | null;
  selectedSeason: number;
  onUseImportedSeason: () => void;
  onChooseAnother: () => void;
  onContinueAnyway: () => void;
};

const button =
  "inline-flex! h-[31px]! min-h-[31px]! items-center! justify-center! rounded-[5px]! border! px-[12px]! text-[12px]! font-[600]!";

export function MetadataMismatchDialog({
  open,
  imported,
  selected,
  selectedSeason,
  onUseImportedSeason,
  onChooseAnother,
  onContinueAnyway,
}: Props) {
  if (!imported || !selected) return null;
  const episodeRangeConflict =
    Boolean(selected.episodeCount) && imported.lastEpisode > (selected.episodeCount || 0);

  return (
    <Dialog.Root open={open} onOpenChange={() => {}}>
      <Dialog.Portal>
        <Dialog.Overlay className="aniloom-dialog-overlay fixed! inset-0! z-[26000]! bg-black/50!" />
        <Dialog.Content
          className="aniloom-dialog-content fixed! top-1/2! left-1/2! z-[26001]! w-[min(760px,calc(100vw-32px))]! -translate-x-1/2! -translate-y-1/2! rounded-[12px]! border! border-[var(--border)]! bg-[var(--panel)]! p-[22px]! text-[var(--text)]! shadow-[0_28px_90px_rgb(0_0_0/65%)]! outline-none!"
          aria-describedby="metadata-mismatch-description"
        >
          <div className="mb-4 flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning,var(--danger))]" />
            <div>
              <Dialog.Title className="m-0 text-[19px] font-semibold">
                Metadata selection does not match imported files
              </Dialog.Title>
              <Dialog.Description id="metadata-mismatch-description" className="mt-1 text-[12px] leading-5 text-[var(--muted)]">
                Review the detected files and selected metadata before creating rename targets.
              </Dialog.Description>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 max-[680px]:grid-cols-1">
            <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Imported files appear to be</div>
              <strong className="block text-[15px]">{imported.title || "Detected series"}</strong>
              <div className="mt-2 grid gap-1 text-[12px] text-[var(--secondary)]">
                <span>Season {imported.season}</span>
                <span>Episodes {imported.firstEpisode} to {imported.lastEpisode}</span>
                <span>{imported.fileCount} selected file{imported.fileCount === 1 ? "" : "s"}</span>
                <span>Evidence: filename season markers</span>
              </div>
            </section>

            <section className="grid grid-cols-[62px_minmax(0,1fr)] gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
              <MetadataArtwork src={selected.poster} alt={`${selected.title} poster`} className="h-[88px]! w-[62px]!" />
              <div className="min-w-0">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Selected metadata</div>
                <strong className="block text-[15px] leading-5">{selected.title}</strong>
                <div className="mt-2 grid gap-1 text-[12px] text-[var(--secondary)]">
                  <span>{selected.provider}{selected.year ? ` · ${selected.year}` : ""}</span>
                  <span>{selected.mediaType || selected.contentType || "Series"} · Season {selectedSeason}</span>
                  {selected.episodeCount ? <span>{selected.episodeCount} episode{selected.episodeCount === 1 ? "" : "s"}</span> : null}
                </div>
              </div>
            </section>
          </div>

          <div className="my-4 rounded-lg border border-[color-mix(in_srgb,var(--danger)_45%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] px-4 py-3 text-[12px] leading-5">
            <strong>Season mismatch:</strong> imported files indicate Season {imported.season}, but the selected metadata represents Season {selectedSeason}.
            {episodeRangeConflict ? (
              <div><strong>Episode-range conflict:</strong> imported files include Episode {imported.lastEpisode}, but the selected release contains {selected.episodeCount} episodes.</div>
            ) : null}
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={`${button} border-[var(--border)]! bg-[var(--surface)]! text-[var(--text)]!`} onClick={onChooseAnother}>
              Choose another result
            </button>
            <button type="button" className={`${button} border-[var(--border-strong)]! bg-[var(--surface-hover)]! text-[var(--text)]!`} onClick={onContinueAnyway}>
              Continue with Season {selectedSeason} anyway
            </button>
            <button type="button" className={`${button} border-[var(--accent)]! bg-[var(--accent)]! text-[var(--on-accent)]!`} onClick={onUseImportedSeason}>
              Use imported Season {imported.season}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

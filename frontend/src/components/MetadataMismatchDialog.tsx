import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, LoaderCircle } from "lucide-react";
import { MetadataArtwork } from "./MetadataArtwork";
import type { Hit } from "../types/metadata";
import type { SeasonVerificationResult } from "../utils/seasonVerification.js";
import { mismatchDialogEpisodeRangeConflict } from "../utils/multiSeasonEpisodes.js";

type ImportedEvidence = {
  title: string;
  season: number;
  firstEpisode: number;
  lastEpisode: number;
  fileCount: number;
};

type ImportedSeasonEvidence = Omit<ImportedEvidence, "title">;

type Props = {
  open: boolean;
  imported: ImportedEvidence | null;
  importedSeasons?: ImportedSeasonEvidence[];
  focusOnly?: boolean;
  evidenceLabel?: string;
  importedMetadata: Hit | null;
  selected: Hit | null;
  selectedSeason: number;
  selectedUnitLabel?: "Season" | "Part";
  verification?: SeasonVerificationResult | null;
  onUseImportedSeason: () => void | Promise<void>;
  showChooseAnother?: boolean;
  onChooseAnother: () => void | Promise<void>;
  onContinueAnyway: () => void | Promise<void>;
};

const button =
  "inline-flex! h-[31px]! min-h-[31px]! items-center! justify-center! rounded-[5px]! border! px-[12px]! text-[12px]! font-[600]!";

export function MetadataMismatchDialog({
  open,
  imported,
  importedSeasons = [],
  focusOnly = false,
  evidenceLabel = "filename season markers",
  importedMetadata,
  selected,
  selectedSeason,
  selectedUnitLabel = "Season",
  verification = null,
  onUseImportedSeason,
  showChooseAnother = true,
  onChooseAnother,
  onContinueAnyway,
}: Props) {
  const [applyingAction, setApplyingAction] = useState<
    "imported" | "continue" | "choose" | null
  >(null);
  const previousOpenRef = useRef(false);
  const frozenShowChooseAnotherRef = useRef(showChooseAnother);
  const frozenFocusOnlyRef = useRef(focusOnly);
  const frozenSelectedUnitLabelRef = useRef(selectedUnitLabel);
  if (open && !previousOpenRef.current) {
    frozenShowChooseAnotherRef.current = showChooseAnother;
    frozenFocusOnlyRef.current = focusOnly;
    frozenSelectedUnitLabelRef.current = selectedUnitLabel;
  }
  previousOpenRef.current = open;
  const stableShowChooseAnother = frozenShowChooseAnotherRef.current;
  const stableFocusOnly = frozenFocusOnlyRef.current;
  const stableSelectedUnitLabel = frozenSelectedUnitLabelRef.current;

  async function runAction(
    actionName: "imported" | "continue" | "choose",
    action: () => void | Promise<void>,
  ) {
    if (applyingAction) return;

    setApplyingAction(actionName);
    try {
      await action();
    } finally {
      setApplyingAction(null);
    }
  }

  if (!imported || !selected) return null;
  const displaySeasons = importedSeasons.length ? importedSeasons : [imported];
  const episodeRangeConflictDetails = mismatchDialogEpisodeRangeConflict({
    focusOnly: stableFocusOnly,
    displaySeasons,
    imported,
    selectedSeason,
    selectedEpisodeCount: selected.episodeCount,
  });
  const episodeRangeConflict = Boolean(episodeRangeConflictDetails);

  return (
    <Dialog.Root open={open} onOpenChange={() => {}}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[26000]! bg-black/50!" />
        <Dialog.Content
          className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[26001]! max-h-[calc(100vh-32px)]! w-[min(760px,calc(100vw-32px))]! -translate-x-1/2! -translate-y-1/2! overflow-y-auto! rounded-[12px]! border! border-[var(--border)]! bg-[var(--bg)]! p-[22px]! text-[var(--text)]! shadow-[0_28px_90px_rgb(0_0_0/65%)]! outline-none!"
          aria-describedby="metadata-mismatch-description"
        >
          <div className="mb-4 flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning,var(--danger))]" />
            <div>
              <Dialog.Title className="m-0 text-[19px] font-semibold">
                Metadata selection does not match imported files
              </Dialog.Title>
              <Dialog.Description
                id="metadata-mismatch-description"
                className="mt-1 text-[12px] leading-5 text-[var(--muted)]"
              >
                Review the detected files and selected metadata before creating
                rename targets.
              </Dialog.Description>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 max-[680px]:grid-cols-1">
            <section className="grid min-h-[178px] grid-cols-[96px_minmax(0,1fr)] gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
              <MetadataArtwork
                src={importedMetadata?.poster}
                alt={`${imported.title || "Imported series"} poster`}
                className="h-full! w-[96px]! self-stretch! rounded-[7px]! object-cover!"
              />
              <div className="flex min-w-0 flex-col self-stretch">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
                  Imported files appear to be
                </div>
                <strong className="block text-[15px] leading-5">
                  {importedMetadata?.title ||
                    imported.title ||
                    "Detected series"}
                </strong>
                <div className="mt-2 grid gap-1 text-[12px] text-[var(--secondary)]">
                  {importedMetadata ? (
                    <span>
                      {importedMetadata.provider}
                      {importedMetadata.year
                        ? ` · ${importedMetadata.year}`
                        : ""}
                    </span>
                  ) : null}
                  {displaySeasons.map((item) => (
                    <span key={item.season}>
                      Season {item.season}: Episodes {item.firstEpisode} to{" "}
                      {item.lastEpisode} · {item.fileCount} file
                      {item.fileCount === 1 ? "" : "s"}
                    </span>
                  ))}
                  {displaySeasons.length > 1 ? (
                    <span>
                      {displaySeasons.reduce(
                        (total, item) => total + item.fileCount,
                        0,
                      )}{" "}
                      files across {displaySeasons.length} seasons
                    </span>
                  ) : null}
                  <span className="mt-auto pt-1">
                    Evidence:{" "}
                    {verification
                      ? "episode-title verification"
                      : evidenceLabel}
                  </span>
                </div>
              </div>
            </section>

            <section className="grid min-h-[178px] grid-cols-[96px_minmax(0,1fr)] gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
              <MetadataArtwork
                src={selected.poster}
                alt={`${selected.title} poster`}
                className="h-full! w-[96px]! self-stretch! rounded-[7px]! object-cover!"
              />
              <div className="flex min-w-0 flex-col self-stretch">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
                  Selected metadata
                </div>
                <strong className="block text-[15px] leading-5">
                  {selected.title}
                </strong>
                <div className="mt-2 grid gap-1 text-[12px] text-[var(--secondary)]">
                  <span>
                    {selected.provider}
                    {selected.year ? ` · ${selected.year}` : ""}
                  </span>
                  <span>
                    {selected.mediaType || selected.contentType || "Series"} ·{" "}
                    {stableSelectedUnitLabel} {selectedSeason}
                  </span>
                  {selected.episodeCount ? (
                    <span className="mt-auto pt-1">
                      {selected.episodeCount} episode
                      {selected.episodeCount === 1 ? "" : "s"}
                    </span>
                  ) : (
                    <span className="mt-auto pt-1 text-[var(--muted)]">
                      Episode count unavailable
                    </span>
                  )}
                </div>
              </div>
            </section>
          </div>

          <div className="my-4 rounded-lg border border-[color-mix(in_srgb,var(--danger)_45%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] px-4 py-3 text-[12px] leading-5">
            <strong>Season mismatch:</strong> imported files contain{" "}
            {displaySeasons.length > 1
              ? displaySeasons.length === 2
                ? `Seasons ${displaySeasons[0].season} and ${displaySeasons[1].season}`
                : `Seasons ${displaySeasons.map((item) => item.season).join(", ")}`
              : `Season ${imported.season}`}
            , but the selected metadata represents {stableSelectedUnitLabel}{" "}
            {selectedSeason}.
            {stableFocusOnly
              ? ` Focusing ${stableSelectedUnitLabel} ${selectedSeason} only views provider details; imported files and episode-title loading will not change.`
              : ""}
            {episodeRangeConflict ? (
              <div>
                <strong>Episode-range conflict:</strong> imported files include
                Episode {episodeRangeConflictDetails?.lastEpisode}, but the
                selected release contains {selected.episodeCount} episodes.
              </div>
            ) : null}
          </div>

          {verification ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[12px] text-[var(--secondary)]">
              <strong className="mb-1 block text-[var(--text)]">
                Episode-title verification
              </strong>
              <span className="block">
                Season {verification.recommendedSeason} matched{" "}
                {verification.matchedTitles} of {verification.comparableTitles}{" "}
                comparable titles.
              </span>
              <span className="block">
                Confidence {verification.confidence.toFixed(1)}% · Lead{" "}
                {verification.lead.toFixed(1)} percentage points
              </span>
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-4">
            {stableShowChooseAnother ? (
              <button
                type="button"
                className={`${button} gap-2! border-[var(--border)]! bg-[var(--surface)]! text-[var(--text)]!`}
                disabled={Boolean(applyingAction)}
                onClick={() => void runAction("choose", onChooseAnother)}
              >
                {applyingAction === "choose" ? (
                  <>
                    <LoaderCircle className="h-4! w-4! animate-spin! motion-reduce:animate-none!" />
                    Applying...
                  </>
                ) : (
                  "Choose another result"
                )}
              </button>
            ) : null}
            <button
              type="button"
              className={`${button} gap-2! border-[var(--border-strong)]! bg-[var(--surface-hover)]! text-[var(--text)]!`}
              disabled={Boolean(applyingAction)}
              onClick={() => void runAction("continue", onContinueAnyway)}
            >
              {applyingAction === "continue" ? (
                <>
                  <LoaderCircle className="h-4! w-4! animate-spin! motion-reduce:animate-none!" />
                  Applying...
                </>
              ) : stableFocusOnly ? (
                <>
                  Focus {stableSelectedUnitLabel} {selectedSeason}
                </>
              ) : (
                <>
                  Continue with {stableSelectedUnitLabel} {selectedSeason}{" "}
                  anyway
                </>
              )}
            </button>
            <button
              type="button"
              className={`${button} gap-2! border-[var(--accent)]! bg-[var(--accent)]! text-[var(--on-accent)]!`}
              disabled={Boolean(applyingAction)}
              onClick={() => void runAction("imported", onUseImportedSeason)}
            >
              {applyingAction === "imported" ? (
                <>
                  <LoaderCircle className="h-4! w-4! animate-spin! motion-reduce:animate-none!" />
                  Applying...
                </>
              ) : stableFocusOnly && displaySeasons.length > 1 ? (
                <>Keep imported seasons</>
              ) : stableFocusOnly ? (
                <>Keep imported Season {imported.season}</>
              ) : (
                <>
                  {verification ? "Use verified" : "Use imported"} Season{" "}
                  {imported.season}
                </>
              )}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

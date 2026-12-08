import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, ChevronRight, FolderTree, Video, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { LibraryScanPreview } from "../types/filename";
import { AppCheckbox } from "./AppCheckbox";
import {
  formatLibraryFolderLabel,
  groupLibraryRows,
} from "../utils/libraryPreview.js";

export function LibraryReviewDialog({
  open,
  preview,
  subtitlesIgnored,
  onCancel,
  onLoad,
}: {
  open: boolean;
  preview: LibraryScanPreview | null;
  subtitlesIgnored: boolean;
  onCancel: () => void;
  onLoad: (selectedPaths: string[]) => void;
}) {
  const groups = useMemo(
    () =>
      groupLibraryRows(
        preview?.scanResult?.rows || [],
        preview?.evidence || [],
        preview?.root || "",
      ),
    [preview],
  );
  const allPaths = useMemo(
    () => groups.flatMap((group) => group.rows.map((row) => row.fullPath)),
    [groups],
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (open) {
      setSelected(new Set(allPaths));
      setExpanded(new Set());
    }
  }, [open, preview, allPaths.length]);
  const selectedCount = selected.size;
  const toggleGroup = (key: string, paths: string[], checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      paths.forEach((path) => (checked ? next.add(path) : next.delete(path)));
      return next;
    });
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[40000]! bg-black/55!" />
        <Dialog.Content
          className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[40001]! grid! max-h-[min(760px,calc(100vh-40px))]! w-[min(760px,calc(100vw-40px))]! -translate-x-1/2! -translate-y-1/2! grid-rows-[auto_minmax(0,1fr)_auto]! overflow-hidden! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! text-[var(--text)]! shadow-[0_28px_90px_#000b]! outline-none!"
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <header className="flex! items-start! gap-3! border-b! border-[var(--border)]! px-5! py-4!">
            <div className="min-w-0! flex-1!">
              <Dialog.Title className="m-0! text-[18px]! font-[650]!">
                <span>Review library selection</span>
              </Dialog.Title>
              <Dialog.Description
                className="mt-1! mb-0! truncate! text-[12px]! text-[var(--muted)]!"
                title={preview?.root}
              >
                {preview?.root}
              </Dialog.Description>
            </div>
            <button
              type="button"
              className="grid! h-8! w-8! place-items-center! border-0! bg-transparent! text-[var(--muted)]!"
              onClick={onCancel}
              aria-label="Cancel library selection"
            >
              <X className="h-4! w-4!" />
            </button>
          </header>
          <div className="min-h-0! overflow-y-auto! px-5! py-4!">
            <div className="mb-3! flex! flex-wrap! items-center! gap-2! text-[12px]! text-[var(--muted)]!">
              <span>
                {groups.length} source folder{groups.length === 1 ? "" : "s"}
              </span>
              <span>•</span>
              <span>{allPaths.length} videos</span>
              {(preview?.summary?.subtitlesFound || 0) > 0 ? (
                <>
                  <span>•</span>
                  <span>
                    {subtitlesIgnored
                      ? `${preview?.summary?.subtitlesFound} subtitle files detected and ignored`
                      : `${preview?.summary?.subtitlesFound} subtitle files detected`}
                  </span>
                </>
              ) : null}
            </div>
            <div className="mb-3! flex! gap-2!">
              <button
                type="button"
                className="h-8! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-3! text-[12px]!"
                onClick={() => setSelected(new Set(allPaths))}
              >
                Select all
              </button>
              <button
                type="button"
                className="h-8! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-3! text-[12px]!"
                onClick={() => setSelected(new Set())}
              >
                Clear all
              </button>
            </div>
            <div className="grid! gap-2!">
              {groups.map((group) => {
                const paths = group.rows.map((row) => row.fullPath);
                const count = paths.filter((path) => selected.has(path)).length;
                const checked =
                  count === paths.length
                    ? true
                    : count === 0
                      ? false
                      : "indeterminate";
                const openGroup = expanded.has(group.key);
                return (
                  <section
                    key={group.key}
                    className="overflow-hidden! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]!"
                  >
                    <div className="flex! min-h-11! items-center! gap-2! px-3!">
                      <AppCheckbox
                        checked={checked}
                        label={`Select source folder ${formatLibraryFolderLabel(group.label)}`}
                        onCheckedChange={(value) =>
                          toggleGroup(group.key, paths, value)
                        }
                      />
                      <button
                        type="button"
                        className="flex! min-w-0! flex-1! items-center! gap-2! border-0! bg-transparent! p-0! text-left! text-[var(--text)]!"
                        aria-label={`${openGroup ? "Collapse" : "Expand"} source folder ${formatLibraryFolderLabel(group.label)}`}
                        title={group.fullPath}
                        onClick={() =>
                          setExpanded((current) => {
                            const next = new Set(current);
                            next.has(group.key)
                              ? next.delete(group.key)
                              : next.add(group.key);
                            return next;
                          })
                        }
                      >
                        {openGroup ? (
                          <ChevronDown className="h-4! w-4!" />
                        ) : (
                          <ChevronRight className="h-4! w-4!" />
                        )}
                        <FolderTree className="h-4! w-4! text-[var(--muted)]!" />
                        <strong
                          className="truncate! text-[12.5px]!"
                          title={group.fullPath}
                        >
                          {formatLibraryFolderLabel(group.label)}
                        </strong>
                        <span className="ml-auto! text-[11.5px]! text-[var(--muted)]!">
                          {count} of {paths.length}
                        </span>
                      </button>
                    </div>
                    {openGroup ? (
                      <div className="border-t! border-[var(--border)]!">
                        {group.rows.map((row) => (
                          <label
                            key={row.fullPath}
                            className="flex! min-h-9! items-center! gap-2! border-b! border-[var(--border)]! px-4! last:border-b-0!"
                          >
                            <AppCheckbox
                              checked={selected.has(row.fullPath)}
                              label={`Select ${row.original}`}
                              onCheckedChange={(value) =>
                                setSelected((current) => {
                                  const next = new Set(current);
                                  value
                                    ? next.add(row.fullPath)
                                    : next.delete(row.fullPath);
                                  return next;
                                })
                              }
                            />
                            <Video className="h-3.5! w-3.5! shrink-0! text-[var(--muted)]!" />
                            <span className="truncate! text-[12px]!">
                              {row.original}
                            </span>
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </section>
                );
              })}
            </div>
            <p className="mt-4! mb-0! text-[11.5px]! leading-5! text-[var(--muted)]!">
              Files will only be loaded for preview. Nothing will be renamed,
              copied, or moved.
            </p>
          </div>
          <footer className="flex! items-center! justify-between! border-t! border-[var(--border)]! px-5! py-3.5!">
            <span className="text-[12px]! text-[var(--muted)]!">
              {selectedCount} of {allPaths.length} videos selected
            </span>
            <div className="flex! gap-2.5!">
              <button
                type="button"
                className="h-9! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-4! text-[12.5px]!"
                onClick={onCancel}
              >
                Cancel
              </button>
              <button
                type="button"
                className="h-9! rounded-md! border! border-[var(--accent)]! bg-[var(--accent)]! px-4! text-[12.5px]! font-[600]! text-[var(--on-accent)]! disabled:opacity-45!"
                disabled={selectedCount === 0}
                onClick={() => onLoad([...selected])}
              >
                Load {selectedCount} video{selectedCount === 1 ? "" : "s"}
              </button>
            </div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

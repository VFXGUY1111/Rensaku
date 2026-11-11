import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  FilePlus2,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";

type LibraryHeaderProps = {
  hasRows: boolean;
  ready: number;
  clearDisabled: boolean;
  refreshDisabled: boolean;
  refreshing: boolean;
  onClear: () => void;
  onRefresh: () => void | Promise<void>;
  onAddFiles: () => void | Promise<void>;
  onAddFolder: () => void | Promise<void>;
  onAddSubtitleFolder: () => void | Promise<void>;
  includeSubfolders: boolean;
  onIncludeSubfoldersChange: (checked: boolean) => void;
  onAddLibraryFolder: () => void | Promise<void>;
};

export function LibraryHeader({
  hasRows,
  ready,
  clearDisabled,
  refreshDisabled,
  refreshing,
  onClear,
  onRefresh,
  onAddFiles,
  onAddFolder,
  onAddSubtitleFolder,
  includeSubfolders,
  onIncludeSubfoldersChange,
  onAddLibraryFolder,
}: LibraryHeaderProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!addMenuOpen) return;
    const close = (event: MouseEvent) => {
      if (!addMenuRef.current?.contains(event.target as Node))
        setAddMenuOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [addMenuOpen]);
  return (
    <div className="flex items-start justify-between gap-4 px-0.5 pt-[3px] pb-[7px] text-[var(--text)]">
      <div className="grid min-w-0 grid-cols-[auto_auto] items-center gap-x-2 gap-y-0.5">
        <h2 className="m-0 truncate font-['Inter_24pt','Inter','Segoe_UI_Variable',sans-serif] text-base leading-tight font-[650] whitespace-nowrap text-[var(--text)]">
          {hasRows ? "Selected files" : "No files selected"}
        </h2>
        <span className="inline-flex h-[24px] min-w-[62px] items-center justify-center self-center rounded-[20px] bg-[color-mix(in_srgb,var(--success)_14%,var(--surface))] px-[9px] font-['Inter_18pt','Inter','Segoe_UI_Variable',sans-serif] text-[10.5px] leading-none whitespace-nowrap text-[var(--success)]">
          {ready} ready
        </span>
        <p className="col-[1/-1] m-0 truncate text-[11.5px] leading-[1.35] text-[var(--muted)] max-[1100px]:hidden">
          {hasRows
            ? "Review filenames before renaming"
            : "Select files or a folder to begin"}
        </p>
      </div>
      <div className="flex min-w-0 shrink-0 items-center gap-[9px]">
        <button
          type="button"
          className="inline-flex! h-[31px]! min-h-[31px]! items-center! justify-center! gap-[6px]! border-[var(--border)]! bg-[var(--surface)]! px-[10px]! text-[var(--text)]! disabled:cursor-not-allowed! disabled:border-[var(--disabled-border)]! disabled:bg-[var(--disabled-bg)]! disabled:text-[var(--disabled-text)]! disabled:opacity-100! [&_svg]:h-[14px]! [&_svg]:w-[14px]!"
          disabled={refreshDisabled}
          onClick={() => void onRefresh()}
        >
          {refreshing ? (
            <LoaderCircle className="animate-spin! motion-reduce:animate-none!" />
          ) : (
            <RefreshCw />
          )}
          {refreshing ? "Refreshing..." : "Refresh folder"}
        </button>
        <button
          type="button"
          className="h-[31px]! min-h-[31px]! border-[var(--border)]! bg-[var(--surface)]! px-[10px]! text-[var(--text)]! disabled:cursor-not-allowed! disabled:border-[var(--disabled-border)]! disabled:bg-[var(--disabled-bg)]! disabled:text-[var(--disabled-text)]! disabled:opacity-100!"
          disabled={clearDisabled}
          onClick={onClear}
        >
          Clear list
        </button>
        <div ref={addMenuRef} className="relative flex shrink-0">
          <button
            type="button"
            className="group h-[31px]! min-h-[31px]! rounded-r-none! border-[var(--accent)]! bg-[var(--accent)]! px-[10px]! text-[var(--surface)]! hover:bg-[color-mix(in_srgb,var(--accent)_88%,white)]!"
            onClick={() => {
              setAddMenuOpen(false);
              void (includeSubfolders ? onAddLibraryFolder() : onAddFolder());
            }}
          >
            <FolderOpen />
            Add media
          </button>
          <button
            type="button"
            className="h-[31px]! min-h-[31px]! w-[30px]! rounded-l-none! border-[var(--accent)]! border-l-[color-mix(in_srgb,var(--on-accent)_28%,transparent)]! bg-[var(--accent)]! p-0! text-[var(--surface)]! hover:bg-[color-mix(in_srgb,var(--accent)_88%,white)]!"
            aria-label="Choose how to add media"
            aria-expanded={addMenuOpen}
            onClick={() => setAddMenuOpen((open) => !open)}
          >
            <ChevronDown className="h-[14px]! w-[14px]!" />
          </button>
          {addMenuOpen ? (
            <div className="absolute! top-[35px]! right-0! z-[50]! grid! w-max! gap-1! rounded-[7px]! border! border-[var(--border)]! bg-[var(--surface)]! p-1.5! shadow-[0_12px_35px_rgb(0_0_0/35%)]!">
              <button
                type="button"
                className="justify-start! border-0! bg-transparent! px-2.5! text-[var(--text)]! hover:bg-[var(--surface-hover)]!"
                onClick={() => {
                  setAddMenuOpen(false);
                  void (includeSubfolders
                    ? onAddLibraryFolder()
                    : onAddFolder());
                }}
              >
                <FolderOpen /> Select folder
              </button>
              <label className="flex min-h-[31px] items-center gap-2 rounded-[5px] px-2.5 text-[12.5px] text-[var(--text)] hover:bg-[var(--surface-hover)]">
                <input
                  type="checkbox"
                  checked={includeSubfolders}
                  onChange={(event) =>
                    onIncludeSubfoldersChange(event.currentTarget.checked)
                  }
                />
                Include media in subfolders
              </label>
              <button
                type="button"
                className="justify-start! border-0! bg-transparent! px-2.5! text-[var(--text)]! hover:bg-[var(--surface-hover)]!"
                onClick={() => {
                  setAddMenuOpen(false);
                  void onAddFiles();
                }}
              >
                <FilePlus2 /> Select video files
              </button>
              <button
                type="button"
                className="justify-start! border-0! bg-transparent! px-2.5! text-[var(--text)]! hover:bg-[var(--surface-hover)]!"
                onClick={() => {
                  setAddMenuOpen(false);
                  void onAddSubtitleFolder();
                }}
              >
                <FilePlus2 /> Select subtitle folder
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

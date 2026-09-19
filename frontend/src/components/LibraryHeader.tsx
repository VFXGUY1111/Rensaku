import { FolderOpen, LoaderCircle, RefreshCw } from "lucide-react";

type LibraryHeaderProps = {
  hasRows: boolean;
  ready: number;
  clearDisabled: boolean;
  refreshDisabled: boolean;
  refreshing: boolean;
  onClear: () => void;
  onRefresh: () => void | Promise<void>;
  onAddFolder: () => void | Promise<void>;
};

export function LibraryHeader({
  hasRows,
  ready,
  clearDisabled,
  refreshDisabled,
  refreshing,
  onClear,
  onRefresh,
  onAddFolder,
}: LibraryHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-4 px-0.5 pt-[3px] pb-[7px] text-[var(--text)]">
      <div className="grid min-w-0 grid-cols-[auto_auto] items-center gap-x-2 gap-y-0.5">
        <h2 className="m-0 truncate font-['Inter_24pt','Inter','Segoe_UI_Variable',sans-serif] text-base leading-tight font-[650] whitespace-nowrap text-[var(--text)]">
          {hasRows ? "Selected folder" : "No folder selected"}
        </h2>
        <span className="self-center rounded-[20px] bg-[color-mix(in_srgb,var(--success)_14%,var(--surface))] px-[7px] py-[3px] font-['Inter_18pt','Inter','Segoe_UI_Variable',sans-serif] text-[10.5px] leading-normal whitespace-nowrap text-[var(--success)]">
          {ready} ready
        </span>
        <p className="col-[1/-1] m-0 truncate text-[11.5px] leading-[1.35] text-[var(--muted)] max-[1100px]:hidden">
          {hasRows
            ? "Review filenames before renaming"
            : "Select a folder to begin"}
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
        <button
          className="group h-[31px]! min-h-[31px]! border-[var(--accent)]! bg-[var(--accent)]! px-[10px]! text-[var(--surface)]! hover:bg-[color-mix(in_srgb,var(--accent)_88%,white)]!"
          onClick={() => void onAddFolder()}
        >
          <FolderOpen className="transition-transform duration-150 group-hover:-translate-y-px group-hover:scale-[1.08]" />
          Add folder
        </button>
      </div>
    </div>
  );
}

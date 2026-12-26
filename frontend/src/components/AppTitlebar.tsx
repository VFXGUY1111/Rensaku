import { Minus, Square, X } from "lucide-react";

type AppTitlebarProps = {
  onMinimize: () => void;
  onMaximize: () => void;
  onClose: () => void;
  version: string;
  hasUpdate: boolean;
  onVersionClick: () => void;
};

const captionButtonClass =
  "group h-full! min-h-0! w-11! rounded-none! border-0! border-transparent! bg-transparent! p-0! text-[var(--text)]! hover:bg-[var(--surface-hover)]! focus-visible:relative! focus-visible:z-10!";

export function AppTitlebar({
  onMinimize,
  onMaximize,
  onClose,
  version,
  hasUpdate,
  onVersionClick,
}: AppTitlebarProps) {
  return (
    <header className="app-canvas-bg flex h-full items-center border-b border-[var(--border)] bg-[var(--bg)] text-[var(--text)] select-none">
      <div className="flex h-full items-center gap-2 pl-3 font-['Inter_24pt','Inter','Segoe_UI_Variable','Segoe_UI',sans-serif] text-[15px] font-semibold tracking-[0.1px]">
        <img
          className="size-[25px] object-contain"
          src="/rensaku-logo-rounded.svg"
          alt="Rensaku"
        />
        <span className="font-semibold">Rensaku</span>
        <button
          type="button"
          onClick={onVersionClick}
          className="relative! inline-flex! h-[20px]! min-h-[20px]! items-center! rounded-full! border! border-[color-mix(in_srgb,var(--accent)_45%,var(--border))]! bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]! px-2! text-[10px]! font-[650]! text-[var(--accent-text)]! hover:bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))]!"
          title={
            hasUpdate
              ? "A newer Rensaku release is available"
              : "Open Rensaku releases"
          }
        >
          v{version}
          {hasUpdate ? (
            <span className="absolute! -top-1! -right-1! h-2! w-2! rounded-full! bg-emerald-500! ring-2! ring-[var(--panel)]!" />
          ) : null}
        </button>
      </div>

      <div className="h-full flex-1 [--wails-draggable:drag]" />

      <div className="flex h-full">
        <button
          type="button"
          className={captionButtonClass}
          aria-label="Minimize"
          onClick={onMinimize}
        >
          <Minus className="size-3.5! transition-transform duration-150 group-hover:-translate-y-px group-hover:scale-110" />
        </button>
        <button
          type="button"
          className={captionButtonClass}
          aria-label="Maximize or restore"
          onClick={onMaximize}
        >
          <Square className="size-3.5! transition-transform duration-150 group-hover:-translate-y-px group-hover:scale-110" />
        </button>
        <button
          type="button"
          className={`${captionButtonClass} [&&]:hover:bg-[#c42b1c]! [&&]:hover:border-[#c42b1c]! [&&]:hover:text-white!`}
          aria-label="Close"
          onClick={onClose}
        >
          <X className="size-3.5! transition-transform duration-150 group-hover:-translate-y-px group-hover:scale-110" />
        </button>
      </div>
    </header>
  );
}

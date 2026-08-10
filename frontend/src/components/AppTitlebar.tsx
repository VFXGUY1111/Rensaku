import { Minus, Square, X } from "lucide-react";

type AppTitlebarProps = {
  onMinimize: () => void;
  onMaximize: () => void;
  onClose: () => void;
};

const captionButtonClass =
  "group h-full! min-h-0! w-11! rounded-none! border-0! border-transparent! bg-transparent! p-0! text-[var(--text)]! hover:bg-[var(--surface-hover)]! focus-visible:relative! focus-visible:z-10!";

export function AppTitlebar({
  onMinimize,
  onMaximize,
  onClose,
}: AppTitlebarProps) {
  return (
    <header className="flex h-full items-center border-b border-[var(--border)] bg-[var(--panel)] text-[var(--text)] select-none">
      <div className="flex h-full items-center gap-2 pl-3 font-['Inter_24pt','Inter','Segoe_UI_Variable','Segoe_UI',sans-serif] text-[15px] font-semibold tracking-[0.1px]">
        <img
          className="size-[25px] object-contain"
          src="/aniloom-mark.svg"
          alt="AniLoom"
        />
        <span className="font-semibold">AniLoom</span>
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

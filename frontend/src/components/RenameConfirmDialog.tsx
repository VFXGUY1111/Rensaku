import * as Dialog from "@radix-ui/react-dialog";

const actionButton =
  "inline-flex! h-[31px]! min-h-[31px]! min-w-28! items-center! justify-center! gap-1.5! rounded-[5px]! border! px-[9px]! py-1! text-[12.5px]! leading-[1.2]! font-[550]! transition-[background-color,border-color,color,transform]! duration-120! focus-visible:border-[var(--accent)]! focus-visible:outline-none! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! active:scale-[0.985]!";

type RenameConfirmDialogProps = {
  open: boolean;
  ready: number;
  title: string;
  season: number;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
};

export function RenameConfirmDialog({
  open,
  ready,
  title,
  season,
  onOpenChange,
  onConfirm,
}: RenameConfirmDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="aniloom-dialog-overlay fixed! inset-0! z-[20000]! bg-black/50! p-0!" />
        <Dialog.Content
          className="aniloom-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[20002]! w-[min(440px,calc(100vw-40px))]! -translate-x-1/2! -translate-y-1/2! box-border! rounded-[10px]! border! border-[var(--border)]! bg-[var(--bg)]! p-6! text-[var(--text)]! shadow-[0_24px_80px_rgb(0_0_0/58%)]! outline-none!"
          aria-describedby="rename-confirm-description"
        >
          <Dialog.Title className="m-0! mb-2! text-[21px]! font-semibold! leading-tight!">
            Confirm rename
          </Dialog.Title>
          <Dialog.Description
            id="rename-confirm-description"
            className="m-0! text-[var(--muted)]! leading-6!"
          >
            AniLoom will rename {ready} selected file
            {ready === 1 ? "" : "s"}. Only the outer filenames will change.
          </Dialog.Description>

          <div className="my-[18px]! mb-[22px]! grid! gap-[5px]! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]! px-4! py-3.5!">
            <strong className="min-w-0! overflow-hidden! text-ellipsis! whitespace-nowrap!">
              {title || "Selected show"}
            </strong>
            <span className="text-[var(--muted)]!">
              Season {String(season).padStart(2, "0")} · {ready} file
              {ready === 1 ? "" : "s"}
            </span>
          </div>

          <div className="flex! justify-end! gap-2.5!">
            <Dialog.Close asChild>
              <button
                type="button"
                className={`${actionButton} border-[var(--border)]! bg-[var(--surface)]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]!`}
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              className={`${actionButton} border-[var(--accent)]! bg-[var(--accent)]! text-[var(--on-accent)]! hover:border-[var(--accent-hover)]! hover:bg-[var(--accent-hover)]! active:border-[var(--accent-pressed)]! active:bg-[var(--accent-pressed)]!`}
              onClick={onConfirm}
            >
              Rename files
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

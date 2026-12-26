import * as Dialog from "@radix-ui/react-dialog";
import { Download, ExternalLink, X } from "lucide-react";
import { BrowserOpenURL } from "../wailsjs/wailsjs/runtime/runtime";
import type { UpdateInfo } from "../types/updates";

type Props = {
  open: boolean;
  info: UpdateInfo | null;
  onOpenChange: (open: boolean) => void;
};

export function UpdateDialog({ open, info, onOpenChange }: Props) {
  if (!info) return null;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[53000]! bg-black/50!" />
        <Dialog.Content className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[53001]! grid! max-h-[min(620px,calc(100vh-32px))]! w-[min(570px,calc(100vw-32px))]! -translate-x-1/2! -translate-y-1/2! grid-rows-[auto_minmax(0,1fr)_auto]! overflow-hidden! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! text-[var(--text)]! shadow-[0_28px_90px_#000a]! focus:outline-none!">
          <header className="flex! items-start! gap-3! border-b! border-[var(--border)]! px-5! py-4!">
            <span className="grid! h-9! w-9! shrink-0! place-items-center! rounded-full! bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]! text-[var(--accent-icon)]! [&_svg]:h-[18px]! [&_svg]:w-[18px]!">
              <Download />
            </span>
            <div className="min-w-0! flex-1!">
              <Dialog.Title className="m-0! text-[17px]! font-[650]!">
                Rensaku v{info.latestVersion} is available
              </Dialog.Title>
              <Dialog.Description className="mt-1! mb-0! text-[12.5px]! text-[var(--muted)]!">
                You currently have v{info.currentVersion}.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="grid! h-8! w-8! place-items-center! rounded-md! border-0! bg-transparent! text-[var(--muted)]! hover:bg-[var(--surface-hover)]!"
                aria-label="Close update dialog"
              >
                <X className="h-4! w-4!" />
              </button>
            </Dialog.Close>
          </header>
          <div className="min-h-0! overflow-y-auto! px-5! py-4!">
            <h3 className="m-0! text-[11px]! font-[650]! uppercase! tracking-[0.07em]! text-[var(--secondary)]!">
              Release notes
            </h3>
            <pre className="mt-2! mb-0! whitespace-pre-wrap! break-words! font-sans! text-[12px]! leading-[19px]! text-[var(--text)]!">
              {info.releaseNotes || "No release notes were provided."}
            </pre>
          </div>
          <footer className="flex! justify-end! gap-2! border-t! border-[var(--border)]! px-5! py-3.5!">
            <Dialog.Close asChild>
              <button
                type="button"
                className="h-9! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-4! text-[12px]! font-[600]!"
              >
                <span>Download later</span>
              </button>
            </Dialog.Close>
            <button
              type="button"
              className="inline-flex! h-9! items-center! gap-2! rounded-md! border! border-[var(--accent)]! bg-[var(--accent)]! px-4! text-[12px]! font-[600]! text-[var(--on-accent)]! [&_svg]:h-4! [&_svg]:w-4!"
              onClick={() => {
                BrowserOpenURL(info.releaseUrl);
                onOpenChange(false);
              }}
            >
              <ExternalLink />
              Download now
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

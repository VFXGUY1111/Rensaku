import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clipboard,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  providerFailureTechnicalText,
  type ProviderFailure,
} from "../types/providerErrors";

type ProviderErrorDialogProps = {
  open: boolean;
  failure: ProviderFailure | null;
  onClosed: () => void;
};

export function ProviderErrorDialog({
  open,
  failure,
  onClosed,
}: ProviderErrorDialogProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(open);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (open) {
      setDialogOpen(true);
      return;
    }

    setDialogOpen(false);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setDetailsOpen(false);
      setCopied(false);
      onClosed();
    }, 200);

    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open, onClosed]);

  if (!failure) return null;

  const technicalText = providerFailureTechnicalText(failure);

  const copyTechnicalDetails = async () => {
    try {
      await navigator.clipboard.writeText(technicalText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Dialog.Root
      open={dialogOpen}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          setDialogOpen(true);
          return;
        }

        setDialogOpen(false);
        if (closeTimerRef.current !== null) {
          window.clearTimeout(closeTimerRef.current);
        }
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          setDetailsOpen(false);
          setCopied(false);
          onClosed();
        }, 200);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[52000]! bg-black/50!" />
        <Dialog.Content className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[52001]! w-[min(560px,calc(100vw-32px))]! -translate-x-1/2! -translate-y-1/2! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! p-0! text-[var(--text)]! shadow-[0_28px_90px_#000a]! focus:outline-none!">
          <header className="flex! items-start! gap-3! border-b! border-[var(--border)]! px-5! py-4!">
            <span className="grid! h-9! w-9! shrink-0! place-items-center! rounded-full! bg-[color-mix(in_srgb,var(--danger)_14%,var(--panel))]! text-[var(--danger)]! [&_svg]:h-[18px]! [&_svg]:w-[18px]!">
              <AlertTriangle />
            </span>
            <div className="min-w-0! flex-1!">
              <Dialog.Title className="m-0! text-[17px]! leading-6! font-[650]!">
                {failure.title}
              </Dialog.Title>
              <Dialog.Description className="mt-1! mb-0! text-[12.5px]! leading-[19px]! text-[var(--muted)]!">
                {failure.message}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="inline-grid! h-8! w-8! shrink-0! place-items-center! rounded-[5px]! border! border-transparent! bg-transparent! p-0! text-[var(--muted)]! hover:border-[var(--border)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]! [&_svg]:h-4! [&_svg]:w-4!"
                aria-label="Close provider error"
              >
                <X />
              </button>
            </Dialog.Close>
          </header>

          <div className="grid! gap-4! px-5! py-4!">
            <section>
              <h3 className="m-0! text-[11px]! font-[650]! uppercase! tracking-[0.07em]! text-[var(--secondary)]!">
                What you can do
              </h3>
              <ul className="mt-2! mb-0! grid! gap-2! p-0!">
                {failure.actions.map((action) => (
                  <li
                    key={action}
                    className="flex! list-none! items-start! gap-2! text-[12.5px]! leading-[18px]! text-[var(--text)]!"
                  >
                    <span className="mt-[6px]! h-1.5! w-1.5! shrink-0! rounded-full! bg-[var(--accent)]!" />
                    {action}
                  </li>
                ))}
              </ul>
            </section>

            <section className="overflow-hidden! rounded-lg! border! border-[var(--border)]! bg-[var(--surface)]!">
              <button
                type="button"
                className="flex! h-10! w-full! items-center! justify-between! gap-3! border-0! bg-transparent! px-3! text-left! text-[12px]! font-[600]! text-[var(--text)]! hover:bg-[var(--surface-hover)]!"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen((current) => !current)}
              >
                More details
                {detailsOpen ? <ChevronUp /> : <ChevronDown />}
              </button>

              {detailsOpen ? (
                <div className="border-t! border-[var(--border)]! p-3!">
                  <div className="grid! grid-cols-[auto_minmax(0,1fr)]! gap-x-3! gap-y-1.5! text-[11.5px]! leading-[17px]!">
                    <span className="text-[var(--muted)]!">Provider</span>
                    <strong>{failure.provider}</strong>
                    <span className="text-[var(--muted)]!">Operation</span>
                    <strong>{failure.operation}</strong>
                    {failure.responseCode ? (
                      <>
                        <span className="text-[var(--muted)]!">
                          Response code
                        </span>
                        <strong className="text-[var(--danger)]!">
                          {failure.responseCode}
                        </strong>
                      </>
                    ) : null}
                    {failure.responseMeaning ? (
                      <>
                        <span className="text-[var(--muted)]!">Meaning</span>
                        <strong>{failure.responseMeaning}</strong>
                      </>
                    ) : null}
                    <span className="text-[var(--muted)]!">
                      Requests stopped
                    </span>
                    <strong>{failure.requestsStopped ? "Yes" : "No"}</strong>
                  </div>
                  <pre className="mt-3! max-h-[130px]! overflow-auto! whitespace-pre-wrap! break-words! rounded-md! border! border-[color-mix(in_srgb,var(--danger)_28%,var(--border))]! bg-[var(--panel)]! p-2.5! text-[10.5px]! leading-[16px]! text-[var(--secondary)]!">
                    {failure.technicalMessage}
                  </pre>
                  <button
                    type="button"
                    className="mt-2! inline-flex! h-8! items-center! gap-2! rounded-[5px]! border! border-[var(--border)]! bg-[var(--panel)]! px-3! text-[11.5px]! font-[600]! text-[var(--text)]! hover:bg-[var(--surface-hover)]! [&_svg]:h-3.5! [&_svg]:w-3.5!"
                    onClick={() => void copyTechnicalDetails()}
                  >
                    {copied ? <Check /> : <Clipboard />}
                    {copied ? "Copied" : "Copy technical details"}
                  </button>
                </div>
              ) : null}
            </section>
          </div>

          <footer className="flex! justify-end! border-t! border-[var(--border)]! px-5! py-3.5!">
            <Dialog.Close asChild>
              <button
                type="button"
                className="inline-flex! h-9! items-center! justify-center! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-4! text-[12.5px]! font-[600]! text-[var(--text)]! hover:bg-[var(--surface-hover)]!"
              >
                Close
              </button>
            </Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

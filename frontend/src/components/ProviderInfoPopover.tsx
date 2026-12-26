import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Info, Settings, X, XCircle } from "lucide-react";
import { ProviderDetailsDialog } from "./ProviderDetailsDialog";
import { SelectOptionLogo } from "./SelectOptionLogo";
import type { SelectOption } from "./PolishedSelect";
import type { ProviderSelectOption } from "../types/providers";

type ProviderInfoPopoverProps = {
  provider: SelectOption & ProviderSelectOption;
  onConfigure?: () => void;
};

export function ProviderInfoPopover({
  provider,
  onConfigure,
}: ProviderInfoPopoverProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const requiresConfiguration = Boolean(provider.credential);

  useEffect(() => {
    if (!open) return;

    const placePanel = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const sidebar = trigger.closest(".sidebar") as HTMLElement | null;
      const sidebarRect = sidebar?.getBoundingClientRect();
      const width = 350;
      const gap = 12;
      const viewportGap = 14;
      const preferredLeft = (sidebarRect?.right ?? rect.right) + gap;
      const useLeft = preferredLeft + width > window.innerWidth - viewportGap;
      const left = useLeft
        ? Math.max(viewportGap, (sidebarRect?.left ?? rect.left) - gap - width)
        : preferredLeft;
      const top = Math.min(
        Math.max(viewportGap, rect.top - 1),
        Math.max(viewportGap, window.innerHeight - 390),
      );

      setStyle({ left, top });
    };

    const closeOutside = (event: MouseEvent) => {
      const node = event.target as Node;
      if (
        !triggerRef.current?.contains(node) &&
        !panelRef.current?.contains(node)
      ) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    placePanel();
    window.addEventListener("resize", placePanel);
    window.addEventListener("scroll", placePanel, true);
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      window.removeEventListener("resize", placePanel);
      window.removeEventListener("scroll", placePanel, true);
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="inline-grid! h-6! w-6! shrink-0! place-items-center! rounded-[5px]! border! border-transparent! bg-transparent! p-0! text-[var(--muted)]! hover:border-[var(--border)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]! focus-visible:border-[var(--accent)]! focus-visible:outline-none! [&_svg]:h-[14px]! [&_svg]:w-[14px]!"
        aria-label={`About ${provider.label}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`About ${provider.label}`}
        onClick={() => setOpen((current) => !current)}
      >
        <Info />
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={`About ${provider.label}`}
            className="fixed! z-[47000]! box-border! max-h-[calc(100vh-28px)]! w-[350px]! overflow-y-auto! rounded-[10px]! border! border-[var(--border)]! bg-[var(--panel)]! p-[14px]! text-[var(--text)]! shadow-[0_22px_65px_rgb(0_0_0/60%)]! outline-none!"
            style={style}
          >
            <header className="flex items-start gap-3">
              <SelectOptionLogo
                src={provider.logo}
                name={provider.label}
                variant="option"
                className="mt-0.5!"
              />
              <div className="min-w-0 flex-1">
                <strong className="block text-[15px] leading-5">
                  {provider.label}
                </strong>
                <span className="mt-0.5 block text-[11px] leading-4 text-[var(--muted)]">
                  {provider.detail}
                </span>
              </div>
              <button
                type="button"
                className="inline-grid! h-6! w-6! shrink-0! place-items-center! rounded-[5px]! border! border-transparent! bg-transparent! p-0! text-[var(--muted)]! hover:border-[var(--border)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]! [&_svg]:h-[14px]! [&_svg]:w-[14px]!"
                aria-label="Close provider information"
                onClick={() => setOpen(false)}
              >
                <X />
              </button>
            </header>

            <section className="mt-3 grid gap-1.5">
              <strong className="text-[11px] uppercase tracking-[0.06em] text-[var(--secondary)]">
                Best for
              </strong>
              <p className="m-0 text-[12px] leading-[18px] text-[var(--text)]">
                {provider.bestFor}
              </p>
            </section>

            <section className="mt-3 grid gap-1.5">
              <strong className="text-[11px] uppercase tracking-[0.06em] text-[var(--secondary)]">
                Provides
              </strong>
              <ul className="m-0 grid list-none gap-1.5 p-0 text-[12px] leading-[17px] text-[var(--secondary)]">
                {provider.provides.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-[2px] h-3.5 w-3.5 shrink-0 text-[var(--accent-icon)]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            {provider.limitation ? (
              <section className="mt-3 rounded-[7px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <strong className="block text-[11px] uppercase tracking-[0.06em] text-[var(--secondary)]">
                  Important
                </strong>
                <p className="mt-1.5 mb-0 text-[11.5px] leading-[17px] text-[var(--muted)]">
                  {provider.limitation}
                </p>
              </section>
            ) : null}

            <button
              type="button"
              className="mt-3! inline-flex! h-8! w-full! items-center! justify-center! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-3! text-[11.5px]! font-semibold! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]!"
              onClick={() => {
                setOpen(false);
                setDetailsOpen(true);
              }}
            >
              More details
            </button>

            <footer className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
              <span
                className={`inline-flex items-center gap-1.5 text-[11.5px] ${
                  !requiresConfiguration || provider.configured
                    ? "text-[var(--success)]"
                    : "text-[var(--warning)]"
                }`}
              >
                {!requiresConfiguration || provider.configured ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                {!requiresConfiguration
                  ? "No account required"
                  : provider.configured
                    ? "Configured"
                    : "Not configured"}
              </span>

              {requiresConfiguration && onConfigure ? (
                <button
                  type="button"
                  className="inline-flex! h-8! items-center! justify-center! gap-1.5! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-2.5! text-[11.5px]! font-semibold! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]! [&_svg]:h-3.5! [&_svg]:w-3.5!"
                  onClick={() => {
                    setOpen(false);
                    onConfigure();
                  }}
                >
                  <Settings />
                  Configure
                </button>
              ) : null}
            </footer>
          </div>,
          document.body,
        )}
      <ProviderDetailsDialog
        open={detailsOpen}
        provider={provider}
        onOpenChange={setDetailsOpen}
        onConfigure={onConfigure}
      />
    </>
  );
}

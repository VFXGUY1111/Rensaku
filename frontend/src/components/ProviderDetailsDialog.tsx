import * as Dialog from "@radix-ui/react-dialog";
import { CheckCircle2, ExternalLink, Settings, X, XCircle } from "lucide-react";
import { BrowserOpenURL } from "../wailsjs/wailsjs/runtime/runtime";
import { SelectOptionLogo } from "./SelectOptionLogo";
import type { SelectOption } from "./PolishedSelect";
import type { ProviderSelectOption } from "../types/providers";

type Props = {
  open: boolean;
  provider: SelectOption & ProviderSelectOption;
  onOpenChange: (open: boolean) => void;
  onConfigure?: () => void;
};

export function ProviderDetailsDialog({
  open,
  provider,
  onOpenChange,
  onConfigure,
}: Props) {
  const configuredText = provider.credential
    ? provider.configured
      ? "Configured"
      : "Not configured"
    : "No account required";

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[48000]! bg-black/55!" />
        <Dialog.Content
          aria-label={`${provider.label} details`}
          className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[48001]! box-border! max-h-[calc(100vh-40px)]! w-[min(920px,calc(100vw-40px))]! -translate-x-1/2! -translate-y-1/2! overflow-y-auto! rounded-[13px]! border! border-[var(--border)]! bg-[var(--bg)]! text-[var(--text)]! shadow-[0_30px_95px_rgb(0_0_0/72%)]! focus:outline-none!"
        >
          <header
            className="relative overflow-hidden rounded-t-[13px] border-b border-[var(--border)] px-6 py-4"
            style={{
              background: `linear-gradient(120deg, color-mix(in srgb, ${provider.brandColor} 22%, var(--panel)), var(--panel) 68%)`,
            }}
          >
            <div className="relative z-10 flex items-center gap-4">
              <div className="grid h-[76px] w-[88px] shrink-0 place-items-center rounded-[12px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface)_88%,transparent)] p-2">
                <SelectOptionLogo
                  src={provider.logo}
                  name={provider.label}
                  variant="details"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface)_85%,transparent)] px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--secondary)]">
                    {provider.category}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10.5px] font-semibold ${!provider.credential || provider.configured ? "bg-[color-mix(in_srgb,var(--success)_15%,var(--surface))] text-[var(--success)]" : "bg-[color-mix(in_srgb,var(--warning)_15%,var(--surface))] text-[var(--warning)]"}`}
                  >
                    {configuredText}
                  </span>
                </div>
                <h2 className="m-0 text-[25px] leading-8">{provider.label}</h2>
                <p className="mt-1 mb-0 text-[13px] leading-5 text-[var(--muted)]">
                  {provider.detail}
                </p>
                <span className="mt-2 block text-[11.5px] text-[var(--secondary)]">
                  {provider.domain}
                </span>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="absolute top-0 right-0 inline-grid! h-9! w-9! place-items-center! rounded-[7px]! border! border-transparent! bg-[color-mix(in_srgb,var(--surface)_72%,transparent)]! p-0! text-[var(--muted)]! hover:border-[var(--border)]! hover:bg-[var(--surface-hover)]! hover:text-[var(--text)]! [&_svg]:h-4! [&_svg]:w-4!"
                  aria-label="Close provider details"
                >
                  <X />
                </button>
              </Dialog.Close>
            </div>
          </header>

          <div className="p-5">
            <div className="grid gap-5 lg:grid-cols-[1.08fr_0.92fr]">
              <section className="grid content-start gap-3.5">
                <div>
                  <h3 className="m-0 text-[12px] uppercase tracking-[0.07em] text-[var(--secondary)]">
                    Overview
                  </h3>
                  <p className="mt-2 mb-0 text-[13px] leading-[21px]">
                    {provider.overview}
                  </p>
                </div>
                <div>
                  <h3 className="m-0 text-[12px] uppercase tracking-[0.07em] text-[var(--secondary)]">
                    Best for
                  </h3>
                  <p className="mt-2 mb-0 text-[13px] leading-[21px]">
                    {provider.bestFor}
                  </p>
                </div>
                <div>
                  <h3 className="m-0 text-[12px] uppercase tracking-[0.07em] text-[var(--secondary)]">
                    What Rensaku does
                  </h3>
                  <div className="mt-2 grid gap-2">
                    {provider.rensakuBehavior.map((item) => (
                      <span
                        key={item}
                        className="flex items-start gap-2 text-[12px] leading-[18px] text-[var(--secondary)]"
                      >
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-icon)]" />
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              </section>

              <section className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4">
                <h3 className="m-0 text-[12px] uppercase tracking-[0.07em] text-[var(--secondary)]">
                  Capability matrix
                </h3>
                <div className="mt-3 divide-y divide-[var(--border)]">
                  {provider.capabilities.map((capability) => (
                    <div
                      key={capability.label}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-2 text-[11.5px]"
                    >
                      <span className="text-[var(--secondary)]">
                        {capability.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${capability.supported ? "text-[var(--success)]" : "text-[var(--warning)]"}`}
                      >
                        {capability.supported ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {capability.value}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <section className="mt-4 grid gap-2">
              <h3 className="m-0 text-[12px] uppercase tracking-[0.07em] text-[var(--secondary)]">
                Provides
              </h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {provider.provides.map((item) => (
                  <div
                    key={item}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-[11.5px] leading-[17px]"
                  >
                    {item}
                  </div>
                ))}
              </div>
            </section>

            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <section className="rounded-[10px] border border-[var(--border)] px-3.5 py-3">
                <h3 className="m-0 text-[12px] uppercase tracking-[0.07em] text-[var(--secondary)]">
                  Data and privacy
                </h3>
                <p className="mt-2 mb-0 text-[11.5px] leading-[18px] text-[var(--muted)]">
                  {provider.privacy}
                </p>
              </section>
              <section className="rounded-[10px] border border-[var(--border)] px-3.5 py-3">
                <h3 className="m-0 text-[12px] uppercase tracking-[0.07em] text-[var(--secondary)]">
                  Caching
                </h3>
                <p className="mt-2 mb-0 text-[11.5px] leading-[18px] text-[var(--muted)]">
                  {provider.cachePolicy}
                </p>
              </section>
            </div>

            {provider.limitation ? (
              <section className="mt-3 rounded-[9px] border border-[color-mix(in_srgb,var(--warning)_35%,var(--border))] bg-[color-mix(in_srgb,var(--warning)_6%,var(--surface))] px-3.5 py-3">
                <strong className="text-[12px]">Important limitation</strong>
                <p className="mt-1.5 mb-0 text-[11.5px] leading-[18px] text-[var(--muted)]">
                  {provider.limitation}
                </p>
              </section>
            ) : null}

            <footer className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
              <span className="text-[11.5px] text-[var(--secondary)]">
                Information is bundled with Rensaku and opens without contacting
                the provider.
              </span>
              <div className="flex flex-wrap gap-2">
                {provider.credential && onConfigure ? (
                  <button
                    type="button"
                    className="inline-flex! h-10! items-center! gap-2! rounded-[6px]! border! border-[var(--border)]! bg-[var(--surface)]! px-3.5! text-[12px]! font-semibold! text-[var(--text)]! hover:bg-[var(--surface-hover)]! [&_svg]:h-4! [&_svg]:w-4!"
                    onClick={() => {
                      onOpenChange(false);
                      onConfigure();
                    }}
                  >
                    <Settings />
                    Configure provider
                  </button>
                ) : null}
                <button
                  type="button"
                  className="inline-flex! h-10! items-center! gap-2! rounded-[6px]! border! border-[var(--accent)]! bg-[var(--accent)]! px-3.5! text-[12px]! font-semibold! text-[var(--on-accent)]! hover:bg-[var(--accent-hover)]! [&_svg]:h-4! [&_svg]:w-4!"
                  onClick={() => BrowserOpenURL(provider.website)}
                >
                  <ExternalLink />
                  Visit official website
                </button>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="inline-flex! h-10! items-center! rounded-[6px]! border! border-[var(--border)]! bg-[var(--surface)]! px-4! text-[12px]! font-semibold! text-[var(--text)]! hover:bg-[var(--surface-hover)]!"
                  >
                    Done
                  </button>
                </Dialog.Close>
              </div>
            </footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

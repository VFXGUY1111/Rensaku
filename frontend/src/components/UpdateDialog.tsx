import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Download,
  ExternalLink,
  X,
} from "lucide-react";
import { BrowserOpenURL } from "../wailsjs/wailsjs/runtime/runtime";
import type { UpdateInfo } from "../types/updates";
import {
  extractInAppReleaseNotes,
  parseReleaseNoteBlocks,
  parseReleaseNoteInline,
} from "../utils/releaseNotes.js";

type Props = {
  open: boolean;
  info: UpdateInfo | null;
  onOpenChange: (open: boolean) => void;
};

function renderInlineTokens(text: string, keyPrefix: string) {
  return parseReleaseNoteInline(text).map((token, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (token.type) {
      case "bold":
        return (
          <strong key={key} className="font-[650]! text-[var(--text)]!">
            {token.value}
          </strong>
        );
      case "code":
        return (
          <code
            key={key}
            className="rounded! border! border-[var(--border)]! bg-[var(--surface)]! px-1! py-0.5! font-mono! text-[11px]! text-[var(--text)]!"
          >
            {token.value}
          </code>
        );
      case "link":
        return (
          <button
            key={key}
            type="button"
            className="inline! h-auto! min-h-0! border-0! bg-transparent! p-0! text-[var(--accent-text)]! underline! underline-offset-2! hover:text-[var(--text)]!"
            title={token.url}
            onClick={() => BrowserOpenURL(token.url)}
          >
            {token.label}
          </button>
        );
      default:
        return <span key={key}>{token.value}</span>;
    }
  });
}

export function UpdateDialog({ open, info, onOpenChange }: Props) {
  const [showFull, setShowFull] = useState(false);

  useEffect(() => {
    if (open) setShowFull(false);
  }, [open, info?.latestVersion]);

  const extracted = useMemo(
    () => extractInAppReleaseNotes(info?.releaseNotes),
    [info?.releaseNotes],
  );

  const displayedBlocks = useMemo(
    () => parseReleaseNoteBlocks(showFull ? extracted.full : extracted.summary),
    [extracted.full, extracted.summary, showFull],
  );

  if (!info) return null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[53000]! bg-black/50!" />
        <Dialog.Content className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[53001]! grid! max-h-[min(640px,calc(100vh-32px))]! w-[min(640px,calc(100vw-32px))]! -translate-x-1/2! -translate-y-1/2! grid-rows-[auto_minmax(0,1fr)_auto]! overflow-hidden! rounded-xl! border! border-[var(--border)]! bg-[var(--bg)]! text-[var(--text)]! shadow-[0_28px_90px_#000a]! focus:outline-none!">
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
            <div className="flex! items-center! justify-between! gap-2!">
              <h3 className="m-0! text-[11px]! font-[650]! uppercase! tracking-[0.07em]! text-[var(--secondary)]!">
                {showFull ? "Full release notes" : "Release summary"}
              </h3>
              {extracted.hasMoreDetails ? (
                <button
                  type="button"
                  className="inline-flex! h-auto! min-h-0! items-center! gap-1! border-0! bg-transparent! p-0! text-[11.5px]! font-[550]! text-[var(--accent-text)]! hover:text-[var(--text)]!"
                  onClick={() => setShowFull((current) => !current)}
                >
                  {showFull ? (
                    <>
                      <ChevronUp className="h-3.5! w-3.5!" />
                      Show summary only
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5! w-3.5!" />
                      Show full release notes
                    </>
                  )}
                </button>
              ) : null}
            </div>

            {displayedBlocks.length ? (
              <div className="mt-2.5! grid! gap-2.5! text-[12.5px]! leading-[1.55]! text-[var(--secondary)]!">
                {displayedBlocks.map((block, index) => {
                  const key = `block-${index}`;
                  if (block.type === "heading") {
                    const cls =
                      block.level === 1
                        ? "m-0! pt-1! text-[14px]! font-[650]! text-[var(--text)]!"
                        : block.level === 2
                          ? "m-0! pt-1.5! text-[12.5px]! font-[650]! text-[var(--text)]!"
                          : "m-0! pt-0.5! text-[12px]! font-[650]! text-[var(--text)]!";
                    return (
                      <h4 key={key} className={cls}>
                        {renderInlineTokens(block.text, key)}
                      </h4>
                    );
                  }
                  if (block.type === "list") {
                    return (
                      <ul
                        key={key}
                        className="m-0! grid! gap-1.5! pl-5! text-[12px]! leading-[1.5]!"
                      >
                        {block.items.map((item, itemIdx) => (
                          <li key={`${key}-item-${itemIdx}`}>
                            {renderInlineTokens(item, `${key}-item-${itemIdx}`)}
                          </li>
                        ))}
                      </ul>
                    );
                  }
                  if (block.type === "code") {
                    return (
                      <pre
                        key={key}
                        className="m-0! overflow-x-auto! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-3! py-2.5! font-mono! text-[10.5px]! leading-[1.5]! text-[var(--text)]!"
                      >
                        <code>{block.content}</code>
                      </pre>
                    );
                  }
                  return (
                    <p key={key} className="m-0!">
                      {renderInlineTokens(block.text, key)}
                    </p>
                  );
                })}
              </div>
            ) : (
              <p className="mt-2! mb-0! text-[12px]! text-[var(--muted)]!">
                No release notes were provided.
              </p>
            )}

            {extracted.hasSecurityNotice && !showFull ? (
              <div className="mt-4! flex! items-center! gap-2! rounded-lg! border! border-[color-mix(in_srgb,var(--warning)_40%,var(--border))]! bg-[color-mix(in_srgb,var(--warning)_9%,var(--surface))]! px-3! py-2! text-[11.5px]! text-[var(--warning)]!">
                <CircleAlert className="h-4! w-4! shrink-0!" />
                <span>
                  Unsigned Windows build — verify SHA-256 checksums on the
                  GitHub release page before running.
                </span>
              </div>
            ) : null}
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

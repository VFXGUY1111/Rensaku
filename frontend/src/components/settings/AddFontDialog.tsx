import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, LoaderCircle } from "lucide-react";
import {
  GOOGLE_FONT_PREVIEW_LINK_ID,
  formatCssFontStack,
  loadAndVerifyGoogleFontPreview,
  normalizeFontFamilyName,
  parseGoogleFontFamilyFromUrl,
  removeGoogleFontPreviewLink,
} from "../../utils/googleFonts.js";

type AddFontDialogProps = {
  open: boolean;
  value: string;
  valid: boolean;
  showError: boolean;
  onOpenChange: (open: boolean) => void;
  onValueChange: (value: string) => void;
  onCancel: () => void;
  onAdd: () => void;
};

type PreviewState =
  | { status: "idle"; family: ""; message: "" }
  | { status: "loading"; family: string; message: string }
  | { status: "loaded"; family: string; message: string }
  | { status: "error"; family: string; message: string };

const IDLE_PREVIEW: PreviewState = { status: "idle", family: "", message: "" };
const PREVIEW_DEBOUNCE_MS = 350;

const actionButton =
  "inline-flex! h-9! min-h-9! w-auto! items-center! justify-center! rounded-md! border! px-4! py-2! text-sm! font-medium! shadow-none! active:transform-none!";

export function AddFontDialog({
  open,
  value,
  valid,
  showError,
  onOpenChange,
  onValueChange,
  onCancel,
  onAdd,
}: AddFontDialogProps) {
  const parsedGoogleFamily = parseGoogleFontFamilyFromUrl(value);
  const localPreviewFamily =
    !parsedGoogleFamily && valid ? normalizeFontFamilyName(value) : "";
  const [previewState, setPreviewState] = useState<PreviewState>(IDLE_PREVIEW);

  useEffect(() => {
    if (!open || !parsedGoogleFamily) {
      removeGoogleFontPreviewLink(document, GOOGLE_FONT_PREVIEW_LINK_ID);
      setPreviewState(IDLE_PREVIEW);
      return;
    }

    let cancelled = false;
    setPreviewState({
      status: "loading",
      family: parsedGoogleFamily,
      message: `Checking Google Font: ${parsedGoogleFamily}…`,
    });

    const timerId = window.setTimeout(() => {
      void loadAndVerifyGoogleFontPreview({
        doc: document,
        family: parsedGoogleFamily,
        linkId: GOOGLE_FONT_PREVIEW_LINK_ID,
        isStale: () => cancelled,
      }).then((result) => {
        if (cancelled || result.status === "stale") return;
        if (result.ok) {
          setPreviewState({
            status: "loaded",
            family: parsedGoogleFamily,
            message: result.usedFallback
              ? `Previewing Google Font: ${parsedGoogleFamily} (default weight)`
              : `Previewing Google Font: ${parsedGoogleFamily}`,
          });
          return;
        }
        setPreviewState({
          status: "error",
          family: parsedGoogleFamily,
          message:
            result.reason === "mismatch"
              ? `Google Fonts did not return a matching font face for "${parsedGoogleFamily}".`
              : `Could not load "${parsedGoogleFamily}" from Google Fonts. Check the URL or your connection.`,
        });
      });
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      removeGoogleFontPreviewLink(document, GOOGLE_FONT_PREVIEW_LINK_ID);
    };
  }, [open, parsedGoogleFamily]);

  const googleVerified =
    Boolean(parsedGoogleFamily) &&
    previewState.status === "loaded" &&
    previewState.family === parsedGoogleFamily;
  const googleLoading =
    Boolean(parsedGoogleFamily) &&
    (previewState.status === "idle" ||
      (previewState.status === "loading" &&
        previewState.family === parsedGoogleFamily));
  const googleError =
    Boolean(parsedGoogleFamily) &&
    previewState.status === "error" &&
    previewState.family === parsedGoogleFamily;

  const canAdd = parsedGoogleFamily ? googleVerified : valid;
  const activeErrorMessage = showError
    ? "Enter a valid Google Fonts URL or installed family name."
    : googleError
      ? previewState.message
      : "";
  const previewFontFamily = googleVerified
    ? parsedGoogleFamily
    : localPreviewFamily;

  const handleSubmit = () => {
    if (!canAdd) return;
    onAdd();
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed! inset-0! z-[31000]! bg-black/50!" />

        <Dialog.Content
          className="rensaku-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[31001]! grid! w-[min(460px,calc(100vw-32px))]! max-h-[calc(100vh-32px)]! -translate-x-1/2! -translate-y-1/2! gap-5! overflow-x-hidden! overflow-y-auto! rounded-lg! border! border-[var(--border)]! bg-[var(--bg)]! p-[26px]! text-[var(--text)]! shadow-lg! focus:outline-none!"
          aria-describedby="add-font-description"
        >
          <header className="flex flex-col gap-2 text-left">
            <div className="flex items-center justify-between gap-3">
              <Dialog.Title className="m-0 text-lg leading-none font-semibold">
                Add Font
              </Dialog.Title>

              <a
                href="https://fonts.google.com/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex cursor-pointer items-center gap-1 text-xs whitespace-nowrap text-[var(--muted)] no-underline hover:text-[var(--text)] hover:underline"
              >
                Open Google Fonts
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <Dialog.Description id="add-font-description" className="sr-only">
              Add a Google Font using its specimen URL or an installed font
              family name.
            </Dialog.Description>
          </header>

          <div className="space-y-5">
            <label className="grid min-w-0 gap-2">
              <span className="text-sm font-medium text-[var(--text)]">
                Google Font URL or family name
              </span>

              <input
                autoFocus
                value={value}
                aria-invalid={activeErrorMessage ? true : undefined}
                className="h-9! min-h-9! w-full! min-w-0! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-3! py-1! text-sm! text-[var(--text)]! shadow-sm! outline-none! placeholder:text-[var(--muted)]! hover:border-[var(--border-strong)]! focus:border-[var(--accent)]! focus:ring-[3px]! focus:ring-[color-mix(in_srgb,var(--accent)_50%,transparent)]! aria-invalid:border-[var(--danger)]! aria-invalid:focus:border-[var(--danger)]! aria-invalid:focus:ring-[color-mix(in_srgb,var(--danger)_35%,transparent)]!"
                onChange={(event) => onValueChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && canAdd) {
                    event.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder="Google Fonts URL or installed family name"
              />

              {activeErrorMessage ? (
                <p
                  className="m-0 text-xs leading-4 text-[var(--danger)]"
                  aria-live="polite"
                >
                  {activeErrorMessage}
                </p>
              ) : googleLoading ? (
                <p
                  className="m-0 inline-flex items-center gap-1.5 text-xs leading-4 text-[var(--muted)]"
                  aria-live="polite"
                >
                  <LoaderCircle
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 animate-spin"
                  />
                  {previewState.message ||
                    `Checking Google Font: ${parsedGoogleFamily}…`}
                </p>
              ) : googleVerified ? (
                <p
                  className="m-0 text-xs leading-4 text-[var(--muted)]"
                  aria-live="polite"
                >
                  {previewState.message}
                </p>
              ) : localPreviewFamily ? (
                <p
                  className="m-0 text-xs leading-4 text-[var(--muted)]"
                  aria-live="polite"
                >
                  Installed local font: {localPreviewFamily}
                </p>
              ) : null}
            </label>

            <div className="rounded-md border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface)_20%,transparent)] px-4 py-[16.25px]">
              <p className="mt-0 mb-2 text-xs font-medium text-[var(--muted)]">
                Preview
              </p>

              <p
                className="m-0 text-2xl leading-tight font-semibold text-[var(--text)]"
                style={
                  previewFontFamily
                    ? { fontFamily: formatCssFontStack(previewFontFamily) }
                    : undefined
                }
              >
                Aa The quick brown fox
              </p>

              <p
                className="mt-2 mb-0 text-sm text-[var(--muted)]"
                style={
                  previewFontFamily
                    ? { fontFamily: formatCssFontStack(previewFontFamily) }
                    : undefined
                }
              >
                Jujutsu Kaisen - Hidden Inventory
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Add Font actions"
            className="relative flex flex-row justify-end gap-2 pt-[2px] before:absolute before:top-[-8px] before:right-0 before:left-0 before:h-px before:bg-[var(--border)] before:content-['']"
          >
            <button
              type="button"
              className={`${actionButton} border-[var(--border)]! bg-[var(--surface)]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]!`}
              onClick={onCancel}
            >
              Cancel
            </button>

            <button
              type="button"
              className={`${actionButton} border-[var(--accent)]! bg-[var(--accent)]! text-[var(--on-accent)]! hover:border-[var(--accent-hover)]! hover:bg-[var(--accent-hover)]! disabled:border-[var(--disabled-border)]! disabled:bg-[var(--disabled-bg)]! disabled:text-[var(--disabled-text)]!`}
              disabled={!canAdd}
              onClick={handleSubmit}
            >
              Add
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

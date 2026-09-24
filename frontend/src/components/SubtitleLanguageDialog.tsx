import * as Dialog from "@radix-ui/react-dialog";
import { PolishedSelect } from "./PolishedSelect";

const languageOptions = [
  { value: "en", label: "English (en)" },
  { value: "ja", label: "Japanese (ja)" },
  { value: "hi", label: "Hindi (hi)" },
  { value: "es", label: "Spanish (es)" },
  { value: "fr", label: "French (fr)" },
  { value: "de", label: "German (de)" },
  { value: "pt", label: "Portuguese (pt)" },
  { value: "ar", label: "Arabic (ar)" },
  { value: "zh", label: "Chinese (zh)" },
  { value: "ko", label: "Korean (ko)" },
  { value: "und", label: "Unknown (und)" },
  { value: "custom", label: "Custom language code" },
];

export function SubtitleLanguageDialog({
  open,
  mode,
  subtitleOnly,
  matched,
  unmatched,
  language,
  customLanguage,
  onLanguageChange,
  onCustomLanguageChange,
  onOpenChange,
  onIgnore,
  onKeep,
  onConfirm,
}: {
  open: boolean;
  mode: "detected" | "selected";
  subtitleOnly: boolean;
  matched: number;
  unmatched: number;
  language: string;
  customLanguage: string;
  onLanguageChange: (value: string) => void;
  onCustomLanguageChange: (value: string) => void;
  onOpenChange: (open: boolean) => void;
  onIgnore: () => void;
  onKeep: () => void;
  onConfirm: () => void;
}) {
  const resolvedLanguage =
    language === "custom" ? customLanguage.trim().toLowerCase() : language;
  const validLanguage = /^[a-z]{2,3}(?:-[a-z]{2})?$/.test(resolvedLanguage);
  const detectedMode = mode === "detected";
  const primaryActionLabel = detectedMode ? "Apply language" : "Add subtitles";
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="aniloom-dialog-overlay fixed! inset-0! z-[20000]! bg-black/50!" />
        <Dialog.Content
          className="aniloom-dialog-content base-color-dialog-canvas fixed! top-1/2! left-1/2! z-[20002]! w-[min(460px,calc(100vw-40px))]! -translate-x-1/2! -translate-y-1/2! rounded-[10px]! border! border-[var(--border)]! bg-[var(--bg)]! p-6! text-[var(--text)]! shadow-[0_24px_80px_rgb(0_0_0/58%)]! outline-none!"
          aria-describedby="subtitle-language-description"
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
        >
          <Dialog.Title className="m-0! text-[20px]! font-semibold!">
            {detectedMode ? "Detected subtitle files" : "Add subtitle files"}
          </Dialog.Title>
          <Dialog.Description
            id="subtitle-language-description"
            className="mt-2! mb-0! text-[12.5px]! leading-5! text-[var(--muted)]!"
          >
            {subtitleOnly
              ? `${matched} subtitle file${matched === 1 ? "" : "s"} found.`
              : `${matched} subtitle file${matched === 1 ? "" : "s"} matched to loaded videos${unmatched ? `; ${unmatched} left unmatched` : ""}.`}
            {detectedMode
              ? " Choose whether to ignore them, keep them as detected, or apply a fallback language."
              : " Confirm to attach them to the loaded videos."}
          </Dialog.Description>
          <div className="mt-5! grid! gap-2!">
            <label className="text-[12px]! font-[600]! text-[var(--secondary)]!">
              Language for subtitles without a language code
            </label>
            <PolishedSelect
              value={language}
              options={languageOptions}
              onChange={onLanguageChange}
            />
            {language === "custom" ? (
              <input
                className="h-8! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-2.5! text-[12.5px]! text-[var(--text)]! outline-none! focus:border-[var(--accent)]!"
                value={customLanguage}
                placeholder="Example: en-US"
                aria-invalid={!validLanguage || undefined}
                onChange={(event) => onCustomLanguageChange(event.target.value)}
              />
            ) : null}
            <small className="text-[11px]! leading-4! text-[var(--muted)]!">
              Existing language codes and forced, default, or SDH flags will be
              preserved.
            </small>
          </div>
          <div className="mt-6! flex! justify-end! gap-2.5!">
            {detectedMode ? (
              <>
                <button
                  type="button"
                  className="h-8! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-3! text-[12.5px]! text-[var(--text)]!"
                  onClick={onIgnore}
                >
                  Ignore subtitles
                </button>
                <button
                  type="button"
                  className="h-8! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-3! text-[12.5px]! text-[var(--text)]!"
                  onClick={onKeep}
                >
                  Keep as detected
                </button>
              </>
            ) : (
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="h-8! rounded-md! border! border-[var(--border)]! bg-[var(--surface)]! px-3! text-[12.5px]! text-[var(--text)]!"
                >
                  Cancel
                </button>
              </Dialog.Close>
            )}
            <button
              type="button"
              className="h-8! rounded-md! border! border-[var(--accent)]! bg-[var(--accent)]! px-3! text-[12.5px]! font-[600]! text-[var(--on-accent)]! disabled:opacity-50!"
              disabled={!validLanguage}
              onClick={onConfirm}
            >
              {primaryActionLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

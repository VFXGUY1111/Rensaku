import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import { useRef, useState } from "react";
import {
  Activity,
  Database,
  Info,
  Save,
  RotateCcw,
  SlidersHorizontal,
  Tags,
  X,
} from "lucide-react";
import { SourceStatusTab, type SourceStatusItem } from "./SourceStatusTab";
import { AboutSettingsTab } from "./settings/AboutSettingsTab";
import { GeneralSettingsTab } from "./settings/GeneralSettingsTab";
import { NamingSettingsTab } from "./settings/NamingSettingsTab";
import { ProviderSettingsTab } from "./settings/ProviderSettingsTab";
import type {
  AccentChoice,
  AppConfig,
  CredentialItem,
  CredentialKey,
  FormatChoice,
  SettingsTab,
} from "../types/settings";

type Props = {
  open: boolean;
  tab: SettingsTab;
  draft: AppConfig;
  addedFonts: string[];
  customNaming: string;
  format: string;
  templatePreview: string;
  folderPreviewTitle: string;
  folderPreviewSeason: number;
  folderPreviewProvider: string;
  folderPreviewFilename: string;
  customTemplateValid: boolean;
  specialFormat: string;
  specialCustomNaming: string;
  specialTemplatePreview: string;
  specialTemplateValid: boolean;
  movieFormat: string;
  movieCustomNaming: string;
  movieTemplatePreview: string;
  movieTemplateValid: boolean;
  quotes: boolean;
  useFullMetadataTitle: boolean;
  valid: Record<string, string>;
  credentialItems: CredentialItem[];
  accentChoices: AccentChoice[];
  bundledFontChoices: string[];
  formats: FormatChoice[];
  sources: SourceStatusItem[];
  checkingSources: boolean;
  dirty: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onTabChange: (tab: SettingsTab) => void;
  onDraftChange: (draft: AppConfig) => void;
  onOpenAddFont: () => void;
  onRemoveFont: (font: string) => void;
  version: string;
  updateState: import("../types/updates").UpdateCheckState;
  updateMessage: string;
  onCheckUpdates: () => void;
  onViewUpdate?: () => void;
  settingsDataBusy: boolean;
  onResetDefaults: () => void;
  onExportSettings: () => void;
  onRestoreSettings: () => void;
  onOpenConfigFolder: () => void;
  diagnostics: Array<{
    id: string;
    timestamp: string;
    operation: string;
    reason: string;
  }>;
  onCopyDiagnostics: () => void;
  onExportDiagnostics: () => void;
  onClearDiagnostics: () => void;
  onVersionClick: () => void;
  onFormatChange: (format: string) => void;
  onCustomNamingChange: (value: string) => void;
  onResetCustomNaming: () => void;
  onSpecialFormatChange: (format: string) => void;
  onSpecialCustomNamingChange: (value: string) => void;
  onResetSpecialCustomNaming: () => void;
  onMovieFormatChange: (format: string) => void;
  onMovieCustomNamingChange: (value: string) => void;
  onResetMovieCustomNaming: () => void;
  onQuotesChange: (checked: boolean) => void;
  onUseFullMetadataTitleChange: (checked: boolean) => void;
  onValidate: (key: CredentialKey) => void;
  focusCredential: CredentialKey | null;
  aniDBPasswordSaved: boolean;
  onForgetAniDBPassword: () => void;
  onCheckAllSources: () => void;
  onCancel: () => void;
  onSave: () => void;
};
const subtitles: Record<SettingsTab, string> = {
  general: "Choose the appearance, typography and sound feedback.",
  naming: "Configure filename presets and custom templates.",
  providers: "Manage credentials for metadata providers.",
  status: "Check metadata services, credentials and response latency.",
  about: "Application information, version and update status.",
};
const tabs: [SettingsTab, typeof SlidersHorizontal][] = [
  ["general", SlidersHorizontal],
  ["naming", Tags],
  ["providers", Database],
  ["status", Activity],
  ["about", Info],
];
const button =
  "inline-flex h-8 min-h-8 min-w-[90px] items-center justify-center gap-[7px] rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-[550] text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-60";
export function SettingsDialog(p: Props) {
  const dialogBoundaryRef = useRef<HTMLDivElement>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  return (
    <Dialog.Root open={p.open} onOpenChange={p.onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="rensaku-dialog-overlay fixed inset-0 z-[10000] bg-black/50" />
        <Dialog.Content
          ref={dialogBoundaryRef}
          className="rensaku-dialog-content settings-dialog-content fixed top-1/2 left-1/2 z-[10002] grid h-[min(620px,calc(100vh-36px))] w-[min(760px,calc(100vw-36px))] -translate-x-1/2 -translate-y-1/2 grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--panel)] text-[var(--text)] shadow-[0_28px_90px_rgb(0_0_0/58%)] focus:outline-none max-[720px]:h-[calc(100vh-20px)] max-[720px]:w-[calc(100vw-20px)]"
        >
          <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 px-5 pt-4 pb-4">
            <div>
              <Dialog.Title className="m-0 text-[19px] font-[650]">
                Settings
              </Dialog.Title>
              <Dialog.Description className="mt-[3px] mb-0 text-[11.5px] leading-[1.45] text-[var(--muted)]">
                {subtitles[p.tab]}
              </Dialog.Description>
            </div>
            <button
              type="button"
              className="grid h-[30px]! min-h-[30px]! w-[30px]! min-w-[30px]! place-items-center! border-transparent! bg-transparent! p-0!"
              aria-label="Close settings"
              onClick={p.onCancel}
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <Tabs.Root
            value={p.tab}
            onValueChange={(v) => p.onTabChange(v as SettingsTab)}
            className="contents"
          >
            <Tabs.List
              className="flex items-end gap-0 border-b border-[var(--border)] px-5"
              aria-label="Settings sections"
            >
              {tabs.map(([tab, Icon]) => (
                <Tabs.Trigger
                  key={tab}
                  value={tab}
                  className="relative! mb-[-1px]! inline-flex! h-[34px]! min-h-[34px]! min-w-[82px]! items-center! justify-center! gap-[7px]! rounded-none! border-0! border-b-2! border-b-transparent! bg-transparent! px-3! py-0! text-[11.5px]! font-[550]! capitalize! text-[var(--muted)]! shadow-none! hover:border-b-transparent! hover:text-[var(--text)]! active:transform-none! data-[state=inactive]:hover:rounded-t-md! data-[state=inactive]:hover:bg-[var(--surface-hover)]! [&_svg]:transition-transform! [&_svg]:duration-150! hover:[&_svg]:-translate-y-px! hover:[&_svg]:-rotate-[5deg]! hover:[&_svg]:scale-[1.08]! data-[state=active]:border-b-[var(--accent)]! data-[state=active]:bg-transparent! data-[state=active]:text-[var(--text)]! data-[state=active]:shadow-none! data-[state=active]:hover:rounded-t-md! data-[state=active]:hover:bg-[var(--surface-hover)]!"
                >
                  <Icon className="h-3.5! w-3.5!" />
                  {tab}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <div className="settings-dialog-body min-h-0 overflow-y-auto overflow-x-hidden bg-[var(--panel)] px-5 py-[18px] [scrollbar-gutter:stable]">
              {p.tab === "general" && (
                <GeneralSettingsTab
                  draft={p.draft}
                  fonts={[...p.bundledFontChoices, ...p.addedFonts]}
                  accents={p.accentChoices}
                  onChange={p.onDraftChange}
                  addedFonts={p.addedFonts}
                  onAddFont={p.onOpenAddFont}
                  onRemoveFont={p.onRemoveFont}
                  selectCollisionBoundary={dialogBoundaryRef.current}
                />
              )}
              {p.tab === "naming" && (
                <NamingSettingsTab
                  format={p.format}
                  formats={p.formats}
                  customNaming={p.customNaming}
                  preview={p.templatePreview}
                  folderPreviewTitle={p.folderPreviewTitle}
                  folderPreviewSeason={p.folderPreviewSeason}
                  folderPreviewProvider={p.folderPreviewProvider}
                  folderPreviewFilename={p.folderPreviewFilename}
                  customTemplateValid={p.customTemplateValid}
                  specialFormat={p.specialFormat}
                  specialCustomNaming={p.specialCustomNaming}
                  specialPreview={p.specialTemplatePreview}
                  specialTemplateValid={p.specialTemplateValid}
                  movieFormat={p.movieFormat}
                  movieCustomNaming={p.movieCustomNaming}
                  moviePreview={p.movieTemplatePreview}
                  movieTemplateValid={p.movieTemplateValid}
                  quotes={p.quotes}
                  useFullMetadataTitle={p.useFullMetadataTitle}
                  folderOrganizationEnabled={p.draft.folderOrganizationEnabled}
                  folderOrganizationTemplate={
                    p.draft.folderOrganizationTemplate
                  }
                  onFolderOrganizationEnabledChange={(checked) =>
                    p.onDraftChange({
                      ...p.draft,
                      folderOrganizationEnabled: checked,
                    })
                  }
                  onFolderOrganizationTemplateChange={(value) =>
                    p.onDraftChange({
                      ...p.draft,
                      folderOrganizationTemplate: value,
                    })
                  }
                  onFormatChange={p.onFormatChange}
                  onCustomNamingChange={p.onCustomNamingChange}
                  onResetCustomNaming={p.onResetCustomNaming}
                  onSpecialFormatChange={p.onSpecialFormatChange}
                  onSpecialCustomNamingChange={p.onSpecialCustomNamingChange}
                  onResetSpecialCustomNaming={p.onResetSpecialCustomNaming}
                  onMovieFormatChange={p.onMovieFormatChange}
                  onMovieCustomNamingChange={p.onMovieCustomNamingChange}
                  onResetMovieCustomNaming={p.onResetMovieCustomNaming}
                  onQuotesChange={p.onQuotesChange}
                  onUseFullMetadataTitleChange={p.onUseFullMetadataTitleChange}
                />
              )}
              {p.tab === "providers" && (
                <ProviderSettingsTab
                  draft={p.draft}
                  items={p.credentialItems}
                  valid={p.valid}
                  onChange={p.onDraftChange}
                  onValidate={p.onValidate}
                  focusCredential={p.focusCredential}
                  aniDBPasswordSaved={p.aniDBPasswordSaved}
                  onForgetAniDBPassword={p.onForgetAniDBPassword}
                  selectCollisionBoundary={dialogBoundaryRef.current}
                />
              )}
              {p.tab === "status" && (
                <SourceStatusTab
                  sources={p.sources}
                  checking={p.checkingSources}
                  onCheckAll={p.onCheckAllSources}
                />
              )}
              {p.tab === "about" && (
                <AboutSettingsTab
                  version={p.version}
                  updateState={p.updateState}
                  updateMessage={p.updateMessage}
                  onCheckUpdates={p.onCheckUpdates}
                  onViewUpdate={p.onViewUpdate}
                  settingsDataBusy={p.settingsDataBusy}
                  onExportSettings={p.onExportSettings}
                  onRestoreSettings={p.onRestoreSettings}
                  onOpenConfigFolder={p.onOpenConfigFolder}
                  diagnostics={p.diagnostics}
                  onCopyDiagnostics={p.onCopyDiagnostics}
                  onExportDiagnostics={p.onExportDiagnostics}
                  onClearDiagnostics={p.onClearDiagnostics}
                  onVersionClick={p.onVersionClick}
                />
              )}
            </div>
          </Tabs.Root>
          <div
            role="group"
            aria-label="Settings actions"
            className="flex items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--panel)] px-5 py-2.5"
          >
            {(p.tab === "status" || p.tab === "about") && !p.dirty ? (
              <button
                type="button"
                className={`${button} border-[var(--accent)]! bg-[var(--accent)]! text-[var(--on-accent)]!`}
                onClick={p.onCancel}
              >
                Close
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={`${button} mr-auto`}
                  disabled={p.busy}
                  onClick={() => setResetConfirmOpen(true)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset to Defaults
                </button>
                <button type="button" className={button} onClick={p.onCancel}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={`${button} border-[var(--accent)]! bg-[var(--accent)]! text-[var(--on-accent)]!`}
                  disabled={p.busy}
                  onClick={p.onSave}
                >
                  <Save className="h-3.5 w-3.5" />
                  {p.busy ? "Saving..." : "Save Changes"}
                </button>
              </>
            )}
          </div>
        </Dialog.Content>
        <Dialog.Root open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="rensaku-dialog-overlay fixed inset-0 z-[10010] bg-black/50" />
            <Dialog.Content className="rensaku-dialog-content fixed top-1/2 left-1/2 z-[10012] w-[min(420px,calc(100vw-36px))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[0_28px_90px_rgb(0_0_0/58%)] focus:outline-none">
              <Dialog.Title className="m-0 text-base font-[650]">
                Reset settings to defaults?
              </Dialog.Title>
              <Dialog.Description className="mt-2 text-[11.5px] leading-5 text-[var(--muted)]">
                Appearance, naming, sound, updates, and the default provider
                will reset. Provider credentials, the saved AniDB password, and
                added fonts will be kept. Save Changes is required to apply the
                reset.
              </Dialog.Description>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  className={button}
                  onClick={() => setResetConfirmOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={`${button} border-[var(--accent)]! bg-[var(--accent)]! text-[var(--on-accent)]!`}
                  onClick={() => {
                    p.onResetDefaults();
                    setResetConfirmOpen(false);
                  }}
                >
                  Reset
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

import { ExternalLink, LoaderCircle, Search } from "lucide-react";
import { PolishedSelect, type SelectOption } from "./PolishedSelect";
import { SelectedMetadataPreview } from "./SelectedMetadataPreview";
import { ProviderInfoPopover } from "./ProviderInfoPopover";
import {
  supportsEpisodeTitles,
  type ProviderSelectOption,
} from "../types/providers";
import type { Hit } from "../types/metadata";
import { formatElapsedDuration } from "../utils/duration";
import { isShowDetailsSupportedForHit } from "../utils/showDetails.js";

import type { CredentialKey } from "../types/settings";
type ProviderOption = SelectOption & ProviderSelectOption;

type SidebarMetadataControlsProps = {
  title: string;
  provider: ProviderOption;
  providers: ProviderOption[];
  hits: Hit[];
  searchResult: string;
  selectedHit: Hit | null;
  focusedSeason?: number;
  focusedEpisodeGroupId?: string;
  tmdbCredentialEpoch?: number;
  malCredentialEpoch?: number;
  tvdbCredentialEpoch?: number;
  omdbCredentialEpoch?: number;
  anidbCredentialEpoch?: number;
  applyingHit: Hit | null;
  loadingTitles: boolean;
  loadingElapsedSeconds: number;
  hasRows: boolean;
  onTitleChange: (title: string) => void;
  onTitleBlur: () => void;
  onProviderChange: (name: string) => void;
  onSearch: () => void;
  onOpenProviderSettings: (credential: CredentialKey) => void;
  onSelectedMetadataChange: (id: string) => void;
  loadTitlesTitle?: string;
  onLoadTitles: () => void;
  onNextEpisode: () => void;
};

const fieldClass =
  "grid min-w-0 w-full gap-[6px] text-[12px] font-[540] text-[var(--secondary)]";
const controlClass =
  "box-border! h-[31px]! min-h-[31px]! min-w-0! rounded-[5px]! border! border-[var(--border)]! bg-[var(--surface)]! px-[9px]! py-[4px]! text-[12.5px]! leading-[1.2]! text-[var(--text)]! hover:border-[var(--border-strong)]! hover:bg-[var(--surface-hover)]! focus-visible:border-[var(--accent)]! focus-visible:outline-none! focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]! disabled:cursor-not-allowed! disabled:border-[var(--disabled-border)]! disabled:bg-[var(--disabled-bg)]! disabled:text-[var(--disabled-text)]!";
const buttonClass = `${controlClass} inline-flex! items-center! justify-center! gap-[7px]! font-[600]! [&_svg]:h-[14px]! [&_svg]:w-[14px]!`;
const primaryClass = `${buttonClass} [&&]:border-[var(--accent)]! [&&]:bg-[var(--accent)]! [&&]:text-[var(--on-accent)]! [&&]:hover:border-[var(--accent-hover)]! [&&]:hover:bg-[var(--accent-hover)]! [&&]:disabled:border-[var(--disabled-border)]! [&&]:disabled:bg-[var(--disabled-bg)]! [&&]:disabled:text-[var(--disabled-text)]!`;

export function SidebarMetadataControls({
  title,
  provider,
  providers,
  hits,
  searchResult,
  selectedHit,
  focusedSeason = 0,
  focusedEpisodeGroupId = "",
  tmdbCredentialEpoch = 0,
  malCredentialEpoch = 0,
  tvdbCredentialEpoch = 0,
  omdbCredentialEpoch = 0,
  anidbCredentialEpoch = 0,
  applyingHit,
  loadingTitles,
  loadingElapsedSeconds,
  hasRows,
  onTitleChange,
  onTitleBlur,
  onProviderChange,
  onSearch,
  onOpenProviderSettings,
  onSelectedMetadataChange,
  loadTitlesTitle,
  onLoadTitles,
  onNextEpisode,
}: SidebarMetadataControlsProps) {
  const episodeTitlesSupported = Boolean(
    selectedHit &&
    supportsEpisodeTitles(provider.capabilities, selectedHit.mediaType),
  );

  return (
    <>
      <label className={fieldClass}>
        <span className="text-[var(--secondary)]">Title</span>
        <input
          className={`${controlClass} w-full! px-[13px]!`}
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
          onBlur={onTitleBlur}
          placeholder="Enter show or movie title"
        />
      </label>
      <div className={fieldClass}>
        <span className="text-[var(--secondary)]">Metadata source</span>
        <PolishedSelect
          value={provider.value}
          className="provider-radix-select"
          contentClassName="provider-select-content main-provider-select-content"
          options={providers}
          onChange={onProviderChange}
          triggerAccessory={
            <ProviderInfoPopover
              provider={provider}
              onConfigure={
                provider.credential
                  ? () =>
                      onOpenProviderSettings(
                        provider.credential! as CredentialKey,
                      )
                  : undefined
              }
            />
          }
        />
      </div>
      <div className="grid w-full min-w-0 grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-stretch gap-[10px] has-[>button:only-child]:grid-cols-1">
        <button
          className={`${primaryClass} w-full! min-w-0! whitespace-nowrap! px-[10px]! [&_svg]:h-[18px]! [&_svg]:w-[18px]! [&_svg]:shrink-0! [&_svg]:stroke-[2.4]!`}
          disabled={!title.trim()}
          onClick={onSearch}
        >
          <Search />
          Search metadata
        </button>
        {provider.credential && (
          <button
            className={`${buttonClass} w-full! min-w-0! whitespace-nowrap! px-[10px]!`}
            onClick={() =>
              onOpenProviderSettings(provider.credential! as CredentialKey)
            }
          >
            Provider key
          </button>
        )}
      </div>
      <SelectedMetadataPreview
        hits={hits}
        disabled={!hits.length || Boolean(applyingHit)}
        value={searchResult}
        selectedHit={selectedHit}
        applyingHit={applyingHit}
        supportsShowDetails={isShowDetailsSupportedForHit(
          selectedHit,
          providers,
        )}
        focusedSeason={focusedSeason}
        focusedEpisodeGroupId={focusedEpisodeGroupId}
        tmdbCredentialEpoch={tmdbCredentialEpoch}
        malCredentialEpoch={malCredentialEpoch}
        tvdbCredentialEpoch={tvdbCredentialEpoch}
        omdbCredentialEpoch={omdbCredentialEpoch}
        anidbCredentialEpoch={anidbCredentialEpoch}
        onOpenProviderSettings={onOpenProviderSettings}
        onChange={onSelectedMetadataChange}
      />
      <div className="flex w-full min-w-0 items-stretch gap-[7px]">
        <button
          className={`${primaryClass} min-w-0! flex-1! whitespace-nowrap! px-[8px]! text-[11.5px]!`}
          disabled={
            !episodeTitlesSupported ||
            !hasRows ||
            Boolean(applyingHit) ||
            loadingTitles
          }
          title={
            selectedHit?.provider === "MyAnimeList"
              ? `${loadTitlesTitle ? `${loadTitlesTitle} ` : ""}Uses a verified TVmaze fallback because the official MyAnimeList API does not provide episode titles`
              : selectedHit?.provider === "AniDB"
                ? `${loadTitlesTitle ? `${loadTitlesTitle} ` : ""}AniDB episode titles use authenticated UDP and are cached after the first paced load`
                : loadTitlesTitle
          }
          onClick={onLoadTitles}
        >
          {loadingTitles ? (
            <>
              <LoaderCircle className="animate-spin" />
              {`Loading... ${formatElapsedDuration(loadingElapsedSeconds)}`}
            </>
          ) : (
            "Load episode titles"
          )}
        </button>
        <button
          className={`${buttonClass} min-w-0! flex-1!`}
          disabled={!title.trim()}
          onClick={onNextEpisode}
        >
          <ExternalLink />
          Next Episode
        </button>
      </div>
    </>
  );
}

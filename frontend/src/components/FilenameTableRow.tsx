import { Fragment, useLayoutEffect, useState } from "react";
import { AlertTriangle, Captions, FolderTree } from "lucide-react";
import { AppCheckbox } from "./AppCheckbox";
import type { FilenameRow } from "../types/filename";

type FilenameTableRowProps = {
  row: FilenameRow;
  index: number;
  showSourceContext: boolean;
  onIncludedChange: (index: number, checked: boolean) => void;
  onEpisodeTitleChange: (index: number, episodeTitle: string) => void;
};

const rowClass =
  "base-color-table-row grid! w-full! min-w-[var(--table-min-width)]! grid-cols-[var(--table-columns)]! items-center! border-b! border-[var(--border)]! bg-[var(--bg)]! text-[12.5px]! text-[var(--text)]! even:bg-[color-mix(in_srgb,var(--surface)_12%,var(--bg))]! hover:bg-[var(--surface-hover)]!";

const cellClass =
  "block! min-w-0! overflow-hidden! px-[8px]! whitespace-nowrap! text-ellipsis!";

const stickyCellClass =
  "sticky! z-[3]! h-full! bg-inherit! after:pointer-events-none! after:absolute! after:inset-x-0! after:bottom-0! after:h-px! after:bg-[var(--border)]!";

const episodeInputClass =
  "box-border! h-[29px]! min-h-[29px]! w-full! min-w-0! overflow-hidden! rounded-[5px]! border! border-transparent! bg-transparent! px-[8px]! py-[4px]! text-[12.5px]! leading-[1.2]! text-[var(--text)]! text-ellipsis! whitespace-nowrap! hover:border-[var(--border)]! hover:bg-[var(--surface-2)]! focus:border-[var(--accent)]! focus:bg-[var(--surface)]! focus:outline-none! focus:shadow-none!";

export function FilenameTableRow({
  row,
  index,
  showSourceContext,
  onIncludedChange,
  onEpisodeTitleChange,
}: FilenameTableRowProps) {
  const resolvedEpisodeTitle = row.episodeTitle || `Episode ${row.episode}`;
  const [episodeTitle, setEpisodeTitle] = useState(resolvedEpisodeTitle);

  useLayoutEffect(() => {
    setEpisodeTitle(resolvedEpisodeTitle);
  }, [resolvedEpisodeTitle, row.fullPath]);

  return (
    <Fragment>
      <div
        className={`${rowClass} ${showSourceContext && row.relativeDirectory ? "min-h-[47px]! py-[3px]!" : "h-[35px]!"}`}
      >
        <span
          className={`${stickyCellClass} left-0! grid! place-items-center!`}
        >
          <AppCheckbox
            checked={row.included}
            label={`Include ${row.original}`}
            onCheckedChange={(checked) => onIncludedChange(index, checked)}
          />
        </span>

        <span
          className={`${cellClass} ${stickyCellClass} left-[var(--table-select-width)]! flex! items-center! border-r! border-[color-mix(in_srgb,var(--border)_85%,transparent)]!`}
        >
          {index + 1}
        </span>

        <span className={cellClass} title={row.original}>
          <span className="flex min-w-0 items-center gap-1.5">
            {row.scanWarning ? (
              <AlertTriangle
                className="h-[13px]! w-[13px]! shrink-0 text-[var(--warning)]!"
                aria-label={row.scanWarning}
              />
            ) : showSourceContext && row.relativeDirectory ? (
              <FolderTree className="h-[13px]! w-[13px]! shrink-0 text-[var(--muted)]!" />
            ) : null}
            <span className="min-w-0 overflow-hidden text-ellipsis">
              {row.original}
            </span>
          </span>
          {showSourceContext && row.relativeDirectory ? (
            <small
              className="block overflow-hidden text-ellipsis text-[10px] text-[var(--muted)]"
              title={row.relativeDirectory}
            >
              {row.relativeDirectory}
            </small>
          ) : null}
        </span>

        <span className="min-w-0! px-[7px]! py-[3px]!">
          {row.subtitleOnly ? (
            <span className="block! px-[8px]! py-[6px]! text-[var(--muted)]!">
              {row.subtitleLanguage || "und"}
              {row.subtitleFlags ? ` · ${row.subtitleFlags}` : ""}
            </span>
          ) : (
            <input
              className={episodeInputClass}
              aria-label={`Episode title ${index + 1}`}
              value={episodeTitle}
              onChange={(event) => setEpisodeTitle(event.currentTarget.value)}
              onBlur={(event) =>
                onEpisodeTitleChange(index, event.currentTarget.value)
              }
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          )}
        </span>

        <span
          className={`${cellClass} w-full! max-w-none! justify-self-stretch! pr-[12px]! pl-[10px]!`}
          title={row.newName}
        >
          {row.newName}
        </span>
      </div>
      {(row.subtitleSidecars || []).map((subtitle) => (
        <div
          key={subtitle.fullPath}
          className="subtitle-sidecar-row grid! h-[31px]! w-full! min-w-[var(--table-min-width)]! grid-cols-[var(--table-columns)]! items-center! border-b! border-[var(--border)]! bg-[color-mix(in_srgb,var(--surface)_18%,var(--bg))]! text-[11.5px]! text-[var(--muted)]!"
        >
          <span className={`${stickyCellClass} left-0!`} />
          <span
            className={`${stickyCellClass} left-[var(--table-select-width)]! flex! h-full! items-center! justify-center! border-r! border-[color-mix(in_srgb,var(--border)_85%,transparent)]!`}
            title="Matched external subtitle"
          >
            <Captions className="h-[13px]! w-[13px]! text-[var(--accent-icon)]!" />
          </span>
          <span className={`${cellClass} pl-[18px]!`} title={subtitle.original}>
            ↳ {subtitle.original}
          </span>
          <span className={cellClass}>
            {subtitle.language || "und"}
            {subtitle.flags ? ` · ${subtitle.flags}` : ""}
          </span>
          <span
            className={`${cellClass} w-full! max-w-none! justify-self-stretch! pr-[12px]! pl-[10px]!`}
            title={subtitle.newName}
          >
            {subtitle.newName}
          </span>
        </div>
      ))}
    </Fragment>
  );
}

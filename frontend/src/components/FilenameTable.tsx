import {
  useMemo,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { FolderOpen } from "lucide-react";
import { AppCheckbox } from "./AppCheckbox";
import { FilenameTableRow } from "./FilenameTableRow";
import type {
  FilenameColumn,
  FilenameColumnWidths,
  FilenameRow,
} from "../types/filename";
import { buildFilenameTableSeasonSections } from "../utils/multiSeasonEpisodes.js";

type FilenameTableProps = {
  rows: FilenameRow[];
  showSourceContext: boolean;
  columnWidths: FilenameColumnWidths;
  allRowsIncluded: boolean;
  someRowsIncluded: boolean;
  onToggleAll: (included: boolean) => void;
  onToggleRow: (index: number, included: boolean) => void;
  onEpisodeTitleChange: (index: number, episodeTitle: string) => void;
  onColumnResize: (
    column: FilenameColumn,
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
  onAddMedia: () => void;
};

const headingClass =
  "relative! flex! h-full! min-w-0! items-center! overflow-visible! border-r! border-[color-mix(in_srgb,var(--border)_85%,transparent)]! px-[8px]! whitespace-nowrap! text-ellipsis! last:border-r-0!";

const stickyHeadingClass = "sticky! z-[7]! bg-[var(--surface-2)]!";

const resizerClass =
  "absolute! top-0! z-[12]! h-full! w-[11px]! cursor-col-resize! touch-none! after:absolute after:top-[6px] after:bottom-[6px] after:left-[5px] after:w-px after:bg-[color-mix(in_srgb,var(--muted)_50%,transparent)] after:transition-[width,background] after:duration-[120ms] hover:after:w-[2px] hover:after:bg-[var(--accent)] [body.resizing-columns_&]:after:w-[2px] [body.resizing-columns_&]:after:bg-[var(--accent)]";

function ColumnResizer({
  column,
  onColumnResize,
  isLast = false,
}: {
  column: FilenameColumn;
  onColumnResize: FilenameTableProps["onColumnResize"];
  isLast?: boolean;
}) {
  return (
    <i
      className={`${resizerClass} ${isLast ? "right-0!" : "right-[-5px]!"}`}
      onPointerDown={(event) => onColumnResize(column, event)}
    />
  );
}

export function FilenameTable({
  rows,
  showSourceContext,
  columnWidths,
  allRowsIncluded,
  someRowsIncluded,
  onToggleAll,
  onToggleRow,
  onEpisodeTitleChange,
  onColumnResize,
  onAddMedia,
}: FilenameTableProps) {
  const hasRows = rows.length > 0;
  const seasonSections = useMemo(
    () => buildFilenameTableSeasonSections(rows),
    [rows],
  );
  const subtitleOnly = hasRows && rows.every((row) => row.subtitleOnly);
  const tableColumns = `${columnWidths.select}px ${columnWidths.number}px ${columnWidths.original}px ${columnWidths.episode}px minmax(${columnWidths.renamed}px, 1fr)`;

  const tableMinimumWidth = Object.values(columnWidths).reduce(
    (total, width) => total + width,
    0,
  );
  const tableStyle = {
    "--table-columns": tableColumns,
    "--table-min-width": `${tableMinimumWidth}px`,
    "--table-select-width": `${columnWidths.select}px`,
    "--wails-drop-target": "drop",
  } as CSSProperties;

  return (
    <div
      className={`app-canvas-bg filename-drop-target grid! min-h-0! min-w-0! grid-rows-[35px_minmax(0,1fr)]! rounded-[7px]! border! border-[var(--border)]! bg-[var(--surface)]! ${
        hasRows
          ? "overflow-auto! [scrollbar-gutter:auto]!"
          : "overflow-hidden! [scrollbar-gutter:auto]!"
      }`}
      style={tableStyle}
      data-filename-table-scroll
    >
      <div
        className={`sticky! top-0! z-[4]! grid! h-[35px]! w-full! grid-cols-[var(--table-columns)]! items-center! border-b! border-[var(--border)]! bg-[var(--surface-2)]! text-[12.5px]! font-[600]! text-[var(--text)]! ${
          hasRows ? "min-w-[var(--table-min-width)]!" : "min-w-0!"
        }`}
      >
        <span
          className={`${stickyHeadingClass} left-0! grid! h-full! place-items-center! p-0!`}
        >
          <AppCheckbox
            checked={
              allRowsIncluded
                ? true
                : someRowsIncluded
                  ? "indeterminate"
                  : false
            }
            disabled={!hasRows}
            label={allRowsIncluded ? "Deselect all files" : "Select all files"}
            onCheckedChange={onToggleAll}
          />
        </span>

        <span
          className={`${headingClass} ${stickyHeadingClass} left-[var(--table-select-width)]!`}
        >
          #
        </span>

        <span className={headingClass}>
          Original
          <ColumnResizer column="original" onColumnResize={onColumnResize} />
        </span>

        <span className={headingClass}>
          {subtitleOnly ? "Language" : "Episode title"}
          <ColumnResizer column="episode" onColumnResize={onColumnResize} />
        </span>

        <span
          className={`${headingClass} w-full! max-w-none! justify-self-stretch! pr-[12px]! pl-[10px]!`}
        >
          Renamed
          <ColumnResizer
            column="renamed"
            onColumnResize={onColumnResize}
            isLast
          />
        </span>
      </div>

      <div
        className={`app-canvas-bg min-h-0! bg-[var(--bg)]! ${
          hasRows
            ? "w-full! min-w-[var(--table-min-width)]!"
            : "h-full! w-full! min-w-0!"
        }`}
      >
        {!hasRows ? (
          <button
            type="button"
            className="drop-empty-state group grid! h-full! min-h-[220px]! w-full! place-content-center! justify-items-center! gap-2! border-0! bg-transparent! p-6! text-[var(--muted)]! focus-visible:outline-none! focus-visible:shadow-[inset_0_0_0_1px_var(--border-strong)]!"
            onClick={onAddMedia}
          >
            <FolderOpen className="h-[52px]! w-[52px]! stroke-[1.15]! transition-colors! duration-150! group-hover:text-[var(--text)]!" />
            <strong className="drop-idle text-[14px]! font-[550]! transition-colors! duration-150! group-hover:text-[var(--text)]!">
              Add media to preview filenames
            </strong>
            <span className="drop-idle text-[12px]!">
              Click to select a folder, or use the menu for video files
            </span>
            <span className="drop-active hidden text-center!">
              <strong className="block! text-[15px]! font-[600]! text-[var(--text)]!">
                Drop folder to scan video files
              </strong>
              <span className="mt-[4px]! block! text-[12px]! font-[450]! text-[var(--muted)]!">
                Files will not be copied or moved
              </span>
            </span>
          </button>
        ) : seasonSections.showDividers ? (
          seasonSections.sections.map((section) => (
            <div
              key={section.key}
              role="group"
              aria-label={`${section.label}, ${section.countLabel}`}
              className="w-full! min-w-[var(--table-min-width)]!"
            >
              <div
                role="presentation"
                draggable={false}
                className="flex! h-[30px]! w-full! min-w-[var(--table-min-width)]! items-center! border-b! border-[var(--border)]! bg-[color-mix(in_srgb,var(--surface-2)_68%,var(--bg))]! select-none!"
              >
                <div className="sticky! left-0! z-[2]! inline-flex! items-center! gap-2! px-[12px]! whitespace-nowrap!">
                  <span
                    aria-hidden="true"
                    className="h-[13px]! w-[2.5px]! shrink-0! rounded-full! bg-[var(--accent)]!"
                  />
                  <strong className="text-[11.5px]! font-[650]! tracking-[0.01em]! text-[var(--text)]!">
                    {section.label}
                  </strong>
                  <span
                    aria-hidden="true"
                    className="text-[11px]! text-[var(--muted)]!"
                  >
                    ·
                  </span>
                  <span className="text-[11px]! font-[500]! text-[var(--muted)]!">
                    {section.countLabel}
                  </span>
                </div>
              </div>
              <div className="w-full! min-w-[var(--table-min-width)]!">
                {section.items.map(({ row, index }) => (
                  <FilenameTableRow
                    key={row.fullPath}
                    row={row}
                    index={index}
                    showSourceContext={showSourceContext}
                    onIncludedChange={onToggleRow}
                    onEpisodeTitleChange={onEpisodeTitleChange}
                  />
                ))}
              </div>
            </div>
          ))
        ) : (
          rows.map((row, index) => (
            <FilenameTableRow
              key={row.fullPath}
              row={row}
              index={index}
              showSourceContext={showSourceContext}
              onIncludedChange={onToggleRow}
              onEpisodeTitleChange={onEpisodeTitleChange}
            />
          ))
        )}
      </div>
    </div>
  );
}

import { memo, type ReactNode, type RefObject } from "react";
import type { CellFormat } from "../engine/types";
import type { GridPoint } from "../grid/model";
import { cellStateLabel, diffText, sameCellState, type ResolvedCellState } from "./cell-state";
import type { FieldWrite, SpreadsheetCellRenderContext, WriteStatus } from "./Spreadsheet";

export type GridCellWriteState = Readonly<{
  status: WriteStatus;
  write: FieldWrite;
  before?: string;
}>;

/**
 * Interaction callbacks for grid cells. The parent hands a stable ref whose
 * `current` is reassigned every render, so memoized cells always invoke the
 * latest closures without their prop identity ever changing.
 */
export interface GridCellHandlers {
  pointerDown(point: GridPoint, event: React.PointerEvent<HTMLDivElement>): void;
  pointerEnter(point: GridPoint): void;
  doubleClick(point: GridPoint): void;
  contextMenu(point: GridPoint, event: React.MouseEvent<HTMLDivElement>): void;
  /** Pressing a boolean cell's checkbox: selects the cell without starting a drag. */
  checkboxDown(point: GridPoint, event: React.PointerEvent<HTMLElement>): void;
  checkboxClick(point: GridPoint, event: React.MouseEvent<HTMLElement>): void;
  /** The arrow of a cell with options was pressed. */
  openOptions(point: GridPoint): void;
  badgeClick(address: string, writeState: GridCellWriteState, event: React.MouseEvent<HTMLButtonElement>): void;
}

export interface GridCellProps {
  address: string;
  row: number;
  column: number;
  /** Formatted display text (the `value` the cell paints). */
  display: string;
  /**
   * Boolean state for a `boolean`-typed column: paints a checkbox instead of
   * the literal text, dashed for `null` (nothing recorded). Undefined keeps the
   * plain text rendering.
   */
  booleanValue?: boolean | null;
  /** The checkbox can be ticked; otherwise it only shows the value. */
  booleanEditable?: boolean;
  /** Whether the raw input is a formula (drives the `formula-value` class). */
  isFormula: boolean;
  selected: boolean;
  active: boolean;
  loading: boolean;
  /** Precomputed className — built by the parent from the same flags as before. */
  className: string;
  /** Annotation tooltip text (`author: text`), undefined when unannotated. */
  title?: string;
  /** Resolved format (base merged with any conditional format). */
  format?: Partial<CellFormat>;
  /**
   * Pixels of empty neighbouring cells the display text may overflow into
   * (Excel-style text spill). `left`/`right` are the extra widths per side;
   * the span clips itself so it never paints over a populated cell.
   */
  overflow?: Readonly<{ left: number; right: number }>;
  field?: SpreadsheetCellRenderContext["field"];
  writeState?: GridCellWriteState;
  /** COMP-02.3: resolved cell state; the class is already folded into `className`. */
  cellState?: ResolvedCellState;
  renderCell?(context: SpreadsheetCellRenderContext): ReactNode | undefined;
  /** Draw the arrow that opens the cell's list of options. */
  optionsToggle?: boolean;
  handlers: RefObject<GridCellHandlers>;
  left: number | string;
  top: number | string;
  width: number;
  height: number;
}

function sameFormat(a?: Partial<CellFormat>, b?: Partial<CellFormat>): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.numberFormat === b.numberFormat
    && a.background === b.background
    && a.foreground === b.foreground
    && a.fontWeight === b.fontWeight
    && a.horizontalAlign === b.horizontalAlign;
}

/**
 * One grid cell. Memoized so scroll/selection renders only repaint cells whose
 * inputs actually changed; interaction goes through the `handlers` ref so the
 * memo is not defeated by fresh closures each parent render.
 */
export const GridCell = memo(function GridCell(props: GridCellProps) {
  const { address, row, column, display, booleanValue, booleanEditable = false, isFormula, selected, active, loading, className, title, format, field, overflow, writeState, cellState, renderCell, optionsToggle, handlers, left, top, width, height } = props;
  const point: GridPoint = { row, column };
  const defaultContent = booleanValue === undefined ? <span
    className={`${isFormula ? "formula-value" : ""}${display.includes("\n") ? " multiline" : ""}`}
    style={overflow ? { marginLeft: -overflow.left, maxWidth: `calc(100% + ${overflow.left + overflow.right}px)`, textOverflow: "clip" } : undefined}
  >{display}</span> : (
    // biome-ignore lint/a11y/useSemanticElements: the grid is one tab stop and owns the keyboard; a native input would take focus (and Space) from it
    <span
      className="cell-boolean"
      data-boolean={booleanValue === null ? "unset" : String(booleanValue)}
      role="checkbox"
      tabIndex={-1}
      aria-checked={booleanValue === true}
      aria-readonly={!booleanEditable}
      aria-label={`${field?.label ?? "Value"}${booleanValue === null ? ", not set" : ""}`}
      {...(booleanEditable ? {
        onPointerDown: (event: React.PointerEvent<HTMLElement>) => handlers.current?.checkboxDown(point, event),
        // Keeps focus on the grid, which handles the keyboard.
        onMouseDown: (event: React.MouseEvent<HTMLElement>) => event.preventDefault(),
        onClick: (event: React.MouseEvent<HTMLElement>) => handlers.current?.checkboxClick(point, event),
        onDoubleClick: (event: React.MouseEvent<HTMLElement>) => event.stopPropagation(),
      } : undefined)}
    >{booleanValue ? "✓" : ""}</span>
  );
  const context: SpreadsheetCellRenderContext = { address, point, display, field, selected, active, loading, defaultContent };
  const stateTitle = cellState?.state === "diff" ? diffText(cellState) : cellStateLabel(cellState);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the click is only the arrow's; Enter on the focused grid opens the same list
    // biome-ignore lint/a11y/useSemanticElements: virtualised grid — cells are absolutely positioned divs; the ARIA gridcell role is the sanctioned pattern
    <div
      role="gridcell"
      tabIndex={-1}
      aria-selected={selected}
      aria-rowindex={row + 1}
      aria-colindex={column + 1}
      className={className}
      data-cell-state={cellState?.state}
      aria-invalid={cellState?.state === "invalid" || undefined}
      title={title ?? stateTitle}
      style={{
        left,
        top,
        width,
        height,
        fontWeight: format?.fontWeight,
        textAlign: format?.horizontalAlign,
        justifyContent: format?.horizontalAlign === "right" ? "flex-end" : format?.horizontalAlign === "center" ? "center" : undefined,
        color: format?.foreground,
        backgroundColor: format?.background,
      }}
      onPointerDown={(event) => handlers.current?.pointerDown(point, event)}
      onPointerEnter={() => handlers.current?.pointerEnter(point)}
      onDoubleClick={() => handlers.current?.doubleClick(point)}
      onContextMenu={(event) => handlers.current?.contextMenu(point, event)}
      onClick={optionsToggle ? (event) => { if ((event.target as Element).closest(".cell-options-toggle")) handlers.current?.openOptions(point); } : undefined}
    >
      {optionsToggle && <span className="cell-options-toggle" aria-hidden="true"><svg width="8" height="5" viewBox="0 0 8 5" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 1l3 3 3-3" /></svg></span>}
      {loading ? <span className="loading-placeholder" /> : cellState?.state === "diff" ? <span className="cell-diff">
        {cellState.before !== undefined && <del>{cellState.before}</del>}
        <ins>{cellState.after}</ins>
      </span> : renderCell?.(context) ?? defaultContent}
      {writeState && <button type="button" className="write-state" aria-label={`${writeState.status} write`} title={writeState.status === "failed" || writeState.status === "conflict" ? "Click to retry; Shift-click to revert" : writeState.status} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => handlers.current?.badgeClick(address, writeState, event)} />}
    </div>
  );
}, (prev, next) =>
  prev.address === next.address
  && prev.row === next.row
  && prev.column === next.column
  && prev.display === next.display
  && prev.booleanValue === next.booleanValue
  && prev.booleanEditable === next.booleanEditable
  && prev.isFormula === next.isFormula
  && prev.selected === next.selected
  && prev.active === next.active
  && prev.loading === next.loading
  && prev.className === next.className
  && prev.title === next.title
  && sameFormat(prev.format, next.format)
  && prev.overflow?.left === next.overflow?.left
  && prev.overflow?.right === next.overflow?.right
  && prev.field === next.field
  && prev.writeState === next.writeState
  && sameCellState(prev.cellState, next.cellState)
  && prev.renderCell === next.renderCell
  && prev.optionsToggle === next.optionsToggle
  && prev.handlers === next.handlers
  && prev.left === next.left
  && prev.top === next.top
  && prev.width === next.width
  && prev.height === next.height);

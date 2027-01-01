import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { FormulaTokens } from "./FormulaTokens";
import type { CellDisplaySpec } from "./cell-display";
import { CellPopover, type CellPopoverProps } from "./cell-popover";
import { renderCellDisplay } from "./cell-display-view";
import { columnLabel, parseAddress } from "../engine/coordinates";
import { Worksheet, type BindingResolver } from "../engine/workbook";
import { RangeStore } from "../engine/range-store";
import type { CellBinding, CellFormat } from "../engine/types";
import {
  applyFormulaSuggestion,
  applyFormulaReference,
  cellKey,
  changeGridStructure,
  completeFormula,
  cycleAbsoluteReference,
  clearSelection,
  displayValue,
  fillSelection,
  formulaSuggestions,
  formulaReferenceRanges,
  formulaReferenceLabel,
  formulaErrorMessage,
  moveFormulaReference,
  moveRange,
  moveSelection,
  normaliseSelection,
  applyTsvRows,
  parseTsv,
  pasteBlock,
  populatedColumnSelection,
  selectionAggregates,
  selectionLabel,
  selectionAddresses,
  selectionToTsv,
  sortGridRows,
  replaceAllText,
  edgeOfData,
  usedRangeBounds,
  validateTypedCell,
  clearRangeTargets,
  pasteTargetChanges,
  type CellDataType,
  type GridPoint,
  type GridSelection,
  type SelectionAggregates,
  type FillValue,
  type FormulaReferenceSelection,
} from "../grid/model";
import {
  applyCellMutation,
  applyColumnWidthMutation,
  applyWorksheetMutation,
  cellMutation,
  cellChangesMutation,
  diffCells,
  columnWidthMutation,
  formatMutation,
  isEmptyMutation,
  emitMutationAudit,
  mutationFormat,
  type CellChange,
  type GridMutation,
} from "../grid/mutations";
import { CellStore } from "../grid/cell-store";
import { adoptCreatedRecords, historyEntry, replayCells, type HistoryEntry } from "../grid/history";
import { buildGridView, holdGridView, rowOffsetTable, viewCellKey, viewDisplayRow, viewQuerySignature, viewSourceRow, type GridView, type HeldGridView } from "../grid/view";
import { resolveConditionalFormat, type ConditionalFormatRule } from "../grid/conditional-formatting";
import { columnDisplayDefaults, formatCellDisplay } from "./column-display";
import { checkboxCell, toggledCheckbox, type CheckboxCell } from "./checkbox-cells";
import { clampColumnWidth, columnMover, columnWidthLimits, moveColumnFormats, reconcileColumnSizing, sameColumnIds, type FormatSpan, type SpreadsheetColumn, type SpreadsheetColumnWidthChange } from "./column-sizing";
import { measureColumnWidths, type ColumnContent, type MeasuredText } from "./measure-columns";
import {
  buildCellChanges,
  planRowStructure,
  resolveBeforeCellsChange,
  resolveClipboardPayload,
  sameClauses,
  selectCustomEditor,
  storedRowRuns,
  type SpreadsheetBeforeCellsChange,
  type SpreadsheetBeforeRowsChange,
  type SpreadsheetCellsChanged,
  type SpreadsheetClipboard,
  type SpreadsheetClipboardPayload,
  type SpreadsheetCutStatus,
  type SpreadsheetEditorMatch,
  type SpreadsheetMutationSource,
  type SpreadsheetRowsChanged,
  type SpreadsheetViewChange,
} from "./host-hooks";
import { removeAnnotation as removeFromAnnotations, setAnnotation as setAnnotationIn, type CellAnnotation } from "./annotations";
import { GridCell, type GridCellHandlers } from "./GridCell";
import { ColumnMenu, RowMenu } from "./GridMenu";
import { keepsNativeMenu, opensMenu, resolveMenuItems, type SpreadsheetColumnMenu, type SpreadsheetColumnMenuItem, type SpreadsheetMenuAction, type SpreadsheetMenuContext, type SpreadsheetRowMenu } from "./grid-menus";
import { useGridActivity, type KeepSelectionWithin } from "./grid-activity";
import { sameSelectionChange, selectedRecordIds } from "./selection-change";
import {
  holdFieldWrite,
  type HeldFieldWrite,
} from "./held-field-writes";
import type { DatasetQuery, FilterClause, SortClause } from "../data";
import { conflictWriteKeys, fieldWritesForMutation, type MutationFieldWrite } from "../data";
import { conflictValueLabel, cellStateClassName, resolveCellState, type CellState } from "./cell-state";
import { appendRowCount, appendRowEnabled, appendRowIndex, appendRowLabel, firstWritableColumn, type AppendRowConfig } from "./append-row";
import { enterIntent, focusOutsideGrid, tabIntent } from "./keyboard";
import { CALC_SOURCE_LABEL, SourceBadge, showsComputedMark, type ColumnSource } from "./source-badge";
import { rebaseAutoRowHeights, useIsomorphicLayoutEffect, useThemeRowHeight } from "./row-height";
import { clampGridPoint, selectionForPoint } from "./grid-focus";
import { stretchColumnWidths, type ColumnStretch } from "./column-layout";
import { composeFormulaNormalizer, type SpreadsheetFormulaEngine } from "./formula-engine";

const DEFAULT_COLUMN_HEADER_HEIGHT = 31;
/** Cells `width: "auto"` fits at once; a bigger grid waits for a pause in editing. */
const FIT_AT_ONCE_CELLS = 5_000;
/** Cells per frame slice for large pastes; keeps the viewport responsive while pasting. */
/** Most rows one paste may add beyond the sheet's current end. */
const MAX_PASTE_GROWTH_ROWS = 100_000;
const PASTE_CHUNK_CELLS = 20_000;

const DEFAULT_ROW_HEADER_WIDTH = 50;
const defaultQuery: DatasetQuery = {};
const noCells: ReadonlyMap<string, string> = new Map();
const noColumns: ReadonlySet<number> = new Set();
const noFieldIds: readonly (string | undefined)[] = [];

export type SpreadsheetSelection = {
  address: string;
  range: string;
  input: string;
  error?: string;
  format?: Partial<CellFormat>;
  mixedFormats?: readonly (keyof CellFormat)[];
  /** Status-bar aggregates over the selected cells; present only when the selection spans more than one cell. */
  aggregates?: SelectionAggregates;
};

/** What `onSelectionChange` reports. Bounds are displayed positions, inclusive at both ends. */
export type SpreadsheetSelectionChange = SpreadsheetSelection & Readonly<{
  top: number;
  left: number;
  bottom: number;
  right: number;
  /** The selected records in displayed order; empty without `recordIdForRow`, and skipping rows that have no record yet. */
  rowIds: readonly string[];
  /** Whether someone is using the grid. False before it first has focus and once focus goes elsewhere. */
  active: boolean;
}>;

export type SpreadsheetViewport = Readonly<{
  rowStart: number;
  rowEnd: number;
  columnStart: number;
  columnEnd: number;
}>;

export type SpreadsheetLoadingRange = Readonly<{ rowStart: number; rowEnd: number; columnStart: number; columnEnd: number }>;

export type SpreadsheetHandle = {
  undo(): void;
  redo(): void;
  setActiveInput(value: string): void;
  editActiveInput(value: string): void;
  commitEdit(): void;
  cancelEdit(): void;
  snapshot(): SpreadsheetState;
  insertRows(index?: number, count?: number): void;
  deleteRows(index?: number, count?: number): void;
  insertColumns(index?: number, count?: number): void;
  deleteColumns(index?: number, count?: number): void;
  autoFitColumn(column?: number): void;
  autoFitRow(row?: number): void;
  find(query: string): string | undefined;
  replaceAll(query: string, replacement: string): number;
  applyFormat(format: Partial<CellFormat>): void;
  focus(): void;
  /**
   * Select a *displayed* cell and reveal it (scroll into view + focus the
   * grid). Coordinates are clamped to the grid. `extend` keeps the current
   * anchor, extending the selection (Shift-click semantics).
   */
  selectCell(row: number, column: number, options?: { extend?: boolean }): void;
  /**
   * Select a *stored* cell by A1 address and reveal it. Returns `false` when
   * the address is malformed or a local view hides that row.
   */
  selectCellAddress(address: string, options?: { extend?: boolean }): boolean;
  /** Scroll a displayed cell into view without changing the selection or focus. */
  scrollCellIntoView(row: number, column: number): void;
  /** Merge cells in. Ignored when the host owns them through `data`, like `replaceData`. */
  hydrate(cells: ReadonlyMap<string, SpreadsheetHydrationCell>): void;
  /** Replace all cells (e.g. after a server query change) instead of merging. */
  replaceData(cells: ReadonlyMap<string, SpreadsheetHydrationCell>): void;
  /** Drops the write-state badge for an address (conflict resolutions); no undo history is touched. */
  clearWriteState(address: string): void;
  setFilter(filter: FilterClause): void;
  clearFilter(fieldId: string): void;
  /** The live query, including the current sorts and filters. */
  getQuery(): DatasetQuery;
  /** Sort and filter again now, for a grid with `viewUpdates="on-query"`. */
  refreshView(): void;
  /** Per-cell provenance notes / review comments, keyed by stored address. */
  setAnnotation(address: string, note: string, meta?: { author?: string; createdAt?: string }): void;
  removeAnnotation(address: string): void;
  /** Field writes held back by `fieldWritePolicy` ("hold"), awaiting host commit. */
  heldFieldWrites(): readonly FieldWrite[];
  /** Persist every held write through `onFieldWrite` and clear the hold. */
  commitHeldFieldWrites(): void;
  /** Drop every held write without persisting it. */
  discardHeldFieldWrites(): void;
};

export type SpreadsheetState = Readonly<{
  data: ReadonlyMap<string, string>;
  formats: RangeStore<CellFormat>;
  columnWidths: readonly number[];
  rowHeights: readonly number[];
  selection: GridSelection;
  scroll: Readonly<{ top: number; left: number }>;
  frozenRows: number;
  frozenColumns: number;
  annotations?: readonly CellAnnotation[];
}>;

export type SpreadsheetHydrationCell = Readonly<{ display: string; binding: CellBinding }>;
export type SpreadsheetFormatEntry = Readonly<{ range: import("../engine").CellRange; value: CellFormat }>;
/** One column's field metadata in the dataset header. */
export type DatasetFieldHeader = Readonly<{
  id: string;
  label: string;
  column: number;
  writable?: boolean;
  computed?: boolean;
  /** Provenance for the v3 `Source` badge; omitted columns render none. */
  source?: ColumnSource;
  /** Badge label, e.g. "DS-0311 · S-15". `calc` defaults to "ƒx". */
  sourceLabel?: string;
  dataType?: CellDataType;
  required?: boolean;
  options?: readonly string[];
  multiple?: boolean;
  unit?: string;
  precision?: number;
  numberFormat?: CellFormat["numberFormat"];
  /**
   * Display-only label for a stored value (record label, category label).
   * Returning `undefined` keeps the built-in rendering. Never rewrites the
   * stored value, so bound writes keep the real value (id/key).
   */
  displayText?: (storedValue: string) => string | undefined;
  /**
   * The next value when the fill handle is dragged (or double-clicked) down or
   * up this column, e.g. C1 after B1. Return `undefined` where the series ends:
   * the cells past it are left as they are. Return `context.defaultValue` for
   * the grid's own series or copy. Formulas are always shifted, never passed
   * here, and Ctrl/Cmd+D still copies.
   */
  fillValue?: FillValue;
}>;
export type DatasetHeaderConfig = Readonly<{
  datasetId?: string;
  recordIdForRow?(row: number): string | undefined;
  fields: readonly DatasetFieldHeader[];
}>;
export type FieldWrite = Readonly<{ address: string; row: number; datasetId?: string; recordId?: string; fieldId: string; value: string }>;
export type WriteStatus = "pending" | "saved" | "conflict" | "failed";

/**
 * Maps a write-path failure to a per-write badge: conflicted records get
 * "conflict" (matched by record+field when the error lists them), anything
 * else is "failed". A bare 409 marks the write conflicted.
 */
function writeFailureStatus(error: unknown, write: FieldWrite): WriteStatus {
  const keys = conflictWriteKeys(error);
  if (keys === undefined) return "failed";
  if (keys === "all") return "conflict";
  return keys.has(JSON.stringify([write.recordId, write.fieldId])) ? "conflict" : "failed";
}

/** Focus an element once when it mounts — the autoFocus behaviour without the attribute. */
const focusOnMount = (element: HTMLElement | null) => { element?.focus(); };

/** Checkbox list for option fields marked `multiple`; each tick rewrites the comma-joined draft. */
function MultiOptionPicker({ options, current, cell, onChange, onCommit, onCancel }: Readonly<{
  options: readonly string[];
  current: string;
  cell: CellPopoverProps["cell"];
  onChange(value: string): void;
  onCommit(value: string): void;
  onCancel(): void;
}>) {
  const picked = new Set(current.split(",").map((entry) => entry.trim()).filter((entry) => options.includes(entry)));
  const value = (next: Iterable<string>) => [...next].join(", ");
  return <CellPopover cell={cell} minWidth={180} className="typed-options multi" role="group" aria-label="Choose values">
    {options.map((option) => <label key={option}>
      <input
        type="checkbox"
        checked={picked.has(option)}
        onChange={(event) => onChange(value(event.target.checked ? [...picked, option] : [...picked].filter((entry) => entry !== option)))}
      />
      <span>{option}</span>
    </label>)}
    <button type="button" className="multi-apply" onClick={() => onCommit(value(picked))}>Apply</button>
    <button type="button" onClick={onCancel}>Cancel</button>
  </CellPopover>;
}

/** "client": the engine parses and evaluates "=..." formulas locally (default). "host": the host owns calculation, so "=..." inputs are kept as inert text and computed values arrive through hydration. */
export type CalculationAuthority = "client" | "host";

export type SpreadsheetProps = {
  /** Starting cells for a grid that keeps its own copy. Read at mount. */
  initialData?: ReadonlyMap<string, string>;
  /**
   * The cells, owned by the host: the grid shows exactly this map and applies
   * nothing itself. Every edit, undo and redo is proposed through
   * `onCellsChange`; pass a new map back to accept it, or the same one to
   * refuse. Takes precedence over `initialData`. With
   * `datasetHeader.recordIdForRow`, undo, the selection and an open editor
   * follow their record when rows are added, removed or reordered.
   */
  data?: ReadonlyMap<string, string>;
  /** Every cell change, with its source (`"undo"` and `"redo"` included). */
  onCellsChange?: SpreadsheetCellsChanged;
  initialState?: SpreadsheetState;
  rowCount?: number;
  columnCount?: number;
  fieldColumns?: ReadonlySet<number>;
  computedColumns?: ReadonlySet<number>;
  frozenRows?: number;
  frozenColumns?: number;
  /** Widths by position for columns seen for the first time. `columns` sets widths by field and can change later. */
  initialColumnWidths?: readonly number[];
  /**
   * Live column settings, matched by field id. Changing them, or showing,
   * hiding and reordering columns through `fieldIds`, needs no new `key`:
   * widths, painted formats, the selection and an open editor follow their
   * field. Supply the moved cells with the same update (see `replaceData`).
   */
  columns?: readonly SpreadsheetColumn[];
  /** Per-row initial heights by index; absent entries (or the whole prop) mean automatic height. */
  initialRowHeights?: readonly number[];
  /** Default row height in px; omitted means the theme's `--row-height` (v3: 28, default: 31). */
  defaultRowHeight?: number;
  /** Column header height in px (v3: 31). */
  headerHeight?: number;
  /**
   * Optional header groups: a label row above the column headers spanning
   * the given columns (v3 source group headers). 20px tall when present.
   */
  columnGroups?: readonly { label: string; /** A muted second line under the label; any group with one makes every band two lines. */ description?: string; columns: readonly number[] }[];
  /** Row header width in px (v3: 50). */
  rowHeaderWidth?: number;
  /** Render the row-number header column. Default true; `false` frees the width. */
  rowHeaders?: boolean;
  /**
   * Fixed grid height in px, or `"fill"` to fill the parent (`height: 100%`).
   * `"auto"` is as tall as the header and every row, so the page scrolls instead
   * of the grid. It draws every row, so keep it for short tables, or cap it with
   * a CSS `max-height`. Omitted, the grid fills its layout cell (the default
   * table composition).
   */
  height?: number | "fill" | "auto";
  /**
   * Distribute slack container width across columns instead of leaving it
   * empty. `"last"` gives it all to the last visible column, `"all"` shares it
   * equally. Default `"none"` (configured widths). Never shrinks a column.
   */
  stretch?: ColumnStretch;
  /**
   * Engine seams for the grid's own formula engine (cross-sheet reference
   * resolver, host formula normalizer). Read at mount — see
   * `SpreadsheetFormulaEngine`.
   */
  formulaEngine?: SpreadsheetFormulaEngine;
  readOnlyRows?: ReadonlySet<number>;
  /** Blocks value/structure mutations; selection, copy, sorting and filtering stay live. */
  readOnly?: boolean;
  /** Resolved light/dark theme owned by the grid itself. */
  theme?: "light" | "dark";
  /** Called when the selection, what it covers, or whether the grid is in use changes; not when the callback itself does. */
  onSelectionChange?(selection: SpreadsheetSelectionChange): void;
  /**
   * Controls outside the grid that keep its selection while they are used: a CSS
   * selector or a test on the element. The package's own toolbars, formula bar
   * and panels always do.
   */
  keepSelectionWithin?: KeepSelectionWithin;
  /** When to draw the selection: while the grid is in use (default), or always. */
  showSelection?: "active" | "always";
  onEditChange?(value: string): void;
  /** Audit/provenance hook: fired synchronously for every committed, undone, redone, or conflict-resolved mutation. Never blocks the grid when the sink throws. */
  onMutation?(mutation: GridMutation & { at: string; revision?: string; direction?: "backward" }): void;
  /**
   * Pre-commit gate for every cell mutation (edit, paste, fill, clear, move,
   * replace, structural edit, local sort). Runs *before* the change is applied.
   * Return `false` to reject the whole change set (no history entry, no bound
   * field writes, no `onMutation`); assign to `change.next` to replace
   * individual proposed values.
   */
  beforeCellsChange?: SpreadsheetBeforeCellsChange;
  onViewportChange?(viewport: SpreadsheetViewport): void;
  bindingResolver?: BindingResolver;
  fieldIds?: readonly (string | undefined)[];
  query?: DatasetQuery;
  onQueryChange?(query: DatasetQuery): void;
  /** Notified with the current sort clauses whenever they change (also inside `onQueryChange`). */
  onSortChange?(sorts: readonly SortClause[]): void;
  /** Notified with the current filter clauses whenever they change (also inside `onQueryChange`). */
  onFiltersChange?(filters: readonly FilterClause[]): void;
  sortMode?: "local" | "server";
  /**
   * When a bound grid's local sort and filter are worked out again.
   * `"live"` (default): after every cell change. `"on-query"`: only when the
   * query or the set of records changes, so a row being edited stays put;
   * `refreshView()` on the handle reapplies them.
   */
  viewUpdates?: "live" | "on-query";
  /**
   * The records a bound grid shows and their order. Fired after mount and
   * whenever a sort, a filter or the host's own rows change them.
   */
  onViewChange?(view: SpreadsheetViewChange): void;
  datasetHeader?: DatasetHeaderConfig;
  onFieldWrite?(write: FieldWrite): void | Promise<void>;
  /**
   * Batch variant of `onFieldWrite`: one call per committed grid mutation
   * (paste, clear, fill, replace-all, …) carrying every bound-cell write, so
   * the host can persist them in a single adapter commit. When absent, bulk
   * writes fall back to one `onFieldWrite` call each.
   */
  onFieldWrites?(writes: readonly FieldWrite[]): void | Promise<void>;
  /**
   * Intercepts the automatic authoritative field-write commit. Return "hold"
   * to keep the write local (visible, undoable) without committing — the host
   * owns persistence and reads/flushes the held writes via the handle.
   * Absent, or "commit", keeps the default immediate commit.
   */
  fieldWritePolicy?: (write: FieldWrite) => "commit" | "hold";
  /** Fired whenever the set of held writes changes (hold, replace, flush, discard). */
  onHeldFieldWritesChange?(writes: readonly FieldWrite[]): void;
  onRecordCreate?(record: Readonly<{ row: number; values: Readonly<Record<string, string>> }>): void | Promise<void>;
  /**
   * COMP-02.3: per-cell state. Return one of `invalid | flagged | pending |
   * derived | readonly | unsynced`, or `{ state: "conflict", count }` /
   * `{ state: "diff", before?, after }` when the cell carries data. Undefined
   * leaves the cell unstyled.
   */
  cellState?(row: number, column: number): CellState | undefined;
  /**
   * COMP-02.4: render the "New run" append row after the last populated row.
   * `true` uses the design copy; pass `{ label }` to override it. Typing into
   * the row's first writable cell runs the existing blank-row path and calls
   * `onRecordCreate`. Requires a `rowCount` large enough to hold it.
   */
  appendRow?: AppendRowConfig;
  onWriteStateChange?(address: string, status: WriteStatus): void;
  loadingRanges?: readonly SpreadsheetLoadingRange[];
  conditionalFormats?: readonly ConditionalFormatRule[];
  initialFormats?: readonly SpreadsheetFormatEntry[];
  onFormatsChange?(formats: readonly SpreadsheetFormatEntry[]): void;
  /** Per-cell provenance notes / review comments, rendered as an overlay marker. */
  initialAnnotations?: readonly CellAnnotation[];
  onAnnotationsChange?(annotations: readonly CellAnnotation[]): void;
  onConditionalFormattingRequest?(fieldId: string | undefined, column: number): void;
  onCellClickTiming?(milliseconds: number): void;
  onColumnMove?(from: number, to: number): void;
  onColumnVisibilityChange?(fieldId: string, visible: boolean): void;
  onFrozenColumnsChange?(count: number): void;
  /** A person resized or fitted a column, or undid that. `change` names the column. */
  onColumnWidthsChange?(widths: readonly number[], change?: SpreadsheetColumnWidthChange): void;
  onRowHeightsChange?(heights: readonly number[]): void;
  /** "host": the host supplies computed values for formula cells; the engine renders "=" inputs as inert text and never evaluates them. Default "client". */
  calculationAuthority?: CalculationAuthority;
  /** Replaces the default cell content. Return undefined to keep the built-in rendering. */
  renderCell?(context: SpreadsheetCellRenderContext): ReactNode | undefined;
  /**
   * Declarative displays by dataset field id: a badge, bar, sparkline, number or
   * text style drawn instead of the plain value. Data, never code, so a grid of
   * thousands of cells stays cheap. `renderCell` still wins where it returns a node.
   */
  cellDisplays?: Readonly<Record<string, CellDisplaySpec>>;
  /** The host's SVG cleaner for `svg` displays. Without it an `svg` display draws nothing. */
  sanitizeSvg?(svg: string): string | null;
  /** Custom in-cell editors; the first matching editor replaces the built-in input for that field. */
  customEditors?: readonly SpreadsheetCustomEditor[];
  /** Extra actions appended to the column and row context menus. */
  contextMenuActions?: readonly SpreadsheetMenuAction[];
  /** Chooses the row menu's items, or `false` for no row menu. It opens from row headers and cells. */
  rowMenu?: SpreadsheetRowMenu;
  /** Chooses the column menu's items, or `false` for no column menu. */
  columnMenu?: SpreadsheetColumnMenu;
  /** Extra entries appended to the column header menu (the richer header-menu surface). */
  columnMenuItems?: readonly SpreadsheetMenuAction[];
  /**
   * Clipboard gates: before copy/cut/paste the host may cancel (`false`) or
   * transform the payload, and receive cut status updates.
   */
  clipboard?: SpreadsheetClipboard;
  /**
   * Fired once, after mount, with the imperative handle — the non-ref way to
   * drive selection/scroll from a host that owns no ref.
   */
  onReady?(handle: SpreadsheetHandle): void;
  /**
   * Leave adding and removing rows to the host: the grid never moves values
   * itself, and only calls the row hooks below. Always the case when
   * `datasetHeader.recordIdForRow` is set.
   */
  hostManagesRows?: boolean;
  /**
   * Preflight for row insertion; return `false` to block. Fires for bound grids
   * too (where the host persists the new record). `rowIndex` is the stored row.
   */
  onBeforeRowsInsert?: SpreadsheetBeforeRowsChange;
  /** Fired after rows are inserted locally, or for a bound grid (host persists). */
  onRowsInserted?: SpreadsheetRowsChanged;
  /**
   * Preflight for row removal; return `false` to block. Fires for bound grids
   * too, so a bound host's deletion preflight always runs.
   */
  onBeforeRowsRemove?: SpreadsheetBeforeRowsChange;
  /** Fired after rows are removed locally, or for a bound grid (host deletes records). */
  onRowsRemoved?: SpreadsheetRowsChanged;
};

export type SpreadsheetCellRenderContext = Readonly<{
  address: string;
  point: GridPoint;
  display: string;
  field?: DatasetHeaderConfig["fields"][number];
  selected: boolean;
  active: boolean;
  loading: boolean;
  /** What the cell draws without `renderCell` (text, or a working checkbox), for a host that adds to it. */
  defaultContent: ReactNode;
}>;

/** Where to go once a custom editor's value is saved. */
export type SpreadsheetCommitNext = Readonly<{
  move?: "up" | "down" | "left" | "right";
  /** Open the editor of the cell moved to, when it can be edited. */
  edit?: boolean;
}>;

const COMMIT_MOVES: Readonly<Record<NonNullable<SpreadsheetCommitNext["move"]>, GridPoint>> = {
  up: { row: -1, column: 0 },
  down: { row: 1, column: 0 },
  left: { row: 0, column: -1 },
  right: { row: 0, column: 1 },
};

export type SpreadsheetCustomEditorContext = Readonly<{
  point: GridPoint;
  address: string;
  /** Stable column id (`fieldIds[point.column]`), present for bound/local columns. */
  columnId?: string;
  field?: DatasetHeaderConfig["fields"][number];
  /** The cell's current stored value (not the display label). */
  storedValue: string;
  initialDraft: string;
  /**
   * Saves the value and closes the editor. `move` then selects the next cell
   * that way, and `edit` opens it. Nothing moves when the value is refused.
   */
  commit(value: string, next?: SpreadsheetCommitNext): void;
  cancel(): void;
}>;

export type SpreadsheetCustomEditor = Readonly<{
  matches(context: SpreadsheetEditorMatch<DatasetHeaderConfig["fields"][number]>): boolean;
  render(context: SpreadsheetCustomEditorContext): ReactNode;
}>;

/** Result of applying a grid mutation through the pre-commit gate. */
export type SpreadsheetCommitOutcome =
  | Readonly<{ status: "applied"; mutation: GridMutation }>
  | Readonly<{ status: "empty" }>
  | Readonly<{ status: "rejected" }>;

/** Options for the internal commit pipeline, shared with the pre-commit gate. */
type SpreadsheetCommitOptions = Readonly<{
  emitFieldWrites?: boolean;
  source?: SpreadsheetMutationSource;
  /** Full intended target set for a bulk operation (see `GridMutation.intended`). */
  intended?: readonly CellChange[];
}>;


/** The previous list when the next one has the same entries, so its identity can be depended on. */
function keepEqualList<List extends readonly unknown[] | undefined>(previous: List, next: List): List {
  return previous && next && previous.length === next.length && previous.every((entry, index) => entry === next[index]) ? previous : next;
}

function samePoint(a: GridPoint, b: GridPoint): boolean {
  return a.row === b.row && a.column === b.column;
}

/** What the clipboard handlers read: React's synthetic event or a native one. */
type ClipboardEventLike = { preventDefault(): void; clipboardData: DataTransfer };

export const Spreadsheet = forwardRef<SpreadsheetHandle, SpreadsheetProps>(function Spreadsheet({
  initialData,
  data: controlledData,
  onCellsChange,
  initialState,
  rowCount: rowCountProp = 1_000,
  columnCount = 18,
  fieldColumns: _fieldColumns = new Set(),
  calculationAuthority = "client",
  computedColumns = noColumns,
  frozenRows: initialFrozenRows = 0,
  frozenColumns: initialFrozenColumns = 0,
  initialColumnWidths,
  columns,
  initialRowHeights,
  defaultRowHeight: defaultRowHeightProp,
  headerHeight = DEFAULT_COLUMN_HEADER_HEIGHT,
  columnGroups,
  rowHeaderWidth = DEFAULT_ROW_HEADER_WIDTH,
  rowHeaders = true,
  height,
  stretch = "none",
  formulaEngine,
  readOnlyRows = new Set(),
  readOnly = false,
  theme = "light",
  onSelectionChange,
  keepSelectionWithin,
  showSelection = "active",
  onEditChange,
  onMutation,
  beforeCellsChange,
  onViewportChange,
  bindingResolver,
  fieldIds = noFieldIds,
  query = defaultQuery,
  onQueryChange,
  onSortChange,
  onFiltersChange,
  sortMode = "local",
  viewUpdates = "live",
  onViewChange,
  datasetHeader,
  onFieldWrite,
  onFieldWrites,
  fieldWritePolicy,
  onHeldFieldWritesChange,
  onRecordCreate,
  cellState,
  appendRow,
  onWriteStateChange,
  loadingRanges = [],
  conditionalFormats = [],
  initialAnnotations,
  onAnnotationsChange,
  initialFormats = [],
  onFormatsChange,
  onConditionalFormattingRequest,
  onCellClickTiming,
  onColumnMove,
  onColumnVisibilityChange,
  onFrozenColumnsChange,
  onColumnWidthsChange,
  onRowHeightsChange,
  renderCell: renderCellProp,
  cellDisplays,
  sanitizeSvg,
  customEditors,
  contextMenuActions,
  rowMenu,
  columnMenu,
  columnMenuItems,
  clipboard,
  onReady,
  hostManagesRows = false,
  onBeforeRowsInsert,
  onRowsInserted,
  onBeforeRowsRemove,
  onRowsRemoved,
}, forwardedRef) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  // The last-built imperative handle, so `onReady` can hand it to a host that
  // owns no ref.
  const handleRef = useRef<SpreadsheetHandle | null>(null);
  // Row height: an explicit prop wins; otherwise the theme's `--row-height`
  // (v3 preset: 28px, default preset: 31px) so a themed host needs no JS prop.
  const themedRowHeight = useThemeRowHeight(viewportRef);
  const defaultRowHeight = defaultRowHeightProp ?? themedRowHeight;
  const dragSelecting = useRef(false);
  const past = useRef<HistoryEntry[]>([]);
  const future = useRef<HistoryEntry[]>([]);
  const fillOrigin = useRef<GridSelection | null>(null);
  const fillTargetRef = useRef<GridPoint | null>(null);
  const pasteValuesNext = useRef(false);
  const structuredRangesRef = useRef(new Map<string, string>());
  // The host normalizer is read through a ref so a prop change (followed by
  // `renormalizeFormulas`) takes effect without rebuilding the worksheet.
  const formulaEngineRef = useRef(formulaEngine);
  formulaEngineRef.current = formulaEngine;
  const sortBaselineRef = useRef<ReadonlyMap<string, string> | undefined>(undefined);
  const renderCell = useMemo<typeof renderCellProp>(() => {
    if (!cellDisplays || Object.keys(cellDisplays).length === 0) return renderCellProp;
    return (context) => {
      const custom = renderCellProp?.(context);
      if (custom !== undefined) return custom;
      const spec = context.field ? cellDisplays[context.field.id] : undefined;
      return spec && !context.loading ? renderCellDisplay(spec, context.display, sanitizeSvg) : undefined;
    };
  }, [cellDisplays, renderCellProp, sanitizeSvg]);
  // `data` hands the cells to the host: the grid draws that map and keeps none
  // of its own. Otherwise it owns a copy seeded from `initialData`.
  const controlled = controlledData !== undefined;
  const initialCells = controlledData ?? initialState?.data ?? initialData ?? noCells;
  const [ownData, setOwnData] = useState<ReadonlyMap<string, string>>(() => CellStore.from(initialCells));
  /** The cells last shown, or last written by this grid; current within an event handler. */
  const dataRef = useRef(ownData);
  const controlledDataRef = useRef(controlledData);
  const worksheetRef = useRef<Worksheet | null>(null);
  if (!worksheetRef.current) {
    const initialWorksheet = new Worksheet(
      bindingResolver,
      formulaEngine?.referenceResolver,
      composeFormulaNormalizer(
        (fieldId) => structuredRangesRef.current.get(fieldId),
        (expression) => formulaEngineRef.current?.formulaNormalizer?.(expression) ?? expression,
      ),
      { formulaMode: calculationAuthority === "host" ? "literal" : "evaluate" },
    );
    for (const [address, input] of initialCells) initialWorksheet.setInput(address, input);
    worksheetRef.current = initialWorksheet;
  }
  worksheetRef.current.setFormulaMode(calculationAuthority === "host" ? "literal" : "evaluate");
  if (!controlled) {
    dataRef.current = ownData;
  } else if (controlledDataRef.current !== controlledData) {
    // Cells are read while rendering, so formulas have to match the new map
    // before this render draws them. An equal map keeps the old identity.
    const changes = diffCells(dataRef.current, controlledData);
    if (changes.length > 0) {
      applyWorksheetMutation(worksheetRef.current, cellChangesMutation("Host data", changes));
      dataRef.current = CellStore.from(controlledData);
    }
  }
  controlledDataRef.current = controlledData;
  const data = dataRef.current;
  const updateOwnData = useCallback((update: (current: ReadonlyMap<string, string>) => ReadonlyMap<string, string>) => {
    dataRef.current = update(dataRef.current);
    setOwnData(update);
  }, []);
  // Read through a ref because a long paste spans several renders.
  const onCellsChangeRef = useRef(onCellsChange);
  onCellsChangeRef.current = onCellsChange;
  // A grid with the append row takes typed rows faster than a host can hand
  // back a larger `rowCount` (its save has not come back yet), so every row that
  // holds a value is drawn even when the host's count has not caught up.
  const rowCount = useMemo(
    () => (readOnly ? rowCountProp : appendRowCount(rowCountProp, data, appendRow)),
    [appendRow, data, readOnly, rowCountProp],
  );
  const [formats, setFormats] = useState(() => {
    if (initialState) return initialState.formats.clone();
    const store = new RangeStore<CellFormat>();
    for (const entry of initialFormats) store.write(entry.range, entry.value);
    return store;
  });
  const [annotations, setAnnotations] = useState<readonly CellAnnotation[]>(() =>
    initialState?.annotations ?? initialAnnotations ?? [],
  );
  const [selection, setSelection] = useState<GridSelection>(initialState?.selection ?? {
    anchor: { row: 5, column: 2 },
    focus: { row: 5, column: 2 },
  });
  const selectionRef = useRef(selection);
  useEffect(() => { selectionRef.current = selection; }, [selection]);
  const [editing, setEditing] = useState<GridPoint | null>(null);
  const activity = useGridActivity(viewportRef, keepSelectionWithin);
  const activateSelection = activity.activate;
  // A host's editor may open a dialog of its own; the cell is still in use.
  const selectionActive = activity.active || editing !== null;
  const drawSelection = showSelection === "always" || selectionActive;
  /** Names each edit, so a new one starts a new editor, while one whose record moves keeps its own. */
  const editCount = useRef(0);
  // Set when an edit is cancelled. Removing the focused editor fires a blur in
  // current Chromium, whose handler would otherwise commit the draft that
  // Escape just discarded.
  const editEnded = useRef(false);
  useEffect(() => { if (editing) editEnded.current = false; }, [editing]);
  const [draft, setDraft] = useState("");
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [formulaReference, setFormulaReference] = useState<FormulaReferenceSelection | null>(null);
  const [fillTarget, setFillTarget] = useState<GridPoint | null>(null);
  const [copyRange, setCopyRange] = useState<ReturnType<typeof normaliseSelection>>();
  /** Internal clipboard snapshot — powers Excel's Enter-to-paste flow and survives clipboard changes until dismissed. */
  const copyBuffer = useRef<{ tsv: string } | null>(null);
  /** In-flight drag-move: the grabbed range, the cell the drag started on, and the latest (clamped) drop origin. */
  const moveDrag = useRef<{ range: { top: number; left: number; bottom: number; right: number }; origin: GridPoint; target: GridPoint } | null>(null);
  const [movePreview, setMovePreview] = useState<{ top: number; left: number; bottom: number; right: number } | null>(null);
  // Widths belong to fields, so they are reconciled with the host's columns
  // during render: a shown, hidden or moved column never paints with another
  // column's width.
  const columnIds = Array.from({ length: columnCount }, (_, column) => fieldIds[column] ?? datasetHeader?.fields.find((field) => field.column === column)?.id);
  // Hosts often build `columns` inline; only a change in what it says matters.
  const columnsKey = JSON.stringify(columns ?? []);
  const columnSettings = useMemo(() => new Map((JSON.parse(columnsKey) as SpreadsheetColumn[]).map((column) => [column.id, column])), [columnsKey]);
  const settingsFor = (column: number) => columnSettings.get(columnIds[column] ?? "");
  const sizingInput = {
    ids: columnIds,
    columns,
    initialWidth: (column: number) => initialColumnWidths?.[column] ?? (column < 7 ? 170 : 140),
  };
  const [columnSizing, setColumnSizing] = useState(() => reconcileColumnSizing(undefined, {
    ...sizingInput,
    initialWidth: (column) => initialState?.columnWidths[column] ?? sizingInput.initialWidth(column),
  }));
  const [hiddenFormats, setHiddenFormats] = useState<ReadonlyMap<string, readonly FormatSpan[]>>(() => new Map());
  /** Focus was in the grid when its columns changed, perhaps on a cell or editor that is about to go. */
  const refocus = useRef(false);
  const nextSizing = reconcileColumnSizing(columnSizing, sizingInput);
  if (nextSizing !== columnSizing) {
    setColumnSizing(nextSizing);
    if (!sameColumnIds(columnSizing.ids, columnIds)) {
      refocus.current = typeof document !== "undefined" && Boolean(viewportRef.current?.contains(document.activeElement));
      const moveColumn = columnMover(columnSizing.ids, columnIds);
      const follow = (point: GridPoint): GridPoint => ({ row: point.row, column: moveColumn(point.column) ?? Math.max(0, Math.min(point.column, columnCount - 1)) });
      setSelection((current) => ({ anchor: follow(current.anchor), focus: follow(current.focus) }));
      setCopyRange(undefined);
      const moved = moveColumnFormats(formats, new RangeStore<CellFormat>(), columnSizing.ids, columnIds, hiddenFormats);
      setFormats(moved.formats);
      setHiddenFormats(moved.hidden);
      if (editing) {
        const column = moveColumn(editing.column);
        // The edited column is gone: drop the draft, or its closing blur would
        // save it into whichever column took its place.
        if (column === undefined) { editEnded.current = true; setEditing(null); }
        else if (column !== editing.column) setEditing({ row: editing.row, column });
      }
    }
  }
  useIsomorphicLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    if (!viewportRef.current?.contains(document.activeElement)) viewportRef.current?.focus({ preventScroll: true });
  }, [columnSizing.ids]);
  const columnWidths = columnSizing.widths;
  const setColumnWidths = useCallback((update: (widths: readonly number[]) => readonly number[]) => setColumnSizing((current) => {
    const widths = update(current.widths);
    return widths === current.widths || widths.every((width, index) => width === current.widths[index]) ? current : { ...current, widths };
  }), []);
  /** A hand resize wins over `width: "auto"` until the host changes the width; fitting hands it back. */
  const pinColumn = (column: number, pin: boolean) => {
    const id = columnIds[column];
    if (id === undefined) return;
    setColumnSizing((current) => {
      if (current.pinned.has(id) === pin) return current;
      const pinned = new Set(current.pinned);
      if (pin) pinned.add(id); else pinned.delete(id);
      return { ...current, pinned };
    });
  };
  const [rowHeights, setRowHeights] = useState<number[]>(() => initialState?.rowHeights
    ? [...initialState.rowHeights]
    : Array.from({ length: rowCount }, (_, row) => initialRowHeights?.[row] ?? defaultRowHeight));
  // `rowHeaders: false` frees the header column's width everywhere it is laid
  // out (offsets, cells, fill handle) without renumbering any column.
  const rowHeaderWidthResolved = rowHeaders ? rowHeaderWidth : 0;
  // Stretching measures the scroll container; `"none"` never measures.
  const [viewportWidth, setViewportWidth] = useState(0);
  useIsomorphicLayoutEffect(() => {
    if (stretch === "none") {
      setViewportWidth(0);
      return;
    }
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => setViewportWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [stretch]);
  // Widths the renderer lays out: configured widths, or their stretched fill of
  // the container. A hand resize and every host callback keep the base widths.
  const renderColumnWidths = useMemo(
    () => stretchColumnWidths(columnWidths, viewportWidth - rowHeaderWidthResolved, stretch, columnSizing.ids.map((id) => columnSettings.get(id ?? "")?.maxWidth)),
    [columnSettings, columnSizing.ids, columnWidths, rowHeaderWidthResolved, stretch, viewportWidth],
  );
  // The theme's `--row-height` is measured after mount, so rows seeded with
  // the fallback are re-baked once the real height arrives. Explicit heights
  // (`initialState`/`initialRowHeights` or a hand resize) and hidden rows (`0`)
  // are left alone.
  const autoRowHeightRef = useRef(defaultRowHeight);
  useIsomorphicLayoutEffect(() => {
    const previous = autoRowHeightRef.current;
    autoRowHeightRef.current = defaultRowHeight;
    setRowHeights((current) => rebaseAutoRowHeights(current, previous, defaultRowHeight, (row) => initialState?.rowHeights?.[row] ?? initialRowHeights?.[row]));
  }, [defaultRowHeight, initialState, initialRowHeights]);
  const [frozenRowCount, setFrozenRowCount] = useState(initialState?.frozenRows ?? initialFrozenRows);
  const [frozenColumnCount, setFrozenColumnCount] = useState(initialState?.frozenColumns ?? initialFrozenColumns);
  const [contextMenu, setContextMenu] = useState<{ axis: "row" | "column"; index: number; fieldId?: string; x: number; y: number }>();
  const closeContextMenu = useCallback(() => {
    setContextMenu(undefined);
    viewportRef.current?.focus({ preventScroll: true });
  }, []);
  const [findPanel, setFindPanel] = useState<"find" | "replace">();
  const [findQuery, setFindQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [validationError, setValidationError] = useState<string>();
  const [writeStates, setWriteStates] = useState(new Map<string, Readonly<{ status: WriteStatus; write: FieldWrite; before?: string }>>());
  const [announcement, setAnnouncement] = useState("");
  const announcerTimer = useRef<number | undefined>(undefined);
  const announce = useCallback((message: string) => {
    window.clearTimeout(announcerTimer.current);
    announcerTimer.current = window.setTimeout(() => setAnnouncement(message), 150);
  }, []);
  // Every sort/filter change flows through one place so the host's dedicated
  // notifications fire exactly when those surfaces change, alongside the whole
  // query callback.
  const applyQuery = useCallback((next: DatasetQuery) => {
    if (!sameClauses(query.sort, next.sort)) onSortChange?.(next.sort ?? []);
    if (!sameClauses(query.filters, next.filters)) onFiltersChange?.(next.filters ?? []);
    onQueryChange?.(next);
  }, [onFiltersChange, onQueryChange, onSortChange, query]);
  const cutStatusRef = useRef<SpreadsheetCutStatus | null>(null);
  const updateCutStatus = useCallback((next: SpreadsheetCutStatus | null) => {
    if (next === null && cutStatusRef.current === null) return;
    cutStatusRef.current = next;
    clipboard?.onCutStatusChange?.(next);
  }, [clipboard]);
  const writeStateTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const clickTimingFrame = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    for (const timer of writeStateTimers.current.values()) clearTimeout(timer);
    writeStateTimers.current.clear();
  }, []);
  useEffect(() => () => {
    if (clickTimingFrame.current !== undefined && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(clickTimingFrame.current);
  }, []);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const shortcutHelpRef = useRef<HTMLElement | null>(null);
  // Find panel and the shortcut-help modal both close on Escape no matter
  // which of their controls holds focus — handle it at document level while
  // they are open rather than delegating on a static container.
  useEffect(() => {
    if (!findPanel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setFindPanel(undefined);
      viewportRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [findPanel]);
  useEffect(() => {
    if (!showShortcutHelp) return;
    const dialog = shortcutHelpRef.current;
    dialog?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setShowShortcutHelp(false);
        viewportRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !dialog?.contains(document.activeElement)) return;
      const focusables = Array.from(dialog.querySelectorAll<HTMLElement>("button"));
      if (focusables.length === 0) return;
      event.preventDefault();
      focusables[0]?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (dialog && !dialog.contains(event.target as Node)) {
        setShowShortcutHelp(false);
        viewportRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [showShortcutHelp]);

  const worksheet = worksheetRef.current;
  // A bound grid owns no row identity: rows are server records, so structure
  // ops and local sort must not move values between addresses. `recordIdForRow`
  // presence is the bound signal — a header passed for display metadata alone
  // leaves the grid unbound.
  const bound = datasetHeader?.recordIdForRow !== undefined;
  const hostRows = bound || hostManagesRows;
  // With the rows left to the host there is no local change to apply, so the row
  // menu's insert/delete entries only appear when a hook lets the host take over.
  const canInsertRows = !hostRows || onBeforeRowsInsert !== undefined || onRowsInserted !== undefined;
  const canRemoveRows = !hostRows || onBeforeRowsRemove !== undefined || onRowsRemoved !== undefined;
  // Lookups hoisted out of the per-cell render loop and the local view.
  const fieldByColumn = useMemo(
    () => new Map((datasetHeader?.fields ?? []).map((field) => [field.column, field])),
    [datasetHeader],
  );
  const columnByFieldId = useMemo(
    () => new Map(fieldIds.flatMap((fieldId, column) => fieldId === undefined ? [] : [[fieldId, column] as const])),
    [fieldIds],
  );

  // ── Local view for identity-keyed bound grids ────────────────────────────
  // A bound grid keeps `data` in record order: values never move between
  // records. A local sort or filter is instead applied as a display → source
  // row mapping, so the visible order and membership change while every write,
  // annotation and field write still resolves the record behind the row the
  // user sees. Unbound grids keep their physical local sort below.
  const cellValueAt = useCallback((row: number, column: number): string => {
    const raw = data.get(cellKey({ row, column })) ?? "";
    return raw.startsWith("=") ? displayValue(worksheet, { row, column }) : raw;
  }, [data, worksheet]);
  const holdView = viewUpdates === "on-query";
  const reportsView = onViewChange !== undefined;
  /** Record id per stored row, listed only for the features that follow records. */
  const recordIdsRef = useRef<readonly (string | undefined)[] | undefined>(undefined);
  const recordIds = useMemo(() => {
    const next = datasetHeader?.recordIdForRow && (controlled || holdView || reportsView)
      ? Array.from({ length: rowCount }, (_, row) => datasetHeader.recordIdForRow?.(row))
      : undefined;
    recordIdsRef.current = keepEqualList(recordIdsRef.current, next);
    return recordIdsRef.current;
  }, [controlled, datasetHeader, holdView, reportsView, rowCount]);
  const [viewRefresh, setViewRefresh] = useState(0);
  const heldViewRef = useRef<HeldGridView | undefined>(undefined);
  const builtViewRef = useRef<GridView | undefined>(undefined);
  const view = useMemo<GridView | undefined>(() => {
    if (!bound || sortMode !== "local") return undefined;
    const columnFor = (fieldId: string) => columnByFieldId.get(fieldId);
    const build = () => buildGridView({
      rowCount,
      query,
      columnFor,
      valueAt: cellValueAt,
      // Rows without a record are placeholders, so an active view shows the
      // records that exist rather than thousands of empty rows.
      hasRow: (row) => datasetHeader?.recordIdForRow?.(row) !== undefined,
    });
    if (!holdView || !recordIds) {
      // A host may pass a new header object on every render. An equal view keeps
      // its identity, or reporting the selection to such a host would never end.
      const next = build();
      if (!next || keepEqualList(builtViewRef.current?.rows, next.rows) === next.rows) builtViewRef.current = next;
      return builtViewRef.current;
    }
    heldViewRef.current = holdGridView(heldViewRef.current, `${viewRefresh}:${viewQuerySignature(query, columnFor)}`, recordIds, build);
    return heldViewRef.current.view;
  }, [bound, sortMode, rowCount, query, columnByFieldId, cellValueAt, datasetHeader, holdView, recordIds, viewRefresh]);
  /** Number of rows the grid displays (fewer than `rowCount` when filtered). */
  const viewRowCount = view ? view.rows.length : rowCount;
  /** Source row a displayed row shows; -1 when the view hides it. */
  const sourceRowOf = useCallback((row: number) => viewSourceRow(view, row), [view]);
  /** Display row a source row appears at; -1 when the view hides it. */
  const displayRowOf = useCallback((row: number) => viewDisplayRow(view, row), [view]);
  /** Resolves a displayed coordinate to the stored address it shows ("" when hidden). */
  const keyFor = useCallback((point: GridPoint): string => viewCellKey(view, point), [view]);
  const cellKeyAt = useCallback((row: number, column: number) => keyFor({ row, column }), [keyFor]);
  const rowHeightAt = useCallback(
    (row: number) => rowHeights[sourceRowOf(row)] ?? defaultRowHeight,
    [defaultRowHeight, rowHeights, sourceRowOf],
  );

  // A local view re-orders and hides rows, so a selection held in display rows
  // would otherwise point at a different record after the order settles. Remap
  // it by record (source row) so the selected records survive a sort or filter;
  // a record the filter now hides keeps its display position.
  //
  // When the host owns the cells it may also add, remove or reorder rows at any
  // time, so there the selection and an open editor follow their record too: an
  // editor left behind would save its value into whichever record took the row.
  const previousViewRef = useRef<{ view: GridView | undefined; recordIds: readonly (string | undefined)[] | undefined; rowCount: number } | null>(null);
  useIsomorphicLayoutEffect(() => {
    const previous = previousViewRef.current;
    const followed = controlled ? recordIds : undefined;
    previousViewRef.current = { view, recordIds: followed, rowCount: viewRowCount };
    if (previous === null || (previous.view === view && previous.recordIds === followed)) return;
    // The append row is a place to be as well, one past the last record.
    const lastRow = followed && !readOnly && appendRowEnabled(appendRow) ? viewRowCount : Math.max(0, viewRowCount - 1);
    /** Where the record shown at `row` is now; undefined when it isn't shown any more. */
    const locate = (row: number): number | undefined => {
      const source = viewSourceRow(previous.view, row);
      const recordId = previous.recordIds?.[source];
      // No record to follow (a blank row), so the position is what stays.
      if (source < 0 || (followed && recordId === undefined)) return row;
      const next = !followed || followed[source] === recordId ? source : followed.indexOf(recordId);
      const display = next < 0 ? -1 : viewDisplayRow(view, next);
      return display < 0 ? undefined : display;
    };
    setSelection((current) => {
      const spansRows = followed !== undefined
        && Math.min(current.anchor.row, current.focus.row) === 0
        && Math.max(current.anchor.row, current.focus.row) === previous.rowCount - 1
        && current.anchor.row !== current.focus.row;
      const remap = (row: number) => spansRows
        ? (row === 0 ? 0 : Math.max(0, viewRowCount - 1))
        : Math.min(locate(row) ?? row, lastRow);
      const anchor = { row: remap(current.anchor.row), column: current.anchor.column };
      const focus = { row: remap(current.focus.row), column: current.focus.column };
      return anchor.row === current.anchor.row && focus.row === current.focus.row
        ? current
        : { anchor, focus };
    });
    if (!followed || !editing) return;
    const row = locate(editing.row);
    if (row === undefined) {
      // Its record is gone, so there is nowhere to save the draft.
      editEnded.current = true;
      setEditing(null);
      setFormulaReference(null);
    } else if (row !== editing.row) setEditing({ row, column: editing.column });
  }, [appendRow, controlled, editing, readOnly, recordIds, view, viewRowCount]);

  const shownRows = useMemo<SpreadsheetViewChange | undefined>(() => {
    if (!reportsView || !recordIds) return undefined;
    const rowIds: string[] = [];
    const rows: number[] = [];
    for (let row = 0; row < viewRowCount; row += 1) {
      const source = viewSourceRow(view, row);
      const recordId = recordIds[source];
      if (recordId === undefined) continue;
      rowIds.push(recordId);
      rows.push(source);
    }
    return { rowIds, rows };
  }, [recordIds, reportsView, view, viewRowCount]);
  const reportedRowsRef = useRef<SpreadsheetViewChange | undefined>(undefined);
  useEffect(() => {
    if (!shownRows) return;
    const reported = reportedRowsRef.current;
    if (reported
      && keepEqualList(reported.rowIds, shownRows.rowIds) === reported.rowIds
      && keepEqualList(reported.rows, shownRows.rows) === reported.rows) return;
    reportedRowsRef.current = shownRows;
    onViewChange?.(shownRows);
  }, [onViewChange, shownRows]);

  const rowVirtualizer = useVirtualizer({
    count: viewRowCount,
    getScrollElement: () => viewportRef.current,
    estimateSize: (row) => rowHeightAt(row),
    overscan: 8,
    useFlushSync: false,
  });
  const columnVirtualizer = useVirtualizer({
    horizontal: true,
    count: columnCount,
    getScrollElement: () => viewportRef.current,
    estimateSize: (column) => renderColumnWidths[column] ?? 140,
    overscan: 3,
    useFlushSync: false,
  });

  const formulaFields = useMemo(() => Array.from({ length: columnCount }, (_, column) => ({
    column,
    label: data.get(cellKey({ row: 0, column })) ?? columnLabel(column),
  })), [columnCount, data]);
  const formulaRegions = useMemo(() => {
    const rowsByColumn = new Map<number, number[]>();
    for (const [address, value] of data) {
      if (value === "") continue;
      try {
        const point = parseAddress(address);
        if (editing && samePoint(point, editing)) continue;
        const rows = rowsByColumn.get(point.column) ?? [];
        rows.push(point.row);
        rowsByColumn.set(point.column, rows);
      } catch { /* Ignore non-cell keys. */ }
    }
    const regions: { label: string; reference?: string; detail: string; distance: number }[] = [];
    for (const [column, unsortedRows] of rowsByColumn) {
      const rows = [...new Set(unsortedRows)].sort((a, b) => a - b);
      let start = rows[0];
      let previous = rows[0];
      const add = (end: number) => {
        if (end - start < 1) return;
        const label = `${columnLabel(column)}${start + 1}:${columnLabel(column)}${end + 1}`;
        const configuredField = datasetHeader?.fields.find((item) => item.column === column);
        const field = configuredField?.label ?? formulaFields[column]?.label;
        regions.push({
          label,
          reference: configuredField ? `[${configuredField.id}]` : undefined,
          detail: `${field && field !== columnLabel(column) ? `${field} · ` : ""}${end - start + 1} populated cells`,
          distance: editing ? Math.abs(column - editing.column) + Math.abs(start - sourceRowOf(editing.row)) / 100 : column,
        });
      };
      for (const row of rows.slice(1)) {
        if (row !== previous + 1) { add(previous); start = row; }
        previous = row;
      }
      add(previous);
    }
    return regions.sort((a, b) => a.distance - b.distance).slice(0, 12);
  }, [data, datasetHeader, editing, formulaFields, sourceRowOf]);
  const structuredRanges = useMemo(() => new Map<string, string>(formulaRegions.flatMap((region) => {
    const fieldId = /^\[([^\]]+)\]$/.exec(region.reference ?? "")?.[1];
    return fieldId ? [[fieldId, region.label]] : [];
  })), [formulaRegions]);
  useEffect(() => { structuredRangesRef.current = structuredRanges; }, [structuredRanges]);
  const structuredRangeSignature = [...structuredRanges].map(([field, region]) => `${field}:${region}`).join("|");
  const suggestions = useMemo(
    // Field suggestions name the stored cell (`B4`), so they read the source row.
    () => editing ? formulaSuggestions(draft, sourceRowOf(editing.row), formulaFields, formulaRegions) : [],
    [draft, editing, formulaFields, formulaRegions, sourceRowOf],
  );
  const referencedRanges = useMemo(
    () => editing ? formulaReferenceRanges(draft).slice(0, 24) : [],
    [draft, editing],
  );
  const suggestedRange = useMemo(() => {
    const suggestion = suggestions[0];
    if (!editing || formulaReference || referencedRanges.length > 0 || suggestion?.kind !== "region") return null;
    const preview = formulaReferenceRanges(`=${suggestion.previewRange ?? suggestion.replacement}`)[0];
    return preview ?? null;
  }, [editing, formulaReference, referencedRanges.length, suggestions]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: structuredRangeSignature is the content signature of the structuredRanges map, which keeps a stable identity
  const semanticReferences = useMemo(() => {
    if (!editing) return [];
    return [...draft.matchAll(/\[([^\]]+)\]/g)].flatMap((match) => {
      const label = structuredRanges.get(match[1]);
      const reference = label ? formulaReferenceRanges(`=${label}`)[0] : undefined;
      return reference ? [reference] : [];
    });
  }, [draft, editing, structuredRanges, structuredRangeSignature]);
  const displayedReferenceRanges = [
    ...(suggestedRange ? [suggestedRange] : []),
    ...semanticReferences,
    ...referencedRanges,
  ];
  const editingField = editing ? datasetHeader?.fields.find((field) => field.column === editing.column) : undefined;
  const editingColumnId = editing ? fieldIds[editing.column] : undefined;
  const activeCustomEditor = editing
    ? selectCustomEditor(customEditors, { point: editing, columnId: editingColumnId, field: editingField })
    : undefined;
  const columnOffsets = useMemo(() => {
    const offsets = [0];
    for (const width of renderColumnWidths) offsets.push(offsets[offsets.length - 1] + width);
    return offsets;
  }, [renderColumnWidths]);
  const rowOffsets = useMemo(
    () => rowOffsetTable(viewRowCount, (index) => rowHeightAt(index)),
    [rowHeightAt, viewRowCount],
  );
  // Frozen columns ride the imperative --sheet-scroll-left custom property
  // (set in onScroll), the same way frozen rows ride --sheet-scroll-top — so
  // scroll never needs a React state update just to reposition them.
  const columnLeft = (column: number, extra = 0): number | string => {
    const base = rowHeaderWidthResolved + columnOffsets[column] + extra;
    return column < frozenColumnCount ? `calc(var(--sheet-scroll-left, 0px) + ${base}px)` : base;
  };
  // COMP-02.4: the append row sits one past the last populated row. When it is
  // inside the virtual window it renders like any row (with the "+"/"new"
  // header); at the very end it is painted as an overlay past the last virtual
  // row instead. Under a local view it always sits at the end of the displayed
  // rows, since the source row that follows the data may be filtered away.
  const appendIndex = useMemo(() => (readOnly ? undefined : appendRowIndex(data, appendRow)), [appendRow, data, readOnly]);
  const appendEnabled = appendIndex !== undefined && appendRowEnabled(appendRow);
  // A grid that offers the append row also grows to take a paste that is taller
  // than the sheet (Excel behaviour); a sorted/filtered view cannot, as its
  // display rows do not map to new source rows.
  const pasteGrowsRows = !readOnly && !view && appendRowEnabled(appendRow);
  const pasteRowLimit = pasteGrowsRows ? viewRowCount + MAX_PASTE_GROWTH_ROWS : viewRowCount;
  const clampSelection = useCallback((next: GridSelection): GridSelection => ({
    anchor: clampGridPoint(next.anchor, viewRowCount, columnCount),
    focus: clampGridPoint(next.focus, viewRowCount, columnCount),
  }), [columnCount, viewRowCount]);
  const appendDisplayIndex = appendEnabled && appendIndex !== undefined ? (view ? viewRowCount : appendIndex) : undefined;
  /** Source row the append row creates into: the row after the last populated one. */
  const appendSourceRow = appendIndex ?? 0;
  const appendInRows = appendDisplayIndex !== undefined && appendDisplayIndex < viewRowCount;
  const appendBeyond = appendDisplayIndex !== undefined && (view !== undefined || appendIndex === rowCount);
  const draftRow = appendEnabled && editing?.row === appendDisplayIndex;
  /** Whether cells of a column take their value from a list (a boolean has its own control). */
  const showsOptions = (column: number) => {
    const field = fieldByColumn.get(column);
    return Boolean(field?.options?.length) && field?.dataType !== "boolean";
  };
  const datasetHeaderHeight = columnGroups && columnGroups.length > 0 ? (columnGroups.some((group) => group.description) ? 40 : 20) : 0;
  const contentWidth = rowHeaderWidthResolved + columnVirtualizer.getTotalSize();
  const contentHeight = headerHeight + datasetHeaderHeight + rowVirtualizer.getTotalSize() + (appendBeyond ? (rowHeights[rowCount] ?? defaultRowHeight) : 0);
  const virtualRows = rowVirtualizer.getVirtualItems();
  const virtualColumns = columnVirtualizer.getVirtualItems();
  const viewportRange = {
    rowStart: virtualRows[0]?.index ?? 0,
    rowEnd: virtualRows.at(-1)?.index ?? 0,
    columnStart: virtualColumns[0]?.index ?? 0,
    columnEnd: virtualColumns.at(-1)?.index ?? 0,
  };
  const visibleRows = [...new Set([
    ...Array.from({ length: Math.min(frozenRowCount, viewRowCount) }, (_, row) => row),
    ...virtualRows.map((item) => item.index),
  ])];
  const renderRows = appendInRows && appendDisplayIndex !== undefined && !visibleRows.includes(appendDisplayIndex)
    ? [...visibleRows, appendDisplayIndex].sort((a, b) => a - b)
    : visibleRows;
  const renderColumns = [...new Set([
    ...Array.from({ length: Math.min(frozenColumnCount, columnCount) }, (_, column) => column),
    ...virtualColumns.map((item) => item.index),
  ])].map((index) => ({ index }));
  const range = normaliseSelection(selection);
  useEffect(() => {
    const cells = (range.bottom - range.top + 1) * (range.right - range.left + 1);
    const scope = cells === 1 ? selectionLabel(selection) : `${cells.toLocaleString()} cells selected, ${selectionLabel(selection)}`;
    announce(scope);
  }, [announce, range.bottom, range.left, range.right, range.top, selection]);
  const announcedWrites = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const [address, state] of writeStates) {
      if (announcedWrites.current.has(address)) continue;
      announcedWrites.current.add(address);
      announce(state.status === "saved" ? "Saved" : state.status === "conflict" ? "Save conflict" : state.status === "failed" ? "Save failed" : "Saving");
      break;
    }
  }, [announce, writeStates]);
  const previewRange = fillTarget ? {
    top: Math.min(range.top, fillTarget.row),
    bottom: Math.max(range.bottom, fillTarget.row),
    left: Math.min(range.left, fillTarget.column),
    right: Math.max(range.right, fillTarget.column),
  } : range;

  // Spill-aware selection: resolve the active cell through the worksheet's
  // spill ownership during render (no engine state in React state) and box
  // the full spill extent for the dashed spill-range outline below.
  const activeKey = cellKeyAt(selection.focus.row, selection.focus.column);
  const spillOwner = activeKey === "" ? undefined : worksheet.spills.owner(activeKey);
  const spillBox = (() => {
    if (!spillOwner) return undefined;
    const addresses = worksheet.spills.range(spillOwner);
    if (addresses.length < 2) return undefined;
    let top = viewRowCount, left = columnCount, bottom = -1, right = -1;
    for (const address of addresses) {
      try {
        const point = parseAddress(address);
        if (point.column < 0 || point.column >= columnCount) continue;
        // Spill addresses are stored rows; paint them where their records show.
        const displayRow = displayRowOf(point.row);
        if (displayRow < 0) continue;
        top = Math.min(top, displayRow); left = Math.min(left, point.column);
        bottom = Math.max(bottom, displayRow); right = Math.max(right, point.column);
      } catch { /* Ignore non-cell keys. */ }
    }
    return bottom >= top && right >= left ? { top, left, bottom, right } : undefined;
  })();

  // Excel-style copy marquee: the copied range keeps an animated dashed
  // outline that survives selection moves and pastes (repeat-paste), and is
  // dismissed by Escape, a fresh edit, or clearing cells. Clamp to the grid
  // in case rows or columns were removed after the copy.
  const copyBox = copyRange && copyRange.top < viewRowCount && copyRange.left < columnCount
    ? { top: copyRange.top, left: copyRange.left, bottom: Math.min(copyRange.bottom, viewRowCount - 1), right: Math.min(copyRange.right, columnCount - 1) }
    : undefined;
  const selectionIsCopySource = copyBox !== undefined && !fillTarget
    && copyBox.top === range.top && copyBox.bottom === range.bottom
    && copyBox.left === range.left && copyBox.right === range.right;

  const pushHistory = useCallback((mutation: GridMutation) => {
    if (isEmptyMutation(mutation)) return false;
    past.current.push(historyEntry(mutation, datasetHeader));
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    emitMutationAudit(onMutation, mutation);
    return true;
  }, [datasetHeader, onMutation]);
  useEffect(() => { adoptCreatedRecords(past.current, datasetHeader, data); }, [data, datasetHeader]);

  const reportCells = useCallback((mutation: GridMutation, source: SpreadsheetMutationSource) => {
    if (!onCellsChangeRef.current || mutation.cells.length === 0) return;
    onCellsChangeRef.current(buildCellChanges({ ...mutation, intended: undefined }, datasetHeader), source);
  }, [datasetHeader]);

  const [heldWrites, setHeldWrites] = useState<ReadonlyMap<string, HeldFieldWrite>>(() => new Map());
  const heldWritesRef = useRef(heldWrites);
  useEffect(() => { heldWritesRef.current = heldWrites; }, [heldWrites]);
  /** Authoritative write pipeline: write-state badge tracking per address. */
  const updateWriteState = useCallback((entry: Readonly<{ write: FieldWrite; before?: string }>, status: WriteStatus) => {
    const { write, before } = entry;
    const existingTimer = writeStateTimers.current.get(write.address);
    if (existingTimer) clearTimeout(existingTimer);
    writeStateTimers.current.delete(write.address);
    setWriteStates((current) => new Map(current).set(write.address, { status, write, before }));
    onWriteStateChange?.(write.address, status);
    if (status === "saved") {
      writeStateTimers.current.set(write.address, setTimeout(() => {
        writeStateTimers.current.delete(write.address);
        setWriteStates((current) => {
          if (current.get(write.address)?.status !== "saved") return current;
          const next = new Map(current);
          next.delete(write.address);
          return next;
        });
      }, 1400));
    }
  }, [onWriteStateChange]);

  const emitFieldWrite = useCallback((write: FieldWrite, before?: string) => {
    if (!onFieldWrite) return;
    const entry = { write, before };
    updateWriteState(entry, "pending");
    Promise.resolve(onFieldWrite(write)).then(
      () => updateWriteState(entry, "saved"),
      (error: unknown) => updateWriteState(entry, writeFailureStatus(error, write)),
    );
  }, [onFieldWrite, updateWriteState]);

  /**
   * Bulk write dispatch for grid mutations (paste, clear, fill, replace-all):
   * held-policy writes enqueue exactly like the single-edit path, and the rest
   * reach the host in one `onFieldWrites` call (one adapter commit) or one
   * `onFieldWrite` call each when the host only implements the single form.
   */
  const emitFieldWrites = useCallback((entries: readonly MutationFieldWrite[]) => {
    if (!entries.length || (!onFieldWrite && !onFieldWrites)) return;
    let held = heldWritesRef.current;
    let heldChanged = false;
    const immediate: MutationFieldWrite[] = [];
    for (const entry of entries) {
      if (fieldWritePolicy?.(entry.write) === "hold") {
        held = holdFieldWrite(held, entry.write, entry.before);
        heldChanged = true;
      } else {
        immediate.push(entry);
      }
    }
    if (heldChanged) {
      heldWritesRef.current = held;
      setHeldWrites(held);
      onHeldFieldWritesChange?.([...held.values()].map((entry) => entry.write));
    }
    if (!immediate.length) return;
    const settle = (entry: MutationFieldWrite, error: unknown) => updateWriteState(entry, error === undefined ? "saved" : writeFailureStatus(error, entry.write));
    for (const entry of immediate) updateWriteState(entry, "pending");
    if (onFieldWrites) {
      Promise.resolve(onFieldWrites(immediate.map((entry) => entry.write))).then(
        () => { for (const entry of immediate) settle(entry, undefined); },
        (error) => { for (const entry of immediate) settle(entry, error); },
      );
      return;
    }
    for (const entry of immediate) {
      Promise.resolve(onFieldWrite?.(entry.write)).then(
        () => settle(entry, undefined),
        (error) => settle(entry, error),
      );
    }
  }, [fieldWritePolicy, onFieldWrite, onFieldWrites, onHeldFieldWritesChange, updateWriteState]);

  const runFieldWrite = useCallback((write: FieldWrite, before?: string) => {
    if (!onFieldWrite) return;
    if (fieldWritePolicy?.(write) === "hold") {
      // Field-write policy: the write stays local (visible, undoable) and the
      // host owns persistence. A re-edit of the same cell replaces its held
      // write; the host flushes or discards through the handle.
      const next = holdFieldWrite(heldWritesRef.current, write, before);
      heldWritesRef.current = next;
      setHeldWrites(next);
      onHeldFieldWritesChange?.([...next.values()].map((entry) => entry.write));
      return;
    }
    emitFieldWrite(write, before);
  }, [emitFieldWrite, fieldWritePolicy, onFieldWrite, onHeldFieldWritesChange]);

  /**
   * Applies a grid mutation locally and emits its bound-cell field writes.
   * `emitFieldWrites: false` is for mutations that must not persist — the
   * single-edit path dispatches its own write, and structure/sort mutations
   * move values between addresses so row→record identity no longer holds.
   * The pre-commit gate runs first: a rejected mutation applies nothing.
   */
  const commitMutation = useCallback((mutation: GridMutation, options?: SpreadsheetCommitOptions): SpreadsheetCommitOutcome => {
    const resolved = resolveBeforeCellsChange(beforeCellsChange, mutation, options?.source ?? "edit", datasetHeader);
    if (!resolved) return { status: "rejected" };
    if (!pushHistory(resolved)) return { status: "empty" };
    const writes = options?.emitFieldWrites === false ? [] : fieldWritesForMutation(resolved, datasetHeader);
    if (!controlled) {
      applyWorksheetMutation(worksheet, resolved);
      updateOwnData((current) => applyCellMutation(current, resolved));
    }
    emitFieldWrites(writes);
    reportCells(resolved, options?.source ?? "edit");
    return { status: "applied", mutation: resolved };
  }, [beforeCellsChange, controlled, datasetHeader, emitFieldWrites, pushHistory, reportCells, updateOwnData, worksheet]);

  const commit = useCallback((next: ReadonlyMap<string, string>, label = "Edit cells", affectedAddresses?: Iterable<string>, options?: SpreadsheetCommitOptions) => {
    const mutation = cellMutation(label, data, next, affectedAddresses);
    return commitMutation(options?.intended?.length ? { ...mutation, intended: options.intended } : mutation, options);
  }, [commitMutation, data]);


  // Declarative per-column display defaults (units, precision, number format)
  // from the host's dataset header — display only, never stored values.
  const columnDisplay = useMemo(
    () => columnDisplayDefaults(datasetHeader?.fields ?? []),
    [datasetHeader],
  );

  // Two namespaces: record-keyed annotations match bound cells by
  // (recordId, fieldId) wherever the record renders; address-keyed entries
  // (unbound sheets, free columns, legacy state) match by coordinate. A bound
  // cell never adopts a record-keyed note through its stale stored address.
  const annotationMaps = useMemo(() => {
    const byRecord = new Map<string, CellAnnotation>();
    const byAddressKeyed = new Map<string, CellAnnotation>();
    const byAddressAll = new Map<string, CellAnnotation>();
    for (const annotation of annotations) {
      if (annotation.recordId !== undefined && annotation.fieldId !== undefined) {
        byRecord.set(`${annotation.recordId}\u0000${annotation.fieldId}`, annotation);
      } else {
        byAddressKeyed.set(annotation.address, annotation);
      }
      byAddressAll.set(annotation.address, annotation);
    }
    return { byRecord, byAddressKeyed, byAddressAll };
  }, [annotations]);

  const canEdit = useCallback((point: GridPoint) => {
    if (readOnly) return false;
    // `readOnlyRows` is host data, indexed by the row's record (source row).
    if (readOnlyRows.has(sourceRowOf(point.row))) return false;
    const field = fieldByColumn.get(point.column);
    return field?.writable !== false;
  }, [fieldByColumn, readOnly, readOnlyRows, sourceRowOf]);

  /** Column width steps name their field, so they still find it after columns moved. */
  const applyWidthHistory = useCallback((mutation: GridMutation, direction: "forward" | "backward" = "forward") => {
    for (const change of mutation.columnWidths) {
      const column = change.fieldId === undefined ? change.column : columnSizing.ids.indexOf(change.fieldId);
      if (column < 0) continue;
      const next = applyColumnWidthMutation(columnWidths, { ...mutation, columnWidths: [{ ...change, column }] }, direction);
      setColumnWidths(() => next);
      onColumnWidthsChange?.(next, { column, fieldId: change.fieldId, width: next[column] });
    }
  }, [columnSizing.ids, columnWidths, onColumnWidthsChange, setColumnWidths]);

  /** The host's own series for a column, for the fill handle. */
  const fillSeries = useCallback((column: number) => {
    const field = fieldByColumn.get(column);
    return field?.fillValue ? { fieldId: field.id, fillValue: field.fillValue } : undefined;
  }, [fieldByColumn]);

  const replay = useCallback((direction: "undo" | "redo") => {
    const from = direction === "undo" ? past : future;
    const to = direction === "undo" ? future : past;
    for (let entry = from.current.pop(); entry; entry = from.current.pop()) {
      const { formats: formatChange, columnWidths: widthChanges, label } = entry.mutation;
      const cells = replayCells(entry, direction, { data: dataRef.current, header: datasetHeader, rowCount });
      // Nothing left to change: the host refused the edit, put the value back
      // itself or removed the record. Go on to the entry before it.
      if (cells.length === 0 && !formatChange && widthChanges.length === 0) continue;
      const proposed: GridMutation = { label, cells, columnWidths: [] };
      const resolved = controlled ? resolveBeforeCellsChange(beforeCellsChange, proposed, direction, datasetHeader) : proposed;
      if (!resolved) {
        from.current.push(entry);
        return;
      }
      to.current.push(entry);
      if (!controlled) {
        applyWorksheetMutation(worksheet, resolved);
        updateOwnData((current) => applyCellMutation(current, resolved));
      }
      const { mutation } = entry;
      const way = direction === "undo" ? "backward" : "forward";
      setFormats((current) => mutationFormat(current, mutation, way));
      applyWidthHistory(mutation, way);
      // The audit trail describes an undo as the original change, run backward.
      const audited = direction === "undo"
        ? resolved.cells.map((cell) => ({ address: cell.address, before: cell.after, after: cell.before }))
        : resolved.cells;
      emitMutationAudit(onMutation, { ...mutation, cells: audited }, undefined, direction === "undo" ? "backward" : undefined);
      reportCells(resolved, direction);
      return;
    }
  }, [applyWidthHistory, beforeCellsChange, controlled, datasetHeader, onMutation, reportCells, rowCount, updateOwnData, worksheet]);
  const undo = useCallback(() => replay("undo"), [replay]);
  const redo = useCallback(() => replay("redo"), [replay]);

  const writeActiveCell = useCallback((value: string) => {
    if (readOnly || !canEdit(selection.focus)) return;
    const key = cellKeyAt(selection.focus.row, selection.focus.column);
    if (key === "") return;
    commitMutation(cellChangesMutation("Edit cell", [{
      address: key,
      before: data.get(key),
      after: value === "" ? undefined : value,
    }]), { source: "edit" });
  }, [canEdit, cellKeyAt, commitMutation, data, readOnly, selection.focus]);

  const applyFormat = useCallback((patch: Partial<CellFormat>) => {
    if (readOnly) return;
    const next = formats.clone();
    const activeRow = sourceRowOf(selection.focus.row);
    const current = (activeRow < 0 ? undefined : next.get({ row: activeRow, column: selection.focus.column })) ?? {};
    // Formats are stored against the row that owns the value, so a locally
    // sorted view keeps a format with its record. A display rectangle is not a
    // contiguous source range under a view, so each cell is written on its own.
    if (view) {
      const points = new Map<string, GridPoint>();
      for (let row = range.top; row <= range.bottom; row++) {
        const source = sourceRowOf(row);
        if (source < 0) continue;
        for (let column = range.left; column <= range.right; column++) {
          const point = { row: source, column };
          points.set(cellKey(point), point);
        }
      }
      for (const point of points.values()) next.write({ start: point, end: point }, { ...current, ...patch });
    } else {
      next.write({
        start: { row: range.top, column: range.left },
        end: { row: range.bottom, column: range.right },
      }, { ...current, ...patch });
    }
    const mutation = formatMutation("Format range", formats, next);
    if (pushHistory(mutation)) setFormats(next);
  }, [formats, pushHistory, range.bottom, range.left, range.right, range.top, readOnly, selection.focus, sourceRowOf, view]);

  const hydrate = useCallback((cells: ReadonlyMap<string, SpreadsheetHydrationCell>) => {
    if (controlled) return;
    const changes = [...cells].map(([address, cell]) => ({ address, after: cell.display }));
    for (const [address, cell] of cells) worksheet.set(address, cell.binding);
    updateOwnData((current) => applyCellMutation(current, cellChangesMutation("Hydrate page", changes)));
  }, [controlled, updateOwnData, worksheet]);

  /** Swap the whole dataset for a new query result, dropping rows no longer present. */
  const replaceData = useCallback((cells: ReadonlyMap<string, SpreadsheetHydrationCell>) => {
    if (controlled) return;
    const next = new Map<string, string>();
    for (const [address, cell] of cells) {
      worksheet.set(address, cell.binding);
      if (cell.display) next.set(address, cell.display);
    }
    updateOwnData(() => next);
  }, [controlled, updateOwnData, worksheet]);

  const setFilter = useCallback((filter: FilterClause) => {
    applyQuery({ ...query, filters: [...(query.filters ?? []).filter((item) => item.fieldId !== filter.fieldId), filter] });
  }, [applyQuery, query]);

  const clearFilter = useCallback((fieldId: string) => {
    applyQuery({ ...query, filters: (query.filters ?? []).filter((item) => item.fieldId !== fieldId) });
  }, [applyQuery, query]);

  useEffect(() => {
    if (bindingResolver) worksheet.setBindingResolver(bindingResolver);
  }, [bindingResolver, worksheet]);

  // Cross-sheet reference resolution comes from `formulaEngine`; re-applying
  // invalidates dependent formulas so a changed resolver takes effect.
  useEffect(() => {
    if (formulaEngine?.referenceResolver) worksheet.setReferenceResolver(formulaEngine.referenceResolver);
  }, [formulaEngine?.referenceResolver, worksheet]);

  // A changed host normalizer needs every formula recompiled; the normalizer
  // itself reads the latest prop through `formulaEngineRef`.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the normalizer identity is the recompile trigger, not a capture
  useEffect(() => {
    worksheet.renormalizeFormulas();
  }, [formulaEngine?.formulaNormalizer, worksheet]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: structuredRangeSignature is the content signature of the structuredRanges map; it is the renormalisation trigger, not a capture
  useEffect(() => {
    worksheet.renormalizeFormulas();
  }, [structuredRangeSignature, worksheet]);

  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const reportedSelection = useRef<{ selection: GridSelection; change: SpreadsheetSelectionChange } | undefined>(undefined);
  const recordIdForRow = datasetHeader?.recordIdForRow;
  useEffect(() => {
    const address = cellKeyAt(selection.focus.row, selection.focus.column);
    const input = address === "" ? "" : data.get(address) ?? "";
    const sourceFocus = { row: sourceRowOf(selection.focus.row), column: selection.focus.column };
    const value = input.startsWith("=") ? displayValue(worksheet, sourceFocus) : input;
    const properties: readonly (keyof CellFormat)[] = ["foreground", "background", "fontWeight", "horizontalAlign", "numberFormat"];
    // Formats are stored against the rows that own the values, so the painted
    // range is the source span of the selected records, not the display box.
    let sourceTop = Infinity;
    let sourceBottom = -1;
    for (let row = range.top; row <= range.bottom; row++) {
      const source = sourceRowOf(row);
      if (source < 0) continue;
      sourceTop = Math.min(sourceTop, source);
      sourceBottom = Math.max(sourceBottom, source);
    }
    const overlaps = sourceBottom >= sourceTop
      ? formats.query({ start: { row: sourceTop, column: range.left }, end: { row: sourceBottom, column: range.right } })
      : [];
    const area = sourceBottom >= sourceTop ? (sourceBottom - sourceTop + 1) * (range.right - range.left + 1) : 0;
    const covered = overlaps.reduce((sum, entry) => {
      const top = Math.max(sourceTop, Math.min(entry.range.start.row, entry.range.end.row));
      const bottom = Math.min(sourceBottom, Math.max(entry.range.start.row, entry.range.end.row));
      const left = Math.max(range.left, Math.min(entry.range.start.column, entry.range.end.column));
      const right = Math.min(range.right, Math.max(entry.range.start.column, entry.range.end.column));
      return sum + Math.max(0, bottom - top + 1) * Math.max(0, right - left + 1);
    }, 0);
    const mixedFormats = properties.filter((property) => {
      const values = new Set<string | undefined>(overlaps.map((entry) => JSON.stringify(entry.value[property])));
      if (covered < area) values.add(undefined);
      return values.size > 1;
    });
    const aggregates = area > 1
      ? selectionAggregates(data, selection, (point) => displayValue(worksheet, { row: sourceRowOf(point.row), column: point.column }), keyFor)
      : undefined;
    const change: SpreadsheetSelectionChange = {
      address, range: selectionLabel(selection), input, error: formulaErrorMessage(value), format: formats.get(sourceFocus) ?? {}, mixedFormats, aggregates,
      top: range.top, left: range.left, bottom: range.bottom, right: range.right,
      rowIds: selectedRecordIds(range.top, range.bottom, sourceRowOf, recordIdForRow),
      active: selectionActive,
    };
    // Hosts often rebuild `datasetHeader` every render, so this runs more often
    // than anything changes. Picking the same cell again is still reported.
    const reported = reportedSelection.current;
    if (reported?.selection === selection && sameSelectionChange(reported.change, change)) return;
    reportedSelection.current = { selection, change };
    onSelectionChangeRef.current?.(change);
  }, [cellKeyAt, data, formats, keyFor, range.bottom, range.left, range.right, range.top, recordIdForRow, selection, selectionActive, sourceRowOf, worksheet]);

  useEffect(() => {
    const finishDrag = () => {
      dragSelecting.current = false;
      if (moveDrag.current) {
        const drag = moveDrag.current;
        moveDrag.current = null;
        setMovePreview(null);
        if (drag.target.row === drag.range.top && drag.target.column === drag.range.left) {
          // Pointer released without the range leaving its origin: treat the
          // press as a click and collapse the selection to the grabbed cell.
          setSelection({ anchor: drag.origin, focus: drag.origin });
        } else {
          const source: GridSelection = { anchor: { row: drag.range.top, column: drag.range.left }, focus: { row: drag.range.bottom, column: drag.range.right } };
          const moved = moveRange(data, source, drag.target, viewRowCount, columnCount, canEdit, keyFor);
          if (moved) {
            // The mutation diff only covers listed addresses — the source
            // cells must be included or their cleared values never apply.
            commit(moved.data, "Move range", [...selectionAddresses(source, keyFor), ...selectionAddresses(moved.selection, keyFor)], { source: "move", intended: moved.intended });
            setSelection(moved.selection);
            setCopyRange(undefined);
            copyBuffer.current = null;
          }
        }
      }
      if (!readOnly && fillOrigin.current && fillTargetRef.current) {
        const filled = fillSelection(data, fillOrigin.current, fillTargetRef.current, viewRowCount, columnCount, canEdit, keyFor, fillSeries);
        const outcome = commit(filled.data, "Autofill", selectionAddresses(filled.selection, keyFor), { source: "fill", intended: filled.intended });
        if (outcome.status !== "rejected") setSelection(filled.selection);
      }
      fillOrigin.current = null;
      fillTargetRef.current = null;
      setFillTarget(null);
    };
    window.addEventListener("pointerup", finishDrag);
    return () => window.removeEventListener("pointerup", finishDrag);
  }, [canEdit, columnCount, commit, data, fillSeries, keyFor, readOnly, viewRowCount]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the rendered widths are a deliberate re-measure trigger, not a capture
  useEffect(() => {
    columnVirtualizer.measure();
  }, [columnVirtualizer, renderColumnWidths]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: rowHeights is a deliberate re-measure trigger, not a capture
  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeights, rowVirtualizer]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(undefined);
    window.addEventListener("pointerdown", close, { once: true });
    return () => window.removeEventListener("pointerdown", close);
  }, [contextMenu]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: initial scroll restore is mount-only by design
  useEffect(() => {
    if (!initialState || !viewportRef.current) return;
    viewportRef.current.scrollTop = initialState.scroll.top;
    viewportRef.current.scrollLeft = initialState.scroll.left;
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: viewportRange is rebuilt every render; its numeric fields are the meaningful fields
  useEffect(() => {
    if (!view) {
      onViewportChange?.(viewportRange);
      return;
    }
    // A local view reports the source rows behind the visible window, so a
    // viewport loader keeps loading the records the user is looking at.
    const start = sourceRowOf(viewportRange.rowStart);
    const end = sourceRowOf(viewportRange.rowEnd);
    onViewportChange?.({
      rowStart: Math.max(0, Math.min(start, end)),
      rowEnd: Math.max(start, end),
      columnStart: viewportRange.columnStart,
      columnEnd: viewportRange.columnEnd,
    });
  }, [
    onViewportChange,
    sourceRowOf,
    view,
    viewportRange.columnEnd,
    viewportRange.columnStart,
    viewportRange.rowEnd,
    viewportRange.rowStart,
  ]);

  const reveal = useCallback((point: GridPoint) => {
    rowVirtualizer.scrollToIndex(point.row, { align: "auto" });
    columnVirtualizer.scrollToIndex(point.column, { align: "auto" });
  }, [columnVirtualizer, rowVirtualizer]);

  // Imperative selection/scroll for hosts (e.g. after adding a row). Rows are
  // displayed positions, so a stored row is resolved through the local view.
  const selectCellInternal = useCallback((row: number, column: number, extend: boolean) => {
    const point = clampGridPoint({ row, column }, viewRowCount, columnCount);
    setSelection((current) => selectionForPoint(current, point, extend));
    setCopyRange(undefined);
    updateCutStatus(null);
    queueMicrotask(() => {
      reveal(point);
      viewportRef.current?.focus({ preventScroll: true });
    });
  }, [columnCount, reveal, updateCutStatus, viewRowCount]);

  const selectCellAddress = useCallback((address: string, options?: { extend?: boolean }): boolean => {
    let parsed: GridPoint;
    try {
      parsed = parseAddress(address);
    } catch {
      return false;
    }
    const row = displayRowOf(parsed.row);
    if (row < 0) return false;
    selectCellInternal(row, parsed.column, options?.extend ?? false);
    return true;
  }, [displayRowOf, selectCellInternal]);

  const scrollCellIntoView = useCallback((row: number, column: number) => {
    reveal(clampGridPoint({ row, column }, viewRowCount, columnCount));
  }, [columnCount, reveal, viewRowCount]);

  const move = useCallback((delta: GridPoint, extend: boolean) => {
    const current = selectionRef.current;
    if (extend && samePoint(current.anchor, current.focus)) {
      // First Shift+arrow from a spill child covers the whole spill extent,
      // so keyboard expansion starts from the dynamic array, not one cell.
      const activeAddress = cellKeyAt(current.focus.row, current.focus.column);
      const owner = activeAddress === "" ? undefined : worksheet.spills.owner(activeAddress);
      const addresses = owner ? worksheet.spills.range(owner) : [];
      if (addresses.length > 1) {
        let top = viewRowCount, left = columnCount, bottom = -1, right = -1;
        for (const address of addresses) {
          try {
            const point = parseAddress(address);
            if (point.column < 0 || point.column >= columnCount) continue;
            const displayRow = displayRowOf(point.row);
            if (displayRow < 0) continue;
            top = Math.min(top, displayRow); left = Math.min(left, point.column);
            bottom = Math.max(bottom, displayRow); right = Math.max(right, point.column);
          } catch { /* Ignore non-cell keys. */ }
        }
        if (bottom >= top && right >= left) {
          const spillSelection = { anchor: { row: top, column: left }, focus: { row: bottom, column: right } };
          setSelection(spillSelection);
          queueMicrotask(() => reveal(spillSelection.focus));
          return;
        }
      }
    }
    const next = moveSelection(current, delta, viewRowCount, columnCount, extend);
    setSelection(next);
    queueMicrotask(() => reveal(next.focus));
  }, [cellKeyAt, columnCount, displayRowOf, reveal, viewRowCount, worksheet]);

  const hasCellValue = useCallback(
    (address: string) => (data.get(address) ?? "") !== "" || worksheet.spills.value(address) !== undefined,
    [data, worksheet],
  );

  // Ctrl+Arrow: jump to the edge of the contiguous populated/empty run in
  // that direction, Excel-style. Shift extends the selection.
  const jumpToEdge = useCallback((delta: GridPoint, extend: boolean) => {
    const current = selectionRef.current;
    const focus = edgeOfData(hasCellValue, current.focus, delta, viewRowCount, columnCount, keyFor);
    if (samePoint(focus, current.focus)) return;
    setSelection(extend ? { anchor: current.anchor, focus } : { anchor: focus, focus });
    queueMicrotask(() => reveal(focus));
  }, [columnCount, hasCellValue, keyFor, reveal, viewRowCount]);

  const selectWhole = useCallback(() => {
    setSelection({ anchor: { row: 0, column: 0 }, focus: { row: viewRowCount - 1, column: columnCount - 1 } });
  }, [columnCount, viewRowCount]);

  const beginEdit = useCallback((point: GridPoint, replaceWith?: string) => {
    if (!canEdit(point)) return;
    setSelection({ anchor: point, focus: point });
    setCopyRange(undefined);
    updateCutStatus(null);
    editCount.current += 1;
    setEditing(point);
    setDraft(replaceWith ?? data.get(cellKeyAt(point.row, point.column)) ?? "");
    setSuggestionIndex(0);
    setFormulaReference(null);
    setValidationError(undefined);
  }, [canEdit, cellKeyAt, data, updateCutStatus]);

  /** COMP-02.4: click on the append row targets its first writable cell. */
  const selectAppendRow = useCallback(() => {
    if (appendDisplayIndex === undefined || readOnly) return;
    const column = firstWritableColumn(datasetHeader?.fields ?? []);
    setSelection({ anchor: { row: appendDisplayIndex, column }, focus: { row: appendDisplayIndex, column } });
    queueMicrotask(() => viewportRef.current?.focus({ preventScroll: true }));
  }, [appendDisplayIndex, datasetHeader, readOnly]);

  const finishEdit = useCallback((save: boolean, movement?: GridPoint, explicitDraft?: string, editNext = false) => {
    if (!editing) return;
    // Finishing an edit, by saving or discarding it, ends it: removing the
    // focused editor fires a blur whose handler must not commit it again.
    editEnded.current = true;
    // True once a non-empty value is committed into the append row: the row
    // that value makes is not in this render's `viewRowCount`, so a plain
    // `move` would clamp back onto it and the next typed value would replace it.
    let grewAppendRow = false;
    if (save && readOnly) { setEditing(null); setFormulaReference(null); queueMicrotask(() => viewportRef.current?.focus()); return; }
    if (save) {
      // The append row is a display-only position at the end of the view; its
      // record is the source row that follows the populated data.
      const editingSourceRow = appendEnabled && appendDisplayIndex !== undefined && editing.row === appendDisplayIndex
        ? appendSourceRow
        : sourceRowOf(editing.row);
      if (editingSourceRow < 0) { setEditing(null); setFormulaReference(null); return; }
      const key = cellKey({ row: editingSourceRow, column: editing.column });
      const completedDraft = completeFormula(explicitDraft ?? draft);
      const field = datasetHeader?.fields.find((item) => item.column === editing.column);
      const invalid = field ? validateTypedCell(completedDraft, field.dataType, field.required, field.options) : undefined;
      if (invalid) { editEnded.current = false; setValidationError(invalid); return; }
      const rowWasBlank = datasetHeader ? datasetHeader.fields.every((item) => !(data.get(cellKey({ row: editingSourceRow, column: item.column })) ?? "").trim()) : false;
      const before = data.get(key);
      // The single-edit write goes through runFieldWrite below, which carries
      // the blank-row record-create semantics — commitMutation must not also
      // dispatch a bulk write for this mutation.
      const outcome = commitMutation(cellChangesMutation("Edit cell", [{
        address: key,
        before,
        after: completedDraft === "" ? undefined : completedDraft,
      }]), { emitFieldWrites: false, source: "edit" });
      // A rejected edit applies nothing and leaves the editor open so the host
      // can show its own feedback; replaced values are the ones that persisted.
      if (outcome.status === "rejected") { editEnded.current = false; return; }
      const appliedCell = outcome.status === "applied" ? outcome.mutation.cells.find((cell) => cell.address === key) : undefined;
      const appliedValue = appliedCell ? appliedCell.after ?? "" : completedDraft;
      grewAppendRow = appendEnabled && appendDisplayIndex !== undefined && editing.row === appendDisplayIndex && appliedValue !== "";
      const recordId = datasetHeader?.recordIdForRow?.(editingSourceRow);
      // Skip the write entirely when the edit changed nothing — an unchanged
      // commit still bumps the server revision and pollutes held writes.
      if (field && (!rowWasBlank || recordId) && (before ?? "") !== appliedValue) runFieldWrite({ address: key, row: editingSourceRow, datasetId: datasetHeader?.datasetId, recordId, fieldId: field.id, value: appliedValue }, before);
      if (rowWasBlank && datasetHeader && appliedValue !== "") {
        const values = Object.fromEntries(datasetHeader.fields.map((item) => [item.id, item.column === editing.column ? appliedValue : data.get(cellKey({ row: editingSourceRow, column: item.column })) ?? ""]));
        if (onRecordCreate) Promise.resolve(onRecordCreate({ row: editingSourceRow, values })).catch(() => undefined);
      }
    }
    setEditing(null);
    setFormulaReference(null);
    if (movement && grewAppendRow && movement.row > 0) {
      // Committing the append row makes it a data row and the append row moves
      // one down; Enter lands on that new empty row, not back on the saved one.
      const point = { row: editing.row + movement.row, column: editing.column + movement.column };
      setSelection({ anchor: point, focus: point });
      queueMicrotask(() => reveal(point));
      if (editNext && canEdit(point)) { beginEdit(point); return; }
    } else if (movement) {
      move(movement, false);
      const { focus } = moveSelection({ anchor: editing, focus: editing }, movement, viewRowCount, columnCount, false);
      // Past the last cell there is nowhere to go on to, so the edit just ends.
      if (editNext && !samePoint(focus, editing) && canEdit(focus)) { beginEdit(focus); return; }
    }
    queueMicrotask(() => viewportRef.current?.focus());
  }, [appendDisplayIndex, appendEnabled, appendSourceRow, beginEdit, canEdit, columnCount, commitMutation, data, datasetHeader, draft, editing, move, onRecordCreate, readOnly, reveal, runFieldWrite, sourceRowOf, viewRowCount]);

  const editActiveInput = useCallback((value: string) => {
    if (readOnly) return;
    if (editing) setDraft(value);
    else beginEdit(selection.focus, value);
  }, [beginEdit, editing, readOnly, selection.focus]);

  const autoFitRows = useCallback((rows: readonly number[]) => {
    const lines = new Map<number, number>(rows.flatMap((row) => { const source = sourceRowOf(row); return source < 0 ? [] : [[source, 1] as const]; }));
    if (lines.size === 0) return;
    for (const [address, value] of data) {
      if (!value.includes("\n")) continue;
      try { const { row } = parseAddress(address); const current = lines.get(row); if (current !== undefined) lines.set(row, Math.max(current, value.split("\n").length)); } catch { /* Ignore non-cell keys. */ }
    }
    const next = [...rowHeights];
    for (const [source, count] of lines) next[source] = Math.max(defaultRowHeight, Math.min(180, count * 20 + 11));
    setRowHeights(next); onRowHeightsChange?.(next);
  }, [data, defaultRowHeight, onRowHeightsChange, rowHeights, sourceRowOf]);
  const autoFitRow = useCallback((row = selection.focus.row) => autoFitRows([row]), [autoFitRows, selection.focus.row]);
  const setHeightOfRows = useCallback((rows: readonly number[], height: number) => {
    const next = [...rowHeights];
    for (const row of rows) { const source = sourceRowOf(row); if (source >= 0) next[source] = height; }
    setRowHeights(next); onRowHeightsChange?.(next);
  }, [onRowHeightsChange, rowHeights, sourceRowOf]);
  /** `after` inserts below `index` rather than above it. */
  const changeRows = useCallback((kind: "insert" | "delete", index = range.top, count = range.bottom - range.top + 1, after = false) => {
    // Under a local sort or filter, neighbours on screen are not neighbours in
    // the data, so a delete goes to the host as runs of stored rows, last first.
    const runs = kind === "delete" && view
      ? storedRowRuns(index, count, sourceRowOf)
      : [{ rowIndex: sourceRowOf(Math.max(0, Math.trunc(index))), count }];
    const plans = runs.map((run) => planRowStructure({
      kind: kind === "insert" ? "insert" : "remove",
      index: run.rowIndex < 0 ? 0 : run.rowIndex + (after ? 1 : 0),
      count: run.count,
      readOnly,
      bound: hostRows,
      sourceRowOf: (row) => run.rowIndex < 0 ? -1 : row,
      before: kind === "insert" ? onBeforeRowsInsert : onBeforeRowsRemove,
    }));
    if (plans.some((plan) => plan.action === "none")) return;
    const notify = kind === "insert" ? onRowsInserted : onRowsRemoved;
    for (const plan of plans) {
      if (plan.action === "none") continue;
      if (plan.action === "notify") {
        // A bound grid keeps `data` in record order: the host persists the
        // insert/delete against the record and pushes the rebuilt rows back.
        notify?.(plan.rowIndex, plan.count);
        continue;
      }
      const outcome = commit(changeGridStructure(data, { axis: "row", index: plan.rowIndex, count: plan.count, kind }), `${kind === "insert" ? "Insert" : "Delete"} row${plan.count === 1 ? "" : "s"}`, undefined, { emitFieldWrites: false, source: "structure" });
      if (outcome.status === "applied") notify?.(plan.rowIndex, plan.count);
    }
  }, [commit, data, hostRows, onBeforeRowsInsert, onBeforeRowsRemove, onRowsInserted, onRowsRemoved, range.bottom, range.top, readOnly, sourceRowOf, view]);

  const changeColumns = useCallback((kind: "insert" | "delete", index = range.left, count = range.right - range.left + 1) => {
    if (readOnly || bound) return;
    commit(changeGridStructure(data, { axis: "column", index, count, kind }), `${kind === "insert" ? "Insert" : "Delete"} column${count === 1 ? "" : "s"}`, undefined, { emitFieldWrites: false, source: "structure" });
  }, [bound, commit, data, range.left, range.right, readOnly]);

  /** What a column has to fit: its header and every displayed value. */
  const columnContent = useCallback((column: number): ColumnContent => {
    const field = fieldByColumn.get(column);
    const prefix = columnLabel(column);
    const values = function* (): Generator<MeasuredText> {
      if (field?.dataType === "boolean") return;
      for (const [address, raw] of data) {
        if (raw === "" || !address.startsWith(prefix)) continue;
        const row = Number(address.slice(prefix.length)) - 1;
        if (!Number.isInteger(row)) continue;
        const point = { row, column };
        const calculated = raw.startsWith("=") ? displayValue(worksheet, point) : raw;
        const format = formats.get(point);
        yield { text: field?.displayText?.(calculated) ?? formatCellDisplay(calculated, format, columnDisplay[column]), bold: (format?.fontWeight ?? 400) >= 600 };
      }
    };
    const computed = Boolean(field?.computed) || computedColumns.has(column);
    return {
      coordinate: prefix,
      label: field?.label ?? prefix,
      source: field?.source,
      sourceLabel: field?.sourceLabel,
      computedMark: showsComputedMark(computed, field?.source, field?.sourceLabel) ? CALC_SOURCE_LABEL : undefined,
      sortable: fieldIds[column] !== undefined,
      options: !readOnly && field?.writable !== false && field?.dataType !== "boolean" && Boolean(field?.options?.length),
      values: values(),
    };
  }, [columnDisplay, computedColumns, data, fieldByColumn, fieldIds, formats, readOnly, worksheet]);

  const autoFitColumn = (column = selection.focus.column) => {
    const content = columnContent(column);
    const [natural] = measureColumnWidths(canvasRef.current, [content]);
    const width = clampColumnWidth(natural, settingsFor(column), "fit");
    pinColumn(column, false);
    if (width === columnWidths[column]) return;
    const next = [...columnWidths];
    next[column] = width;
    setColumnWidths(() => next);
    onColumnWidthsChange?.(next, { column, fieldId: columnIds[column], width });
  };
  const autoFitColumnRef = useRef(autoFitColumn);
  autoFitColumnRef.current = autoFitColumn;

  // `width: "auto"`: fit before paint, and again whenever the content, the
  // theme or the fonts change. Not an edit, so no undo step and no callback.
  const autoColumns = columnSizing.ids.flatMap((id, column) =>
    id !== undefined && columnSettings.get(id)?.width === "auto" && !columnSizing.pinned.has(id) ? [column] : []).join(",");
  const [fontsLoaded, setFontsLoaded] = useState(0);
  useEffect(() => {
    if (autoColumns === "" || typeof document === "undefined" || !document.fonts?.addEventListener) return;
    const refit = () => setFontsLoaded((count) => count + 1);
    document.fonts.addEventListener("loadingdone", refit);
    return () => document.fonts.removeEventListener("loadingdone", refit);
  }, [autoColumns]);
  // The theme, its row height and font loads are dependencies as re-measure triggers.
  useIsomorphicLayoutEffect(() => {
    if (autoColumns === "") return;
    const fitting = autoColumns.split(",").map(Number);
    const fitColumns = () => {
      const natural = measureColumnWidths(canvasRef.current, fitting.map(columnContent));
      setColumnWidths((current) => {
        const next = [...current];
        fitting.forEach((column, index) => { next[column] = clampColumnWidth(natural[index], columnSettings.get(columnSizing.ids[column] ?? ""), "fit"); });
        return next;
      });
    };
    if (data.size <= FIT_AT_ONCE_CELLS) { fitColumns(); return; }
    const timer = window.setTimeout(fitColumns, 120);
    return () => window.clearTimeout(timer);
  }, [autoColumns, columnContent, columnSettings, columnSizing.ids, data.size, defaultRowHeight, fontsLoaded, setColumnWidths, theme]);

  // ── Checkboxes in boolean columns ────────────────────────────────────────
  const checkboxAt = (row: number, column: number): CheckboxCell | undefined => {
    const field = fieldByColumn.get(column);
    if (field?.dataType !== "boolean") return undefined;
    const source = sourceRowOf(row);
    if (source < 0) return undefined;
    const point = { row: source, column };
    const raw = data.get(cellKey(point)) ?? "";
    const spilled = raw === "" && worksheet.spills.value(cellKey(point)) !== undefined;
    const calculated = raw.startsWith("=") || spilled;
    const value = calculated ? displayValue(worksheet, point) : raw;
    const state = cellState ? resolveCellState(cellState(source, column))?.state : undefined;
    return checkboxCell({
      dataType: field.dataType,
      value,
      calculated,
      replaced: state === "conflict" || state === "diff" || field.displayText?.(value) !== undefined,
      canEdit: canEdit({ row, column }),
      rowInUse: datasetHeader?.recordIdForRow?.(source) !== undefined
        || (datasetHeader?.fields ?? []).some((item) => (data.get(cellKey({ row: source, column: item.column })) ?? "") !== ""),
    });
  };
  /** Where the last tick was, by record and field, so Shift+click survives a sort. */
  const lastTick = useRef<{ row: number; recordId?: string; column: string | number } | undefined>(undefined);
  /** Set a block of checkboxes to one value as a single undoable edit. */
  const tickRange = (block: Readonly<{ top: number; bottom: number; left: number; right: number }>, after: "true" | "false") => {
    const cells: CellChange[] = [];
    const intended: CellChange[] = [];
    for (let row = block.top; row <= block.bottom; row += 1) {
      for (let column = block.left; column <= block.right; column += 1) {
        const box = checkboxAt(row, column);
        if (!box || String(box.value) === after) continue;
        const address = cellKeyAt(row, column);
        const change = { address, before: data.get(address), after };
        intended.push(change);
        if (box.editable) cells.push(change);
      }
    }
    const mutation = cellChangesMutation(intended.length > 1 ? "Edit cells" : "Edit cell", cells);
    const outcome = commitMutation(beforeCellsChange && intended.length > cells.length ? { ...mutation, intended } : mutation, { source: "edit" });
    if (outcome.status !== "applied") return;
    const count = outcome.mutation.cells.length;
    const word = after === "true" ? "ticked" : "unticked";
    announce(count === 1 ? `${outcome.mutation.cells[0].address} ${word}` : `${count.toLocaleString()} cells ${word}`);
  };
  const tickCell = (point: GridPoint, throughLast: boolean) => {
    const box = checkboxAt(point.row, point.column);
    if (!box?.editable) return;
    const column = columnIds[point.column] ?? point.column;
    const last = lastTick.current;
    const lastRow = throughLast && last?.column === column && last.recordId === datasetHeader?.recordIdForRow?.(last.row) ? displayRowOf(last.row) : -1;
    const from = lastRow < 0 ? point.row : lastRow;
    tickRange({ top: Math.min(from, point.row), bottom: Math.max(from, point.row), left: point.column, right: point.column }, toggledCheckbox(box.value));
    const row = sourceRowOf(point.row);
    lastTick.current = { row, recordId: datasetHeader?.recordIdForRow?.(row), column };
  };

  // Ctrl+D / Ctrl+R: duplicate the leading edge (top row for down, left
  // column for right — Excel semantics) across the selection through the
  // autofill tiling helper, so formulas shift relatively. Single-cell (or
  // single-row for down, single-column for right) selections are a no-op.
  const fillDown = useCallback(() => {
    if (readOnly || range.bottom === range.top) return;
    const source: GridSelection = { anchor: { row: range.top, column: range.left }, focus: { row: range.top, column: range.right } };
    const filled = fillSelection(data, source, { row: range.bottom, column: range.right }, viewRowCount, columnCount, canEdit, keyFor);
    const outcome = commit(filled.data, "Fill down", selectionAddresses(filled.selection, keyFor), { source: "fill", intended: filled.intended });
    if (outcome.status !== "rejected") setSelection(filled.selection);
    announce("Filled down");
  }, [announce, canEdit, columnCount, commit, data, keyFor, range.bottom, range.left, range.right, range.top, readOnly, viewRowCount]);

  const fillRight = useCallback(() => {
    if (readOnly || range.right === range.left) return;
    const source: GridSelection = { anchor: { row: range.top, column: range.left }, focus: { row: range.bottom, column: range.left } };
    const filled = fillSelection(data, source, { row: range.bottom, column: range.right }, viewRowCount, columnCount, canEdit, keyFor);
    const outcome = commit(filled.data, "Fill right", selectionAddresses(filled.selection, keyFor), { source: "fill", intended: filled.intended });
    if (outcome.status !== "rejected") setSelection(filled.selection);
    announce("Filled right");
  }, [announce, canEdit, columnCount, commit, data, keyFor, range.bottom, range.left, range.right, range.top, readOnly, viewRowCount]);

  const findText = useCallback((query: string) => {
    const normalized = query.toLocaleLowerCase();
    const match = [...data].find(([address, value]) => {
      if (!value.toLocaleLowerCase().includes(normalized)) return false;
      // A locally filtered row is not on screen; searching must not select it.
      try { return displayRowOf(parseAddress(address).row) >= 0; } catch { return false; }
    });
    if (!match) return undefined;
    const sourcePoint = parseAddress(match[0]);
    const point = { row: displayRowOf(sourcePoint.row), column: sourcePoint.column };
    setSelection({ anchor: point, focus: point });
    // The search may have come from a host's own box: show what it found.
    activateSelection();
    reveal(point);
    return match[0];
  }, [activateSelection, data, displayRowOf, reveal]);

  const replaceAll = useCallback((query: string, replacement: string) => {
    if (readOnly || !query) return 0;
    let count = 0;
    const next = new Map(data);
    for (const [address, value] of data) {
      // Find is case-insensitive; replace must match the same cells it selects.
      const replaced = replaceAllText(value, query, replacement);
      if (replaced.count) {
        next.set(address, replaced.text);
        count += replaced.count;
      }
    }
    if (count) commit(next, "Replace all", undefined, { source: "replace" });
    return count;
  }, [commit, data, readOnly]);

  /** Resolve a cell address to its bound identity when the grid is bound —
   *  (recordId, fieldId) both required; free columns stay address-keyed. */
  const annotationCellRef = useCallback((address: string): { address: string; recordId?: string; fieldId?: string; bound?: boolean } => {
    if (!bound) return { address };
    try {
      const point = parseAddress(address);
      const recordId = datasetHeader?.recordIdForRow?.(point.row);
      const fieldId = fieldIds[point.column];
      return recordId !== undefined && fieldId !== undefined
        ? { address, recordId, fieldId, bound: true }
        : { address, bound: true };
    } catch {
      return { address, bound: true };
    }
  }, [bound, datasetHeader, fieldIds]);

  const annotate = useCallback((address: string, note: string, meta?: { author?: string; createdAt?: string }) => {
    if (readOnly) return;
    const cell = annotationCellRef(address);
    const next = setAnnotationIn(annotations, cell.address, note, { ...meta, recordId: cell.recordId, fieldId: cell.fieldId, bound: cell.bound });
    setAnnotations(next);
    onAnnotationsChange?.(next);
  }, [annotations, onAnnotationsChange, readOnly, annotationCellRef]);
  const removeAnnotationAt = useCallback((address: string) => {
    if (readOnly) return;
    const next = removeFromAnnotations(annotations, annotationCellRef(address));
    setAnnotations(next);
    onAnnotationsChange?.(next);
  }, [annotations, onAnnotationsChange, readOnly, annotationCellRef]);

  const clearWriteState = useCallback((address: string) => {
    clearTimeout(writeStateTimers.current.get(address));
    writeStateTimers.current.delete(address);
    setWriteStates((current) => {
      if (!current.has(address)) return current;
      const next = new Map(current);
      next.delete(address);
      return next;
    });
  }, []);

  useImperativeHandle(forwardedRef, () => (handleRef.current = {
    undo,
    redo,
    setActiveInput: writeActiveCell,
    editActiveInput,
    commitEdit: () => finishEdit(true),
    cancelEdit: () => finishEdit(false),
    snapshot: () => ({ data, formats: formats.clone(), columnWidths: [...columnWidths], rowHeights: [...rowHeights], selection, scroll: { top: viewportRef.current?.scrollTop ?? 0, left: viewportRef.current?.scrollLeft ?? 0 }, frozenRows: frozenRowCount, frozenColumns: frozenColumnCount, annotations: [...annotations] }),
    insertRows: (index, count) => changeRows("insert", index, count),
    deleteRows: (index, count) => changeRows("delete", index, count),
    insertColumns: (index, count) => changeColumns("insert", index, count),
    deleteColumns: (index, count) => changeColumns("delete", index, count),
    autoFitColumn: (column) => autoFitColumnRef.current(column),
    autoFitRow,
    find: findText,
    replaceAll,
    applyFormat,
    focus: () => viewportRef.current?.focus(),
    selectCell: (row, column, options) => selectCellInternal(row, column, options?.extend ?? false),
    selectCellAddress,
    scrollCellIntoView,
    hydrate,
    replaceData,
    clearWriteState,
    setFilter,
    clearFilter,
    getQuery: () => query,
    refreshView: () => setViewRefresh((current) => current + 1),
    setAnnotation: annotate,
    removeAnnotation: removeAnnotationAt,
    heldFieldWrites: () => [...heldWritesRef.current.values()].map((entry) => entry.write),
    commitHeldFieldWrites: () => {
      const held = [...heldWritesRef.current.values()];
      const empty = new Map<string, HeldFieldWrite>();
      heldWritesRef.current = empty;
      setHeldWrites(empty);
      onHeldFieldWritesChange?.([]);
      held.forEach(({ write, before }) => { emitFieldWrite(write, before); });
    },
    discardHeldFieldWrites: () => {
      const empty = new Map<string, HeldFieldWrite>();
      heldWritesRef.current = empty;
      setHeldWrites(empty);
      onHeldFieldWritesChange?.([]);
    },
  }), [annotate, annotations, clearWriteState, emitFieldWrite, onHeldFieldWritesChange, applyFormat, autoFitRow, changeColumns, changeRows, clearFilter, columnWidths, data, editActiveInput, findText, finishEdit, formats, frozenColumnCount, frozenRowCount, hydrate, query, replaceData, redo, removeAnnotationAt, replaceAll, rowHeights, scrollCellIntoView, selectCellAddress, selectCellInternal, selection, setFilter, undo, writeActiveCell]);

  // `onReady` fires once with the handle. It runs after `useImperativeHandle`
  // (both are layout effects) so the handle exists; a later `onReady` identity
  // does not re-fire, matching the ref contract.
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const readyNotified = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (readyNotified.current || !handleRef.current) return;
    readyNotified.current = true;
    onReadyRef.current?.(handleRef.current);
  }, []);

  useEffect(() => {
    if (editing) onEditChange?.(draft);
  }, [draft, editing, onEditChange]);

  useEffect(() => onFormatsChange?.(formats.entries()), [formats, onFormatsChange]);

  const updateFormulaReference = useCallback((next: FormulaReferenceSelection) => {
    setFormulaReference(next);
    setDraft((current) => applyFormulaReference(current, next));
    setSuggestionIndex(0);
  }, []);

  const navigateFormulaReference = useCallback((delta: GridPoint, extend: boolean) => {
    if (!editing) return;
    // Formula references are stored coordinates (the formula text names data
    // cells), so the walk happens in source space and only the scroll follows
    // the displayed row.
    const origin = { row: sourceRowOf(editing.row), column: editing.column };
    if (origin.row < 0) return;
    const next = moveFormulaReference(
      formulaReference, origin, delta, extend, rowCount, columnCount, draft.length,
    );
    updateFormulaReference(next);
    const display = displayRowOf(next.focus.row);
    if (display >= 0) reveal({ row: display, column: next.focus.column });
  }, [columnCount, displayRowOf, draft.length, editing, formulaReference, reveal, rowCount, sourceRowOf, updateFormulaReference]);

  const selectFormulaColumn = useCallback((column: number, append = false) => {
    if (!editing || !draft.startsWith("=")) return false;
    const origin = { row: sourceRowOf(editing.row), column: editing.column };
    if (origin.row < 0) return false;
    const range = populatedColumnSelection(data, column, origin);
    if (!range) return false;
    const field = datasetHeader?.fields.find((item) => item.column === column);
    const reference = field ? `[${field.id}]` : selectionLabel(range);
    const separator = append && !/[=(,+\-*/]\s*$/.test(draft) ? "," : "";
    setDraft((current) => current + separator + reference);
    setFormulaReference({ ...range, tokenStart: draft.length + separator.length });
    setSuggestionIndex(0);
    return true;
  }, [data, datasetHeader, draft, editing, sourceRowOf]);
  const menuContextFor = (menu: Readonly<{ axis: "row" | "column"; index: number; fieldId?: string }>, selected: GridSelection): SpreadsheetMenuContext => {
    if (menu.axis === "column") return { axis: "column", index: menu.index, fieldId: fieldIds[menu.index] ?? fieldByColumn.get(menu.index)?.id };
    const bounds = normaliseSelection(selected);
    const rows: number[] = [];
    if (menu.index < bounds.top || menu.index > bounds.bottom) rows.push(menu.index);
    else for (let row = bounds.top; row <= Math.min(bounds.bottom, viewRowCount - 1); row++) if (row !== appendDisplayIndex) rows.push(row);
    return { axis: "row", index: menu.index, fieldId: menu.fieldId, rows, rowIds: rows.flatMap((row) => recordIdForRow?.(sourceRowOf(row)) ?? []) };
  };

  const rowMenuItems = (context: SpreadsheetMenuContext): readonly SpreadsheetMenuAction[] => {
    if (rowMenu === false) return [];
    const rows = context.rows ?? [context.index];
    const first = rows[0] ?? context.index;
    const last = rows[rows.length - 1] ?? context.index;
    const many = rows.length > 1;
    const hidden = many ? rows.filter((row) => rowHeightAt(row) === 0) : [];
    for (let row = first - 1; row >= 0 && rowHeightAt(row) === 0; row--) hidden.push(row);
    const items: SpreadsheetMenuAction[] = [];
    if (!readOnly && canInsertRows) items.push(
      { id: "insert-before", label: many ? `Insert ${rows.length} before` : "Insert before", onSelect: () => changeRows("insert", first, rows.length) },
      { id: "insert-after", label: many ? `Insert ${rows.length} after` : "Insert after", onSelect: () => changeRows("insert", last, rows.length, true) },
    );
    if (!readOnly && canRemoveRows) items.push({ id: "delete", label: many ? `Delete ${rows.length} rows` : "Delete row", onSelect: () => changeRows("delete", first, rows.length) });
    items.push(
      { id: "auto-fit", label: many ? `Auto-fit ${rows.length} rows` : "Auto-fit row", onSelect: () => autoFitRows(rows) },
      { id: "hide", label: many ? `Hide ${rows.length} rows` : "Hide row", onSelect: () => setHeightOfRows(rows, 0) },
    );
    if (hidden.length > 0) items.push({ id: "unhide", label: hidden.length > 1 ? `Unhide ${hidden.length} rows` : many ? "Unhide row" : "Unhide previous row", onSelect: () => setHeightOfRows(hidden, defaultRowHeight) });
    items.push({ id: "freeze", label: "Freeze through row", onSelect: () => setFrozenRowCount(context.index + 1) });
    if (frozenRowCount > 0 || frozenColumnCount > 0) items.push({ id: "unfreeze", label: "Unfreeze panes", onSelect: () => { setFrozenRowCount(0); setFrozenColumnCount(0); } });
    return resolveMenuItems(rowMenu, [...items, ...(contextMenuActions ?? [])], context);
  };

  const columnMenuItemsFor = (context: SpreadsheetMenuContext): readonly SpreadsheetColumnMenuItem[] => {
    if (columnMenu === false) return [];
    const column = context.index;
    const fieldId = fieldIds[column];
    const freeze = (count: number) => { setFrozenColumnCount(count); onFrozenColumnsChange?.(count); };
    const items: SpreadsheetColumnMenuItem[] = [];
    if (fieldByColumn.has(column)) items.push({ id: "sort", label: "Sort", control: true }, { id: "filter", label: "Filter", control: true });
    items.push({ id: "auto-fit", label: "Auto-fit width", onSelect: () => autoFitColumn(column) });
    if (onColumnMove) {
      const moveBy = (direction: number) => { const target = column + direction; if (target >= 0 && target < columnCount) onColumnMove(column, target); };
      items.push({ id: "move-left", label: "Move left", onSelect: () => moveBy(-1) }, { id: "move-right", label: "Move right", onSelect: () => moveBy(1) });
    }
    if (fieldId && onColumnVisibilityChange) items.push({ id: "hide", label: "Hide column", onSelect: () => onColumnVisibilityChange(fieldId, false) });
    items.push({ id: "freeze", label: "Freeze through column", onSelect: () => freeze(column + 1) });
    if (frozenColumnCount > 0) items.push({ id: "unfreeze", label: "Unfreeze columns", onSelect: () => freeze(0) });
    if (onConditionalFormattingRequest) items.push({ id: "conditional-formatting", label: "Conditional formatting…", onSelect: () => onConditionalFormattingRequest(fieldId, column) });
    return resolveMenuItems(columnMenu, [...items, ...(columnMenuItems ?? []), ...(contextMenuActions ?? [])], context);
  };

  /** Selects what the menu is for and opens it. False when there is no menu to open, so the browser's own can. */
  const openMenu = (menu: NonNullable<typeof contextMenu>, selected: GridSelection): boolean => {
    dragSelecting.current = false;
    if (selected !== selection) setSelection(selected);
    const context = menuContextFor(menu, selected);
    if ((menu.axis === "row" ? rowMenuItems(context) : columnMenuItemsFor(context)).length === 0) return false;
    setContextMenu(menu);
    return true;
  };

  /** The Menu key and Shift+F10: the row menu for whole rows, otherwise the active column's. */
  const openMenuFromKeyboard = (): boolean => {
    const root = viewportRef.current;
    if (!root) return false;
    const { row, column } = selection.focus;
    reveal(selection.focus);
    const box = root.getBoundingClientRect();
    const headerBottom = headerHeight + datasetHeaderHeight;
    const along = (offset: number, size: number, scrolled: number, limit: number) => Math.max(0, Math.min(offset + size - scrolled, limit));
    const openRow = () => openMenu({
      axis: "row", index: row, x: box.left + rowHeaderWidthResolved,
      y: box.top + along(headerBottom + rowOffsets[row], rowHeightAt(row), row < frozenRowCount ? 0 : root.scrollTop, root.clientHeight),
    }, selection);
    const openColumn = () => openMenu({
      axis: "column", index: column, y: box.top + headerBottom + 4,
      x: box.left + along(rowHeaderWidthResolved + columnOffsets[column], renderColumnWidths[column] / 2, column < frozenColumnCount ? 0 : root.scrollLeft, root.clientWidth),
    }, selection);
    const wholeRows = columnCount > 1 && range.left === 0 && range.right === columnCount - 1 && !(range.top === 0 && range.bottom === viewRowCount - 1);
    return wholeRows ? openRow() || openColumn() : openColumn() || openRow();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (editing) return;
    const command = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (event.key === "Escape") {
      setCopyRange(undefined);
      copyBuffer.current = null;
      moveDrag.current = null;
      setMovePreview(null);
      updateCutStatus(null);
      return;
    }
    // Ctrl/Cmd+A selects the populated region first, then the whole sheet.
    if (command && key === "a") {
      event.preventDefault();
      const bounds = usedRangeBounds(data);
      const within = bounds
        ? (view
          // The populated region is stored rows, which are not a contiguous
          // display range under a local view: select every displayed row.
          ? { top: 0, left: Math.min(bounds.left, columnCount - 1), bottom: viewRowCount - 1, right: Math.min(bounds.right, columnCount - 1) }
          : { top: Math.min(bounds.top, rowCount - 1), left: Math.min(bounds.left, columnCount - 1), bottom: Math.min(bounds.bottom, rowCount - 1), right: Math.min(bounds.right, columnCount - 1) })
        : undefined;
      if (within && !(range.top === within.top && range.bottom === within.bottom && range.left === within.left && range.right === within.right)) {
        setSelection({ anchor: { row: within.top, column: within.left }, focus: { row: within.bottom, column: within.right } });
      } else selectWhole();
      return;
    }
    if (!command && event.key === "?") { event.preventDefault(); setShowShortcutHelp(true); return; }
    if (command && key === "z") {
      event.preventDefault();
      event.shiftKey ? redo() : undo();
      return;
    }
    if (command && key === "f" && !event.shiftKey) {
      event.preventDefault();
      setFindPanel("find");
      return;
    }
    if (command && (key === "h" || (event.shiftKey && key === "f"))) {
      event.preventDefault();
      if (!readOnly) setFindPanel("replace");
      return;
    }
    if (command && event.shiftKey && key === "v") {
      pasteValuesNext.current = true;
      return;
    }
    if (command && key === "y") { event.preventDefault(); redo(); return; }
    if (command && !event.shiftKey && key === "d") { event.preventDefault(); fillDown(); return; }
    if (command && !event.shiftKey && key === "r") { event.preventDefault(); fillRight(); return; }
    // Ctrl/Cmd+; inserts today's date, Ctrl/Cmd+Shift+; the current time.
    if (command && event.key === ";") {
      event.preventDefault();
      writeActiveCell(new Date().toISOString().slice(0, 10));
      return;
    }
    if (command && event.key === ":") {
      event.preventDefault();
      writeActiveCell(new Date().toTimeString().slice(0, 5));
      return;
    }
    // Shift+Space selects the row(s), Ctrl/Cmd+Space the column(s), both the sheet.
    if (event.key === " " && (command || event.shiftKey)) {
      event.preventDefault();
      if (command && event.shiftKey) selectWhole();
      else if (command) setSelection({ anchor: { row: 0, column: range.left }, focus: { row: viewRowCount - 1, column: range.right } });
      else setSelection({ anchor: { row: range.top, column: 0 }, focus: { row: range.bottom, column: columnCount - 1 } });
      return;
    }
    // Space ticks a boolean cell, and a selection of them together. A cell the
    // host draws itself shows no checkbox, so Space keeps opening its editor.
    if (event.key === " " && !event.altKey && viewportRef.current?.querySelector(".grid-cell.active-cell .cell-boolean")) {
      const box = checkboxAt(selection.focus.row, selection.focus.column);
      event.preventDefault();
      if (!box?.editable) return;
      if (samePoint(selection.anchor, selection.focus)) tickCell(selection.focus, false);
      else tickRange(range, toggledCheckbox(box.value));
      return;
    }
    // Ctrl/Cmd+Shift+= inserts and Ctrl/Cmd+- deletes when the selection
    // spans a full axis; the helpers no-op on read-only or bound grids.
    if (command && event.shiftKey && (event.key === "+" || event.key === "=")) {
      const fullRows = range.left === 0 && range.right === columnCount - 1;
      const fullColumns = range.top === 0 && range.bottom === viewRowCount - 1;
      if (fullRows || fullColumns) {
        event.preventDefault();
        if (fullRows) changeRows("insert");
        else changeColumns("insert");
      }
      return;
    }
    if (command && event.key === "-") {
      const fullRows = range.left === 0 && range.right === columnCount - 1;
      const fullColumns = range.top === 0 && range.bottom === viewRowCount - 1;
      if (fullRows || fullColumns) {
        event.preventDefault();
        if (fullRows) changeRows("delete");
        else changeColumns("delete");
      }
      return;
    }
    // Ctrl/Cmd+Backspace scrolls the active cell back into view (Excel).
    if (command && event.key === "Backspace") {
      event.preventDefault();
      reveal(selection.focus);
      return;
    }
    const navigation: Record<string, GridPoint> = {
      ArrowUp: { row: -1, column: 0 }, ArrowDown: { row: 1, column: 0 },
      ArrowLeft: { row: 0, column: -1 }, ArrowRight: { row: 0, column: 1 },
    };
    if (navigation[event.key]) {
      event.preventDefault();
      if (command) jumpToEdge(navigation[event.key], event.shiftKey);
      else move(navigation[event.key], event.shiftKey);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const bounds = usedRangeBounds(data);
      // The used range is stored rows; the selection moves in displayed rows.
      const endRow = view ? Math.min(viewRowCount - 1, Math.max(displayRowOf(bounds?.bottom ?? 0), 0)) : Math.min(rowCount - 1, bounds?.bottom ?? 0);
      const focus = event.key === "Home"
        ? (command ? { row: 0, column: 0 } : { row: selection.focus.row, column: 0 })
        : (command
          ? { row: endRow, column: Math.min(columnCount - 1, bounds?.right ?? 0) }
          : edgeOfData(hasCellValue, selection.focus, { row: 0, column: 1 }, viewRowCount, columnCount, keyFor));
      setSelection(event.shiftKey ? { anchor: selection.anchor, focus } : { anchor: focus, focus });
      queueMicrotask(() => reveal(focus));
      return;
    }
    if (event.key === "PageDown" || event.key === "PageUp") {
      event.preventDefault();
      const page = Math.max(1, viewportRange.rowEnd - viewportRange.rowStart);
      move({ row: event.key === "PageDown" ? page : -page, column: 0 }, event.shiftKey);
      return;
    }
    if (event.key === "Tab") {
      // COMP-02.5: Tab walks right; at the last column it leaves the grid
      // rather than trapping focus, so the sheet stays one tab stop.
      const intent = tabIntent({ shiftKey: event.shiftKey, column: selection.focus.column, columnCount });
      if (intent === "move") {
        event.preventDefault();
        move({ row: 0, column: event.shiftKey ? -1 : 1 }, false);
      } else if (viewportRef.current && focusOutsideGrid(viewportRef.current, event.shiftKey)) {
        event.preventDefault();
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const marquee = !readOnly && copyRange !== undefined ? copyBuffer.current : null;
      const intent = enterIntent({
        shiftKey: event.shiftKey,
        hasCopyMarquee: marquee !== null,
        canEdit: canEdit(selection.focus),
      });
      // The design's keyboard model (SheetGrid README, FocusOrder) is "Enter
      // edits and saves a row, Esc discards": Enter opens the editor, and a
      // live copy marquee pastes once (Excel). Non-editable cells keep the
      // older vertical movement.
      if (intent === "paste" && marquee) {
        const block = pasteBlock(selection, parseTsv(marquee.tsv));
        const pasted = applyTsvRows(data, block.start, block.rows, pasteRowLimit, columnCount, canEdit, keyFor);
        const intended = beforeCellsChange ? pasteTargetChanges(data, block.start, block.rows, pasteRowLimit, columnCount, keyFor) : undefined;
        const outcome = commit(pasted.data, "Paste range", selectionAddresses(pasted.selection, keyFor), { source: "paste", intended });
        if (outcome.status !== "rejected") setSelection(pasted.selection);
        setCopyRange(undefined);
        copyBuffer.current = null;
        updateCutStatus(null);
        return;
      }
      if (intent === "edit") { beginEdit(selection.focus); return; }
      move({ row: event.shiftKey ? -1 : 1, column: 0 }, false);
      return;
    }
    if (event.key === "F2") { event.preventDefault(); if (!readOnly) beginEdit(selection.focus); return; }
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      if (openMenuFromKeyboard()) event.preventDefault();
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault(); setCopyRange(undefined); copyBuffer.current = null; updateCutStatus(null);
      if (!readOnly) {
        const intended = beforeCellsChange ? clearRangeTargets(data, selection, keyFor) : undefined;
        commit(clearSelection(data, selection, canEdit, keyFor), "Clear range", selectionAddresses(selection, keyFor), { source: "clear", intended });
      }
      return;
    }
    if (!command && !event.altKey && event.key.length === 1) {
      if (readOnly) return;
      event.preventDefault(); beginEdit(selection.focus, event.key);
    }
  };

  const clipboardPayloadFor = useCallback((source: GridSelection): SpreadsheetClipboardPayload => {
    const text = selectionToTsv(data, source, keyFor);
    const bounds = normaliseSelection(source);
    const columnIds: (string | undefined)[] = [];
    for (let column = bounds.left; column <= bounds.right; column += 1) columnIds.push(fieldIds[column]);
    return {
      text,
      values: parseTsv(text),
      range: { top: bounds.top, left: bounds.left, bottom: bounds.bottom, right: bounds.right, columnIds },
    };
  }, [data, fieldIds, keyFor]);

  /** Writes both clipboard channels: raw TSV plus the calculated-values channel Excel re-paste uses. */
  const writeClipboard = useCallback((event: ClipboardEventLike, payload: SpreadsheetClipboardPayload, source: GridSelection) => {
    event.clipboardData.setData("text/plain", payload.text);
    // The calculated channel is keyed by displayed coordinate so the second
    // read lines up with the same selection; values come from the stored cell.
    const calculated = new Map<string, string>();
    const bounds = normaliseSelection(source);
    for (let row = bounds.top; row <= bounds.bottom; row++) {
      for (let column = bounds.left; column <= bounds.right; column++) {
        const address = cellKeyAt(row, column);
        if (address === "") continue;
        const input = data.get(address) ?? "";
        const point = { row: sourceRowOf(row), column };
        calculated.set(cellKey({ row, column }), input.startsWith("=") ? displayValue(worksheet, point) : input);
      }
    }
    event.clipboardData.setData("application/x-sheetbase-values", selectionToTsv(calculated, source));
  }, [cellKeyAt, data, sourceRowOf, worksheet]);

  const onCopy = (event: ClipboardEventLike) => {
    event.preventDefault();
    const payload = clipboardPayloadFor(selection);
    const resolved = resolveClipboardPayload(clipboard?.onCopy?.(payload), payload);
    if (!resolved) return;
    writeClipboard(event, resolved, selection);
    copyBuffer.current = { tsv: resolved.text };
    setCopyRange(normaliseSelection(selection));
    updateCutStatus(null);
    announce(`Copied ${selectionLabel(selection)}`);
  };
  const onCut = (event: ClipboardEventLike) => {
    event.preventDefault();
    if (readOnly) return;
    const payload = clipboardPayloadFor(selection);
    const resolved = resolveClipboardPayload(clipboard?.onCut?.(payload), payload);
    if (!resolved) return;
    writeClipboard(event, resolved, selection);
    copyBuffer.current = { tsv: resolved.text };
    setCopyRange(normaliseSelection(selection));
    updateCutStatus({ label: `Cut ${selectionLabel(selection)}`, range: resolved.range });
    announce(`Cut ${selectionLabel(selection)}`);
    const intended = beforeCellsChange ? clearRangeTargets(data, selection, keyFor) : undefined;
    commit(clearSelection(data, selection, canEdit, keyFor), "Cut range", selectionAddresses(selection, keyFor), { source: "clear", intended });
  };
  const onPaste = (event: ClipboardEventLike) => {
    event.preventDefault();
    if (readOnly) { pasteValuesNext.current = false; return; }
    const values = event.clipboardData.getData("application/x-sheetbase-values");
    const asValues = pasteValuesNext.current && values !== "";
    pasteValuesNext.current = false;
    const sourceText = asValues ? values : event.clipboardData.getData("text/plain");
    const target = { row: sourceRowOf(range.top), column: range.left };
    const payload: SpreadsheetClipboardPayload = {
      text: sourceText,
      values: parseTsv(sourceText),
      range: { top: range.top, left: range.left, bottom: range.top, right: range.left, columnIds: [fieldIds[range.left]] },
    };
    const resolved = resolveClipboardPayload(clipboard?.onPaste?.(payload, target), payload);
    if (!resolved) return;
    // A clipboard without text, such as a picture, would clear every selected cell.
    if (resolved.text === "" && !copyBuffer.current) return;
    const { start: pasteStart, rows } = pasteBlock(selection, parseTsv(resolved.text));
    const widest = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const extraColumns = Math.max(0, pasteStart.column + widest - columnCount);
    if (extraColumns > 0 && clipboard?.onPasteOverflow?.({
      values: rows,
      target,
      columns: columnCount,
      extraColumns,
      rows: rowCount,
      extraRows: Math.max(0, pasteStart.row + rows.length - viewRowCount),
    }) === true) {
      updateCutStatus(null);
      return;
    }
    const pasteLabel = asValues ? "Paste values" : "Paste range";
    const totalCells = rows.reduce((sum, row) => sum + row.length, 0);
    const chunkRows = Math.max(1, Math.floor(PASTE_CHUNK_CELLS / Math.max(1, rows[0]?.length ?? 1)));
    if (totalCells <= PASTE_CHUNK_CELLS) {
      const pasted = applyTsvRows(data, pasteStart, rows, pasteRowLimit, columnCount, canEdit, keyFor);
      const intended = beforeCellsChange ? pasteTargetChanges(data, pasteStart, rows, pasteRowLimit, columnCount, keyFor) : undefined;
      const outcome = commit(pasted.data, pasteLabel, selectionAddresses(pasted.selection, keyFor), { source: "paste", intended });
      if (outcome.status !== "rejected") setSelection(clampSelection(pasted.selection));
      updateCutStatus(null);
      return;
    }
    // Large pastes apply in frame-sized slices so the viewport keeps painting.
    // The whole target set is gated once up front, so a host that refuses to
    // write partially rejects the operation before its first slice lands.
    if (beforeCellsChange) {
      const fullTargets = pasteTargetChanges(data, pasteStart, rows, pasteRowLimit, columnCount, keyFor);
      const preflight = resolveBeforeCellsChange(beforeCellsChange, { label: pasteLabel, cells: [], intended: fullTargets, columnWidths: [] }, "paste", datasetHeader);
      if (!preflight) { updateCutStatus(null); return; }
    }
    let working = data;
    let rowIndex = 0;
    let bottom = pasteStart.row;
    let right = pasteStart.column;
    const applyChunk = () => {
      const slice = rows.slice(rowIndex, rowIndex + chunkRows);
      const start = { row: pasteStart.row + rowIndex, column: pasteStart.column };
      const applied = applyTsvRows(working, start, slice, pasteRowLimit, columnCount, canEdit, keyFor);
      working = applied.data;
      commit(applied.data, pasteLabel, selectionAddresses(applied.selection, keyFor), { source: "paste" });
      rowIndex += slice.length;
      bottom = Math.max(bottom, applied.selection.focus.row);
      right = Math.max(right, applied.selection.focus.column);
      announce(`Pasting ${Math.min(rowIndex, rows.length)} of ${rows.length} rows`);
      if (rowIndex < rows.length) {
        window.setTimeout(applyChunk, 0);
        return;
      }
      updateCutStatus(null);
      setSelection(clampSelection({ anchor: pasteStart, focus: { row: bottom, column: right } }));
    };
    applyChunk();
  };
  // Browsers aim copy/cut/paste at the document's text selection, not at focus.
  // Clicking a cell doesn't move that selection, so after an editor closes it
  // can sit outside the grid and Ctrl+C on the focused grid reaches some other
  // element. While the grid has focus, take those strays too; events that
  // already target the grid (or its cell editor) stay with the React handlers.
  const clipboardHandlers = useRef({ onCopy, onCut, onPaste });
  clipboardHandlers.current = { onCopy, onCut, onPaste };
  useEffect(() => {
    const forward = (kind: "onCopy" | "onCut" | "onPaste") => (event: ClipboardEvent) => {
      const root = viewportRef.current;
      if (!root || !event.clipboardData || event.defaultPrevented) return;
      if (event.target instanceof Node && root.contains(event.target)) return;
      if (!root.contains(document.activeElement)) return;
      clipboardHandlers.current[kind]({ preventDefault: () => event.preventDefault(), clipboardData: event.clipboardData });
    };
    const onDocumentCopy = forward("onCopy");
    const onDocumentCut = forward("onCut");
    const onDocumentPaste = forward("onPaste");
    document.addEventListener("copy", onDocumentCopy);
    document.addEventListener("cut", onDocumentCut);
    document.addEventListener("paste", onDocumentPaste);
    return () => {
      document.removeEventListener("copy", onDocumentCopy);
      document.removeEventListener("cut", onDocumentCut);
      document.removeEventListener("paste", onDocumentPaste);
    };
  }, []);

  const resizeColumn = (column: number, event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = columnWidths[column];
    let finalWidth = startWidth;
    const onMove = (moveEvent: PointerEvent) => {
      finalWidth = clampColumnWidth(startWidth + moveEvent.clientX - startX, settingsFor(column));
      const width = finalWidth;
      setColumnWidths((current) => {
        if (current[column] === width) return current;
        const next = [...current];
        next[column] = width;
        return next;
      });
    };
    const onUp = () => {
      if (finalWidth !== startWidth) {
        pinColumn(column, true);
        pushHistory(columnWidthMutation({ column, fieldId: columnIds[column], before: startWidth, after: finalWidth }));
        const next = [...columnWidths]; next[column] = finalWidth; onColumnWidthsChange?.(next, { column, fieldId: columnIds[column], width: finalWidth });
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const resizeColumnWithKeys = (column: number, event: React.KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    const before = columnWidths[column];
    const after = clampColumnWidth(before + (event.key === "ArrowRight" ? 8 : -8), settingsFor(column));
    if (after === before) return;
    const next = [...columnWidths];
    next[column] = after;
    setColumnWidths(() => next);
    pinColumn(column, true);
    pushHistory(columnWidthMutation({ column, fieldId: columnIds[column], before, after }));
    onColumnWidthsChange?.(next, { column, fieldId: columnIds[column], width: after });
  };

  const resizeRowWithKeys = (row: number, event: React.KeyboardEvent) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    const source = sourceRowOf(row);
    if (source < 0) return;
    const before = rowHeights[source] ?? defaultRowHeight;
    const after = Math.max(20, Math.min(240, before + (event.key === "ArrowDown" ? 8 : -8)));
    if (after === before) return;
    const next = [...rowHeights];
    next[source] = after;
    setRowHeights(next);
    onRowHeightsChange?.(next);
  };

  const resizeRow = (row: number, event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const source = sourceRowOf(row);
    if (source < 0) return;
    const startY = event.clientY;
    const startHeight = rowHeights[source] ?? defaultRowHeight;
    let finalHeight = startHeight;
    const onMove = (moveEvent: PointerEvent) => {
      finalHeight = Math.max(20, Math.min(240, startHeight + moveEvent.clientY - startY));
      const height = finalHeight;
      setRowHeights((current) => {
        if (current[source] === height) return current;
        const next = [...current];
        next[source] = height;
        return next;
      });
    };
    const onUp = () => {
      if (finalHeight !== startHeight) {
        const next = [...rowHeights]; next[source] = finalHeight; onRowHeightsChange?.(next);
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Stable handler surface for the memoized GridCell: `current` is reassigned
  // each render so cells always dispatch to closures over the latest state,
  // while the ref's identity never changes (which would defeat the memo).
  const cellHandlersRef = useRef<GridCellHandlers>({
    pointerDown: () => {},
    pointerEnter: () => {},
    doubleClick: () => {},
    checkboxDown: () => {},
    checkboxClick: () => {},
    openOptions: () => {},
    badgeClick: () => {},
    contextMenu: () => {},
  });
  /** A press on a checkbox that picked a formula reference instead must not also tick it. */
  const skipTick = useRef(false);
  cellHandlersRef.current = {
    contextMenu: (point, event) => {
      // Still editing means the draft was refused; leave it to be put right.
      if (editing || point.row === appendDisplayIndex || event.isDefaultPrevented() || keepsNativeMenu(event.target)) return;
      const inside = point.row >= range.top && point.row <= range.bottom && point.column >= range.left && point.column <= range.right;
      const opened = openMenu({ axis: "row", index: point.row, fieldId: fieldIds[point.column], x: event.clientX, y: event.clientY }, inside ? selection : { anchor: point, focus: point });
      if (opened) event.preventDefault();
    },
    pointerDown: (point, event) => {
      if (event.button !== 0 || opensMenu(event)) return;
      const clickStart = typeof performance !== "undefined" ? performance.now() : 0;
      if (editing && draft.startsWith("=")) {
        event.preventDefault();
        dragSelecting.current = true;
        // The reference names a data cell, so it is recorded in source space
        // and only the overlay is positioned in displayed rows.
        const source = { row: sourceRowOf(point.row), column: point.column };
        if (source.row < 0) return;
        const next = {
          anchor: source,
          focus: source,
          tokenStart: formulaReference?.tokenStart ?? draft.length,
        };
        if (event.metaKey || event.ctrlKey) {
          const separator = /[=(,+\-*/]\s*$/.test(draft) ? "" : ",";
          const appended = { ...next, tokenStart: draft.length + separator.length };
          setFormulaReference(appended);
          setDraft((current) => current + separator + formulaReferenceLabel(appended));
        } else updateFormulaReference(next);
        return;
      }
      // Pressing inside the selection within a few pixels of its border arms
      // an Excel-style drag-move instead of re-anchoring the selection.
      if (
        !readOnly && !editing
        && point.row >= range.top && point.row <= range.bottom
        && point.column >= range.left && point.column <= range.right
      ) {
        const cellBox = event.currentTarget.getBoundingClientRect();
        const x = rowHeaderWidthResolved + columnOffsets[point.column] + (event.clientX - cellBox.left);
        const y = headerHeight + datasetHeaderHeight + rowOffsets[point.row] + (event.clientY - cellBox.top);
        const edge = Math.min(
          x - (rowHeaderWidthResolved + columnOffsets[range.left]),
          rowHeaderWidthResolved + columnOffsets[range.right + 1] - x,
          y - (headerHeight + datasetHeaderHeight + rowOffsets[range.top]),
          headerHeight + datasetHeaderHeight + rowOffsets[range.bottom + 1] - y,
        );
        if (edge <= 5) {
          moveDrag.current = { range, origin: point, target: { row: range.top, column: range.left } };
          viewportRef.current?.focus({ preventScroll: true });
          return;
        }
      }
      dragSelecting.current = true;
      setSelection((current) => ({ anchor: event.shiftKey ? current.anchor : point, focus: point }));
      // The pointer is already on the target: letting focus scroll would
      // yank the page mid-gesture and stale the coordinates of a
      // double-click or right-click follow-up.
      viewportRef.current?.focus({ preventScroll: true });
      if (onCellClickTiming && typeof requestAnimationFrame !== "undefined") {
        if (clickTimingFrame.current !== undefined) cancelAnimationFrame(clickTimingFrame.current);
        clickTimingFrame.current = requestAnimationFrame(() => {
          clickTimingFrame.current = requestAnimationFrame(() => onCellClickTiming(performance.now() - clickStart));
        });
      }
    },
    pointerEnter: (point) => {
      if (editing && formulaReference && dragSelecting.current) {
        const source = { row: sourceRowOf(point.row), column: point.column };
        if (source.row >= 0) updateFormulaReference({ ...formulaReference, focus: source });
        return;
      }
      if (moveDrag.current) {
        const drag = moveDrag.current;
        const height = drag.range.bottom - drag.range.top + 1;
        const width = drag.range.right - drag.range.left + 1;
        const top = Math.max(0, Math.min(Math.max(0, viewRowCount - height), drag.range.top + point.row - drag.origin.row));
        const left = Math.max(0, Math.min(Math.max(0, columnCount - width), drag.range.left + point.column - drag.origin.column));
        drag.target = { row: top, column: left };
        setMovePreview({ top, left, bottom: top + height - 1, right: left + width - 1 });
        return;
      }
      if (fillOrigin.current) {
        fillTargetRef.current = point;
        setFillTarget(point);
      } else if (dragSelecting.current) setSelection((current) => ({ ...current, focus: point }));
    },
    doubleClick: (point) => { if (!readOnly) beginEdit(point); },
    checkboxDown: (point, event) => {
      // While a formula is being written, pressing any cell picks a reference.
      skipTick.current = Boolean(editing && draft.startsWith("="));
      if (skipTick.current || event.button !== 0) return;
      event.stopPropagation();
      setSelection((current) => ({ anchor: event.shiftKey ? current.anchor : point, focus: point }));
      viewportRef.current?.focus({ preventScroll: true });
    },
    checkboxClick: (point, event) => {
      const skip = skipTick.current;
      skipTick.current = false;
      if (!skip) tickCell(point, event.shiftKey);
    },
    openOptions: (point) => beginEdit(point),
    badgeClick: (address, writeState, event) => {
      event.stopPropagation();
      if (event.shiftKey) {
        // A badge revert is a local-only gesture — the failed/conflicted
        // write never landed, so nothing should be re-persisted.
        commitMutation(cellChangesMutation("Revert failed write", [{ address, before: data.get(address), after: writeState.before }]), { emitFieldWrites: false, source: "revert" });
        setWriteStates((current) => { const next = new Map(current); next.delete(address); return next; });
      } else if (writeState.status === "failed" || writeState.status === "conflict") runFieldWrite(writeState.write, writeState.before);
    },
  };

  /** The cell being edited, for what opens from it. */
  const editingCell = editing ? {
    left: columnLeft(editing.column),
    top: headerHeight + datasetHeaderHeight + rowOffsets[editing.row],
    width: renderColumnWidths[editing.column],
    height: rowHeightAt(editing.row),
  } : undefined;

  // biome-ignore lint/a11y/useSemanticElements: virtualised grid — rows and cells are absolutely positioned divs, so the ARIA grid pattern on divs (single tab stop on the container) is the sanctioned approach; table elements are incompatible with virtualisation
  return <div
    className={`sheetbase-scope spreadsheet${readOnly ? " spreadsheet-read-only" : ""}${height === "auto" ? " auto-height" : ""}`}
    data-theme={theme}
    style={height === undefined || height === "auto" ? undefined : { height: height === "fill" ? "100%" : `${Math.max(0, height)}px` }}
    ref={viewportRef}
    tabIndex={0}
    role="grid"
    aria-readonly={readOnly || undefined}
    aria-rowcount={viewRowCount}
    aria-colcount={columnCount}
    onFocus={activity.onFocus}
    onKeyDown={onKeyDown}
    onCopy={onCopy}
    onCut={onCut}
    onPaste={onPaste}
    aria-busy={loadingRanges.length > 0}
    onScroll={(event) => {
      event.currentTarget.style.setProperty("--sheet-scroll-top", `${event.currentTarget.scrollTop}px`);
      event.currentTarget.style.setProperty("--sheet-scroll-left", `${event.currentTarget.scrollLeft}px`);
    }}
  >
    <div ref={canvasRef} className="grid-canvas" style={{ width: contentWidth, height: contentHeight, backgroundSize: `140px ${defaultRowHeight}px` }}>
      {renderRows.flatMap((row) => renderColumns.map(({ index: column }) => {
        const point = { row, column };
        // Displayed rows resolve to the stored row that owns the value.
        const sourceRow = sourceRowOf(row);
        const key = sourceRow < 0 ? "" : cellKey({ row: sourceRow, column });
        const field = fieldByColumn.get(column);
        const derived = field?.source === "dataset" || field?.source === "calc";
        const active = drawSelection && samePoint(point, selection.focus);
        const selected = drawSelection && row >= range.top && row <= range.bottom && column >= range.left && column <= range.right;
        const raw = data.get(key) ?? "";
        // Dynamic-array children have no `data` entry; resolve them through the
        // worksheet spill store so SEQUENCE/UNIQUE/SORT results actually paint.
        const spilled = raw === "" ? worksheet.spills.value(key) : undefined;
        const loading = raw === "" && spilled === undefined && loadingRanges.some((loadingRange) => sourceRow >= loadingRange.rowStart && sourceRow <= loadingRange.rowEnd && column >= loadingRange.columnStart && column <= loadingRange.columnEnd);
        const writeState = writeStates.get(key);
        const annotationRecordId = bound ? datasetHeader?.recordIdForRow?.(sourceRow) : undefined;
        const annotationFieldId = fieldIds[column];
        const annotation = bound
          ? ((annotationRecordId !== undefined && annotationFieldId !== undefined
              ? annotationMaps.byRecord.get(`${annotationRecordId}\u0000${annotationFieldId}`)
              : undefined) ?? annotationMaps.byAddressKeyed.get(key))
          : annotationMaps.byAddressAll.get(key);
        const sourcePoint = { row: sourceRow, column };
        const baseFormat = formats.get(sourcePoint);
        const calculated = raw.startsWith("=") || spilled !== undefined ? displayValue(worksheet, sourcePoint) : raw;
        // Empty rules are the common case — skip the per-cell scan entirely.
        const conditionalFormat = conditionalFormats.length
          ? resolveConditionalFormat(sourcePoint, calculated, fieldIds[column], conditionalFormats, (conditionFieldId) => {
            const conditionColumn = columnByFieldId.get(conditionFieldId) ?? -1;
            if (conditionColumn < 0) return "";
            const conditionKey = cellKey({ row: sourceRow, column: conditionColumn });
            const conditionRaw = data.get(conditionKey) ?? "";
            return conditionRaw.startsWith("=") ? displayValue(worksheet, { row: sourceRow, column: conditionColumn }) : conditionRaw;
          })
          : undefined;
        const format = conditionalFormat ? { ...baseFormat, ...conditionalFormat } : baseFormat;
        const value = formatCellDisplay(calculated, format, columnDisplay[column]);
        const resolvedState = cellState ? resolveCellState(cellState(sourceRow, column)) : undefined;
        // A host label wins over the built-in rendering and the checkbox.
        const label = field?.displayText?.(calculated);
        // A conflict replaces the value with the design's "2 values" copy.
        const display = resolvedState?.state === "conflict"
          ? conflictValueLabel(resolvedState.count ?? 2)
          : label ?? value;
        const checkbox = checkboxAt(row, column);
        const optionsToggle = showsOptions(column) && !raw.startsWith("=") && canEdit(point)
          && (row !== appendDisplayIndex || draftRow)
          && selectCustomEditor(customEditors, { point, columnId: fieldIds[column], field }) === undefined;
        // Excel-style overflow: single-line text paints across adjacent
        // empty cells. The span clips itself at the first populated,
        // spilled, or still-loading neighbour.
        let overflow: { left: number; right: number } | undefined;
        if (resolvedState === undefined && checkbox === undefined && !optionsToggle && value !== "" && !value.includes("\n") && !renderCell && !loading) {
          const neighbourEmpty = (displayRow: number, c: number) => {
            const neighbourKey = cellKeyAt(displayRow, c);
            if (neighbourKey === "" || (showsOptions(c) && canEdit({ row: displayRow, column: c }))) return false;
            const neighbourSource = sourceRowOf(displayRow);
            return (data.get(neighbourKey) ?? "") === ""
              && worksheet.spills.value(neighbourKey) === undefined
              && !loadingRanges.some((entry) => neighbourSource >= entry.rowStart && neighbourSource <= entry.rowEnd && c >= entry.columnStart && c <= entry.columnEnd);
          };
          let right = 0;
          if (format?.horizontalAlign !== "right") {
            for (let c = column + 1; c < columnCount && c - column <= 12; c++) {
              if (!neighbourEmpty(row, c)) break;
              right += renderColumnWidths[c];
            }
          }
          let left = 0;
          if (format?.horizontalAlign === "right" || format?.horizontalAlign === "center") {
            for (let c = column - 1; c >= 0 && column - c <= 12; c--) {
              if (!neighbourEmpty(row, c)) break;
              left += renderColumnWidths[c];
            }
          }
          if (left > 0 || right > 0) overflow = { left, right };
        }
        return <GridCell
          key={key}
          address={key}
          row={row}
          column={column}
          display={display}
          booleanValue={checkbox?.value}
          booleanEditable={checkbox?.editable}
          isFormula={raw.startsWith("=")}
          selected={selected}
          active={active}
          loading={loading}
          className={`grid-cell${loading ? " loading-cell" : ""}${derived ? " dataset-derived" : ""}${row < frozenRowCount ? " frozen-row" : ""}${row === frozenRowCount - 1 ? " freeze-row-edge" : ""}${column < frozenColumnCount ? " frozen-column" : ""}${column === frozenColumnCount - 1 ? " freeze-column-edge" : ""}${row > 0 && rowHeightAt(row - 1) === 0 ? " after-hidden-row" : ""}${column > 0 && columnWidths[column - 1] === 0 ? " after-hidden-column" : ""}${writeState ? ` write-${writeState.status}` : ""}${annotation ? " annotated" : ""}${!canEdit(point) ? " read-only" : ""}${selected ? " in-selection" : ""}${active ? " active-cell" : ""}${overflow ? " spills" : ""}${optionsToggle ? " has-options" : ""}${cellStateClassName(resolvedState)}${row === appendDisplayIndex && draftRow ? " draft-row" : ""}`}
          title={annotation ? [annotation.author, annotation.text].filter(Boolean).join(": ") : undefined}
          format={format}
          overflow={overflow}
          field={field}
          writeState={writeState}
          cellState={resolvedState}
          renderCell={renderCell}
          optionsToggle={optionsToggle}
          handlers={cellHandlersRef}
          left={columnLeft(column)}
          top={row < frozenRowCount ? `calc(var(--sheet-scroll-top, 0px) + ${headerHeight + datasetHeaderHeight + rowOffsets[row]}px)` : headerHeight + datasetHeaderHeight + rowOffsets[row]}
          width={renderColumnWidths[column]}
          height={rowHeightAt(row)}
        />;
      }))}

      {rowHeaders && renderRows.map((row) => {
        const isAppendRow = appendInRows && row === appendDisplayIndex;
        return (
        // biome-ignore lint/a11y/useSemanticElements: virtualised grid — header roles on divs are the sanctioned ARIA pattern here
        <div
        role="rowheader"
        tabIndex={-1}
        aria-label={isAppendRow ? appendRowLabel(appendRow) : String(row + 1)}
        aria-selected={drawSelection && !isAppendRow && row >= range.top && row <= range.bottom}
        className={`row-header${drawSelection && !isAppendRow && row >= range.top && row <= range.bottom ? " selected-header" : ""}${isAppendRow ? " append-row-header" : ""}`}
        key={`row-${row}`}
        style={{ left: "var(--sheet-scroll-left, 0px)", top: headerHeight + datasetHeaderHeight + rowOffsets[row], width: rowHeaderWidthResolved, height: rowHeightAt(row) }}
        onPointerDown={(event) => {
          if (opensMenu(event)) return;
          if (isAppendRow) { selectAppendRow(); return; }
          dragSelecting.current = true;
          setSelection({ anchor: { row, column: 0 }, focus: { row, column: columnCount - 1 } });
          viewportRef.current?.focus({ preventScroll: true });
        }}
        onContextMenu={(event) => {
          if (isAppendRow) { event.preventDefault(); return; }
          const inside = range.left === 0 && range.right === columnCount - 1 && row >= range.top && row <= range.bottom;
          if (openMenu({ axis: "row", index: row, x: event.clientX, y: event.clientY }, inside ? selection : { anchor: { row, column: 0 }, focus: { row, column: columnCount - 1 } })) event.preventDefault();
        }}
      >{isAppendRow ? (draftRow ? "new" : "+") : row + 1}{!isAppendRow && <hr className="row-resizer" aria-orientation="horizontal" aria-label={`Resize row ${row + 1}`} aria-valuenow={rowHeightAt(row)} aria-valuemin={20} aria-valuemax={240} tabIndex={0} onPointerDown={(event) => resizeRow(row, event)} onKeyDown={(event) => resizeRowWithKeys(row, event)} onDoubleClick={(event) => { event.stopPropagation(); autoFitRow(row); }} />}</div>);
      })}

      {appendDisplayIndex !== undefined && (appendInRows || appendBeyond) && !draftRow && (
        // biome-ignore lint/a11y/useSemanticElements: virtualised grid — the append row is an absolutely positioned div like every other cell
        <div
          className="grid-cell append-row"
          role="gridcell"
          tabIndex={-1}
          aria-label={appendRowLabel(appendRow)}
          style={{ left: rowHeaderWidthResolved, top: headerHeight + datasetHeaderHeight + rowOffsets[appendDisplayIndex], width: Math.max(contentWidth - rowHeaderWidthResolved, 0), height: rowHeights[appendSourceRow] ?? defaultRowHeight }}
          onPointerDown={(event) => { event.stopPropagation(); selectAppendRow(); }}
        >{appendRowLabel(appendRow)}</div>
      )}

      {datasetHeaderHeight > 0 && <div className="column-group-band" aria-hidden="true" style={{ top: "var(--sheet-scroll-top, 0px)", width: contentWidth, height: datasetHeaderHeight }} />}

      {columnGroups?.map((group) => {
        const cols = group.columns.filter((column) => column >= 0 && column < columnCount);
        if (cols.length === 0) return null;
        const start = Math.min(...cols);
        const end = Math.max(...cols);
        const width = columnOffsets[end + 1] - columnOffsets[start];
        // A group that starts frozen stays put while its other columns scroll
        // away under it, so it shrinks to what is left of it on screen.
        const frozen = start < frozenColumnCount;
        const frozenWidth = columnOffsets[Math.min(end + 1, frozenColumnCount)] - columnOffsets[start];
        return (
          <div
            key={`group-${group.label}-${columnLeft(start)}`}
            role="presentation"
            className={`column-group-header${datasetHeaderHeight > 20 ? " two-line" : ""}${frozen ? " frozen-column" : ""}`}
            style={{ left: columnLeft(start), top: "var(--sheet-scroll-top, 0px)", width: frozen ? `max(${frozenWidth}px, calc(${width}px - var(--sheet-scroll-left, 0px)))` : width, height: datasetHeaderHeight }}
          >
            {datasetHeaderHeight > 20 ? <b>{group.label}</b> : group.label}
            {group.description && <span>{group.description}</span>}
          </div>
        );
      })}

      {renderColumns.map(({ index: column }) => {
        const field = fieldByColumn.get(column);
        const computed = Boolean(field?.computed) || computedColumns.has(column);
        const showComputedMark = showsComputedMark(computed, field?.source, field?.sourceLabel);
        return (
        // biome-ignore lint/a11y/useSemanticElements: virtualised grid — header roles on divs are the sanctioned ARIA pattern here
        <div
        role="columnheader"
        tabIndex={-1}
        aria-label={`${columnLabel(column)} ${field?.label ?? columnLabel(column)}`}
        aria-selected={drawSelection && column >= range.left && column <= range.right}
        className={`column-header${column < frozenColumnCount ? " frozen-column" : ""}${drawSelection && column >= range.left && column <= range.right ? " selected-header" : ""}${column > 0 && columnWidths[column - 1] === 0 ? " after-hidden-column" : ""}`}
        key={`column-${column}`}
        draggable={Boolean(onColumnMove)}
        style={{
          left: columnLeft(column),
          top: `calc(var(--sheet-scroll-top, 0px) + ${datasetHeaderHeight}px)`,
          width: renderColumnWidths[column],
          height: headerHeight,
        }}
        onPointerDown={(event) => {
          if (editing && draft.startsWith("=")) {
            event.preventDefault();
            event.stopPropagation();
            selectFormulaColumn(column, event.metaKey || event.ctrlKey);
            return;
          }
          if (opensMenu(event)) return;
          dragSelecting.current = true;
          setSelection({ anchor: { row: 0, column }, focus: { row: viewRowCount - 1, column } });
          viewportRef.current?.focus({ preventScroll: true });
        }}
        onContextMenu={(event) => {
          const inside = range.top === 0 && range.bottom === viewRowCount - 1 && column >= range.left && column <= range.right;
          if (openMenu({ axis: "column", index: column, x: event.clientX, y: event.clientY }, inside ? selection : { anchor: { row: 0, column }, focus: { row: viewRowCount - 1, column } })) event.preventDefault();
        }}
        onDragStart={(event) => { event.dataTransfer.setData("application/x-sheetbase-column", String(column)); event.dataTransfer.effectAllowed = "move"; }}
        onDragOver={(event) => { if (onColumnMove) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }}
        onDrop={(event) => { event.preventDefault(); const from = Number(event.dataTransfer.getData("application/x-sheetbase-column")); if (Number.isInteger(from) && from !== column) onColumnMove?.(from, column); }}
      >
        <span className="column-coordinate">{columnLabel(column)}</span>
        <span className="column-heading">
          <span className="column-name">{field?.label ?? columnLabel(column)}</span>
          {field?.source && <SourceBadge source={field.source} label={field.sourceLabel} />}
        </span>
        {showComputedMark && <span className="fx column-fx" aria-hidden="true">{CALC_SOURCE_LABEL}</span>}
        {fieldIds[column] && <button type="button"
          className={`column-sort${query.sort?.some((sort) => sort.fieldId === fieldIds[column]) ? " active" : ""}`}
          aria-label={`Sort ${fieldIds[column]}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            const fieldId = fieldIds[column];
            if (!fieldId) return;
            const current = query.sort?.find((sort) => sort.fieldId === fieldId)?.direction;
            const next = current === undefined ? "asc" : current === "asc" ? "desc" : undefined;
            if (sortMode === "local" && !bound && !controlled) {
              // Reordering rows moves values between addresses; the mutation
              // must not emit field writes against the wrong records. Bound
              // grids sort through their view, and a host that owns the cells
              // orders them itself; both follow from the query change below.
              if (next) {
                if (!sortBaselineRef.current) sortBaselineRef.current = data;
                commit(sortGridRows(sortBaselineRef.current, column, next), `Sort ${fieldId} ${next === "asc" ? "ascending" : "descending"}`, undefined, { emitFieldWrites: false, source: "sort" });
              } else if (sortBaselineRef.current) {
                commit(sortBaselineRef.current, `Clear ${fieldId} sort`, undefined, { emitFieldWrites: false, source: "sort" });
                sortBaselineRef.current = undefined;
              }
            }
            const otherSorts = (query.sort ?? []).filter((sort) => sort.fieldId !== fieldId);
            applyQuery({ ...query, sort: next ? [...otherSorts, { fieldId, direction: next }] : otherSorts });
          }}
        >{query.sort?.find((sort) => sort.fieldId === fieldIds[column])?.direction === "asc" ? "▲" : query.sort?.find((sort) => sort.fieldId === fieldIds[column])?.direction === "desc" ? "▼" : "↕"}</button>}
        <hr className="column-resizer" aria-orientation="vertical" aria-label={`Resize column ${columnLabel(column)}`} aria-valuenow={columnWidths[column]} aria-valuemin={columnWidthLimits(settingsFor(column)).min} aria-valuemax={columnWidthLimits(settingsFor(column)).max} tabIndex={0} onPointerDown={(event) => resizeColumn(column, event)} onKeyDown={(event) => resizeColumnWithKeys(column, event)} onDoubleClick={(event) => { event.stopPropagation(); autoFitColumn(column); }} />
      </div>);
      })}

      {findPanel && <search className="find-panel">
        <input ref={focusOnMount} aria-label="Find" placeholder="Find" value={findQuery} onChange={(event) => setFindQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") findText(findQuery); }} />
        {findPanel === "replace" && <input aria-label="Replace with" placeholder="Replace with" value={replacement} onChange={(event) => setReplacement(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") findText(findQuery); }} />}
        <button type="button" onClick={() => findText(findQuery)}>Find</button>
        {findPanel === "find" && !readOnly && <button type="button" onClick={() => setFindPanel("replace")}>Replace…</button>}
        {findPanel === "replace" && !readOnly && <button type="button" onClick={() => replaceAll(findQuery, replacement)}>Replace all</button>}
        <button type="button" aria-label="Close find" onClick={() => { setFindPanel(undefined); viewportRef.current?.focus(); }}>×</button>
      </search>}
      {contextMenu && (() => {
        const context = menuContextFor(contextMenu, selection);
        const { x, y } = contextMenu;
        return contextMenu.axis === "column"
          ? <ColumnMenu x={x} y={y} items={columnMenuItemsFor(context)} context={context} field={fieldByColumn.get(contextMenu.index)} query={query} onQueryChange={applyQuery} onClose={closeContextMenu} />
          : <RowMenu x={x} y={y} items={rowMenuItems(context)} context={context} onClose={closeContextMenu} />;
      })()}

      {rowHeaders && <div className="grid-corner" style={{ left: "var(--sheet-scroll-left, 0px)", top: "var(--sheet-scroll-top, 0px)", width: rowHeaderWidthResolved, height: headerHeight + datasetHeaderHeight }}
        title="Select all (Ctrl/Cmd+A)"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          selectWhole();
          viewportRef.current?.focus({ preventScroll: true });
        }}
      />}
      {drawSelection && <div className={`selection-outline${fillTarget ? " filling" : ""}${selectionIsCopySource ? " copied" : ""}`} style={{
        left: columnLeft(previewRange.left),
        top: headerHeight + datasetHeaderHeight + (rowOffsets[previewRange.top] ?? 0),
        width: (columnOffsets[previewRange.right + 1] - columnOffsets[previewRange.left]) || 0,
        height: (rowOffsets[previewRange.bottom + 1] - rowOffsets[previewRange.top]) || 0,
      }}>
        {!readOnly && <button type="button"
          className="fill-handle"
          aria-label="Fill selection"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            dragSelecting.current = false;
            fillOrigin.current = selection;
            fillTargetRef.current = selection.focus;
            setFillTarget(selection.focus);
          }}
          onDoubleClick={(event) => {
            // Excel: double-click fills down to the bottom of the tallest
            // contiguous data run in a column adjacent to the selection.
            event.preventDefault();
            event.stopPropagation();
            fillOrigin.current = null;
            const extent = (column: number) => {
              if (column < 0 || column >= columnCount) return range.bottom;
              let row = range.bottom;
              while (row + 1 < viewRowCount && hasCellValue(cellKeyAt(row + 1, column))) row++;
              return row;
            };
            const targetRow = Math.max(extent(range.left - 1), extent(range.right + 1));
            if (targetRow <= range.bottom) return;
            const filled = fillSelection(data, selection, { row: targetRow, column: range.right }, viewRowCount, columnCount, canEdit, keyFor, fillSeries);
            const outcome = commit(filled.data, "Autofill", selectionAddresses(filled.selection, keyFor), { source: "fill", intended: filled.intended });
            if (outcome.status !== "rejected") setSelection(filled.selection);
          }}
        />}
      </div>}

      {copyBox && <svg
        className="copy-outline"
        aria-hidden="true"
        style={{
          left: columnLeft(copyBox.left),
          top: headerHeight + datasetHeaderHeight + rowOffsets[copyBox.top],
          width: columnOffsets[copyBox.right + 1] - columnOffsets[copyBox.left],
          height: rowOffsets[copyBox.bottom + 1] - rowOffsets[copyBox.top],
        }}
      >
        <rect />
      </svg>}

      {movePreview && <div
        className="move-outline"
        aria-hidden="true"
        style={{
          left: columnLeft(movePreview.left),
          top: headerHeight + datasetHeaderHeight + rowOffsets[movePreview.top],
          width: columnOffsets[movePreview.right + 1] - columnOffsets[movePreview.left],
          height: rowOffsets[movePreview.bottom + 1] - rowOffsets[movePreview.top],
        }}
      />}

      {drawSelection && spillBox && <div
        className="spill-range"
        aria-hidden="true"
        style={{
          left: columnLeft(spillBox.left),
          top: headerHeight + datasetHeaderHeight + rowOffsets[spillBox.top],
          width: columnOffsets[spillBox.right + 1] - columnOffsets[spillBox.left],
          height: rowOffsets[spillBox.bottom + 1] - rowOffsets[spillBox.top],
        }}
      />}

      {displayedReferenceRanges.map((reference, index) => {
        const referenceRange = normaliseSelection(reference);
        // References name stored cells; paint them where their rows show.
        const top = displayRowOf(referenceRange.top);
        const bottom = Math.min(displayRowOf(referenceRange.bottom), viewRowCount - 1);
        if (top < 0 || bottom < top || referenceRange.left >= columnCount) return null;
        const right = Math.min(referenceRange.right, columnCount - 1);
        return <div
        className={`formula-reference${suggestedRange === reference ? " suggested" : ""}`}
        key={`reference-${top}-${referenceRange.left}-${bottom}-${right}`}
        style={{
          left: columnLeft(referenceRange.left),
          top: headerHeight + datasetHeaderHeight + rowOffsets[top],
          width: columnOffsets[right + 1] - columnOffsets[referenceRange.left],
          height: rowOffsets[bottom + 1] - rowOffsets[top],
          borderColor: ["var(--ref-1)", "var(--ref-2)", "var(--ref-3)", "var(--ref-4)"][index % 4],
        }}
      />;
      })}
      {editing && draft.startsWith("=") && <FormulaTokens value={draft} className="cell-formula-tokens" style={{
        left: columnLeft(editing.column, 1),
        top: headerHeight + datasetHeaderHeight + rowOffsets[editing.row] + 1,
        width: renderColumnWidths[editing.column] - 2,
        height: rowHeightAt(editing.row) - 2,
      }} />}
      {editing && !activeCustomEditor && <input
        key={`edit-${editCount.current}`}
        className={`cell-editor${draft.startsWith("=") ? " tokenised-input" : ""}`}
        ref={focusOnMount}
        type={!draft.startsWith("=") && editingField?.dataType === "number" ? "number" : !draft.startsWith("=") && editingField?.dataType === "date" ? "date" : editingField?.dataType === "datetime" ? "datetime-local" : "text"}
        aria-invalid={validationError ? true : undefined}
        aria-activedescendant={suggestions.length > 0 ? `formula-suggestion-${suggestionIndex}` : undefined}
        value={draft}
        aria-label={`Edit ${cellKeyAt(editing.row, editing.column)}`}
        style={{
          left: columnLeft(editing.column, 1),
          top: headerHeight + datasetHeaderHeight + rowOffsets[editing.row] + 1,
          width: renderColumnWidths[editing.column] - 2,
          height: rowHeightAt(editing.row) - 2,
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          setFormulaReference(null);
          setValidationError(undefined);
        }}
        onBlur={(event) => {
          if ((event.relatedTarget as HTMLElement | null)?.closest("[data-formula-bar], .cell-popover")) return;
          if (editEnded.current) return;
          finishEdit(true);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "F4" && draft.startsWith("=")) {
            event.preventDefault();
            setDraft((current) => cycleAbsoluteReference(current));
            setFormulaReference(null);
            return;
          }
          if (draft === "=" && /^[a-z]$/i.test(event.key)) {
            const column = event.key.toUpperCase().charCodeAt(0) - 65;
            if (column >= 0 && column < columnCount && selectFormulaColumn(column)) {
              event.preventDefault();
              return;
            }
          }
          const formulaNavigation: Record<string, GridPoint> = {
            ArrowUp: { row: -1, column: 0 }, ArrowDown: { row: 1, column: 0 },
            ArrowLeft: { row: 0, column: -1 }, ArrowRight: { row: 0, column: 1 },
          };
          const expectsReference = /[=(,+\-*/]\s*$/.test(draft);
          if (draft.startsWith("=") && formulaNavigation[event.key] && (formulaReference || suggestions.length === 0 || expectsReference)) {
            event.preventDefault();
            navigateFormulaReference(formulaNavigation[event.key], event.shiftKey);
            return;
          }
          if (suggestions.length && event.key === "ArrowDown") {
            event.preventDefault();
            setSuggestionIndex((current) => (current + 1) % suggestions.length);
            return;
          }
          if (suggestions.length && event.key === "ArrowUp") {
            event.preventDefault();
            setSuggestionIndex((current) => (current - 1 + suggestions.length) % suggestions.length);
            return;
          }
          if (suggestions.length && (event.key === "Enter" || event.key === "Tab")) {
            event.preventDefault();
            setDraft((current) => applyFormulaSuggestion(current, suggestions[suggestionIndex]));
            setSuggestionIndex(0);
            return;
          }
          if (event.key === "Escape") { event.preventDefault(); finishEdit(false); }
          if (event.key === "Enter") { event.preventDefault(); finishEdit(true, { row: 1, column: 0 }); }
          if (event.key === "Tab") {
            event.preventDefault();
            const intent = tabIntent({ shiftKey: event.shiftKey, column: editing.column, columnCount });
            if (intent === "move") {
              finishEdit(true, { row: 0, column: event.shiftKey ? -1 : 1 });
            } else {
              const backwards = event.shiftKey;
              finishEdit(true);
              queueMicrotask(() => { if (viewportRef.current) focusOutsideGrid(viewportRef.current, backwards); });
            }
          }
        }}
      />}
      {editing && activeCustomEditor && <div
        key={`edit-${editCount.current}`}
        className="cell-editor custom-editor-host"
        style={{
          left: columnLeft(editing.column, 1),
          top: headerHeight + datasetHeaderHeight + rowOffsets[editing.row] + 1,
          width: renderColumnWidths[editing.column] - 2,
          height: rowHeightAt(editing.row) - 2,
        }}
      >
        {activeCustomEditor.render({
          point: editing,
          address: cellKeyAt(editing.row, editing.column),
          columnId: editingColumnId,
          field: editingField,
          storedValue: data.get(cellKeyAt(editing.row, editing.column)) ?? "",
          initialDraft: draft,
          commit: (value, next) => finishEdit(true, next?.move && COMMIT_MOVES[next.move], value, next?.edit),
          cancel: () => finishEdit(false),
        })}
      </div>}
      {editing && editingCell && !activeCustomEditor && !draft.startsWith("=") && editingField?.multiple && editingField.options && <MultiOptionPicker
        options={editingField.options}
        current={draft}
        cell={editingCell}
        onChange={(value) => {
          setDraft(value);
          setValidationError(undefined);
          // Ticking a label focuses its checkbox; the keys belong to the editor.
          viewportRef.current?.querySelector<HTMLElement>(".cell-editor")?.focus();
        }}
        onCommit={(value) => finishEdit(true, undefined, value)}
        onCancel={() => finishEdit(false)}
      />}
      {editing && editingCell && !(editingField?.multiple && editingField.options) && !activeCustomEditor && !draft.startsWith("=") && (editingField?.dataType === "boolean" || editingField?.dataType === "relationship" || Boolean(editingField?.options?.length)) && (editingField?.dataType === "boolean" ? <CellPopover
        cell={editingCell}
        minWidth={180}
        className="typed-options boolean"
        role="radiogroup"
        aria-label={`Choose ${editingField.label}`}
      >
        {(editingField?.options ?? ["true", "false"]).map((option) => (
            // biome-ignore lint/a11y/useSemanticElements: button-as-radio inside a radiogroup is the intended pattern; a native input would not preserve editor focus or the button styling
            <button type="button"
            role="radio"
            aria-checked={draft.toLocaleLowerCase() === option.toLocaleLowerCase()}
            className={draft.toLocaleLowerCase() === option.toLocaleLowerCase() ? "active" : ""}
            key={option}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => finishEdit(true, undefined, option)}
          >{option === "true" ? "✓ Yes" : "No"}</button>))}
      </CellPopover> : <CellPopover
        cell={editingCell}
        minWidth={180}
        className={`typed-options ${editingField?.dataType ?? "text"}`}
        role="listbox"
        aria-label={`Choose ${editingField?.label}`}
      >
        {(editingField?.options ?? []).flatMap((option) => editingField?.dataType !== "relationship" || draft === "" || option.toLocaleLowerCase().includes(draft.toLocaleLowerCase()) ? [<button type="button"
            role="option"
            aria-selected={draft === option}
            className={draft.toLocaleLowerCase() === option.toLocaleLowerCase() ? "active" : ""}
            key={option}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => finishEdit(true, undefined, option)}
          >{option}</button>] : [])}
      </CellPopover>)}
      {editing && editingCell && validationError && <CellPopover cell={editingCell} side={editingField?.options?.length ? "above" : "below"} className="cell-validation" role="alert">{validationError}</CellPopover>}
      {showShortcutHelp && <div className="shortcut-backdrop"><section ref={shortcutHelpRef} className="shortcut-help" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" tabIndex={-1}>
        <header><strong>Keyboard shortcuts</strong><button type="button" aria-label="Close shortcuts" onClick={() => { setShowShortcutHelp(false); viewportRef.current?.focus(); }}>×</button></header>
        <dl><dt>Edit cell</dt><dd>Enter, F2 or type</dd><dt>Move through sheet</dt><dd>Arrows · Tab · Page Up/Down</dd><dt>Jump to data edge</dt><dd>Ctrl/Cmd + arrows</dd><dt>Select all</dt><dd>Ctrl/Cmd A or corner</dd><dt>Select row / column</dt><dd>Shift Space · Ctrl Space</dd><dt>Paste copied range</dt><dd>Enter</dd><dt>Move cells</dt><dd>Drag selection border</dd><dt>Fill down / right</dt><dd>Ctrl/Cmd D · R</dd><dt>Insert date / time</dt><dd>Ctrl/Cmd ; · Shift :</dd><dt>Insert / delete axis</dt><dd>Ctrl/Cmd Shift + · Ctrl/Cmd −</dd><dt>Find</dt><dd>Ctrl/Cmd F</dd><dt>Find and replace</dt><dd>Ctrl/Cmd Shift F</dd><dt>Undo / redo</dt><dd>Ctrl/Cmd Z · Shift Z</dd><dt>Paste values</dt><dd>Ctrl/Cmd Shift V</dd><dt>Absolute reference</dt><dd>F4</dd><dt>Extend selection</dt><dd>Shift + arrows</dd><dt>Tick checkbox</dt><dd>Space · Shift click for a range</dd><dt>Column menu</dt><dd>Menu or Shift F10</dd></dl>
      </section></div>}
      {editing && editingCell && suggestions.length > 0 && <CellPopover cell={editingCell} minWidth={290} className="formula-suggestions" role="listbox" aria-label="Formula suggestions">
        {suggestions.map((suggestion, index) => <button type="button"
          role="option"
          aria-selected={index === suggestionIndex}
          id={`formula-suggestion-${index}`}
          className={index === suggestionIndex ? "formula-suggestion active" : "formula-suggestion"}
          key={`${suggestion.kind}-${suggestion.label}`}
          onPointerDown={(event) => {
            event.preventDefault();
            setDraft((current) => applyFormulaSuggestion(current, suggestion));
            setSuggestionIndex(0);
          }}
        >
          <span className={`suggestion-icon ${suggestion.kind}`}>{suggestion.kind === "field" ? "ϟ" : suggestion.kind === "region" ? "▦" : "ƒ"}</span>
          <strong>{suggestion.label}</strong>
          <small>{suggestion.detail}</small>
        </button>)}
      </CellPopover>}
      <div className="grid-announcer" role="status" aria-live="polite">{announcement}</div>
    </div>
  </div>;
});

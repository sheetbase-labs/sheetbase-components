import type { RangeStore } from "../engine/range-store";
import type { CellFormat } from "../engine/types";

/**
 * Columns that can change after mount.
 *
 * The grid is positional (cell addresses, `fieldIds[i]`, `columnWidths[i]`),
 * but a host thinks in fields. These pure helpers keep what belongs to a field
 * (its width, its painted formats, the selection on it) with that field when
 * the host shows, hides or reorders columns, so no new `key` is needed.
 */

/** Live settings for one column, matched to the grid by field id. */
export type SpreadsheetColumn = Readonly<{
  /** The column's id in `fieldIds` (or `datasetHeader.fields`). */
  id: string;
  /**
   * Width in px, or `"auto"` to fit the header and the widest value, and to
   * keep fitting as they change. A person can still resize the column; their
   * width stays until this value changes. Left out, the grid keeps the width
   * it has.
   */
  width?: number | "auto";
  /** Narrowest the column gets, by any means. Default 72 for resizing and fitting. */
  minWidth?: number;
  /** Widest the column gets, by any means. Default 480 for resizing, 360 for fitting. */
  maxWidth?: number;
}>;

/** The column a person resized, passed beside the full width list. */
export type SpreadsheetColumnWidthChange = Readonly<{ column: number; fieldId?: string; width: number }>;

export const DEFAULT_MIN_WIDTH = 72;
const MAX_RESIZE_WIDTH = 480;
const MAX_FIT_WIDTH = 360;

type Bounds = Readonly<Pick<SpreadsheetColumn, "minWidth" | "maxWidth">>;

/** The limits for a hand resize (`"resize"`) or a fit to content (`"fit"`). */
export function columnWidthLimits(column: Bounds | undefined, purpose: "resize" | "fit" = "resize"): Readonly<{ min: number; max: number }> {
  const min = column?.minWidth ?? Math.min(DEFAULT_MIN_WIDTH, column?.maxWidth ?? DEFAULT_MIN_WIDTH);
  const max = column?.maxWidth ?? Math.max(purpose === "fit" ? MAX_FIT_WIDTH : MAX_RESIZE_WIDTH, min);
  return { min, max: Math.max(min, max) };
}

export function clampColumnWidth(width: number, column: Bounds | undefined, purpose?: "resize" | "fit"): number {
  const { min, max } = columnWidthLimits(column, purpose);
  return Math.max(min, Math.min(max, width));
}

/** A width the host gave: only limits the host also gave apply, and 0 stays hidden. */
function hostWidth(width: number, column: Bounds | undefined): number {
  if (width <= 0) return 0;
  return Math.max(column?.minWidth ?? 0, Math.min(column?.maxWidth ?? Number.POSITIVE_INFINITY, width));
}

export function sameColumnIds(a: readonly (string | undefined)[], b: readonly (string | undefined)[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/**
 * Where each old column went: its new position, or `undefined` when it is no
 * longer shown. Columns without an id have only their position to go by.
 */
export function columnMover(previous: readonly (string | undefined)[], next: readonly (string | undefined)[]): (column: number) => number | undefined {
  const positions = new Map(next.flatMap((id, index) => id === undefined ? [] : [[id, index] as const]));
  return (column) => {
    const id = previous[column];
    if (id !== undefined) return positions.get(id);
    return column < next.length && next[column] === undefined ? column : undefined;
  };
}

export type ColumnSizingState = Readonly<{
  ids: readonly (string | undefined)[];
  widths: readonly number[];
  /** Last width of every field seen, so a column shown again gets its width back. */
  remembered: ReadonlyMap<string, number>;
  /** The host settings last applied per field, so only a change is applied again. */
  applied: ReadonlyMap<string, SpreadsheetColumn>;
  /** Auto columns a person has since resized: fitting leaves them alone. */
  pinned: ReadonlySet<string>;
}>;

export type ColumnSizingInput = Readonly<{
  ids: readonly (string | undefined)[];
  columns?: readonly SpreadsheetColumn[];
  /** Width for a column seen for the first time without one from the host. */
  initialWidth(column: number): number;
}>;

const sameSettings = (a: SpreadsheetColumn | undefined, b: SpreadsheetColumn) =>
  a !== undefined && a.width === b.width && a.minWidth === b.minWidth && a.maxWidth === b.maxWidth;

/**
 * Bring the widths in line with the host's current columns. Returns the same
 * state when nothing changed, so it is safe to call on every render.
 */
export function reconcileColumnSizing(state: ColumnSizingState | undefined, input: ColumnSizingInput): ColumnSizingState {
  const changed = (input.columns ?? []).filter((column) => !sameSettings(state?.applied.get(column.id), column));
  const sameIds = state !== undefined && sameColumnIds(state.ids, input.ids);
  if (state && sameIds && changed.length === 0) return state;

  const remembered = new Map(state?.remembered);
  state?.ids.forEach((id, index) => { if (id !== undefined) remembered.set(id, state.widths[index]); });
  const widths = input.ids.map((id, index) => {
    const known = id === undefined ? state?.ids[index] === undefined ? state?.widths[index] : undefined : remembered.get(id);
    return known ?? input.initialWidth(index);
  });

  const applied = new Map(state?.applied);
  const pinned = new Set(state?.pinned);
  const positions = new Map(input.ids.flatMap((id, index) => id === undefined ? [] : [[id, index] as const]));
  for (const column of changed) {
    const before = applied.get(column.id);
    applied.set(column.id, column);
    if (column.width !== before?.width) pinned.delete(column.id);
    const index = positions.get(column.id);
    const current = index === undefined ? remembered.get(column.id) : widths[index];
    const width = typeof column.width === "number" && column.width !== before?.width ? column.width : current;
    if (width === undefined) continue;
    const next = hostWidth(width, column);
    if (index === undefined) remembered.set(column.id, next);
    else widths[index] = next;
  }
  return { ids: input.ids, widths, remembered, applied, pinned };
}

/**
 * Painted formats after columns moved. Formats of a hidden column are returned
 * separately (by field id) so they can be restored when it is shown again.
 */
export function moveColumnFormats(
  formats: RangeStore<CellFormat>,
  empty: RangeStore<CellFormat>,
  previous: readonly (string | undefined)[],
  next: readonly (string | undefined)[],
  hidden: ReadonlyMap<string, readonly FormatSpan[]>,
): Readonly<{ formats: RangeStore<CellFormat>; hidden: ReadonlyMap<string, readonly FormatSpan[]> }> {
  const move = columnMover(previous, next);
  const stillHidden = new Map(hidden);
  for (const { range, value } of formats.entries()) {
    const top = Math.min(range.start.row, range.end.row);
    const bottom = Math.max(range.start.row, range.end.row);
    const last = Math.max(range.start.column, range.end.column);
    for (let column = Math.min(range.start.column, range.end.column); column <= last; column += 1) {
      const id = previous[column];
      const target = column >= previous.length ? column : move(column);
      if (target !== undefined) empty.write({ start: { row: top, column: target }, end: { row: bottom, column: target } }, value);
      else if (id !== undefined) stillHidden.set(id, [...(stillHidden.get(id) ?? []), { top, bottom, value }]);
    }
  }
  next.forEach((id, column) => {
    if (id === undefined) return;
    for (const span of hidden.get(id) ?? []) empty.write({ start: { row: span.top, column }, end: { row: span.bottom, column } }, span.value);
    stillHidden.delete(id);
  });
  return { formats: empty, hidden: stillHidden };
}

export type FormatSpan = Readonly<{ top: number; bottom: number; value: CellFormat }>;

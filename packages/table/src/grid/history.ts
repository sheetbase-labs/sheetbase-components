import { parseAddress } from "../engine/coordinates";
import { cellKey, type GridPoint } from "./model";
import { compareGridValues } from "./view";
import type { CellChange, GridMutation } from "./mutations";

/**
 * Undo entries that follow their records.
 *
 * A mutation names cells by address, and an address stops meaning the same cell
 * once the host adds, removes or reorders rows. A bound grid therefore
 * remembers the record and field behind every changed cell, and looks up where
 * they are now when the entry is undone or redone. An unbound grid has no
 * identity to follow, so its entries stay address-keyed.
 */
export type HistoryEntry = {
  readonly mutation: GridMutation;
  /** The record and field behind each `mutation.cells` entry; absent for an unbound grid. */
  readonly targets?: HistoryTarget[];
};

export type HistoryTarget = Readonly<{ recordId?: string; fieldId?: string }>;

/** The dataset header shape needed to resolve record and field identity. */
export type HistoryHeader = Readonly<{
  recordIdForRow?(row: number): string | undefined;
  fields: readonly Readonly<{ id: string; column: number }>[];
}>;

function pointOf(address: string): GridPoint | undefined {
  try { return parseAddress(address); } catch { return undefined; }
}

export function historyEntry(mutation: GridMutation, header?: HistoryHeader): HistoryEntry {
  const recordIdForRow = header?.recordIdForRow;
  if (!header || !recordIdForRow || mutation.cells.length === 0) return { mutation };
  const fieldIds = new Map(header.fields.map((field) => [field.column, field.id]));
  return {
    mutation,
    targets: mutation.cells.map((cell) => {
      const point = pointOf(cell.address);
      return point ? { recordId: recordIdForRow(point.row), fieldId: fieldIds.get(point.column) } : {};
    }),
  };
}

/**
 * A value typed into a blank row is recorded before its record exists. Once the
 * host has created the record there, adopt its id so a later undo follows it.
 */
export function adoptCreatedRecords(
  entries: readonly HistoryEntry[],
  header: HistoryHeader | undefined,
  data: ReadonlyMap<string, string>,
): void {
  const recordIdForRow = header?.recordIdForRow;
  if (!recordIdForRow) return;
  for (const { mutation, targets } of entries) {
    targets?.forEach((target, index) => {
      if (target.recordId !== undefined) return;
      const { address, after } = mutation.cells[index];
      const point = pointOf(address);
      const recordId = point && recordIdForRow(point.row);
      // The value has to be there too: after a shift, another record may be on this row.
      if (recordId === undefined || compareGridValues(data.get(address) ?? "", after ?? "") !== 0) return;
      targets[index] = { ...target, recordId };
    });
  }
}

/**
 * The cell changes that undo ("undo") or reapply ("redo") an entry against the
 * current data, as forward changes: `before` is what the cell holds now and
 * `after` what it should become. Cells whose record or field is gone, and cells
 * that already hold the value, are left out.
 */
export function replayCells(
  entry: HistoryEntry,
  direction: "undo" | "redo",
  current: Readonly<{ data: ReadonlyMap<string, string>; header?: HistoryHeader; rowCount: number }>,
): CellChange[] {
  const { data, header, rowCount } = current;
  const recordIdForRow = entry.targets ? header?.recordIdForRow : undefined;
  let rowByRecord: Map<string, number> | undefined;
  const rowOf = (recordId: string, recordedRow: number): number | undefined => {
    if (!recordIdForRow) return recordedRow;
    // Rows rarely move, so the whole table is only scanned when one has.
    if (recordIdForRow(recordedRow) === recordId) return recordedRow;
    if (!rowByRecord) {
      rowByRecord = new Map();
      for (let row = 0; row < rowCount; row += 1) {
        const id = recordIdForRow(row);
        if (id !== undefined) rowByRecord.set(id, row);
      }
    }
    return rowByRecord.get(recordId);
  };
  const columns = new Map((header?.fields ?? []).map((field) => [field.id, field.column]));
  const locate = (address: string, target: HistoryTarget | undefined): string | undefined => {
    if (!target || !recordIdForRow) return address;
    const point = pointOf(address);
    if (!point) return address;
    const column = target.fieldId === undefined ? point.column : columns.get(target.fieldId);
    const row = target.recordId === undefined
      // Still a blank row: the address is all there is. A record that has moved
      // onto it is someone else's, so leave it alone.
      ? (recordIdForRow(point.row) === undefined ? point.row : undefined)
      : rowOf(target.recordId, point.row);
    return row === undefined || column === undefined ? undefined : cellKey({ row, column });
  };
  const changes: CellChange[] = [];
  entry.mutation.cells.forEach((cell, index) => {
    const address = locate(cell.address, entry.targets?.[index]);
    if (address === undefined) return;
    const before = data.get(address);
    const after = direction === "undo" ? cell.before : cell.after;
    if ((before ?? "") !== (after ?? "")) changes.push({ address, before, after });
  });
  return changes;
}

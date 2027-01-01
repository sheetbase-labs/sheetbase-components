import type { SpreadsheetSelectionChange } from "./Spreadsheet";

/** Record ids behind the displayed rows `top`…`bottom`, skipping rows that have none. */
export function selectedRecordIds(
  top: number,
  bottom: number,
  sourceRowOf: (row: number) => number,
  recordIdForRow: ((row: number) => string | undefined) | undefined,
): readonly string[] {
  const ids: string[] = [];
  if (!recordIdForRow) return ids;
  for (let row = top; row <= bottom; row++) {
    const source = sourceRowOf(row);
    const id = source < 0 ? undefined : recordIdForRow(source);
    if (id !== undefined) ids.push(id);
  }
  return ids;
}

/** Whether two reports say the same thing. */
export function sameSelectionChange(a: SpreadsheetSelectionChange, b: SpreadsheetSelectionChange): boolean {
  const { rowIds: aIds, ...aRest } = a;
  const { rowIds: bIds, ...bRest } = b;
  return aIds.length === bIds.length
    && JSON.stringify(aRest) === JSON.stringify(bRest)
    && aIds.every((id, index) => id === bIds[index]);
}

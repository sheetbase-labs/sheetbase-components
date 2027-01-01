import { booleanCellValue } from "./column-display";
import type { CellDataType } from "../grid/model";

/** What a boolean cell's checkbox shows: ticked, unticked, or `null` when nothing has been recorded. */
export type CheckboxValue = boolean | null;

export type CheckboxCell = Readonly<{
  value: CheckboxValue;
  /** A click or Space may change it. */
  editable: boolean;
}>;

/**
 * Whether a cell draws a checkbox, and which. An empty cell gets one only
 * where a person could tick it: in a row that is in use. Spare rows and
 * read-only blanks stay empty, so "not recorded" never looks like "no".
 */
export function checkboxCell(cell: Readonly<{
  dataType: CellDataType | undefined;
  /** The displayed (calculated) value. */
  value: string;
  /** The cell holds a formula or a spilled result, which a tick must not replace. */
  calculated: boolean;
  /** The host labels this value itself, or its state replaces the value. */
  replaced: boolean;
  canEdit: boolean;
  rowInUse: boolean;
}>): CheckboxCell | undefined {
  if (cell.dataType !== "boolean" || cell.replaced) return undefined;
  const editable = cell.canEdit && !cell.calculated;
  const value = booleanCellValue(cell.dataType, cell.value);
  if (value !== undefined) return { value, editable };
  return cell.value.trim() === "" && editable && cell.rowInUse ? { value: null, editable } : undefined;
}

/** The stored text after a tick: blank and unticked become ticked. */
export function toggledCheckbox(value: CheckboxValue): "true" | "false" {
  return value === true ? "false" : "true";
}

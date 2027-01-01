import { describe, expect, it } from "vitest";
import { checkboxCell, toggledCheckbox } from "./checkbox-cells";

const cell = { dataType: "boolean", value: "", calculated: false, replaced: false, canEdit: true, rowInUse: true } as const;

describe("checkboxCell", () => {
  it("offers a box for a recorded value and for a blank in a row in use", () => {
    expect(checkboxCell({ ...cell, value: "true" })).toEqual({ value: true, editable: true });
    expect(checkboxCell({ ...cell, value: "FALSE" })).toEqual({ value: false, editable: true });
    expect(checkboxCell(cell)).toEqual({ value: null, editable: true });
  });

  it("leaves spare rows and read-only blanks empty", () => {
    expect(checkboxCell({ ...cell, rowInUse: false })).toBeUndefined();
    expect(checkboxCell({ ...cell, canEdit: false })).toBeUndefined();
  });

  it("shows but never offers to change a read-only or calculated value", () => {
    expect(checkboxCell({ ...cell, value: "true", canEdit: false })).toEqual({ value: true, editable: false });
    expect(checkboxCell({ ...cell, value: "TRUE", calculated: true })).toEqual({ value: true, editable: false });
  });

  it("stays out of other columns, invalid text and values the host replaces", () => {
    expect(checkboxCell({ ...cell, dataType: "text", value: "true" })).toBeUndefined();
    expect(checkboxCell({ ...cell, value: "maybe" })).toBeUndefined();
    expect(checkboxCell({ ...cell, value: "true", replaced: true })).toBeUndefined();
  });
});

it("ticks blanks and unticked boxes, and unticks ticked ones", () => {
  expect([null, false, true].map(toggledCheckbox)).toEqual(["true", "true", "false"]);
});

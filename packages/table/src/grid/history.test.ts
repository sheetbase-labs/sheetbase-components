import { describe, expect, it } from "vitest";
import { adoptCreatedRecords, historyEntry, replayCells } from "./history";
import { cellChangesMutation } from "./mutations";

const fields = [{ id: "name", column: 0 }, { id: "volume", column: 1 }];
const header = (ids: readonly (string | undefined)[], columns = fields) => ({ fields: columns, recordIdForRow: (row: number) => ids[row] });
const edit = (address: string, before: string | undefined, after: string | undefined) => cellChangesMutation("Edit cell", [{ address, before, after }]);

describe("replayCells", () => {
  it("finds the record again after rows were added above it", () => {
    const entry = historyEntry(edit("B2", "10", "11"), header(["a", "b"]));
    const data = new Map([["B2", "1"], ["B3", "11"]]);
    expect(replayCells(entry, "undo", { data, header: header(["new", "a", "b"]), rowCount: 3 }))
      .toEqual([{ address: "B3", before: "11", after: "10" }]);
  });

  it("finds the field again after columns were reordered", () => {
    const entry = historyEntry(edit("B1", "10", "11"), header(["a"]));
    const moved = [{ id: "volume", column: 0 }, { id: "name", column: 1 }];
    expect(replayCells(entry, "undo", { data: new Map([["A1", "11"]]), header: header(["a"], moved), rowCount: 1 }))
      .toEqual([{ address: "A1", before: "11", after: "10" }]);
  });

  it("leaves out records and fields that are gone", () => {
    const entry = historyEntry(edit("B1", "10", "11"), header(["a"]));
    const data = new Map([["B1", "7"]]);
    expect(replayCells(entry, "undo", { data, header: header(["b"]), rowCount: 1 })).toEqual([]);
    expect(replayCells(entry, "undo", { data, header: header(["a"], [fields[0]]), rowCount: 1 })).toEqual([]);
  });

  it("restores the old value over one the host tidied up, and skips one it put back", () => {
    const entry = historyEntry(edit("A1", "x", " y "), header(["a"]));
    const current = (value: string) => ({ data: new Map([["A1", value]]), header: header(["a"]), rowCount: 1 });
    expect(replayCells(entry, "undo", current("y"))).toEqual([{ address: "A1", before: "y", after: "x" }]);
    expect(replayCells(entry, "undo", current("x"))).toEqual([]);
  });

  it("keeps addresses for a grid without record ids", () => {
    const entry = historyEntry(edit("B2", undefined, "11"), { fields });
    expect(entry.targets).toBeUndefined();
    expect(replayCells(entry, "redo", { data: new Map(), header: { fields }, rowCount: 5 }))
      .toEqual([{ address: "B2", before: undefined, after: "11" }]);
  });
});

describe("adoptCreatedRecords", () => {
  it("follows a typed row once its record exists", () => {
    const entry = historyEntry(edit("A2", undefined, "typed"), header(["a"]));
    adoptCreatedRecords([entry], header(["a", "b"]), new Map([["A2", "typed"]]));
    expect(replayCells(entry, "undo", { data: new Map([["A3", "typed"]]), header: header(["new", "a", "b"]), rowCount: 3 }))
      .toEqual([{ address: "A3", before: "typed", after: undefined }]);
  });

  it("never takes over another record that moved onto the row", () => {
    const entry = historyEntry(edit("A2", undefined, "typed"), header(["a"]));
    const shifted = header(["new", "a"]);
    const data = new Map([["A2", "someone else's"]]);
    adoptCreatedRecords([entry], shifted, data);
    expect(replayCells(entry, "undo", { data, header: shifted, rowCount: 2 })).toEqual([]);
  });
});

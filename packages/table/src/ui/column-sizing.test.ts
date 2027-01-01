import { describe, expect, it } from "vitest";
import { RangeStore } from "../engine/range-store";
import type { CellFormat } from "../engine/types";
import { clampColumnWidth, columnMover, columnWidthLimits, moveColumnFormats, reconcileColumnSizing, type SpreadsheetColumn } from "./column-sizing";

const initialWidth = () => 150;
const start = (ids: readonly (string | undefined)[], columns?: readonly SpreadsheetColumn[]) => reconcileColumnSizing(undefined, { ids, columns, initialWidth });

describe("reconcileColumnSizing", () => {
  it("returns the same state when nothing changed", () => {
    const columns = [{ id: "a", width: 90 }];
    const state = start(["a", "b"], columns);
    expect(state.widths).toEqual([90, 150]);
    expect(reconcileColumnSizing(state, { ids: ["a", "b"], columns: [{ id: "a", width: 90 }], initialWidth })).toBe(state);
  });

  it("keeps each width with its field through a reorder, a hide and a show", () => {
    let state = { ...start(["a", "b", "c"]), widths: [100, 200, 300] };
    state = reconcileColumnSizing(state, { ids: ["c", "a", "b"], initialWidth }) as typeof state;
    expect(state.widths).toEqual([300, 100, 200]);
    state = reconcileColumnSizing(state, { ids: ["c", "b"], initialWidth }) as typeof state;
    expect(state.widths).toEqual([300, 200]);
    state = reconcileColumnSizing(state, { ids: ["a", "b", "c", "new"], initialWidth }) as typeof state;
    expect(state.widths).toEqual([100, 200, 300, 150]);
  });

  it("keeps widths by position for columns without an id", () => {
    const state = { ...start([undefined, undefined]), widths: [100, 200] };
    expect(reconcileColumnSizing(state, { ids: [undefined, undefined, undefined], initialWidth }).widths).toEqual([100, 200, 150]);
  });

  it("applies a width the host changes, and leaves a resized one alone otherwise", () => {
    const resized = { ...start(["a", "b"], [{ id: "a", width: 90 }]), widths: [222, 150] };
    expect(reconcileColumnSizing(resized, { ids: ["a", "b"], columns: [{ id: "a", width: 90 }], initialWidth }).widths[0]).toBe(222);
    expect(reconcileColumnSizing(resized, { ids: ["a", "b"], columns: [{ id: "a", width: 120 }], initialWidth }).widths[0]).toBe(120);
    expect(reconcileColumnSizing(resized, { ids: ["a", "b"], columns: [{ id: "a", width: 90, maxWidth: 200 }], initialWidth }).widths[0]).toBe(200);
  });

  it("gives an auto column back to fitting when the host sets its width again", () => {
    const state = { ...start(["a"], [{ id: "a", width: "auto" }]), pinned: new Set(["a"]) };
    const fixed = reconcileColumnSizing(state, { ids: ["a"], columns: [{ id: "a", width: 80 }], initialWidth });
    expect(fixed.pinned.has("a")).toBe(false);
  });

  it("keeps 0 as hidden whatever the limits", () => {
    expect(start(["a"], [{ id: "a", width: 0, minWidth: 60 }]).widths).toEqual([0]);
  });
});

describe("width limits", () => {
  it("uses the grid's defaults until the host sets its own", () => {
    expect(columnWidthLimits(undefined)).toEqual({ min: 72, max: 480 });
    expect(columnWidthLimits(undefined, "fit")).toEqual({ min: 72, max: 360 });
    expect(columnWidthLimits({ maxWidth: 50 })).toEqual({ min: 50, max: 50 });
    expect(columnWidthLimits({ minWidth: 600 })).toEqual({ min: 600, max: 600 });
    expect(clampColumnWidth(10, { minWidth: 40 })).toBe(40);
  });
});

describe("moving columns", () => {
  it("follows ids, and reports a column that is gone", () => {
    const move = columnMover(["a", "b", "c", undefined], ["c", "a", "x", undefined]);
    expect([0, 1, 2, 3].map(move)).toEqual([1, undefined, 0, 3]);
  });

  it("carries painted formats, and restores them when a hidden column returns", () => {
    const bold: CellFormat = { fontWeight: 600 } as CellFormat;
    const formats = new RangeStore<CellFormat>();
    formats.write({ start: { row: 0, column: 0 }, end: { row: 2, column: 1 } }, bold);
    const hide = moveColumnFormats(formats, new RangeStore<CellFormat>(), ["a", "b", "c"], ["c", "b"], new Map());
    expect(hide.formats.get({ row: 1, column: 0 })).toBeUndefined();
    expect(hide.formats.get({ row: 1, column: 1 })).toEqual(bold);
    const show = moveColumnFormats(hide.formats, new RangeStore<CellFormat>(), ["c", "b"], ["c", "b", "a"], hide.hidden);
    expect(show.formats.get({ row: 2, column: 2 })).toEqual(bold);
    expect(show.formats.get({ row: 3, column: 2 })).toBeUndefined();
    expect(show.hidden.size).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { placeCellPopover } from "./cell-popover";

const win = { width: 1000, height: 600 };
const size = { width: 180, height: 200 };

describe("placeCellPopover", () => {
  it("opens below the cell", () => {
    expect(placeCellPopover({ top: 100, left: 50, bottom: 130, right: 200 }, size, win)).toEqual({ top: 133, left: 50 });
  });

  it("opens above when only that fits", () => {
    expect(placeCellPopover({ top: 500, left: 50, bottom: 530, right: 200 }, size, win)).toEqual({ top: 297, left: 50 });
  });

  it("stays inside the window when neither side fits, and at the right edge", () => {
    const low = { width: 1000, height: 220 };
    expect(placeCellPopover({ top: 90, left: 950, bottom: 120, right: 1000 }, size, low)).toEqual({ top: 12, left: 812 });
  });

  it("goes above when asked and there is room", () => {
    expect(placeCellPopover({ top: 300, left: 50, bottom: 330, right: 200 }, { width: 100, height: 30 }, win, "above").top).toBe(267);
    expect(placeCellPopover({ top: 10, left: 50, bottom: 40, right: 200 }, { width: 100, height: 30 }, win, "above").top).toBe(43);
  });
});

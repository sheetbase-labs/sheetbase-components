import { describe, expect, it } from "vitest";
import { fitInWindow, resolveMenuItems, type SpreadsheetMenuAction } from "./grid-menus";

const context = { axis: "row", index: 2, rows: [2] } as const;
const action = (id: string, disabled = false): SpreadsheetMenuAction => ({ id, label: id, disabled: () => disabled, onSelect: () => {} });

describe("resolveMenuItems", () => {
  const defaults = [action("insert"), action("delete")];

  it("shows the defaults when the host says nothing, without disabled ones", () => {
    expect(resolveMenuItems(undefined, [...defaults, action("off", true)], context)).toEqual(defaults);
  });

  it("has no items when turned off", () => {
    expect(resolveMenuItems(false, defaults, context)).toEqual([]);
  });

  it("lets the host drop, reorder and add items for what was clicked", () => {
    const items = resolveMenuItems((given, { index }) => [action(`row ${index}`), ...given.filter((item) => item.id !== "insert")], defaults, context);
    expect(items.map((item) => item.id)).toEqual(["row 2", "delete"]);
  });
});

describe("fitInWindow", () => {
  it("leaves a menu that fits, and pulls back one that would run off", () => {
    expect(fitInWindow(100, 200, 800)).toBe(100);
    expect(fitInWindow(790, 200, 800)).toBe(592);
  });

  it("starts at the edge when the menu is bigger than the window", () => {
    expect(fitInWindow(300, 900, 800)).toBe(8);
  });
});

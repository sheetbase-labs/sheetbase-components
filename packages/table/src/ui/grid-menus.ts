/** What a menu was opened for. Rows and `index` are displayed positions. */
export type SpreadsheetMenuContext = Readonly<{
  axis: "row" | "column";
  index: number;
  /** The column's field. In a row menu, the field of the cell it was opened from (absent from a row header). */
  fieldId?: string;
  /** Row menus only: the rows the action is for. The selected rows when the menu opened inside the selection, otherwise just `index`. */
  rows?: readonly number[];
  /** Row menus only: the records behind `rows`, for grids with `recordIdForRow`. */
  rowIds?: readonly string[];
}>;

export type SpreadsheetMenuAction = Readonly<{
  /** Stable id for host bookkeeping; the label is used when omitted. */
  id?: string;
  label: string;
  /** Hidden from the menu when true. */
  disabled?(): boolean;
  onSelect(context: SpreadsheetMenuContext): void;
}>;

/** The column menu's built-in sort and filter controls. Leave one out to hide it. */
export type SpreadsheetMenuControl = Readonly<{ id: "sort" | "filter"; label: string; control: true }>;

export type SpreadsheetColumnMenuItem = SpreadsheetMenuAction | SpreadsheetMenuControl;

/**
 * `false` turns the row menu off and leaves the right-click to the host and the
 * browser. A function gets the items the grid would show and returns the ones
 * to show; returning none opens no menu. Called while rendering, so keep it pure.
 */
export type SpreadsheetRowMenu =
  | false
  | ((items: readonly SpreadsheetMenuAction[], context: SpreadsheetMenuContext) => readonly SpreadsheetMenuAction[]);

/** As `SpreadsheetRowMenu`, for the column menu. */
export type SpreadsheetColumnMenu =
  | false
  | ((items: readonly SpreadsheetColumnMenuItem[], context: SpreadsheetMenuContext) => readonly SpreadsheetColumnMenuItem[]);

export function isMenuControl(item: SpreadsheetColumnMenuItem): item is SpreadsheetMenuControl {
  return "control" in item;
}

/** The items to show once the host has had its say; empty when there is no menu. */
export function resolveMenuItems<Item extends SpreadsheetColumnMenuItem>(
  menu: false | ((items: readonly Item[], context: SpreadsheetMenuContext) => readonly Item[]) | undefined,
  defaults: readonly Item[],
  context: SpreadsheetMenuContext,
): readonly Item[] {
  if (menu === false) return [];
  return (menu ? menu(defaults, context) : defaults).filter((item) => isMenuControl(item) || item.disabled?.() !== true);
}

/** Gap kept between a menu and the window's edge. */
const EDGE = 8;

/** Moves a menu along one axis so all of it fits in the window, or its start when it is too big. */
export function fitInWindow(start: number, size: number, available: number): number {
  return Math.max(EDGE, Math.min(start, available - size - EDGE));
}

/** A press that opens a menu rather than selecting: the right button, or Ctrl+click on a Mac. */
export function opensMenu(event: Readonly<{ button: number; ctrlKey: boolean }>): boolean {
  return event.button === 2 || (event.button === 0 && event.ctrlKey && /Mac/.test(navigator.platform));
}

/** Content inside a cell whose own browser menu matters more than the grid's. */
export function keepsNativeMenu(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("a[href], input:not([type=checkbox]), textarea, select, [contenteditable]:not([contenteditable=false])") !== null;
}

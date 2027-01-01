import { useEffect, useRef, type HTMLAttributes } from "react";
import { useIsomorphicLayoutEffect } from "./row-height";

/** Space between the cell and what opens from it, in px. */
const GAP = 3;
/** Closest the popover comes to the window's edge, in px. */
const MARGIN = 8;

export type Box = Readonly<{ top: number; left: number; bottom: number; right: number }>;

/**
 * Where a popover goes for a cell: below it, or above when it doesn't fit below
 * and there is more room above; always inside the window.
 */
export function placeCellPopover(
  cell: Box,
  size: Readonly<{ width: number; height: number }>,
  win: Readonly<{ width: number; height: number }>,
  side: "below" | "above" = "below",
): { top: number; left: number } {
  const roomBelow = win.height - cell.bottom - GAP - MARGIN;
  const roomAbove = cell.top - GAP - MARGIN;
  const above = side === "above"
    ? size.height <= roomAbove || roomAbove >= roomBelow
    : size.height > roomBelow && roomAbove > roomBelow;
  const top = above ? cell.top - GAP - size.height : cell.bottom + GAP;
  const clamp = (value: number, length: number, limit: number) => Math.max(MARGIN, Math.min(value, limit - length - MARGIN));
  return { top: clamp(top, size.height, win.height), left: clamp(cell.left, size.width, win.width) };
}

export type CellPopoverProps = HTMLAttributes<HTMLDivElement> & Readonly<{
  /** The cell, in the grid canvas's own coordinates. */
  cell: Readonly<{ left: number | string; top: number; width: number; height: number }>;
  /** At least this wide; the cell's width when it is wider. Omitted, the content decides. */
  minWidth?: number;
  side?: "below" | "above";
}>;

/**
 * A panel that opens from a cell, drawn over the whole page, so a short grid
 * doesn't cut it off. It uses the browser's top layer rather than a portal: it
 * stays inside the grid's markup, so it keeps the host's theme variables, and it
 * works in a modal dialog, where the page behind can't be clicked.
 */
export function CellPopover({ cell, minWidth, side, className = "", children, ...rest }: CellPopoverProps) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const placeRef = useRef(() => {});
  placeRef.current = () => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    const grid = anchor?.closest(".spreadsheet")?.getBoundingClientRect();
    if (!anchor || !panel || !grid) return;
    const box = anchor.getBoundingClientRect();
    if (minWidth !== undefined) panel.style.width = `${Math.max(box.width, minWidth)}px`;
    const { top, left } = placeCellPopover(box, panel.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }, side);
    panel.style.top = `${top}px`;
    panel.style.left = `${left}px`;
    // Scrolled out of the grid, the cell takes its panel with it.
    const gone = box.bottom <= grid.top || box.top >= grid.bottom || box.right <= grid.left || box.left >= grid.right;
    panel.style.visibility = gone ? "hidden" : "";
  };
  useIsomorphicLayoutEffect(() => {
    // Browsers without popovers still get a fixed panel, which only a transformed ancestor can clip.
    try { panelRef.current?.showPopover?.(); } catch { /* Already open. */ }
  }, []);
  useIsomorphicLayoutEffect(() => placeRef.current());
  useEffect(() => {
    const place = () => placeRef.current();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, []);
  return <>
    <span ref={anchorRef} className="cell-popover-anchor" aria-hidden="true" style={cell} />
    {/* Pressing in the panel must not take focus from the cell's editor, which would end the edit. */}
    {/* biome-ignore lint/a11y/noStaticElementInteractions: the handler only keeps focus where it is; the controls inside carry the roles */}
    {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above */}
    <div {...rest} ref={panelRef} popover="manual" className={`cell-popover ${className}`} onMouseDown={(event) => event.preventDefault()}>{children}</div>
  </>;
}

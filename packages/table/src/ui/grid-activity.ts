import { useCallback, useEffect, useRef, useState, type FocusEvent, type RefObject } from "react";

/**
 * Controls outside the grid that keep its selection: a CSS selector (an element
 * inside a match counts) or a test on the element itself.
 */
export type KeepSelectionWithin = string | ((element: Element) => boolean);

/** The package's own popovers, which are portalled out of the table they belong to. */
const OWN_CONTROLS = "[data-formula-bar], .format-swatches, .toolbar-popover, .conflict-panel";

/** Whether an element outside the grid still counts as working in that grid. */
export function keepsSelection(grid: Element, element: Element, keepWithin?: KeepSelectionWithin): boolean {
  if (grid.contains(element) || element.closest(OWN_CONTROLS)) return true;
  // The package's layouts put toolbars, sheet tabs and side panels around the
  // grid. Another grid inside the same layout is a place of its own.
  if (grid.closest(".table-surface, .table-layout")?.contains(element) && !element.closest(".spreadsheet")) return true;
  if (keepWithin === undefined) return false;
  return typeof keepWithin === "string" ? element.closest(keepWithin) !== null : keepWithin(element);
}

/**
 * Tracks whether someone is using the grid: focus is in it, in something it
 * rendered (portals included), or in a control that keeps the selection.
 */
export function useGridActivity(gridRef: RefObject<HTMLElement | null>, keepWithin?: KeepSelectionWithin) {
  const [active, setActive] = useState(false);
  const keepWithinRef = useRef(keepWithin);
  keepWithinRef.current = keepWithin;
  // React bubbles focus through portals, so this also names the focused element
  // of a menu or editor that lives elsewhere in the document.
  const lastOwnFocus = useRef<EventTarget | null>(null);
  const onFocus = useCallback((event: FocusEvent) => {
    lastOwnFocus.current = event.target;
    setActive(true);
  }, []);

  useEffect(() => {
    if (!active) return;
    const belongs = (target: EventTarget | null) => target instanceof Element && gridRef.current !== null
      && (target === lastOwnFocus.current || keepsSelection(gridRef.current, target, keepWithinRef.current));
    const onFocusIn = (event: globalThis.FocusEvent) => { if (!belongs(event.target)) setActive(false); };
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A press on something that takes no focus moves none, so look again once
    // the browser has settled. Safari gives buttons no focus: there the pressed
    // control itself decides.
    const onMouseDown = (event: MouseEvent) => {
      const pressed = event.target;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!belongs(pressed) && !belongs(document.activeElement)) setActive(false);
      }, 0);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("mousedown", onMouseDown, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("mousedown", onMouseDown, true);
    };
  }, [active, gridRef]);

  const activate = useCallback(() => setActive(true), []);
  return { active, activate, onFocus };
}

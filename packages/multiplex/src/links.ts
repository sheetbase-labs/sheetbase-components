import type { PageRules } from "./core/index.js";
import { paneHref } from "./core/index.js";
import { anchorOf, elementOf, LINK_MIME, TITLE_MIME } from "./dom.js";

const HINT_DELAY = 700;
const LONG_PRESS_MS = 450;
/** Room for the hint's wording, so it never runs off the right edge. */
const HINT_WIDTH = 330;

export interface PeekTarget {
  href: string;
  title: string;
  identifier?: string;
  /** The page the link is on. */
  from?: string;
  rect: { left: number; top: number; bottom: number };
}

export interface LinkEvents {
  rules: () => PageRules;
  /** Whether a link outside the panes still counts, such as one in a dialog. */
  inside: (element: Element) => boolean;
  labelFor: (element: Element) => string | undefined;
  onHint: (hint: { left: number; top: number } | null) => void;
  onPeek: (target: PeekTarget) => void;
  onDrag: (dragging: boolean) => void;
}

/** Hovering, touching-and-holding and dragging links, in any pane's window. */
export function createLinkTracker(events: LinkEvents) {
  let hovered: HTMLAnchorElement | null = null;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  const hrefOf = (anchor: HTMLAnchorElement) =>
    paneHref(anchor.href, location.origin, events.rules());

  function recordAnchor(target: EventTarget | null) {
    const anchor = anchorOf(target);
    const href = anchor && hrefOf(anchor);

    return href && events.rules().kind(href).record ? anchor : null;
  }

  function clearHint() {
    clearTimeout(hintTimer);
    events.onHint(null);
  }

  /** A link's place on the screen, counting where its iframe sits. */
  function rectOf(anchor: Element) {
    const rect = anchor.getBoundingClientRect();
    const frame = anchor.ownerDocument.defaultView?.frameElement;
    const outer = frame?.getBoundingClientRect();

    return {
      left: rect.left + (outer?.left ?? 0),
      top: rect.top + (outer?.top ?? 0),
      bottom: rect.bottom + (outer?.top ?? 0),
    };
  }

  function showHint(anchor: HTMLAnchorElement) {
    const rect = rectOf(anchor);
    // In a table the row above can be the headers, so the hint goes below.
    const above = anchor.closest("tr") ? -1 : rect.top - 30;
    events.onHint({
      left: Math.max(4, Math.min(rect.left, window.innerWidth - HINT_WIDTH)),
      top: above >= 4 ? above : rect.bottom + 6,
    });
  }

  /** The link the pointer or the keyboard is on, if it can be peeked at. */
  function current(): HTMLAnchorElement | null {
    if (hovered?.isConnected) return hovered;
    let active = document.activeElement;

    if (active?.matches("iframe[data-multiplex-frame]"))
      active = (active as HTMLIFrameElement).contentDocument?.activeElement ?? null;

    if (active?.matches("tr"))
      return Array.from(active.querySelectorAll("a[href]")).map(recordAnchor).find(Boolean) ?? null;

    return active?.matches("a[href]") ? recordAnchor(active) : null;
  }

  function describe(anchor: HTMLAnchorElement): PeekTarget | null {
    const href = hrefOf(anchor);

    if (!href) return null;

    return {
      href,
      title: anchor.textContent?.trim() || events.rules().kind(href).label || href,
      identifier: anchor.dataset.paneIdentifier,
      from: events.labelFor(anchor),
      rect: rectOf(anchor),
    };
  }

  function peek(anchor = current()): boolean {
    const target = anchor && describe(anchor);

    if (!target) return false;
    clearHint();
    events.onPeek(target);

    return true;
  }

  /** Listens in one window: the app's own, or the one inside a pane's iframe. */
  function attach(win: Window): () => void {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };

    const canHover = () => win.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;

    win.addEventListener(
      "mouseover",
      (event) => {
        if (!canHover()) return;
        const anchor = recordAnchor(event.target);

        if (anchor === hovered) return;
        clearHint();
        hovered = anchor && events.inside(anchor) ? anchor : null;
        const next = hovered;

        if (next)
          hintTimer = setTimeout(() => {
            if (hovered === next && next.isConnected) showHint(next);
          }, HINT_DELAY);
      },
      options,
    );

    // Leaving an iframe says nothing to it but this.
    win.document.addEventListener(
      "mouseleave",
      () => {
        hovered = null;
        clearHint();
      },
      options,
    );

    for (const type of ["scroll", "pointerdown", "keydown"] as const)
      win.addEventListener(type, clearHint, options);

    win.addEventListener(
      "dragstart",
      (event) => {
        const anchor = anchorOf(event.target);
        const href = anchor && hrefOf(anchor);

        if (!anchor || !href || !event.dataTransfer) return;

        if (!events.inside(anchor) && !anchor.hasAttribute("data-pane-link")) return;
        event.dataTransfer.setData(LINK_MIME, href);
        event.dataTransfer.setData(TITLE_MIME, anchor.textContent?.trim() ?? "");
        event.dataTransfer.effectAllowed = "copyLink";
        clearHint();
        // Changing the page while a drag starts cancels it in Chrome.
        setTimeout(() => events.onDrag(true));
      },
      options,
    );

    for (const type of ["dragend", "drop"] as const)
      win.addEventListener(type, () => setTimeout(() => events.onDrag(false)), options);

    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    let holding = false;
    let held = false;
    let start = { x: 0, y: 0 };

    const stopHold = () => {
      clearTimeout(holdTimer);
      holding = false;
    };

    win.addEventListener(
      "pointerdown",
      (event) => {
        stopHold();
        held = false;

        if (event.pointerType !== "touch") return;
        const anchor = recordAnchor(event.target);

        if (!anchor || !events.inside(anchor)) return;
        start = { x: event.clientX, y: event.clientY };
        holding = true;
        holdTimer = setTimeout(() => {
          holding = false;
          held = true;
          peek(anchor);
        }, LONG_PRESS_MS);
      },
      options,
    );

    win.addEventListener(
      "pointermove",
      (event) => {
        if (holding && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) stopHold();
      },
      options,
    );

    for (const type of ["pointerup", "pointercancel", "scroll"] as const)
      win.addEventListener(type, stopHold, options);

    // The tap that ends a hold must not follow the link or raise the menu.
    win.addEventListener(
      "click",
      (event) => {
        if (!held) return;
        held = false;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      options,
    );
    win.addEventListener(
      "contextmenu",
      (event) => {
        const anchor = elementOf(event.target) && recordAnchor(event.target);

        if (held || (holding && anchor)) event.preventDefault();
      },
      options,
    );

    return () => {
      controller.abort();
      stopHold();

      if (hovered?.ownerDocument.defaultView === win || !hovered?.isConnected) {
        hovered = null;
        clearHint();
      }
    };
  }

  return { attach, current, describe, peek };
}

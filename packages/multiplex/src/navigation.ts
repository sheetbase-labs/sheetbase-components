import type { MouseEvent as ReactMouseEvent } from "react";
import { createContext, useCallback, useContext, useSyncExternalStore } from "react";

export interface OpenOptions {
  /** Open in a new pane next to the focused one. */
  beside?: boolean;
  /** With `beside`: under it rather than to its right. */
  below?: boolean;
  /** With `beside`: on the left or above. */
  before?: boolean;
  /** Open a second pane even when one already shows this page. */
  duplicate?: boolean;
  title?: string;
  identifier?: string;
}

export interface MultiplexNavigation {
  open: (href: string, options?: OpenOptions) => void;
}

export const NavigationContext = createContext<MultiplexNavigation | null>(null);

/** Opens pages in panes from inside the workspace. Null outside one. */
export function useMultiplexNavigation(): MultiplexNavigation | null {
  return useContext(NavigationContext);
}

const OPEN_EVENT = "multiplex:open";
const LEAVE_EVENT = "multiplex:leave";

/**
 * Opens a page in the workspace from anywhere, such as a command palette or a
 * sidebar outside it. False when there is no workspace on the page.
 */
export function openInMultiplex(href: string, options?: OpenOptions): boolean {
  return !window.dispatchEvent(
    new CustomEvent(OPEN_EVENT, {
      cancelable: true,
      detail: { href, options },
    }),
  );
}

export function onOpenRequest(
  open: (href: string, options?: OpenOptions) => void,
  target: Window = window,
) {
  const listener = (event: Event) => {
    const { href, options } = (event as CustomEvent<{ href: string; options?: OpenOptions }>)
      .detail;
    event.preventDefault();
    open(href, options);
  };

  target.addEventListener(OPEN_EVENT, listener);

  return () => target.removeEventListener(OPEN_EVENT, listener);
}

/**
 * Asks every pane about unsaved work, before signing out or leaving the app.
 * True when it is fine to go.
 */
export async function requestLeave(): Promise<boolean> {
  const answers: Promise<boolean>[] = [];
  window.dispatchEvent(
    new CustomEvent(LEAVE_EVENT, {
      detail: (answer: Promise<boolean>) => answers.push(answer),
    }),
  );

  return (await Promise.all(answers)).every(Boolean);
}

export function onLeaveRequest(approve: () => Promise<boolean>) {
  const listener = (event: Event) =>
    (event as CustomEvent<(answer: Promise<boolean>) => void>).detail(approve());

  window.addEventListener(LEAVE_EVENT, listener);

  return () => window.removeEventListener(LEAVE_EVENT, listener);
}

type Click = Pick<MouseEvent, "button" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** Clicks the browser handles itself: a new tab, a new window, a download. */
export function isBrowserClick(event: Click): boolean {
  return event.button !== 0 || event.ctrlKey || event.metaKey || (event.shiftKey && !event.altKey);
}

/**
 * For things that open a page but are not links, such as a table row: Alt
 * opens beside, Alt+Shift below, and a plain click calls `navigate`.
 */
export function useOpenOnClick(navigate: (href: string) => void) {
  const workspace = useMultiplexNavigation();

  return useCallback(
    (event: ReactMouseEvent, href: string, title?: string) => {
      if (isBrowserClick(event)) return;

      if (event.altKey && workspace) {
        event.preventDefault();
        workspace.open(href, { beside: true, below: event.shiftKey, title });

        return;
      }

      navigate(href);
    },
    [workspace, navigate],
  );
}

let focusedHref: string | null = null;
const listeners = new Set<() => void>();

export function setFocusedHref(href: string | null) {
  if (href === focusedHref) return;
  focusedHref = href;
  listeners.forEach((listener) => {
    listener();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/**
 * The page in the focused pane, for a sidebar outside the workspace to mark as
 * current. Null until there is a workspace.
 */
export function useFocusedHref(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => focusedHref,
    () => null,
  );
}

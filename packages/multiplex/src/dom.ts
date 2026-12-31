/*
 * Panes can hold an iframe, whose elements belong to another window. There
 * `instanceof Element` is false, so nodes are told apart by nodeType instead.
 */

export const LINK_MIME = "application/x-multiplex-link";
export const TITLE_MIME = "application/x-multiplex-title";

export function elementOf(target: EventTarget | null): Element | null {
  const node = target as Node | null;

  if (!node || typeof node.nodeType !== "number") return null;

  return node.nodeType === 1 ? (node as Element) : node.parentElement;
}

export function anchorOf(target: EventTarget | null): HTMLAnchorElement | null {
  const anchor = elementOf(target)?.closest("a[href]");

  return anchor && "origin" in anchor ? (anchor as HTMLAnchorElement) : null;
}

export function isEditable(target: EventTarget | null): boolean {
  const element = elementOf(target);

  if (!element) return false;

  if (element.closest('[contenteditable=""], [contenteditable="true"]')) return true;

  return element.matches(
    'textarea, select, input:not([type="button"], [type="submit"], [type="reset"], [type="checkbox"], [type="radio"])',
  );
}

/** The element inside that has the most to scroll: the page's own scroller. */
export function mainScroller(root: Element): Element | null {
  const frame = root.querySelector<HTMLIFrameElement>("iframe[data-multiplex-frame]");

  if (frame) {
    const page = frame.contentDocument;

    if (!page?.body) return null;
    const inner = mainScroller(page.body);
    const outer = page.scrollingElement;
    const room = (el: Element) => el.scrollHeight - el.clientHeight;

    return outer && (!inner || room(outer) >= room(inner)) ? outer : inner;
  }

  let best: Element | null = null;
  let most = 1;
  const view = root.ownerDocument.defaultView;

  for (const element of root.querySelectorAll("*")) {
    const room = element.scrollHeight - element.clientHeight;

    if (room <= most) continue;
    const overflow = view?.getComputedStyle(element).overflowY;

    if (overflow !== "auto" && overflow !== "scroll") continue;
    best = element;
    most = room;
  }

  return best;
}

export interface Crumb {
  label: string;
  href?: string;
}

export interface PageMeta {
  title?: string;
  identifier?: string;
  crumbs: Crumb[];
}

/**
 * What a page says about itself: its first heading (or `data-pane-title`), its
 * `data-pane-identifier`, and a breadcrumb marked `data-pane-crumbs`.
 */
export function readPageMeta(root: Element): PageMeta {
  const own = <T extends Element>(selector: string) =>
    Array.from(root.querySelectorAll<T & HTMLElement>(selector)).filter(
      (found) => !found.closest("[data-embedded-page], .mx-ph"),
    );

  const title = own("[data-pane-title], h1")
    .map(
      (heading) =>
        // `<h1 data-pane-title>` is "true" from JSX: the words are inside.
        heading.dataset.paneTitle?.replace(/^true$/, "") ||
        heading.textContent?.trim() ||
        heading.querySelector("input")?.value.trim() ||
        "",
    )
    .find(Boolean);

  const crumbs = own<HTMLAnchorElement>(
    '[data-pane-crumbs] a[href], [data-pane-crumbs] [aria-current="page"]',
  )
    .map((item) => ({
      label: item.textContent?.trim() ?? "",
      href:
        item.getAttribute("aria-current") === "page"
          ? undefined
          : (item.getAttribute("href") ?? undefined),
    }))
    .filter((crumb) => crumb.label);

  return {
    title,
    identifier: own("[data-pane-identifier]").at(0)?.dataset.paneIdentifier || undefined,
    crumbs,
  };
}

/** Calls back with the page's details now, and again whenever they change. */
export function watchPageMeta(root: Element, onChange: () => void) {
  let queued = false;

  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      onChange();
    });
  });

  observer.observe(root, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-pane-title", "data-pane-identifier"],
  });
  onChange();

  return () => observer.disconnect();
}

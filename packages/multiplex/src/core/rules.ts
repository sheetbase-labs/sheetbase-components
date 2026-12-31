/** What a page is, as shown by the icon and label on its pane. */
export interface PageKind<Icon = unknown> {
  key: string;
  label: string;
  icon?: Icon;
  /**
   * One thing (an order, a document) rather than a list. Links to these can be
   * peeked at, and one opened from a list takes over as the primary pane.
   */
  record: boolean;
}

/** How an app describes its own URLs to the workspace. Hrefs are origin-relative. */
export interface PageRules<Icon = unknown> {
  /** Whether a same-origin URL can be shown in a pane. */
  accepts: (url: URL) => boolean;
  kind: (href: string) => PageKind<Icon>;
  /** The title to show until the page itself gives one. */
  title: (href: string) => string;
  /** A page people write on. Opening one makes its pane the primary one. */
  editable: (href: string) => boolean;
}

export function pathOf(href: string): string {
  return href.split(/[?#]/)[0] ?? "";
}

function words(part: string): string {
  let text = part;

  try {
    text = decodeURIComponent(part);
  } catch {
    // A malformed escape is shown as it is.
  }

  return text.replaceAll("-", " ").replace(/^./, (letter) => letter.toUpperCase());
}

export const defaultRules: PageRules<never> = {
  accepts: (url) => !/^\/(?:api|_next)(?:\/|$)/.test(url.pathname),
  kind: (href) => {
    const parts = pathOf(href).split("/").filter(Boolean);

    return {
      key: parts[0] ?? "home",
      label: parts[0] ? words(parts[0]) : "Home",
      record: parts.length > 1,
    };
  },
  title: (href) => {
    const part = pathOf(href).split("/").filter(Boolean).at(-1);

    return part ? words(part) : "Home";
  },
  editable: () => false,
};

/**
 * The origin-relative href a pane can show, or null for another site, another
 * protocol, or a page the app keeps out of panes.
 */
export function paneHref(
  value: string,
  origin: string,
  rules: PageRules = defaultRules,
): string | null {
  try {
    const url = new URL(value, origin);

    if (url.origin !== origin || !["http:", "https:"].includes(url.protocol) || !rules.accepts(url))
      return null;

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

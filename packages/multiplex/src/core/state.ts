import type { PageRules } from "./rules.js";
import { defaultRules, paneHref } from "./rules.js";
import type { PaneTree } from "./tree.js";
import { hasPane, isPaneTree, leaf, listPaneIds } from "./tree.js";

/** A page a pane has been on, for Back and Forward. */
export interface TrailStep {
  href: string;
  title: string;
  identifier?: string;
  leftAt?: string;
}

export interface WorkspacePane {
  id: string;
  href: string;
  title: string;
  identifier?: string;
  trail: TrailStep[];
  forward: TrailStep[];
}

export type LinkLetter = "a" | "b" | "c";

export const linkLetters: readonly LinkLetter[] = ["a", "b", "c"];

/** Panes that move together: followers scroll and select with the driver. */
export interface PaneLink {
  letter: LinkLetter;
  driverId: string;
  followerIds: string[];
}

export interface WorkspaceTab {
  id: string;
  name: string;
  panes: WorkspacePane[];
  tree: PaneTree;
  /** The pane with the keyboard; the address bar shows its page. */
  activeId: string;
  /** The main pane. An app can keep the others read-only. */
  primaryId: string;
  links: PaneLink[];
  layoutId?: string;
  dirty: boolean;
}

export interface ShelfItem {
  id: string;
  href: string;
  title: string;
  identifier?: string;
  /** The page it was pinned from. */
  from?: string;
}

export interface WorkspaceState {
  version: 2;
  tabs: WorkspaceTab[];
  activeTabId: string;
  shelf: ShelfItem[];
  shelfOpen: boolean;
}

export interface SavedLayout {
  id: string;
  name: string;
  panes: { id: string; href: string; title: string }[];
  tree: PaneTree;
  primaryId: string;
  savedAt: string;
}

export function newPane(
  href: string,
  id: string = crypto.randomUUID(),
  rules: PageRules = defaultRules,
): WorkspacePane {
  return { id, href, title: rules.title(href), trail: [], forward: [] };
}

export function newTab(
  href: string,
  options: { id?: string; name?: string; paneId?: string } = {},
  rules: PageRules = defaultRules,
): WorkspaceTab {
  const pane = newPane(href, options.paneId ?? crypto.randomUUID(), rules);

  return {
    id: options.id ?? crypto.randomUUID(),
    name: options.name ?? "Workspace",
    panes: [pane],
    tree: leaf(pane.id),
    activeId: pane.id,
    primaryId: pane.id,
    links: [],
    dirty: false,
  };
}

export function initialWorkspace(
  href: string,
  options: { rules?: PageRules; name?: string } = {},
): WorkspaceState {
  const tab = newTab(
    href,
    { id: "initial-tab", paneId: "initial", name: options.name },
    options.rules,
  );

  return {
    version: 2,
    tabs: [tab],
    activeTabId: tab.id,
    shelf: [],
    shelfOpen: false,
  };
}

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null;
}

const isText = (value: unknown): value is string => typeof value === "string";

const optionalText = (value: unknown): string | undefined => (isText(value) ? value : undefined);

/** Every entry read, or null when any of them is not what it should be. */
function every<T>(value: unknown, read: (entry: unknown) => T | null) {
  if (!Array.isArray(value)) return null;
  const found: T[] = [];

  for (const entry of value) {
    const item = read(entry);

    if (item === null) return null;
    found.push(item);
  }

  return found;
}

type Accepts = (href: string) => boolean;

function acceptsFor(origin: string, rules: PageRules): Accepts {
  return (href) => paneHref(href, origin, rules) === href;
}

function readStep(value: unknown): TrailStep | null {
  const step = record(value);

  if (!step || !isText(step.href) || !isText(step.title)) return null;

  return {
    href: step.href,
    title: step.title,
    identifier: optionalText(step.identifier),
    leftAt: optionalText(step.leftAt),
  };
}

/** Steps to pages the app no longer shows in panes are dropped, not fatal. */
function readTrail(value: unknown, accepts: Accepts): TrailStep[] | null {
  return every(value ?? [], readStep)?.filter((step) => accepts(step.href)) ?? null;
}

function readPane(value: unknown, accepts: Accepts): WorkspacePane | null {
  const pane = record(value);

  if (
    !pane ||
    !isText(pane.id) ||
    !pane.id ||
    !isText(pane.href) ||
    !isText(pane.title) ||
    !accepts(pane.href)
  )
    return null;
  const trail = readTrail(pane.trail, accepts);
  const forward = readTrail(pane.forward, accepts);

  return trail && forward
    ? {
        id: pane.id,
        href: pane.href,
        title: pane.title,
        identifier: optionalText(pane.identifier),
        trail,
        forward,
      }
    : null;
}

function readLink(value: unknown): PaneLink | null {
  const link = record(value);
  const letter = linkLetters.find((entry) => entry === link?.letter);
  const followerIds = every(link?.followerIds, (id) => (isText(id) ? id : null));

  return link && letter && isText(link.driverId) && followerIds
    ? { letter, driverId: link.driverId, followerIds }
    : null;
}

/** Whether the tree places each of these panes exactly once. */
function placesAll(tree: PaneTree, ids: string[]): boolean {
  const placed = listPaneIds(tree);

  return (
    placed.length === ids.length &&
    new Set(placed).size === ids.length &&
    ids.every((id) => hasPane(tree, id))
  );
}

function readTab(value: unknown, accepts: Accepts): WorkspaceTab | null {
  const tab = record(value);

  if (
    !tab ||
    !isText(tab.id) ||
    !tab.id ||
    !isText(tab.name) ||
    !isText(tab.activeId) ||
    !isText(tab.primaryId) ||
    !isPaneTree(tab.tree)
  )
    return null;
  const panes = every(tab.panes, (pane) => readPane(pane, accepts));
  const links = every(tab.links ?? [], readLink);

  if (!panes?.length || !links) return null;
  const ids = panes.map((pane) => pane.id);

  if (!ids.includes(tab.activeId) || !ids.includes(tab.primaryId) || !placesAll(tab.tree, ids))
    return null;

  return {
    id: tab.id,
    name: tab.name,
    panes,
    tree: tab.tree,
    activeId: tab.activeId,
    primaryId: tab.primaryId,
    links: links.filter(
      (link) =>
        ids.includes(link.driverId) &&
        link.followerIds.length > 0 &&
        link.followerIds.every((id) => ids.includes(id) && id !== link.driverId),
    ),
    layoutId: optionalText(tab.layoutId),
    dirty: tab.dirty === true,
  };
}

function readShelf(value: unknown, accepts: Accepts): ShelfItem[] | null {
  return (
    every(value, (entry) => {
      const item = record(entry);

      return item && isText(item.id) && isText(item.href) && isText(item.title)
        ? {
            id: item.id,
            href: item.href,
            title: item.title,
            identifier: optionalText(item.identifier),
            from: optionalText(item.from),
          }
        : null;
    })?.filter((item) => accepts(item.href)) ?? null
  );
}

function parse(saved: string | null): unknown {
  if (!saved) return null;

  try {
    return JSON.parse(saved);
  } catch {
    return null;
  }
}

export interface RestoreOptions {
  /** `location.origin`: saved pages must belong to it. */
  origin: string;
  rules?: PageRules;
  /** The name of the first tab when there is nothing to restore. */
  name?: string;
}

/**
 * The workspace as it was saved, with its focused pane on `href`: the address
 * bar wins over what was stored. Anything malformed starts afresh.
 */
export function restoreWorkspace(
  saved: string | null,
  href: string,
  { origin, rules = defaultRules, name }: RestoreOptions,
): WorkspaceState {
  const fresh = () => initialWorkspace(href, { rules, name });
  const accepts = acceptsFor(origin, rules);
  const found = record(parse(saved));

  if (found?.version !== 2) return fresh();
  const tabs = every(found.tabs, (tab) => readTab(tab, accepts));
  const active = tabs?.find((tab) => tab.id === found.activeTabId);

  if (!tabs || !active) return fresh();

  // Ids are unique across the workspace: pages register by pane id alone.
  const tabIds = tabs.map((tab) => tab.id);
  const paneIds = tabs.flatMap((tab) => tab.panes.map((pane) => pane.id));

  if (new Set(tabIds).size !== tabIds.length || new Set(paneIds).size !== paneIds.length)
    return fresh();

  return {
    version: 2,
    tabs: tabs.map((tab) =>
      tab === active
        ? {
            ...tab,
            panes: tab.panes.map((pane) =>
              pane.id === tab.activeId && pane.href !== href
                ? {
                    ...pane,
                    href,
                    title: rules.title(href),
                    identifier: undefined,
                  }
                : pane,
            ),
          }
        : tab,
    ),
    activeTabId: active.id,
    shelf: readShelf(found.shelf ?? [], accepts) ?? [],
    shelfOpen: found.shelfOpen === true,
  };
}

export function restoreShelf(
  saved: string | null,
  { origin, rules = defaultRules }: RestoreOptions,
): ShelfItem[] | null {
  return readShelf(parse(saved), acceptsFor(origin, rules));
}

/** Saved layouts, leaving out any that can no longer be opened. */
export function restoreSavedLayouts(
  saved: string | null,
  { origin, rules = defaultRules }: RestoreOptions,
): SavedLayout[] {
  const entries = parse(saved);
  const accepts = acceptsFor(origin, rules);

  if (!Array.isArray(entries)) return [];

  return entries.flatMap((entry): SavedLayout[] => {
    const layout = record(entry);

    const panes = every(layout?.panes, (value) => {
      const pane = record(value);

      return pane &&
        isText(pane.id) &&
        isText(pane.href) &&
        isText(pane.title) &&
        accepts(pane.href)
        ? { id: pane.id, href: pane.href, title: pane.title }
        : null;
    });

    if (
      !layout ||
      !panes?.length ||
      !isText(layout.id) ||
      !layout.id ||
      !isText(layout.name) ||
      !layout.name ||
      !isText(layout.primaryId) ||
      !isText(layout.savedAt) ||
      !isPaneTree(layout.tree) ||
      !panes.some((pane) => pane.id === layout.primaryId) ||
      !placesAll(
        layout.tree,
        panes.map((pane) => pane.id),
      )
    )
      return [];

    return [
      {
        id: layout.id,
        name: layout.name,
        panes,
        tree: layout.tree,
        primaryId: layout.primaryId,
        savedAt: layout.savedAt,
      },
    ];
  });
}

export function layoutFromTab(tab: WorkspaceTab, id: string, name: string): SavedLayout {
  return {
    id,
    name,
    panes: tab.panes.map(({ id: paneId, href, title }) => ({
      id: paneId,
      href,
      title,
    })),
    tree: tab.tree,
    primaryId: tab.primaryId,
    savedAt: new Date().toISOString(),
  };
}

/** A new tab from a layout. Pane ids are new, so one layout can open twice. */
export function tabFromLayout(layout: SavedLayout): WorkspaceTab {
  const mapping = new Map(layout.panes.map((pane) => [pane.id, crypto.randomUUID()] as const));

  const idFor = (id: string) => mapping.get(id) ?? id;

  const rename = (tree: PaneTree): PaneTree =>
    tree.type === "pane" ? leaf(idFor(tree.id)) : { ...tree, children: tree.children.map(rename) };

  const primaryId = idFor(layout.primaryId);

  return {
    id: crypto.randomUUID(),
    name: layout.name,
    panes: layout.panes.map((pane) => ({
      id: idFor(pane.id),
      href: pane.href,
      title: pane.title,
      trail: [],
      forward: [],
    })),
    tree: rename(layout.tree),
    activeId: primaryId,
    primaryId,
    links: [],
    layoutId: layout.id,
    dirty: false,
  };
}

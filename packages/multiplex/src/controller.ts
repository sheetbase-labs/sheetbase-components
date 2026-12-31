import type {
  ComposeRequest,
  DropEdge,
  LayoutPreset,
  OpenResult,
  PageRules,
  SavedLayout,
  WorkspacePane,
  WorkspaceState,
} from "./core/index.js";
import {
  activeTab,
  addTab,
  addTabFrom,
  arrange,
  closePane,
  closeTab,
  composeWorkspace,
  dragFraction,
  dropEdge,
  focusPane,
  layoutFromTab,
  layoutGeometry,
  linkOf,
  makeDriver,
  makePrimary,
  markSaved,
  nextTab,
  openBeside,
  paneAtNumber,
  paneHref,
  paneOf,
  pinToShelf,
  promoteFromShelf,
  recordNavigation,
  renameTab,
  resizeDivider,
  restoreSavedLayouts,
  restoreShelf,
  restoreWorkspace,
  setPaneHref,
  setPaneMeta,
  setShelfOpen,
  stepBack,
  stepForward,
  switchTab,
  tabFromLayout,
  toggleLink,
  unpin,
} from "./core/index.js";
import type { Crumb, PageMeta } from "./dom.js";
import { anchorOf, elementOf, isEditable, LINK_MIME, mainScroller, TITLE_MIME } from "./dom.js";
import type { Labels } from "./labels.js";
import type { PeekTarget } from "./links.js";
import { createLinkTracker } from "./links.js";
import type { OpenOptions } from "./navigation.js";
import { isBrowserClick, onLeaveRequest, onOpenRequest, setFocusedHref } from "./navigation.js";
import type { Keymap, Platform, ShortcutId } from "./shortcuts.js";
import { bindingMatches, currentPlatform } from "./shortcuts.js";

/** A new pane may redirect as it opens; that is not a step to go Back from. */
const SETTLE_MS = 1500;
const STEP_MS = 3000;

/** The page in a pane, as the workspace drives it. */
export interface PaneHandle {
  /**
   * With `approved`, unsaved work has been dealt with and is not asked about.
   * Resolves to false when the page stays where it is.
   */
  navigate: (href: string, options?: { approved?: boolean }) => Promise<boolean>;
  /** Resolves to false when unsaved work keeps the page open. */
  requestClose: () => Promise<boolean>;
}

/** The app's own router, which owns the address bar. */
export interface HostRouter {
  /** The address bar's page, origin-relative. */
  href: () => string;
  /**
   * Shows the focused pane's page in the address bar, without asking anyone.
   * Keep the pane's id with the history entry, for Back to find it again.
   */
  show: (href: string, options: { push: boolean; paneId: string }) => void;
  /**
   * Calls back before the app's router leaves for another page. Resolving to
   * true stops it, because a pane has taken the page instead. For the browser's
   * Back and Forward, pass the entry they reached.
   */
  intercept?: (handler: (href: string, traversal?: HistoryEntry) => Promise<boolean>) => () => void;
}

export interface HistoryEntry {
  /** The pane `show` was given for this entry. */
  paneId?: string;
}

/** Layouts kept somewhere a whole team can open them. */
export interface SharedLayouts {
  layouts: SavedLayout[];
  share: (layout: SavedLayout) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

export interface Notice {
  kind: "info" | "error";
  message: string;
}

/** Something a link can be dropped on in the middle of the main pane. */
export interface CentreDrop {
  label: string;
  accepts: (pane: WorkspacePane, href: string | undefined) => boolean;
  onDrop: (pane: WorkspacePane, href: string) => void;
}

export interface ControllerOptions {
  router: HostRouter;
  /** Where to keep this workspace. Include the user, so accounts stay apart. */
  storageKey: string;
  rules: PageRules;
  labels: Labels;
  keymap: Keymap;
  homeHref: string;
  sharedLayouts?: SharedLayouts;
  centreDrop?: CentreDrop;
  onNotice?: (notice: Notice) => void;
}

export type DropPlace = { paneId: string; edge: DropEdge | "center" };

export interface Snapshot {
  workspace: WorkspaceState;
  layouts: SavedLayout[];
  /** Below 900px: one pane at a time. */
  narrow: boolean;
  /** Below 640px: a lone pane shows no workspace chrome. */
  phone: boolean;
  maximized: boolean;
  notice: Notice | null;
  crumbs: Record<string, Crumb[] | undefined>;
  reports: Record<string, Record<string, unknown> | undefined>;
  selected: Record<string, string | undefined>;
  hint: { left: number; top: number } | null;
  peek: PeekTarget | null;
  dragging: boolean;
  dropPlace: DropPlace | null;
}

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    // Storage can be switched off; the workspace then lasts for this visit.
    return null;
  }
}

function write(storage: () => Storage, key: string, value: unknown) {
  try {
    storage().setItem(key, JSON.stringify(value));
  } catch {
    // Off or full. Nothing of the person's work is lost by it.
  }
}

type StepDirection = "back" | "forward";

function stepIn(state: WorkspaceState, paneId: string, direction: StepDirection) {
  return direction === "back" ? stepBack(state, paneId) : stepForward(state, paneId);
}

/** Which way a pane steps to reach a page next to it in its trail. */
function directionTo(pane: WorkspacePane, href: string): StepDirection | null {
  if (pane.trail.at(-1)?.href === href) return "back";

  return pane.forward[0]?.href === href ? "forward" : null;
}

const session = () => window.sessionStorage;
const local = () => window.localStorage;

/** Runs one workspace: its state, its panes' pages, and its keys and clicks. */
export class MultiplexController {
  readonly platform: Platform = currentPlatform();
  readonly links;
  /** The element around the whole workspace. */
  root: HTMLElement | null = null;
  stage: HTMLElement | null = null;
  options: ControllerOptions;

  private snapshot: Snapshot;
  private readonly listeners = new Set<() => void>();
  private readonly handles = new Map<string, PaneHandle>();
  private readonly openedAt = new Map<string, number>();
  private readonly steppedAt = new Map<string, number>();
  /** Owns the history entry the app was opened on, which no pane marked. */
  private readonly firstPaneId: string;
  private closing = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: ControllerOptions) {
    this.options = options;
    const { rules, storageKey } = options;
    const from = {
      origin: location.origin,
      rules,
      name: options.labels.workspace,
    };

    const workspace = restoreWorkspace(
      read(session, `multiplex:${storageKey}`),
      options.router.href(),
      from,
    );

    // The shelf outlives the browser tab; the panes belong to it.
    const shelf = restoreShelf(read(local, `multiplex-shelf:${storageKey}`), from);

    this.snapshot = {
      workspace: shelf ? { ...workspace, shelf } : workspace,
      layouts: restoreSavedLayouts(read(local, `multiplex-layouts:${storageKey}`), from),
      narrow: false,
      phone: false,
      maximized: false,
      notice: null,
      crumbs: {},
      reports: {},
      selected: {},
      hint: null,
      peek: null,
      dragging: false,
      dropPlace: null,
    };

    this.firstPaneId = this.tab.activeId;

    this.links = createLinkTracker({
      rules: () => this.options.rules,
      inside: (element) =>
        element.ownerDocument !== document ||
        !!this.root?.contains(element) ||
        !!element.closest('dialog, [role="dialog"]'),
      labelFor: (element) => {
        const pane = this.pane(this.paneIdOf(element));

        return pane?.identifier ?? pane?.title;
      },
      onHint: (hint) => {
        if (hint || this.snapshot.hint) this.set({ hint });
      },
      onPeek: (peek) => this.set({ peek }),
      onDrag: (dragging) => this.set(dragging ? { dragging } : { dragging, dropPlace: null }),
    });
  }

  // --- State -------------------------------------------------------------

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  get workspace() {
    return this.snapshot.workspace;
  }

  get tab() {
    return activeTab(this.workspace);
  }

  /** The pane with this id in any tab, or undefined. */
  pane(id: string | null | undefined): WorkspacePane | undefined {
    if (!id) return undefined;

    return this.workspace.tabs.flatMap((tab) => tab.panes).find((pane) => pane.id === id);
  }

  private set(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => {
      listener();
    });
  }

  apply = (change: (previous: WorkspaceState) => WorkspaceState) => {
    const next = change(this.workspace);

    if (next === this.workspace) return;
    this.set({ workspace: next });
    setFocusedHref(this.focusedPane()?.href ?? null);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(this.persist, 150);
  };

  private persist = () => {
    clearTimeout(this.saveTimer);
    const { storageKey } = this.options;
    write(session, `multiplex:${storageKey}`, this.workspace);
    write(local, `multiplex-shelf:${storageKey}`, this.workspace.shelf);
  };

  private focusedPane() {
    return paneOf(this.tab, this.tab.activeId);
  }

  /** Puts the focused pane's page in the address bar. */
  mirror = (push = false) => {
    const pane = this.focusedPane();
    const { router } = this.options;

    if (pane && router.href() !== pane.href) router.show(pane.href, { push, paneId: pane.id });
  };

  notify = (kind: Notice["kind"], message: string) => {
    if (this.options.onNotice) {
      this.options.onNotice({ kind, message });

      return;
    }

    clearTimeout(this.noticeTimer);
    this.set({ notice: { kind, message } });
    this.noticeTimer = setTimeout(() => this.set({ notice: null }), 5000);
  };

  // --- Lifetime ----------------------------------------------------------

  connect = () => {
    const undo: (() => void)[] = [
      onOpenRequest(this.open),
      onLeaveRequest(this.requestLeave),
      this.attachWindow(window),
      this.watchWidth(900, (narrow) => this.set({ narrow })),
      this.watchWidth(640, (phone) => this.set({ phone })),
    ];

    const stop = this.options.router.intercept?.(this.takeNavigation);

    if (stop) undo.push(stop);
    window.addEventListener("pagehide", this.persist);
    setFocusedHref(this.focusedPane()?.href ?? null);

    return () => {
      undo.forEach((step) => {
        step();
      });
      window.removeEventListener("pagehide", this.persist);
      this.persist();
      clearTimeout(this.noticeTimer);
      setFocusedHref(null);
    };
  };

  private watchWidth(width: number, change: (matches: boolean) => void) {
    const media = window.matchMedia(`(max-width: ${width}px)`);
    const update = () => change(media.matches);
    update();
    media.addEventListener("change", update);

    return () => media.removeEventListener("change", update);
  }

  /**
   * Listens for links, keys and scrolling in a window: the app's own, or the
   * one inside a pane's iframe, whose events never reach the app's.
   */
  attachWindow = (win: Window, framePaneId?: string) => {
    const controller = new AbortController();
    const { signal } = controller;
    const capture = { capture: true, signal };
    const paneIdOf = (target: EventTarget | null) =>
      framePaneId ?? this.paneIdOf(elementOf(target));

    win.addEventListener("click", (event) => this.onClick(event, paneIdOf(event.target)), capture);
    win.addEventListener("click", (event) => this.onUnhandledClick(event, paneIdOf(event.target)), {
      signal,
    });
    win.addEventListener("keydown", this.onKeyDown, capture);
    win.addEventListener(
      "scroll",
      (event) => this.onScroll(event, paneIdOf(event.target)),
      capture,
    );

    if (framePaneId)
      for (const type of ["pointerdown", "focusin"] as const)
        win.addEventListener(
          type,
          () => {
            // A page that focuses a field as it loads does not take the focus.
            if (type === "pointerdown" || win.document.hasFocus()) this.focus(framePaneId);
          },
          capture,
        );
    const stopLinks = this.links.attach(win);

    return () => {
      controller.abort();
      stopLinks();
    };
  };

  private paneIdOf(element: Element | null): string | undefined {
    const frame = element?.ownerDocument.defaultView?.frameElement;
    const inApp = element?.ownerDocument === document ? element : frame;

    return (
      inApp?.closest("[data-multiplex-pane-id]")?.getAttribute("data-multiplex-pane-id") ??
      undefined
    );
  }

  // --- Pages -------------------------------------------------------------

  /** A pane's page is ready to be driven, or gone (null). */
  register = (paneId: string, handle: PaneHandle | null) => {
    if (handle) this.handles.set(paneId, handle);
    else this.handles.delete(paneId);
  };

  private async go(paneId: string, href: string) {
    return (await this.handles.get(paneId)?.navigate(href)) ?? false;
  }

  /** A pane's page has moved, by a link in it or a redirect. */
  moved = (paneId: string, href: string) => {
    const pane = this.pane(paneId);

    if (!pane) return;
    const steppedAt = this.steppedAt.get(paneId) ?? 0;
    this.steppedAt.delete(paneId);
    const settling = Date.now() - (this.openedAt.get(paneId) ?? 0) < SETTLE_MS;
    const stepping = Date.now() - steppedAt < STEP_MS;
    const quiet = settling || stepping || pane.href === href;
    const { rules } = this.options;

    this.apply((previous) =>
      quiet
        ? setPaneHref(previous, paneId, href, rules)
        : recordNavigation(previous, paneId, href, rules),
    );

    if (this.tab.activeId === paneId) this.mirror(!quiet);
  };

  setMeta = (paneId: string, { title, identifier, crumbs }: PageMeta) => {
    if (title || identifier)
      this.apply((previous) => setPaneMeta(previous, paneId, { title, identifier }));

    if (JSON.stringify(this.snapshot.crumbs[paneId] ?? []) !== JSON.stringify(crumbs))
      this.set({ crumbs: { ...this.snapshot.crumbs, [paneId]: crumbs } });
  };

  report = (paneId: string, key: string, value: unknown) => {
    const { reports } = this.snapshot;

    if (Object.is(reports[paneId]?.[key], value)) return;
    this.set({
      reports: { ...reports, [paneId]: { ...reports[paneId], [key]: value } },
    });
  };

  select = (paneId: string, rowId: string | undefined) => {
    const { selected } = this.snapshot;

    if (selected[paneId] !== rowId) this.set({ selected: { ...selected, [paneId]: rowId } });
  };

  /**
   * The app's router is about to leave: a sidebar link, a redirect, or the
   * browser's Back. The focused pane goes there instead.
   */
  private takeNavigation = async (value: string, traversal?: HistoryEntry) => {
    const href = paneHref(value, location.origin, this.options.rules);

    // Out of the workspace altogether, such as to a sign-in page.
    if (!href) return !(await this.requestLeave());
    const pane = this.focusedPane();

    if (!pane) return true;

    if (traversal) {
      const owner = this.pane(traversal.paneId ?? this.firstPaneId) ?? pane;
      void this.travel(owner.id, href);

      // The browser is on that entry already, and stays there.
      return false;
    }

    await this.go(pane.id, href);

    return true;
  };

  requestLeave = async () => {
    for (const handle of [...this.handles.values()])
      if (!(await handle.requestClose())) return false;

    return true;
  };

  // --- Opening and moving ------------------------------------------------

  private href(value: string): string | null {
    return paneHref(value, location.origin, this.options.rules);
  }

  /** Whether a pane can show this page. */
  accepts = (value: string) => this.href(value) !== null;

  open = (value: string, options: OpenOptions = {}) => {
    const href = this.href(value);

    if (!href) {
      this.notify("error", this.options.labels.cannotOpen);

      return;
    }

    if (!options.beside && !options.duplicate) {
      void this.go(this.tab.activeId, href);

      return;
    }

    this.show(
      openBeside(
        this.workspace,
        {
          href,
          newId: crypto.randomUUID(),
          title: options.title,
          identifier: options.identifier,
          duplicate: options.duplicate ?? options.beside,
          direction: options.below ? "column" : "row",
          before: options.before,
        },
        this.options.rules,
      ),
    );
  };

  private show(result: OpenResult) {
    if (result.created) {
      this.openedAt.set(result.paneId, Date.now());
      this.set({ maximized: false });
    }

    this.apply(() => result.state);
    this.mirror();
  }

  /** Opens several pages at once, in this tab or a new one. */
  compose = (request: ComposeRequest) => {
    const pages = request.pages.flatMap((page) => {
      const href = this.href(page.href);

      return href ? [{ ...page, href }] : [];
    });

    this.set({ maximized: false });
    this.addPanes((previous) =>
      composeWorkspace(
        previous,
        { ...request, pages },
        () => crypto.randomUUID(),
        this.options.rules,
      ),
    );
  };

  /** Applies a change that can add panes, and lets the new ones settle. */
  private addPanes(change: (previous: WorkspaceState) => WorkspaceState) {
    const before = new Set(this.workspace.tabs.flatMap((tab) => tab.panes.map((pane) => pane.id)));
    this.apply(change);

    for (const pane of this.tab.panes)
      if (!before.has(pane.id)) this.openedAt.set(pane.id, Date.now());
    this.mirror();
  }

  focus = (paneId: string) => {
    if (this.tab.activeId === paneId) return;
    this.apply((previous) => focusPane(previous, paneId));
    this.mirror();
  };

  /** Moves the keyboard too, so the next key goes to the pane just chosen. */
  private focusWithKeyboard(paneId: string) {
    this.focus(paneId);
    const pane = this.paneElement(paneId);
    const frame = pane?.querySelector<HTMLIFrameElement>("iframe[data-multiplex-frame]");

    if (frame) frame.contentWindow?.focus();
    else if (pane && !pane.contains(document.activeElement)) pane.focus({ preventScroll: true });
  }

  navigatePane = (paneId: string, href: string) => {
    this.focus(paneId);
    void this.go(paneId, href);
  };

  step = (paneId: string, direction: StepDirection) => {
    void this.stepPane(paneId, direction);
  };

  /** The trail only moves once the page has agreed to go. */
  private async stepPane(paneId: string, direction: StepDirection) {
    const handle = this.handles.get(paneId);

    if (!handle || !(await handle.requestClose())) return false;
    const result = stepIn(this.workspace, paneId, direction);

    if (!result) return false;
    this.steppedAt.set(paneId, Date.now());
    this.apply(() => result.state);

    return handle.navigate(result.href, { approved: true });
  }

  /** The browser's Back or Forward reached an entry this pane made. */
  travel = async (paneId: string, href: string) => {
    const pane = this.pane(paneId);

    if (!pane) return;
    const tab = this.workspace.tabs.find((entry) => entry.panes.includes(pane));

    // The address bar is there already, so it is not told about the focus.
    this.apply((previous) => focusPane(tab ? switchTab(previous, tab.id) : previous, paneId));

    if (pane.href === href) return;

    const direction = directionTo(pane, href);
    this.steppedAt.set(paneId, Date.now());

    const left = direction ? await this.stepPane(paneId, direction) : await this.go(paneId, href);

    // Unsaved work kept the page open.
    if (!left) this.mirror();
  };

  /** The page itself has already stepped; only the trail needs to follow. */
  stepped = (paneId: string, href: string): boolean => {
    const pane = this.pane(paneId);

    const direction = pane && directionTo(pane, href);
    const result = direction && stepIn(this.workspace, paneId, direction);

    if (!result) return false;
    this.apply(() => result.state);

    return true;
  };

  split = (paneId: string, direction: "row" | "column") => {
    this.focus(paneId);
    const pane = this.pane(paneId);

    if (pane)
      this.open(pane.href, {
        beside: true,
        below: direction === "column",
        duplicate: true,
        title: pane.title,
        identifier: pane.identifier,
      });
  };

  close = async (paneId: string) => {
    const handle = this.handles.get(paneId);
    const { tab } = this;

    if (this.closing || !tab.panes.some((pane) => pane.id === paneId)) return;

    if (tab.panes.length === 1) return this.closeTab(tab.id);
    this.closing = true;

    try {
      if (handle && !(await handle.requestClose())) return;
      this.apply((previous) => closePane(previous, paneId));
      this.forget([paneId]);
      this.mirror();
    } finally {
      this.closing = false;
    }
  };

  private forget(paneIds: string[]) {
    const without = <T>(entries: Record<string, T>) =>
      Object.fromEntries(Object.entries(entries).filter(([id]) => !paneIds.includes(id)));

    for (const id of paneIds) {
      this.openedAt.delete(id);
      this.steppedAt.delete(id);
    }

    this.set({
      crumbs: without(this.snapshot.crumbs),
      reports: without(this.snapshot.reports),
      selected: without(this.snapshot.selected),
    });
  }

  promote = (paneId: string) =>
    this.apply((previous) => makePrimary(focusPane(previous, paneId), paneId));

  toggleMaximise = (paneId?: string) => {
    if (paneId) this.focus(paneId);
    this.set({ maximized: !this.snapshot.maximized });
  };

  choosePreset = (preset: LayoutPreset) => {
    if (preset === "single") {
      this.toggleMaximise();

      return;
    }

    this.set({ maximized: false });
    this.addPanes((previous) =>
      arrange(previous, preset, () => crypto.randomUUID(), this.options.rules),
    );
  };

  resize = (splitId: string, index: number, fraction: number) =>
    this.apply((previous) => resizeDivider(previous, splitId, index, fraction));

  startResize = (event: React.PointerEvent, splitId: string, index: number) => {
    const box = this.stage?.getBoundingClientRect();
    const handle = event.currentTarget as HTMLElement;

    if (!box || event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add("is-drag");
    let last = { x: event.clientX, y: event.clientY };

    const move = (moved: PointerEvent) => {
      const divider = layoutGeometry(this.tab.tree).dividers.find(
        (entry) => entry.splitId === splitId && entry.index === index,
      );

      if (!divider) return;

      const delta = divider.direction === "row" ? moved.clientX - last.x : moved.clientY - last.y;

      last = { x: moved.clientX, y: moved.clientY };
      this.resize(splitId, index, dragFraction(divider, delta, box));
    };

    const end = () => {
      handle.classList.remove("is-drag");
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };

    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };

  // --- Linked panes ------------------------------------------------------

  toggleLink = (paneId: string) =>
    this.apply((previous) => toggleLink(focusPane(previous, paneId)));

  makeDriver = (paneId: string) => this.apply((previous) => makeDriver(previous, paneId));

  private onScroll(event: Event, paneId: string | undefined) {
    const link = this.tab.links.find((entry) => entry.driverId === paneId);

    if (!link || !paneId || !event.target) return;
    const page = event.target as Document | Element;
    const scroller = "scrollingElement" in page ? page.scrollingElement : page;
    const pane = this.paneElement(paneId);

    if (!scroller || !pane || mainScroller(pane) !== scroller) return;
    const room = scroller.scrollHeight - scroller.clientHeight;

    if (room <= 0) return;

    for (const id of link.followerIds) {
      const follower = this.paneElement(id);
      const target = follower && mainScroller(follower);

      if (target)
        target.scrollTop =
          (scroller.scrollTop / room) * (target.scrollHeight - target.clientHeight);
    }
  }

  private paneElement(id: string) {
    return this.root?.querySelector<HTMLElement>(`[data-multiplex-pane-id="${CSS.escape(id)}"]`);
  }

  // --- Tabs and layouts --------------------------------------------------

  addTab = () =>
    this.addPanes((previous) =>
      addTab(
        previous,
        this.options.homeHref,
        {
          tabId: crypto.randomUUID(),
          paneId: crypto.randomUUID(),
          name: `${this.options.labels.workspace} ${previous.tabs.length + 1}`,
        },
        this.options.rules,
      ),
    );

  switchTab = (id: string) => {
    this.apply((previous) => switchTab(previous, id));
    this.mirror();
  };

  renameTab = (id: string, name: string) => this.apply((previous) => renameTab(previous, id, name));

  closeTab = async (id: string) => {
    const tab = this.workspace.tabs.find((entry) => entry.id === id);

    if (this.closing || !tab || this.workspace.tabs.length < 2) return;
    this.closing = true;

    try {
      for (const pane of tab.panes) {
        const handle = this.handles.get(pane.id);

        if (handle && !(await handle.requestClose())) return;
      }

      this.apply((previous) => closeTab(previous, id));
      this.forget(tab.panes.map((pane) => pane.id));
      this.mirror();
    } finally {
      this.closing = false;
    }
  };

  private setLayouts(layouts: SavedLayout[]) {
    this.set({ layouts });
    write(local, `multiplex-layouts:${this.options.storageKey}`, layouts);
  }

  saveLayout = (name = this.tab.name) => {
    const { tab } = this;
    const id = tab.layoutId ?? crypto.randomUUID();
    this.setLayouts([
      ...this.snapshot.layouts.filter((layout) => layout.id !== id),
      layoutFromTab(tab, id, name),
    ]);
    this.apply((previous) => markSaved(previous, tab.id, id, name));
    this.notify("info", this.options.labels.layoutSavedAs(name));
  };

  openLayout = (id: string) => {
    const layout = [...this.snapshot.layouts, ...(this.options.sharedLayouts?.layouts ?? [])].find(
      (entry) => entry.id === id,
    );

    if (layout) this.addPanes((previous) => addTabFrom(previous, tabFromLayout(layout)));
  };

  deleteLayout = (id: string) => {
    this.setLayouts(this.snapshot.layouts.filter((layout) => layout.id !== id));
    this.apply((previous) => ({
      ...previous,
      tabs: previous.tabs.map((tab) =>
        tab.layoutId === id ? { ...tab, layoutId: undefined, dirty: true } : tab,
      ),
    }));
  };

  shareLayout = async () => {
    const { labels, sharedLayouts } = this.options;
    const { tab } = this;
    const id = tab.layoutId ?? crypto.randomUUID();

    try {
      await sharedLayouts?.share(layoutFromTab(tab, id, tab.name));
      this.notify("info", labels.layoutShared(tab.name));
    } catch {
      this.notify("error", labels.shareFailed);
    }
  };

  unshareLayout = async (id: string) => {
    const { labels, sharedLayouts } = this.options;

    try {
      await sharedLayouts?.remove(id);
      this.notify("info", labels.layoutUnshared);
    } catch {
      this.notify("error", labels.shareFailed);
    }
  };

  // --- Shelf and peek ----------------------------------------------------

  private pin(item: Omit<PeekTarget, "rect">) {
    this.apply((previous) =>
      pinToShelf(previous, {
        id: crypto.randomUUID(),
        href: item.href,
        title: item.title,
        identifier: item.identifier,
        from: item.from,
      }),
    );
  }

  /** Keeps a pane's page on the shelf, or takes it off again. */
  togglePin = (paneId: string) => {
    const pane = this.pane(paneId);

    if (!pane) return;
    const kept = this.workspace.shelf.find((item) => item.href === pane.href);

    if (kept) this.unpin(kept.id);
    else this.pin(pane);
  };

  unpin = (id: string) => this.apply((previous) => unpin(previous, id));

  toggleShelf = () => this.apply((previous) => setShelfOpen(previous, !previous.shelfOpen));

  openFromShelf = (id: string) => {
    const result = promoteFromShelf(this.workspace, id, crypto.randomUUID(), this.options.rules);

    if (result) this.show(result);
  };

  dropOnShelf = (transfer: DataTransfer) => {
    const href = this.href(transfer.getData(LINK_MIME));

    if (href)
      this.pin({
        href,
        title: transfer.getData(TITLE_MIME) || this.options.rules.kind(href).label,
      });
  };

  closePeek = () => this.set({ peek: null });

  takePeek = (action: "beside" | "here" | "pin") => {
    const { peek } = this.snapshot;
    this.closePeek();

    if (!peek) return;

    if (action === "pin") this.pin(peek);
    else
      this.open(peek.href, {
        beside: action === "beside",
        title: peek.title,
        identifier: peek.identifier,
      });
  };

  copyLink = (pane: WorkspacePane) => {
    const { labels } = this.options;
    navigator.clipboard.writeText(`${location.origin}${pane.href}`).then(
      () => this.notify("info", labels.linkCopied),
      () => this.notify("error", labels.copyFailed),
    );
  };

  // --- Dropping links on panes -------------------------------------------

  dragOver = (paneId: string, event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(LINK_MIME)) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    const point = { x: event.clientX - box.left, y: event.clientY - box.top };
    const pane = this.pane(paneId);

    const middle =
      Math.abs(point.x / box.width - 0.5) < 0.2 && Math.abs(point.y / box.height - 0.5) < 0.2;

    const edge =
      middle && pane && this.options.centreDrop?.accepts(pane, undefined)
        ? "center"
        : dropEdge(point, box);

    const { dropPlace } = this.snapshot;

    if (dropPlace?.paneId !== paneId || dropPlace.edge !== edge)
      this.set({ dropPlace: { paneId, edge } });
  };

  dragLeave = (paneId: string, event: React.DragEvent) => {
    const to = event.relatedTarget as Node | null;

    if (this.snapshot.dropPlace?.paneId === paneId && !event.currentTarget.contains(to))
      this.set({ dropPlace: null });
  };

  drop = (paneId: string, event: React.DragEvent) => {
    const href = this.href(event.dataTransfer.getData(LINK_MIME));
    const edge = this.snapshot.dropPlace?.edge ?? "right";
    const pane = this.pane(paneId);
    this.set({ dropPlace: null });

    if (!event.dataTransfer.types.includes(LINK_MIME)) return;
    event.preventDefault();

    if (!href || !pane) return;
    const { centreDrop, rules } = this.options;

    if (edge === "center" && centreDrop?.accepts(pane, href)) {
      centreDrop.onDrop(pane, href);

      return;
    }

    this.show(
      openBeside(
        this.workspace,
        {
          href,
          newId: crypto.randomUUID(),
          title: event.dataTransfer.getData(TITLE_MIME) || undefined,
          targetId: paneId,
          duplicate: true,
          direction: edge === "top" || edge === "bottom" ? "column" : "row",
          before: edge === "left" || edge === "top",
        },
        rules,
      ),
    );
  };

  // --- Clicks and keys ---------------------------------------------------

  private clickedLink(event: MouseEvent) {
    const anchor = anchorOf(event.target);
    const raw = anchor?.getAttribute("href");

    if (
      !anchor ||
      !raw ||
      raw.startsWith("#") ||
      anchor.hasAttribute("download") ||
      (anchor.target && anchor.target !== "_self") ||
      isBrowserClick(event)
    )
      return null;
    const href = this.href(anchor.href);

    return href ? { anchor, href } : null;
  }

  /** Alt-click opens beside; a link outside the panes moves the focused one. */
  private onClick(event: MouseEvent, paneId: string | undefined) {
    const link = this.clickedLink(event);

    // Someone's own click is a step to go Back from, however soon it comes.
    if (paneId) this.openedAt.delete(paneId);

    if (!link || (!event.altKey && paneId)) return;
    event.preventDefault();
    event.stopImmediatePropagation();

    if (event.altKey)
      this.open(link.href, {
        beside: true,
        below: event.shiftKey,
        title: link.anchor.textContent?.trim() || undefined,
        identifier: link.anchor.dataset.paneIdentifier,
      });
    else this.open(link.href);
  }

  /** A plain `<a>` in a pane, which no router took, still stays in its pane. */
  private onUnhandledClick(event: MouseEvent, paneId: string | undefined) {
    if (event.defaultPrevented || event.altKey || !paneId) return;
    const link = this.clickedLink(event);

    if (!link || !this.handles.has(paneId)) return;
    event.preventDefault();
    void this.go(paneId, link.href);
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const element = elementOf(event.target);

    if (
      element?.closest('[role="menu"]') ||
      [document, element?.ownerDocument].some((page) =>
        page?.querySelector(
          'dialog:modal, [role="dialog"][aria-modal="true"], [role="alertdialog"], [role="menu"]',
        ),
      )
    )
      return;

    const action = this.actionFor(event);

    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  };

  private actionFor(event: KeyboardEvent): (() => void) | null {
    const pressed = (id: ShortcutId) =>
      this.options.keymap[id].some((binding) => bindingMatches(event, binding, this.platform));

    const { activeId } = this.tab;

    // One binding stands for all nine: Ctrl/Cmd and the pane's number.
    if (/^[1-9]$/.test(event.key)) {
      const matches = this.options.keymap.focus.some((binding) =>
        bindingMatches(event, binding.replace(/\d$/, event.key), this.platform),
      );

      const target = matches && paneAtNumber(this.tab, Number(event.key));

      return target ? () => this.focusWithKeyboard(target) : null;
    }

    // Typing is never a shortcut, unless it holds a modifier.
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey;

    if (plain && isEditable(event.target)) return null;

    // On a Mac, Option types characters.
    if (this.platform === "mac" && event.altKey && !event.metaKey && isEditable(event.target))
      return null;

    if (pressed("split-right")) return () => this.split(activeId, "row");

    if (pressed("split-below")) return () => this.split(activeId, "column");

    if (pressed("close")) return () => void this.close(activeId);

    if (pressed("maximise")) return () => this.toggleMaximise();

    if (pressed("make-primary")) return () => this.promote(activeId);

    if (pressed("link")) return () => this.toggleLink(activeId);

    if (pressed("back")) return () => this.step(activeId, "back");

    if (pressed("forward")) return () => this.step(activeId, "forward");

    if (pressed("tab-new")) return this.addTab;

    if (pressed("tab-next")) return () => this.switchTab(nextTab(this.workspace).activeTabId);

    if (pressed("save"))
      return isEditable(event.target)
        ? null
        : () =>
            this.tab.layoutId
              ? this.saveLayout()
              : this.notify("info", this.options.labels.nameFirst);

    return this.linkActionFor(event, pressed);
  }

  /** Keys that act on the link the pointer or the keyboard is on. */
  private linkActionFor(
    event: KeyboardEvent,
    pressed: (id: ShortcutId) => boolean,
  ): (() => void) | null {
    if (pressed("open-beside") || pressed("open-below")) {
      const anchor = anchorOf(event.target);
      const href = anchor && this.href(anchor.href);

      return href
        ? () =>
            this.open(href, {
              beside: true,
              below: pressed("open-below"),
              title: anchor.textContent?.trim() || undefined,
            })
        : null;
    }

    if (pressed("pin") && this.snapshot.peek) return () => this.takePeek("pin");
    const onButton = elementOf(event.target)?.matches(
      'button, summary, [role="button"], [role="tab"]',
    );
    const link = this.links.current();

    if (!link || onButton) return null;

    if (pressed("peek")) return () => this.links.peek(link);

    if (pressed("pin")) {
      const target = this.links.describe(link);

      return target && (() => this.pin(target));
    }

    return null;
  }

  // --- What the UI asks --------------------------------------------------

  followedSelection(paneId: string): string | undefined {
    const link = this.workspace.tabs
      .flatMap((tab) => tab.links)
      .find((entry) => entry.followerIds.includes(paneId));

    return link && this.snapshot.selected[link.driverId];
  }

  linkOf(paneId: string) {
    return linkOf(this.tab, paneId);
  }
}

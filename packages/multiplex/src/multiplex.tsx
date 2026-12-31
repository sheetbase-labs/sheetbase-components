"use client";

import type { ReactNode, Ref } from "react";
import { useEffect, useImperativeHandle, useMemo, useState, useSyncExternalStore } from "react";
import type { CentreDrop, HostRouter, Notice, SharedLayouts } from "./controller.js";
import { MultiplexController } from "./controller.js";
import type { ComposeRequest, PageKind, WorkspaceState } from "./core/index.js";
import { defaultRules } from "./core/index.js";
import type { Labels } from "./labels.js";
import { defaultLabels } from "./labels.js";
import type { OpenOptions } from "./navigation.js";
import { NavigationContext } from "./navigation.js";
import type { ShortcutOverrides } from "./shortcuts.js";
import { keymap } from "./shortcuts.js";
import { WorkspaceBar } from "./ui/bar.js";
import type { MultiplexSlots } from "./ui/context.js";
import { UiContext, useUi } from "./ui/context.js";
import { LinkHint, NoticeLine, PeekCard, Shelf, StatusBar } from "./ui/extras.js";
import type { RenderPage } from "./ui/stage.js";
import { Stage } from "./ui/stage.js";

/** For driving the workspace from outside it. */
export interface MultiplexHandle {
  open: (href: string, options?: OpenOptions) => void;
  /** Opens several pages at once, in this tab or a new one. */
  compose: (request: ComposeRequest) => void;
  /** Asks every pane about unsaved work. */
  requestLeave: () => Promise<boolean>;
  getState: () => WorkspaceState;
}

/** Options shared by every router's adapter. */
export interface MultiplexProps extends MultiplexSlots {
  /**
   * Names this workspace in the browser's storage. Include whoever is signed
   * in, such as `app:${user.id}`, so accounts do not see each other's panes.
   */
  storageKey: string;
  /** The page as the router draws it, shown until the workspace takes over. */
  children: ReactNode;
  /** The icon and name for a page, and whether it is one record or a list. */
  kind?: (href: string) => PageKind<ReactNode>;
  /** Which pages may open in panes. By default, all but `/api`. */
  accepts?: (url: URL) => boolean;
  /** The title to show until the page gives its own. */
  title?: (href: string) => string;
  /** Pages people write on: opening one makes its pane the main one. */
  editable?: (href: string) => boolean;
  /** The page a new workspace tab opens on. */
  homeHref?: string;
  /** Keeps the bars in view with a single pane. They are hidden by default. */
  alwaysShowBar?: boolean;
  labels?: Partial<Labels>;
  shortcuts?: ShortcutOverrides;
  sharedLayouts?: SharedLayouts;
  centreDrop?: CentreDrop;
  /** Show outcomes with the app's own toasts. */
  onNotice?: (notice: Notice) => void;
  className?: string;
  ref?: Ref<MultiplexHandle>;
}

const never = () => () => {};

/** False on the server and while hydrating, then true. */
export function useMounted(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

/** The page before the workspace takes over, with room kept for its header. */
export function BeforeMount({ children }: { children: ReactNode }) {
  return (
    <div className="mx-workspace mx-before">
      <div className="mx-ph" />
      <div className="mx-page">{children}</div>
    </div>
  );
}

/**
 * The workspace for any router. Apps use an adapter, `TanStackMultiplex` or
 * `NextMultiplex`; this is for writing another.
 */
export function Multiplex({
  children,
  ...props
}: MultiplexProps & {
  router: HostRouter;
  renderPage: RenderPage;
  /** Drawn inside the workspace, for an adapter's own bookkeeping. */
  extra?: ReactNode;
}) {
  return useMounted() ? (
    <Workspace key={props.storageKey} {...props} />
  ) : (
    <BeforeMount>{children}</BeforeMount>
  );
}

function useOptions(props: Omit<MultiplexProps, "children"> & { router: HostRouter }) {
  const { labels, shortcuts, kind, accepts, title, editable } = props;

  return {
    router: props.router,
    storageKey: props.storageKey,
    homeHref: props.homeHref ?? "/",
    sharedLayouts: props.sharedLayouts,
    centreDrop: props.centreDrop,
    onNotice: props.onNotice,
    labels: useMemo(() => ({ ...defaultLabels, ...labels }), [labels]),
    keymap: useMemo(() => keymap(shortcuts), [shortcuts]),
    rules: useMemo(
      () => ({
        accepts: accepts ?? defaultRules.accepts,
        kind: kind ?? defaultRules.kind,
        title: title ?? defaultRules.title,
        editable: editable ?? defaultRules.editable,
      }),
      [accepts, kind, title, editable],
    ),
  };
}

function Workspace(
  props: Omit<MultiplexProps, "children"> & {
    router: HostRouter;
    renderPage: RenderPage;
    extra?: ReactNode;
  },
) {
  const options = useOptions(props);
  const [controller] = useState(() => new MultiplexController(options));

  // The UI below reads the options as it renders.
  controller.options = options;
  useEffect(() => controller.connect(), [controller]);

  useImperativeHandle(
    props.ref,
    () => ({
      open: controller.open,
      compose: controller.compose,
      requestLeave: controller.requestLeave,
      getState: () => controller.workspace,
    }),
    [controller],
  );

  const { describePane, paneActions, paneMenu, renderPeek, components } = props;

  const ui = {
    controller,
    slots: { describePane, paneActions, paneMenu, renderPeek, components },
  };

  const navigation = useMemo(() => ({ open: controller.open }), [controller]);

  return (
    <UiContext.Provider value={ui}>
      <NavigationContext.Provider value={navigation}>
        <Frame
          renderPage={props.renderPage}
          alwaysShowBar={props.alwaysShowBar ?? false}
          className={props.className}
        />
        {props.extra}
      </NavigationContext.Provider>
    </UiContext.Provider>
  );
}

function Frame({
  renderPage,
  alwaysShowBar,
  className,
}: {
  renderPage: RenderPage;
  alwaysShowBar: boolean;
  className?: string;
}) {
  const { controller, snapshot, labels } = useUi();
  const { workspace } = snapshot;
  const alone = controller.tab.panes.length === 1;

  const showBar =
    alwaysShowBar ||
    !alone ||
    workspace.tabs.length > 1 ||
    workspace.shelf.length > 0 ||
    workspace.shelfOpen;

  return (
    <section
      ref={(node) => {
        controller.root = node;
      }}
      className={className ? `mx-workspace ${className}` : "mx-workspace"}
      aria-label={labels.region}
      data-bare={(snapshot.phone && alone && workspace.tabs.length === 1) || undefined}
    >
      {showBar ? <WorkspaceBar /> : null}
      <div className="mx-body">
        <Stage renderPage={renderPage} />
        {workspace.shelfOpen ? <Shelf /> : null}
      </div>
      {showBar ? <StatusBar /> : null}
      <NoticeLine />
      <LinkHint />
      {snapshot.peek ? <PeekCard key={snapshot.peek.href} target={snapshot.peek} /> : null}
    </section>
  );
}

"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation.js";
import type { ReactNode } from "react";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { HostRouter, PaneHandle } from "./controller.js";
import { anchorOf, readPageMeta, watchPageMeta } from "./dom.js";
import type { FrameHost, FramePage } from "./frame.js";
import { getFrameHost, hrefOf, setFrameHost } from "./frame.js";
import type { MultiplexProps } from "./multiplex.js";
import { Multiplex } from "./multiplex.js";
import { isBrowserClick, NavigationContext, onOpenRequest } from "./navigation.js";
import { PaneContext } from "./pane-context.js";
import { pendingEditsFor } from "./pending-edits.js";
import { useUi } from "./ui/context.js";
import { useLeaveQuestion } from "./ui/leave-dialog.js";
import { PageBoundary } from "./ui/page-boundary.js";
import type { PanePageProps } from "./ui/stage.js";

export interface NextMultiplexProps extends MultiplexProps {
  /** The app's `basePath` from next.config, if it has one. */
  basePath?: string;
}

const never = () => () => {};

/**
 * Shows the app's pages in panes. Put it round `children` in the layout that
 * holds the app's shell.
 *
 * Next allows one router per document. So the pane the app was opened in holds
 * the page Next itself renders, and each further pane is an iframe on the same
 * app. With a single pane there is no iframe and nothing loads twice.
 */
export function NextMultiplex({ basePath = "", children, ...props }: NextMultiplexProps) {
  const host = useSyncExternalStore(never, getFrameHost, () => undefined);

  return host ? (
    <FramedPage host={host} basePath={basePath}>
      {children}
    </FramedPage>
  ) : (
    <Host basePath={basePath} {...props}>
      {children}
    </Host>
  );
}

// --- The address bar -------------------------------------------------------

/** Marks a history entry with the pane its address belongs to. */
interface Mark {
  paneId: string;
  href: string;
  /** The page Next was on at the time. */
  nextHref: string;
}

function readMark(state: unknown): Mark | null {
  const mark = (state as { __multiplex?: Mark } | null)?.__multiplex;

  // Next can rewrite an entry's address and keep the rest of its state.
  return mark && mark.href === hrefOf(window.location) ? mark : null;
}

/**
 * Changes the address without telling Next, whose own page has not moved: with
 * its state on the entry, Next takes the change for one of its own. Otherwise
 * `usePathname` in that page would answer with another pane's address.
 */
function writeAddress(mark: Mark, push: boolean) {
  const state = { ...window.history.state, __multiplex: mark };
  window.history[push ? "pushState" : "replaceState"](state, "", mark.href);
}

const samePage = (a: string, b: string) => {
  const plain = (href: string) => (href.split("#")[0] ?? "").replace(/\/(?=\?|$)/, "");

  return plain(a) === plain(b);
};

/** The page Next is on, which the address bar may not be showing. */
function useNextHref(basePath: string, onChange: (href: string) => void) {
  const pathname = usePathname();
  const [search, setSearch] = useState<string | null>(null);
  const latest = useRef(onChange);

  useLayoutEffect(() => {
    latest.current = onChange;
  });

  useEffect(() => {
    if (search === null) return;
    const path = `${basePath}${pathname === "/" && basePath ? "" : pathname}`;
    const href = `${path}${search && `?${search}`}`;
    const shown = hrefOf(window.location);
    // The address bar has the hash, and the query as it was written.
    latest.current(samePage(href, shown) ? shown : href);
  }, [basePath, pathname, search]);

  // Reading the query needs a boundary, or Next cannot prerender the page.
  return (
    <Suspense fallback={null}>
      <SearchWatcher onChange={setSearch} />
    </Suspense>
  );
}

function SearchWatcher({ onChange }: { onChange: (search: string) => void }) {
  const search = useSearchParams().toString();

  useEffect(() => onChange(search), [onChange, search]);

  return null;
}

// --- The workspace ---------------------------------------------------------

/** Which pane shows the page Next renders, and what that page is. */
class NextPane {
  paneId: string | null = null;
  claimed = false;
  href = "";
  element: HTMLElement | null = null;
}

function Host({ basePath, children, ...props }: NextMultiplexProps & { basePath: string }) {
  const [own] = useState(() => new NextPane());

  const router = useMemo<HostRouter>(
    () => ({
      href: () => hrefOf(window.location),
      show: (href, { push, paneId }) =>
        writeAddress({ paneId, href, nextHref: own.href || href }, push),
    }),
    [own],
  );

  return (
    <Multiplex
      {...props}
      router={router}
      extra={<NextWatcher own={own} basePath={basePath} />}
      renderPage={(page) => (
        <Page {...page} own={own} basePath={basePath}>
          {children}
        </Page>
      )}
    >
      {children}
    </Multiplex>
  );
}

/** Follows Next's own navigations and the browser's Back and Forward. */
function NextWatcher({ own, basePath }: { own: NextPane; basePath: string }) {
  const { controller } = useUi();
  const popped = useRef<{ frame: boolean } | null>(null);

  const watcher = useNextHref(basePath, (href) => {
    const first = !own.href;
    const pop = popped.current;
    popped.current = null;
    own.href = href;

    if (first) return;
    const { paneId } = own;

    // Next's page is in no pane any more: its navigation was meant for the
    // focused one.
    if (!paneId) {
      controller.open(href);

      return;
    }

    if (!pop || !controller.stepped(paneId, href)) controller.moved(paneId, href);

    // The new page is drawn already, so its title came before its address.
    if (own.element) controller.setMeta(paneId, readPageMeta(own.element));

    if (pop?.frame) controller.mirror();
    else controller.focus(paneId);
  });

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const mark = readMark(event.state);
      const href = hrefOf(window.location);

      if (!mark || mark.paneId === own.paneId || !controller.pane(mark.paneId)) {
        popped.current = { frame: false };
        const pane = own.paneId && controller.pane(own.paneId);

        // Only the focus changes, which Next will not mention.
        if (pane && pane.href === href) controller.focus(pane.id);

        return;
      }

      if (samePage(mark.nextHref, own.href)) {
        // Next's page stays; only the pane in an iframe goes back.
        event.stopImmediatePropagation();
      } else {
        popped.current = { frame: true };
        // Next reads the address to know where it is back at.
        window.history.replaceState(window.history.state, "", mark.nextHref);
      }

      void controller.travel(mark.paneId, href);
    };

    // `MultiplexBoot` calls this before Next's own listener.
    const place = window as Window & {
      __multiplexPop?: (event: PopStateEvent) => void;
    };
    place.__multiplexPop = onPopState;

    return () => {
      place.__multiplexPop = undefined;
    };
  }, [controller, own]);

  return watcher;
}

function Page({
  own,
  basePath,
  children,
  ...page
}: PanePageProps & {
  own: NextPane;
  basePath: string;
  children: ReactNode;
}) {
  // The page Next has rendered is for the address the app was opened on, which
  // is where the focused pane starts.
  if (!own.claimed && page.active) {
    own.claimed = true;
    own.paneId = page.paneId;
  }

  return own.paneId === page.paneId ? (
    <OwnPage {...page} own={own} basePath={basePath}>
      {children}
    </OwnPage>
  ) : (
    <IframePage {...page} />
  );
}

/** The leave question and the controls for a page that Next's router moves. */
function useNextHandle(options: Parameters<typeof useLeaveQuestion>[0] & { basePath: string }) {
  const { paneId, basePath } = options;
  const router = useRouter();
  const { mayLeave, dialog } = useLeaveQuestion(options);

  const handle = useMemo<PaneHandle>(
    () => ({
      navigate: async (href, { approved } = {}) => {
        if (!approved && !(await mayLeave())) return false;
        router.push(href.slice(basePath.length) || "/");

        return true;
      },
      requestClose: mayLeave,
    }),
    [router, mayLeave, basePath],
  );

  /** `<Link>` moves at once, so a page with unsaved work is asked first. */
  const guard = (event: React.MouseEvent) => {
    const anchor = anchorOf(event.target);

    if (
      !anchor ||
      anchor.origin !== window.location.origin ||
      (anchor.target && anchor.target !== "_self") ||
      event.altKey ||
      isBrowserClick(event) ||
      anchor.getAttribute("href")?.startsWith("#") ||
      pendingEditsFor(paneId).length === 0
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    void handle.navigate(`${anchor.pathname}${anchor.search}${anchor.hash}`);
  };

  return { handle, guard, dialog };
}

function OwnPage({
  paneId,
  context,
  onReady,
  own,
  basePath,
  children,
}: PanePageProps & { own: NextPane; basePath: string; children: ReactNode }) {
  const { controller, slots, labels } = useUi();

  const { handle, guard, dialog } = useNextHandle({
    paneId,
    labels,
    basePath,
    onRefused: () => controller.notify("error", labels.unsavedChanges),
    Dialog: slots.components?.LeaveDialog,
  });

  useEffect(() => {
    own.paneId = paneId;
    onReady(handle);

    return () => {
      own.paneId = null;
      onReady(null);
    };
  }, [own, paneId, handle, onReady]);

  return (
    <PaneContext.Provider value={context}>
      <div
        ref={(node) => {
          own.element = node;
        }}
        className="mx-own"
        onClickCapture={guard}
      >
        <PageBoundary labels={labels}>{children}</PageBoundary>
      </div>
      {dialog}
    </PaneContext.Provider>
  );
}

function IframePage({ paneId, href, active, context, onReady, onMoved, onMeta }: PanePageProps) {
  const { controller, snapshot, slots, labels } = useUi();
  // The page inside moves itself. A new `src` would load the app again.
  const [src] = useState(href);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(true);
  const frame = useRef<HTMLIFrameElement>(null);
  const page = useRef<FramePage | null>(null);
  const LeaveDialog = slots.components?.LeaveDialog;

  const moved = useCallback(
    (next: string) => {
      // Signed out, say: that page is for the whole app, not for one pane.
      if (controller.accepts(next)) onMoved(next);
      else window.location.assign(next);
    },
    [controller, onMoved],
  );

  const host = useMemo<FrameHost>(
    () => ({
      paneId,
      labels,
      context,
      LeaveDialog,
      connect: (connected) => {
        page.current = connected;
        setBusy(false);
        onReady(connected);

        return () => {
          if (page.current !== connected) return;
          page.current = null;
          onReady(null);
        };
      },
      attach: (win) => controller.attachWindow(win, paneId),
      open: controller.open,
      moved,
      meta: (meta) => {
        onMeta(meta);
        setTitle(frame.current?.contentDocument?.title ?? "");
      },
      refused: () => controller.notify("error", labels.unsavedChanges),
    }),
    [controller, paneId, labels, context, LeaveDialog, onReady, onMeta, moved],
  );

  useLayoutEffect(() => {
    if (frame.current) setFrameHost(frame.current, host);
    page.current?.setContext(host.context);
  }, [host]);

  // The tab says what the focused pane does.
  useEffect(() => {
    if (!active || !title) return;
    const before = document.title;
    document.title = title;

    return () => {
      document.title = before;
    };
  }, [active, title]);

  /** A page without `NextMultiplex` in its layouts still works, but plainly. */
  const onLoad = () => {
    const win = frame.current?.contentWindow;

    setBusy(false);

    if (!win || page.current) return;

    try {
      const next = hrefOf(win.location);

      if (next === "blank") return;
      onReady({
        navigate: async (to) => {
          win.location.replace(to);

          return true;
        },
        requestClose: async () => true,
      });
      controller.attachWindow(win, paneId);
      host.meta({
        ...readPageMeta(win.document.body),
        title: win.document.title,
      });
      moved(next);
    } catch {
      // Another site, such as a sign-in provider. Leave it be.
    }
  };

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: it listens for its page loading, not for a person
    <iframe
      ref={frame}
      className="mx-frame"
      data-multiplex-frame=""
      aria-busy={busy}
      src={src}
      title={snapshotTitle(snapshot, paneId)}
      onLoad={onLoad}
    />
  );
}

function snapshotTitle(snapshot: ReturnType<typeof useUi>["snapshot"], paneId: string) {
  return snapshot.workspace.tabs.flatMap((tab) => tab.panes).find((pane) => pane.id === paneId)
    ?.title;
}

// --- Inside an iframe ------------------------------------------------------

function FramedPage({
  host,
  basePath,
  children,
}: {
  host: FrameHost;
  basePath: string;
  children: ReactNode;
}) {
  const [context, setContext] = useState(host.context);
  const { paneId, labels } = host;

  const { handle, guard, dialog } = useNextHandle({
    paneId,
    labels,
    basePath,
    // The host is replaced as the workspace renders; the element has the latest.
    onRefused: () => getFrameHost()?.refused(),
    Dialog: host.LeaveDialog,
  });

  const watcher = useNextHref(basePath, (href) => {
    const current = getFrameHost();
    current?.moved(href);
    // The new page is drawn already, so its title came before its address.
    current?.meta(readPageMeta(document.body));
  });

  useEffect(() => {
    const open: FrameHost["open"] = (href, options) => getFrameHost()?.open(href, options);

    const undo = [
      getFrameHost()?.connect({ ...handle, setContext }),
      getFrameHost()?.attach(window),
      onOpenRequest(open),
      watchPageMeta(document.body, () => getFrameHost()?.meta(readPageMeta(document.body))),
    ];

    return () => {
      undo.forEach((step) => {
        step?.();
      });
    };
  }, [handle]);

  const navigation = useMemo(() => ({ open: host.open }), [host]);

  return (
    <PaneContext.Provider value={context}>
      <NavigationContext.Provider value={navigation}>
        <div className="mx-own" onClickCapture={guard}>
          {children}
        </div>
        {watcher}
        {dialog}
      </NavigationContext.Provider>
    </PaneContext.Provider>
  );
}

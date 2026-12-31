"use client";

import type { AnyRouter, HistoryLocation, RouterHistory } from "@tanstack/react-router";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
  useRouter,
} from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

import type { HostRouter, PaneHandle } from "./controller.js";
import type { MultiplexProps } from "./multiplex.js";
import { Multiplex } from "./multiplex.js";
import { PaneContext, useInPane } from "./pane-context.js";
import { useUi } from "./ui/context.js";
import { useLeaveQuestion } from "./ui/leave-dialog.js";
import { PageBoundary } from "./ui/page-boundary.js";
import type { PanePageProps } from "./ui/stage.js";

/** Where a history entry keeps the pane it belongs to. */
const PANE = "__multiplexPane";

export interface TanStackMultiplexProps extends MultiplexProps {
  /**
   * Makes the router for one pane. By default it is a copy of the app's own,
   * sharing its routes and context, with a history of its own.
   */
  createPaneRouter?: (href: string, appRouter: AnyRouter) => AnyRouter;
}

/** A copy of the app's router that starts at `href` and leaves the address bar alone. */
export function defaultPaneRouter(href: string, appRouter: AnyRouter) {
  return createRouter({
    ...appRouter.options,
    history: createMemoryHistory({ initialEntries: [href] }),
    isServer: false,
    // The pane scrolls, not the window.
    scrollRestoration: false,
    defaultHashScrollIntoView: false,
  } as Parameters<typeof createRouter>[0]) as unknown as AnyRouter;
}

/**
 * Shows the app's pages in panes. Put it round the root route's `<Outlet />`,
 * and render only the outlet when `useInPane()` is true: every pane draws the
 * same route tree, root included.
 */
export function TanStackMultiplex({
  createPaneRouter = defaultPaneRouter,
  children,
  ...props
}: TanStackMultiplexProps) {
  // The root route draws this again inside each pane.
  return useInPane() ? (
    children
  ) : (
    <Host createPaneRouter={createPaneRouter} {...props}>
      {children}
    </Host>
  );
}

function Host({
  createPaneRouter,
  children,
  ...props
}: TanStackMultiplexProps & Required<Pick<TanStackMultiplexProps, "createPaneRouter">>) {
  const appRouter: AnyRouter = useRouter();

  const router = useMemo<HostRouter>(
    () => ({
      href: () => appRouter.state.location.href,
      show: (href, { push, paneId }) =>
        void appRouter.navigate({
          href,
          replace: !push,
          state: (state) => Object.assign({}, state, { [PANE]: paneId }),
          ignoreBlocker: true,
        }),
      intercept: (handler) =>
        (appRouter.history as RouterHistory).block({
          blockerFn: ({ nextLocation, action }) =>
            handler(
              nextLocation.href,
              action === "PUSH" || action === "REPLACE"
                ? undefined
                : { paneId: (nextLocation.state as { [PANE]?: string })[PANE] },
            ),
          enableBeforeUnload: false,
        }),
    }),
    [appRouter],
  );

  return (
    <Multiplex
      {...props}
      router={router}
      renderPage={(page) => <PanePage {...page} createPaneRouter={createPaneRouter} />}
    >
      {children}
    </Multiplex>
  );
}

type Blocker = Parameters<RouterHistory["block"]>[0];

/**
 * Makes leaving a pane's page ask in one place, for links, for `navigate` and
 * for closing the pane: first the page's own `useBlocker`, then its unsaved
 * work. Closing is not a navigation, so the history would not ask by itself.
 */
function preparePane(
  router: AnyRouter,
  appRouter: AnyRouter,
  accepts: (href: string) => boolean,
  mayLeave: () => Promise<boolean>,
) {
  const history: RouterHistory = router.history;
  const blockers = new Set<Blocker>();
  const original = { push: history.push, replace: history.replace };

  history.block = (blocker) => {
    blockers.add(blocker);

    return () => {
      blockers.delete(blocker);
    };
  };

  async function mayGo(nextLocation: HistoryLocation, action: "PUSH" | "REPLACE") {
    for (const blocker of [...blockers])
      if (
        await blocker.blockerFn({
          currentLocation: history.location,
          nextLocation,
          action,
        })
      )
        return false;

    return mayLeave();
  }

  const locationFor = (href: string): HistoryLocation => {
    const url = new URL(href, window.location.origin);

    return {
      href,
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      state: history.location.state,
    };
  };

  for (const method of ["push", "replace"] as const)
    history[method] = (href, state, options) => {
      // Out of the workspace, such as to a sign-in page: the whole app goes.
      if (!accepts(href)) {
        void appRouter.navigate({ href });

        return;
      }

      const go = () => original[method](href, state, { ignoreBlocker: true });
      const samePage = locationFor(href).pathname === history.location.pathname;

      if (options?.ignoreBlocker) go();
      else if (samePage && blockers.size === 0) go();
      else
        void mayGo(locationFor(href), method === "push" ? "PUSH" : "REPLACE").then((ok) => {
          if (ok) go();
        });
    };

  const handle: PaneHandle = {
    navigate: async (href, options) => {
      if (!options?.approved && !(await mayGo(locationFor(href), "PUSH"))) return false;
      await router.navigate({ href, ignoreBlocker: true });

      return true;
    },
    requestClose: () => mayGo(history.location, "REPLACE"),
  };

  return handle;
}

function PanePage({
  paneId,
  href,
  context,
  onReady,
  onMoved,
  createPaneRouter,
}: PanePageProps & {
  createPaneRouter: NonNullable<TanStackMultiplexProps["createPaneRouter"]>;
}) {
  const appRouter: AnyRouter = useRouter();
  const { controller, slots, labels } = useUi();

  const { mayLeave, dialog } = useLeaveQuestion({
    paneId,
    labels,
    onRefused: () => controller.notify("error", labels.unsavedChanges),
    Dialog: slots.components?.LeaveDialog,
  });

  const [{ router, handle }] = useState(() => {
    const made = createPaneRouter(href, appRouter);

    return {
      router: made,
      handle: preparePane(made, appRouter, (next) => controller.accepts(next), mayLeave),
    };
  });

  // The app's context can change, such as when someone's role does.
  const appContext = appRouter.options.context;
  const lastContext = useRef(appContext);

  useEffect(() => {
    if (lastContext.current === appContext) return;
    lastContext.current = appContext;
    router.update({ ...router.options, context: appContext });
    void router.invalidate();
  }, [router, appContext]);

  useEffect(() => {
    const report = () => onMoved(router.state.location.href);
    const stop = router.subscribe("onResolved", report);
    onReady(handle);

    if (router.state.resolvedLocation) report();

    return () => {
      stop();
      onReady(null);
    };
  }, [router, handle, onMoved, onReady]);

  return (
    <PaneContext.Provider value={context}>
      <PageBoundary labels={labels} onRetry={() => void router.invalidate()}>
        <RouterProvider router={router} />
      </PageBoundary>
      {dialog}
    </PaneContext.Provider>
  );
}

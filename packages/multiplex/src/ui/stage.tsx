import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import type { PaneHandle } from "../controller.js";
import type { Divider, DropEdge, Rect, WorkspacePane, WorkspaceTab } from "../core/index.js";
import { layoutGeometry, listPaneIds } from "../core/index.js";
import type { PageMeta } from "../dom.js";
import { readPageMeta, watchPageMeta } from "../dom.js";
import type { PaneContextValue } from "../pane-context.js";
import { usePaneScroll } from "../scroll-memory.js";
import { useUi } from "./context.js";
import { PaneHeader } from "./pane-header.js";

/** What a router's adapter needs to draw the page in one pane. */
export interface PanePageProps {
  paneId: string;
  /** The page the pane is on. After the first render, the page moves itself. */
  href: string;
  /** The focused pane of the tab on screen. */
  active: boolean;
  context: PaneContextValue;
  /** Call with the page's controls when it is ready, and null when it goes. */
  onReady: (handle: PaneHandle | null) => void;
  onMoved: (href: string) => void;
  /** For pages in a document of their own, which the workspace cannot watch. */
  onMeta: (meta: PageMeta) => void;
}

export type RenderPage = (props: PanePageProps) => ReactNode;

export function Stage({ renderPage }: { renderPage: RenderPage }) {
  const { controller, snapshot } = useUi();

  return (
    <div
      className="mx-stage"
      ref={(node) => {
        controller.stage = node;
      }}
      data-dragging={snapshot.dragging || undefined}
    >
      {snapshot.workspace.tabs.map((tab) => (
        <TabPanel key={tab.id} tab={tab} renderPage={renderPage} />
      ))}
    </div>
  );
}

function TabPanel({ tab, renderPage }: { tab: WorkspaceTab; renderPage: RenderPage }) {
  const { snapshot } = useUi();
  const { panes, dividers } = layoutGeometry(tab.tree);
  const order = listPaneIds(tab.tree);
  const solo = snapshot.narrow || snapshot.maximized;

  return (
    <div
      className="mx-tabpanel"
      role="tabpanel"
      aria-label={tab.name}
      hidden={tab.id !== snapshot.workspace.activeTabId}
    >
      {tab.panes.map((pane) => (
        <Pane
          key={pane.id}
          tab={tab}
          pane={pane}
          number={order.indexOf(pane.id) + 1}
          rect={panes.get(pane.id)}
          solo={solo}
          renderPage={renderPage}
        />
      ))}
      {solo
        ? null
        : dividers.map((divider) => (
            <PaneDivider key={`${divider.splitId}-${divider.index}`} divider={divider} />
          ))}
    </div>
  );
}

const percent = (part: number) => `${part * 100}%`;

function Pane({
  tab,
  pane,
  number,
  rect,
  solo,
  renderPage,
}: {
  tab: WorkspaceTab;
  pane: WorkspacePane;
  number: number;
  rect: Rect | undefined;
  solo: boolean;
  renderPage: RenderPage;
}) {
  const { controller, snapshot, slots } = useUi();
  const { id } = pane;
  const focused = id === tab.activeId;
  const primary = id === tab.primaryId;
  const reports = snapshot.reports[id];

  const { readOnly = false, badge } =
    slots.describePane?.(pane, {
      primary,
      report: (key) => reports?.[key],
    }) ?? {};

  const page = useRef<HTMLDivElement>(null);
  const scroll = usePaneScroll(page, `${id}|${pane.href}`);

  useEffect(() => {
    const root = page.current;

    if (!root) return;

    return watchPageMeta(root, () => {
      // A page in an iframe reports for itself.
      if (!root.querySelector("iframe[data-multiplex-frame]"))
        controller.setMeta(id, readPageMeta(root));
    });
  }, [controller, id]);

  const drop =
    snapshot.dragging && snapshot.dropPlace?.paneId === id ? snapshot.dropPlace.edge : null;

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: it follows the focus of what is inside it
    <section
      className="mx-pane"
      aria-label={pane.title}
      tabIndex={-1}
      style={
        rect && {
          left: percent(rect.x),
          top: percent(rect.y),
          width: percent(rect.w),
          height: percent(rect.h),
        }
      }
      hidden={solo && !focused}
      data-multiplex-pane-id={id}
      data-focused={focused || undefined}
      data-primary={primary || undefined}
      data-readonly={readOnly || undefined}
      data-maximized={(solo && focused) || undefined}
      onPointerDownCapture={() => controller.focus(id)}
      onFocusCapture={() => controller.focus(id)}
      onDragOver={(event) => controller.dragOver(id, event)}
      onDragLeave={(event) => controller.dragLeave(id, event)}
      onDrop={(event) => controller.drop(id, event)}
    >
      <PaneHeader tab={tab} pane={pane} number={number} badge={badge} />
      <div className="mx-page" ref={page} {...scroll}>
        <PageHost tab={tab} pane={pane} readOnly={readOnly} renderPage={renderPage} />
      </div>
      {drop ? <DropOverlay edge={drop} /> : null}
    </section>
  );
}

function PageHost({
  tab,
  pane,
  readOnly,
  renderPage,
}: {
  tab: WorkspaceTab;
  pane: WorkspacePane;
  readOnly: boolean;
  renderPage: RenderPage;
}) {
  const { controller, snapshot } = useUi();
  const { id } = pane;
  const primary = tab.primaryId === id;
  const followedSelection = controller.followedSelection(id);
  const stable = usePaneCallbacks(id);

  // Made once per change of these, because pages re-render with it.
  const context = useStable<PaneContextValue>(
    {
      paneId: id,
      readOnly,
      primary,
      followedSelection,
      select: stable.select,
      report: stable.report,
      makePrimary: stable.makePrimary,
    },
    [id, readOnly, primary, followedSelection, stable],
  );

  return renderPage({
    paneId: id,
    href: pane.href,
    active: tab.id === snapshot.workspace.activeTabId && tab.activeId === id,
    context,
    onReady: stable.onReady,
    onMoved: stable.onMoved,
    onMeta: stable.onMeta,
  });
}

function useStable<T>(value: T, keys: unknown[]): T {
  const kept = useRef<{ value: T; keys: unknown[] } | null>(null);

  if (!kept.current?.keys.every((key, index) => Object.is(key, keys[index])))
    kept.current = { value, keys };

  return kept.current.value;
}

function usePaneCallbacks(id: string) {
  const { controller } = useUi();

  return useStable(
    {
      select: (rowId: string | undefined) => controller.select(id, rowId),
      report: (key: string, value: unknown) => controller.report(id, key, value),
      makePrimary: () => controller.promote(id),
      onReady: (handle: PaneHandle | null) => controller.register(id, handle),
      onMoved: (href: string) => controller.moved(id, href),
      onMeta: (meta: PageMeta) => controller.setMeta(id, meta),
    },
    [controller, id],
  );
}

function DropOverlay({ edge }: { edge: DropEdge | "center" }) {
  const { controller, labels } = useUi();

  return (
    <div className={`mx-drop is-${edge}`} aria-hidden="true">
      <span className="mx-drop-l">
        {edge === "center" ? controller.options.centreDrop?.label : labels.openBeside}
      </span>
    </div>
  );
}

function PaneDivider({ divider }: { divider: Divider }) {
  const { controller, labels } = useUi();
  const { rect, parent, splitId, index } = divider;
  const vertical = divider.direction === "row";

  const position = vertical ? (rect.x - parent.x) / parent.w : (rect.y - parent.y) / parent.h;

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot be a handle people drag
    <div
      role="separator"
      tabIndex={0}
      aria-label={labels.resize}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(position * 100)}
      className={`mx-div ${vertical ? "is-row" : "is-column"}`}
      style={{
        left: percent(rect.x),
        top: percent(rect.y),
        ...(vertical ? { height: percent(rect.h) } : { width: percent(rect.w) }),
      }}
      onPointerDown={(event) => controller.startResize(event, splitId, index)}
      onKeyDown={(event) => {
        const forward = vertical ? "ArrowRight" : "ArrowDown";
        const back = vertical ? "ArrowLeft" : "ArrowUp";

        if (event.key !== forward && event.key !== back) return;
        event.preventDefault();
        const step = event.shiftKey ? 0.1 : 0.02;
        controller.resize(splitId, index, event.key === forward ? step : -step);
      }}
    >
      <span className="mx-grab" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

import type { ComponentType, ReactNode } from "react";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { MultiplexController } from "../controller.js";
import type { WorkspacePane } from "../core/index.js";
import type { PeekTarget } from "../links.js";
import type { LeaveDialogProps } from "./leave-dialog.js";
import type { MenuEntry, MenuProps } from "./menu.js";

export interface PaneDescription {
  /** Passed to the page, which decides what read-only means. */
  readOnly?: boolean;
  badge?: { label: string; tone?: "neutral" | "accent" | "success" | "warning" };
}

/** What an app can put in, or put in place of, the workspace's own UI. */
export interface MultiplexSlots {
  /**
   * Says whether a pane is read-only and what badge it carries. `report` reads
   * what the page said with `usePaneReport`. Giving this turns on the main
   * pane: without it every pane is equal and nothing offers to change it.
   */
  describePane?: (
    pane: WorkspacePane,
    state: { primary: boolean; report: (key: string) => unknown },
  ) => PaneDescription;
  /** Buttons for the end of a pane's header. */
  paneActions?: (pane: WorkspacePane) => ReactNode;
  /** More entries for a pane's menu. */
  paneMenu?: (pane: WorkspacePane) => MenuEntry[];
  /** The body of the peek card, which has a title and actions of its own. */
  renderPeek?: (target: PeekTarget) => ReactNode;
  /** The app's own components in place of the plain ones here. */
  components?: {
    Menu?: ComponentType<MenuProps>;
    LeaveDialog?: ComponentType<LeaveDialogProps>;
  };
}

export interface MultiplexUi {
  controller: MultiplexController;
  slots: MultiplexSlots;
}

export const UiContext = createContext<MultiplexUi | null>(null);

export function useUi() {
  const ui = useContext(UiContext);

  if (!ui) throw new Error("This belongs inside a Multiplex workspace");
  const { controller } = ui;

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  return {
    ...ui,
    snapshot,
    labels: controller.options.labels,
    rules: controller.options.rules,
    keymap: controller.options.keymap,
  };
}

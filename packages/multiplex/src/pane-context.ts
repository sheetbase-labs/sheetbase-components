import { createContext, useContext, useEffect } from "react";

/** What the pane tells the page inside it. */
export interface PaneContextValue {
  /** Null when the page is not in a pane. */
  paneId: string | null;
  /** Set by the app's `describePane`, usually for every pane but the main one. */
  readOnly: boolean;
  primary: boolean;
  /** The row picked in the pane this one is linked to. */
  followedSelection?: string;
  /** Shares the picked row with linked panes. */
  select: (rowId: string | undefined) => void;
  report: (key: string, value: unknown) => void;
  makePrimary: () => void;
}

const nothing = () => {};

export const standalonePane: PaneContextValue = {
  paneId: null,
  readOnly: false,
  primary: true,
  select: nothing,
  report: nothing,
  makePrimary: nothing,
};

export const PaneContext = createContext<PaneContextValue>(standalonePane);

export function usePaneContext(): PaneContextValue {
  return useContext(PaneContext);
}

/** Whether this is rendering inside a pane, where the app's own shell should not. */
export function useInPane(): boolean {
  return usePaneContext().paneId !== null;
}

/**
 * Tells the workspace something about this page, for `describePane` to read:
 * `usePaneReport('locked', order.locked)`. It is dropped when the page goes.
 */
export function usePaneReport(key: string, value: unknown): void {
  const { report } = usePaneContext();

  useEffect(() => {
    report(key, value);

    return () => report(key, undefined);
  }, [report, key, value]);
}

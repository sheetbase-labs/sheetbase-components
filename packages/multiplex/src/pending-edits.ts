import { useEffect, useLayoutEffect, useRef } from "react";

import { usePaneContext } from "./pane-context.js";

/** Work on a page that would be lost by leaving it. */
export interface PendingEdit {
  /** Named in the question asked before leaving. */
  label: string;
  paneId: string | null;
  /** Resolves to false when it could not be saved, which keeps the page open. */
  save: () => Promise<boolean>;
  discard: () => void;
}

const edits = new Set<PendingEdit>();
let checking = false;

export function pendingEditsFor(paneId: string | null): PendingEdit[] {
  return [...edits].filter((edit) => edit.paneId === paneId);
}

/**
 * Asks the page's own `beforeunload` guards. A pane closes without the
 * document unloading, so guards an app already has would not run otherwise.
 */
export function passesUnloadGuards(): boolean {
  checking = true;

  try {
    return window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  } finally {
    checking = false;
  }
}

/**
 * Tells the pane this page holds unsaved work. Closing the pane, or moving it
 * to another page, then offers to save, discard or stay.
 */
export function usePendingEdit(options: {
  dirty: boolean;
  label: string;
  save: () => Promise<boolean>;
  discard?: () => void;
}) {
  const { paneId } = usePaneContext();
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const { dirty, label } = options;

  useEffect(() => {
    if (!dirty) return;

    const edit: PendingEdit = {
      label,
      paneId,
      save: () => latest.current.save(),
      discard: () => latest.current.discard?.(),
    };

    edits.add(edit);

    const guard = (event: BeforeUnloadEvent) => {
      // The pane has its own, better question for this.
      if (checking) return;
      event.preventDefault();
    };

    window.addEventListener("beforeunload", guard);

    return () => {
      edits.delete(edit);
      window.removeEventListener("beforeunload", guard);
    };
  }, [dirty, label, paneId]);
}

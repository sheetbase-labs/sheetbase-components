import type { PaneHandle } from "./controller.js";
import type { PageMeta } from "./dom.js";
import type { Labels } from "./labels.js";
import type { OpenOptions } from "./navigation.js";
import type { PaneContextValue } from "./pane-context.js";
import type { LeaveDialogProps } from "./ui/leave-dialog.js";

/** What the workspace offers the page inside a pane's iframe. */
export interface FrameHost {
  paneId: string;
  labels: Labels;
  context: PaneContextValue;
  LeaveDialog?: React.ComponentType<LeaveDialogProps>;
  connect: (page: FramePage) => () => void;
  attach: (win: Window) => () => void;
  open: (href: string, options?: OpenOptions) => void;
  moved: (href: string) => void;
  meta: (meta: PageMeta) => void;
  refused: () => void;
}

/** What that page offers the workspace. */
export interface FramePage extends PaneHandle {
  setContext: (context: PaneContextValue) => void;
}

/*
 * The two documents share an origin, so they call each other directly: the host
 * hangs itself on the iframe element, where the page inside finds it.
 */
const KEY = "__multiplexHost";

type Carrier = Element & { [KEY]?: FrameHost };

export function setFrameHost(frame: HTMLIFrameElement, host: FrameHost) {
  (frame as Carrier)[KEY] = host;
}

export function getFrameHost(): FrameHost | undefined {
  try {
    return (window.frameElement as Carrier | null)?.[KEY];
  } catch {
    // Framed by another site.
    return undefined;
  }
}

export function hrefOf(place: Location): string {
  return `${place.pathname}${place.search}${place.hash}`;
}

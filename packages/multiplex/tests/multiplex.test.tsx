import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MultiplexProps, PanePageProps, SharedLayouts } from "../src/index.js";
import {
  Multiplex,
  openInMultiplex,
  requestLeave,
  useFocusedHref,
  usePaneContext,
  usePaneReport,
  usePendingEdit,
} from "../src/index.js";
import { PaneContext } from "../src/pane-context.js";

/** The smallest adapter there is: a page is its address, and it always goes. */
function Page({ paneId, href: first, context, onReady, onMoved }: PanePageProps) {
  const [href, setHref] = useState(first);

  useEffect(() => {
    onReady({
      navigate: async (next) => {
        setHref(next);
        onMoved(next);

        return true;
      },
      requestClose: async () => !href.includes("stuck"),
    });

    return () => onReady(null);
  }, [href, onReady, onMoved]);

  return (
    <PaneContext.Provider value={context}>
      <p data-testid={paneId}>{href}</p>
      <Contents href={href} />
    </PaneContext.Provider>
  );
}

function Contents({ href }: { href: string }) {
  const { readOnly } = usePaneContext();
  usePaneReport("locked", href === "/orders/locked");

  return <span>{readOnly ? "reading" : "writing"}</span>;
}

let address = "/orders";

const router = {
  href: () => address,
  show: (href: string) => {
    address = href;
  },
};

function Current() {
  return <p data-testid="current">{useFocusedHref()}</p>;
}

function Form() {
  usePendingEdit({ dirty: true, label: "Note", save: async () => true });

  return null;
}

function show(props: Partial<MultiplexProps> = {}) {
  return render(
    <>
      <Current />
      <Multiplex
        storageKey="test"
        {...props}
        router={router}
        renderPage={(page) => <Page {...page} />}
      >
        before
      </Multiplex>
    </>,
  );
}

const pane = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  address = "/orders";
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("opens pages from outside, and tells the outside where the focus is", async () => {
  show();
  expect(screen.getByTestId("current").textContent).toBe("/orders");
  act(() => {
    expect(openInMultiplex("/orders/7", { beside: true, title: "Order 7" })).toBe(true);
  });
  expect(pane("Order 7").hasAttribute("data-focused")).toBe(true);
  expect(screen.getByTestId("current").textContent).toBe("/orders/7");
  expect(address).toBe("/orders/7");

  // Without `beside`, the focused pane goes there.
  act(() => {
    openInMultiplex("/stock");
  });
  await waitFor(() => expect(address).toBe("/stock"));
  expect(screen.queryByRole("region", { name: "Order 7" })).toBeNull();
});

it("says no when there is no workspace on the page", () => {
  expect(openInMultiplex("/orders")).toBe(false);
});

it("keeps out the pages the app keeps out", () => {
  const onNotice = vi.fn();
  show({ accepts: (url) => url.pathname !== "/sign-in", onNotice });
  act(() => {
    openInMultiplex("/sign-in", { beside: true });
  });
  expect(document.querySelectorAll(".mx-pane")).toHaveLength(1);
  expect(onNotice).toHaveBeenCalledWith({
    kind: "error",
    message: "That page cannot open in a pane",
  });
});

it("keeps each storage key to itself", async () => {
  const first = show({ storageKey: "ada" });
  act(() => {
    openInMultiplex("/orders/7", { beside: true });
  });
  first.unmount();
  const second = show({ storageKey: "bo" });
  expect(document.querySelectorAll(".mx-pane")).toHaveLength(1);
  second.unmount();
  show({ storageKey: "ada" });
  expect(document.querySelectorAll(".mx-pane")).toHaveLength(2);
});

it("has a main pane only when the app describes panes", () => {
  const plain = show();
  act(() => {
    openInMultiplex("/orders/locked", { beside: true });
  });
  expect(screen.queryByRole("button", { name: "Make main pane" })).toBeNull();
  plain.unmount();

  show({
    describePane: (_, { primary, report }) => ({
      readOnly: !primary,
      badge: report("locked") ? { label: "Closed" } : undefined,
    }),
  });
  const [first, second] = document.querySelectorAll<HTMLElement>(".mx-pane");
  within(second).getByText("Closed");
  within(second).getByText("writing");
  within(first).getByText("reading");
  fireEvent.click(within(first).getByRole("button", { name: "Make main pane" }));
  within(first).getByText("writing");
  within(second).getByText("reading");
});

it("takes the app’s own words, kinds, actions and menu entries", () => {
  const print = vi.fn();
  show({
    alwaysShowBar: true,
    labels: { saveLayout: "Behalten" },
    kind: () => ({ key: "order", label: "Order", icon: "§", record: true }),
    title: () => "Bestellungen",
    paneActions: () => <button type="button">Star</button>,
    paneMenu: () => [{ id: "print", label: "Print", onSelect: print }],
  });
  screen.getByRole("button", { name: "Behalten" });
  const only = within(pane("Bestellungen"));
  only.getByText("§");
  only.getByRole("button", { name: "Star" });
  fireEvent.click(only.getByRole("button", { name: "More actions for Bestellungen" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Print" }));
  expect(print).toHaveBeenCalledOnce();
});

it("changes keys, and turns them off", () => {
  show({ shortcuts: { "split-right": ["alt+x"], "split-below": false } });
  const count = () => document.querySelectorAll(".mx-pane").length;
  fireEvent.keyDown(document.body, { key: "\\", ctrlKey: true });
  fireEvent.keyDown(document.body, { key: "|", ctrlKey: true, shiftKey: true });
  expect(count()).toBe(1);
  fireEvent.keyDown(document.body, { key: "x", altKey: true });
  expect(count()).toBe(2);
});

it("shares layouts through the app", async () => {
  const sharedLayouts: SharedLayouts = {
    layouts: [],
    share: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  };
  show({ alwaysShowBar: true, sharedLayouts });
  fireEvent.click(screen.getByRole("button", { name: "Layouts" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /^Share/ }));
  await screen.findByText("Shared “Workspace”");
  expect(sharedLayouts.share).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "Workspace",
      panes: [expect.objectContaining({ href: "/orders" })],
    }),
  );
});

it("keeps a pane whose page will not close, and says so to the app", async () => {
  show();
  act(() => {
    openInMultiplex("/orders/stuck", { beside: true, title: "Stuck" });
  });
  expect(await requestLeave()).toBe(false);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Close Stuck" }));
  });
  pane("Stuck");
});

it("warns before unloading the app with unsaved work", () => {
  render(<Form />);
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
});

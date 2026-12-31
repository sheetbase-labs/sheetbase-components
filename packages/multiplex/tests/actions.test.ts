import { describe, expect, it } from "vitest";
import type { PageRules } from "../src/core/index.js";
import {
  activeTab,
  addTab,
  arrange,
  closePane,
  closeTab,
  composeWorkspace,
  defaultRules,
  focusPane,
  initialWorkspace,
  linkOf,
  listPaneIds,
  makeDriver,
  makePrimary,
  nextTab,
  openBeside,
  paneAtNumber,
  pinToShelf,
  promoteFromShelf,
  recordNavigation,
  setPaneHref,
  setPaneMeta,
  stepBack,
  stepForward,
  toggleLink,
} from "../src/core/index.js";

/** An app whose orders are written on. */
const rules: PageRules = {
  ...defaultRules,
  editable: (href) => /^\/orders\/[^/?#]+/.test(href),
};

/** The value, which a test has just made sure is there. */
function must<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Expected a value");

  return value;
}

let counter = 0;
function id() {
  counter += 1;

  return `p${counter}`;
}

function bench() {
  let state = initialWorkspace("/orders/1042");
  state = setPaneMeta(state, "initial", {
    title: "Spring order",
    identifier: "1042",
  });
  state = openBeside(state, {
    href: "/stock/311?version=15",
    newId: "stock",
  }).state;
  state = openBeside(state, {
    href: "/suppliers/7",
    newId: "supplier",
  }).state;

  return state;
}

describe("opening beside", () => {
  it("keeps the editing pane primary when a record is opened beside it", () => {
    const state = bench();
    const tab = activeTab(state);
    expect(tab.primaryId).toBe("initial");
    expect(listPaneIds(tab.tree)).toEqual(["initial", "stock", "supplier"]);
    expect(tab.activeId).toBe("supplier");
  });

  it("hands primary to the new pane when it is opened from a list", () => {
    let state = initialWorkspace("/stock");
    state = openBeside(state, { href: "/stock/311", newId: "stock" }).state;
    expect(activeTab(state).primaryId).toBe("stock");
  });

  it("focuses a page that is already open instead of opening it twice, unless asked", () => {
    const state = bench();

    const again = openBeside(state, {
      href: "/stock/311?version=15",
      newId: "x",
    });

    expect(again.created).toBe(false);
    expect(again.paneId).toBe("stock");

    const copy = openBeside(state, {
      href: "/stock/311?version=15",
      newId: "copy",
      duplicate: true,
    });

    expect(copy.created).toBe(true);
  });

  it("treats a record link and the default view it redirects to as the same page", () => {
    let state = initialWorkspace("/shops/1/orders");
    state = openBeside(state, { href: "/orders/E1", newId: "a" }).state;

    state = recordNavigation(state, "a", "/orders/E1/lines");
    const again = openBeside(state, { href: "/orders/E1", newId: "b" });
    expect(again.created).toBe(false);
    expect(again.paneId).toBe("a");
    expect(activeTab(again.state).panes).toHaveLength(2);
    const other = openBeside(state, { href: "/orders/E10", newId: "c" });
    expect(other.created).toBe(true);
  });
});

describe("closing and primary", () => {
  it("moves primary and focus to a neighbour when the primary pane closes", () => {
    const state = closePane(bench(), "initial");
    const tab = activeTab(state);
    expect(tab.panes.map((pane) => pane.id).sort()).toEqual(["stock", "supplier"]);
    expect(tab.panes.some((pane) => pane.id === tab.primaryId)).toBe(true);
  });

  it("never closes the last pane", () => {
    const state = initialWorkspace("/messages");
    expect(closePane(state, "initial")).toBe(state);
  });

  it("makes one pane primary at a time", () => {
    const state = makePrimary(bench(), "stock");
    expect(activeTab(state).primaryId).toBe("stock");
  });

  it("numbers panes in reading order for ⌘1–⌘9", () => {
    const tab = activeTab(bench());
    expect([1, 2, 3].map((n) => paneAtNumber(tab, n))).toEqual(["initial", "stock", "supplier"]);
    expect(paneAtNumber(tab, 4)).toBeUndefined();
  });
});

describe("trail", () => {
  it("pushes the page you leave, and steps back and forward through it", () => {
    let state = bench();
    state = recordNavigation(state, "stock", "/customers/48");
    state = recordNavigation(state, "stock", "/suppliers/7");
    let pane = must(activeTab(state).panes.find((p) => p.id === "stock"));
    expect(pane.trail.map((step) => step.href)).toEqual(["/stock/311?version=15", "/customers/48"]);
    const back = must(stepBack(state, "stock"));
    expect(back.href).toBe("/customers/48");
    pane = must(activeTab(back.state).panes.find((p) => p.id === "stock"));
    expect(pane.forward.map((step) => step.href)).toEqual(["/suppliers/7"]);
    const forward = must(stepForward(back.state, "stock"));
    expect(forward.href).toBe("/suppliers/7");
  });

  it("does not add a step for a change of search or hash on the same page", () => {
    let state = bench();
    state = recordNavigation(state, "stock", "/stock/311?version=15&row=88");
    const pane = must(activeTab(state).panes.find((p) => p.id === "stock"));
    expect(pane.trail).toEqual([]);
    expect(pane.href).toBe("/stock/311?version=15&row=88");
  });

  it("can jump back several steps at once and returns null with no history", () => {
    let state = bench();
    expect(stepBack(state, "stock")).toBeNull();
    state = recordNavigation(state, "stock", "/customers/A");
    state = recordNavigation(state, "stock", "/customers/B");
    const back = must(stepBack(state, "stock", 2));
    expect(back.href).toBe("/stock/311?version=15");
  });
});

describe("links", () => {
  it("links the focused pane with its neighbour, with the focused pane driving", () => {
    let state = focusPane(bench(), "initial");
    state = toggleLink(state);
    const tab = activeTab(state);
    expect(tab.links).toEqual([{ letter: "a", driverId: "initial", followerIds: ["stock"] }]);
    expect(linkOf(tab, "stock")?.letter).toBe("a");
  });

  it("unlinks, and dissolves a link left with one pane", () => {
    let state = toggleLink(focusPane(bench(), "initial"));
    state = toggleLink(state);
    expect(activeTab(state).links).toEqual([]);
  });

  it("gives each new link the next colour and lets another pane drive", () => {
    let state = toggleLink(focusPane(bench(), "initial"));
    state = toggleLink(focusPane(state, "supplier"));
    expect(activeTab(state).links).toHaveLength(1);
    expect(activeTab(state).links[0].followerIds.sort()).toEqual(["stock", "supplier"]);
    state = makeDriver(state, "stock");
    expect(activeTab(state).links[0].driverId).toBe("stock");
    expect(activeTab(state).links[0].followerIds.sort()).toEqual(["initial", "supplier"]);
  });

  it("drops a pane from its link when it closes", () => {
    let state = toggleLink(focusPane(bench(), "initial"));
    state = closePane(state, "stock");
    expect(activeTab(state).links).toEqual([]);
  });
});

describe("layout presets", () => {
  it("duplicates the focused page into missing panes and never closes one", () => {
    const state = arrange(initialWorkspace("/stock"), "columns-3", id);
    expect(activeTab(state).panes).toHaveLength(3);
    expect(listPaneIds(activeTab(state).tree)).toHaveLength(3);
    const rows = arrange(bench(), "rows-2", id);
    expect(activeTab(rows).panes).toHaveLength(3);
  });
});

describe("shelf", () => {
  it("keeps a record once and promotes it to a pane beside the focused one", () => {
    let state = bench();

    const item = {
      id: "s1",
      href: "/customers/48",
      title: "A. Customer",
      identifier: "48",
    };

    state = pinToShelf(pinToShelf(state, item), { ...item, id: "s2" });
    expect(state.shelf).toHaveLength(1);
    expect(state.shelfOpen).toBe(true);
    const promoted = must(promoteFromShelf(state, "s1", "customer"));
    expect(promoted.state.shelf).toHaveLength(0);
    expect(activeTab(promoted.state).panes.some((pane) => pane.id === "customer")).toBe(true);
  });
});

describe("workspace tabs", () => {
  it("adds, cycles and closes tabs and never closes the last one", () => {
    let state = initialWorkspace("/messages");
    state = addTab(state, "/stock", { tabId: "t2", paneId: "q" });
    expect(state.activeTabId).toBe("t2");
    expect(nextTab(state).activeTabId).toBe("initial-tab");
    state = closeTab(state, "t2");
    expect(state.tabs).toHaveLength(1);
    expect(closeTab(state, "initial-tab")).toBe(state);
  });
});

describe("composeWorkspace", () => {
  const base = () =>
    addTab({ version: 2, tabs: [], activeTabId: "", shelf: [], shelfOpen: false }, "/orders", {
      tabId: "t0",
      paneId: "p0",
    });

  it("opens pages beside the focused pane and tiles them", () => {
    const next = composeWorkspace(
      base(),
      {
        pages: [{ href: "/customers" }, { href: "/suppliers" }],
        layout: "columns-3",
      },
      id,
    );

    const tab = activeTab(next);
    expect(tab.panes.map((pane) => pane.href)).toEqual(["/orders", "/customers", "/suppliers"]);
    expect(listPaneIds(tab.tree)).toHaveLength(3);
  });

  it("starts a named workspace without closing the old one", () => {
    const start = base();

    const next = composeWorkspace(
      start,
      {
        pages: [{ href: "/customers" }, { href: "/suppliers" }],
        newWorkspace: true,
        name: "Month end",
      },
      id,
    );

    expect(next.tabs).toHaveLength(start.tabs.length + 1);
    expect(activeTab(next).name).toBe("Month end");
    expect(activeTab(next).panes).toHaveLength(2);
  });

  it("focuses a page that is already open instead of duplicating it", () => {
    const next = composeWorkspace(base(), { pages: [{ href: "/orders" }] }, id);

    expect(activeTab(next).panes).toHaveLength(1);
  });
});

describe("the main pane follows what can be edited", () => {
  function homeBeside() {
    const state = initialWorkspace("/");

    const split = openBeside(
      state,
      {
        href: "/orders",
        newId: "list",
      },
      rules,
    ).state;

    return makePrimary(split, "initial");
  }

  it("is taken by a pane that opens an order while the main pane is Home", () => {
    let state = homeBeside();
    const before = activeTab(state);
    expect(before.primaryId).not.toBe("list");
    state = recordNavigation(state, "list", "/orders/E1/lines", rules);
    expect(activeTab(state).primaryId).toBe("list");
  });

  it("is taken when a pane is restored onto an order", () => {
    let state = homeBeside();
    state = setPaneHref(state, "list", "/orders/E1/lines", rules);
    expect(activeTab(state).primaryId).toBe("list");
  });

  it("stays with a pane that is really being edited", () => {
    let state = initialWorkspace("/orders/E1/lines");
    state = openBeside(
      state,
      {
        href: "/orders/E2/lines",
        newId: "other",
      },
      rules,
    ).state;
    expect(activeTab(state).primaryId).toBe("initial");
    state = recordNavigation(state, "other", "/orders/E3/lines", rules);
    expect(activeTab(state).primaryId).toBe("initial");
  });

  it("does not move for a list or tool page", () => {
    let state = homeBeside();
    state = recordNavigation(state, "list", "/customers", rules);
    expect(activeTab(state).primaryId).toBe("initial");
  });
});

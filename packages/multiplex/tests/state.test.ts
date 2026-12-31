import { describe, expect, it } from "vitest";
import {
  applyPreset,
  defaultRules,
  initialWorkspace,
  layoutFromTab,
  leaf,
  listPaneIds,
  paneHref,
  restoreSavedLayouts,
  restoreShelf,
  restoreWorkspace,
  split,
  tabFromLayout,
} from "../src/core/index.js";

const origin = "https://app.test";

describe("paneHref", () => {
  it("keeps the query and hash, and refuses what is not a page of this app", () => {
    const href = "/stock/311/rows?version=7&row=2#total";
    expect(paneHref(`${origin}${href}`, origin)).toBe(href);

    for (const other of [
      "https://other.test/stock",
      "//other.test/",
      "javascript:alert(1)",
      "/api/orders",
      "/_next/static/a.js",
    ])
      expect(paneHref(other, origin)).toBeNull();
  });

  it("asks the app which pages to keep out", () => {
    const rules = {
      ...defaultRules,
      accepts: (url: URL) => url.pathname !== "/sign-in",
    };

    expect(paneHref("/sign-in?next=/stock", origin, rules)).toBeNull();
    expect(paneHref("/stock", origin, rules)).toBe("/stock");
  });
});

describe("restoring a workspace", () => {
  function twoPaneState() {
    const state = initialWorkspace("/orders/17");
    const tab = state.tabs[0];

    return {
      ...state,
      tabs: [
        {
          ...tab,
          panes: [
            { ...tab.panes[0], id: "order" },
            {
              id: "stock",
              href: "/stock/31/rows?version=7&row=2",
              title: "Stock",
              trail: [],
              forward: [],
            },
          ],
          tree: split("row", [leaf("order"), leaf("stock")]),
          activeId: "order",
          primaryId: "order",
        },
      ],
    };
  }

  it("restores arrangement and other pinned pages but honours the address bar for the focused page", () => {
    const state = twoPaneState();

    const restored = restoreWorkspace(JSON.stringify(state), "/messages?tab=new", { origin });

    const tab = restored.tabs[0];
    expect(tab.tree).toEqual(state.tabs[0].tree);
    expect(tab.panes.map((pane) => pane.href)).toEqual([
      "/messages?tab=new",
      "/stock/31/rows?version=7&row=2",
    ]);
    expect(tab.primaryId).toBe("order");
  });

  it("falls back to a fresh workspace for the another version or a damaged tree", () => {
    const fresh = initialWorkspace("/messages");
    expect(
      restoreWorkspace(JSON.stringify({ version: 1, panes: [] }), "/messages", {
        origin,
      }),
    ).toEqual(fresh);
    const broken = twoPaneState();
    broken.tabs[0].tree = leaf("order") as never;
    expect(restoreWorkspace(JSON.stringify(broken), "/messages", { origin })).toEqual(fresh);
    expect(restoreWorkspace("not json", "/messages", { origin })).toEqual(fresh);
    expect(restoreWorkspace(null, "/messages", { origin })).toEqual(fresh);
  });

  it("drops a link that names a pane that is no longer there", () => {
    const state = twoPaneState();
    state.tabs[0].links = [
      { letter: "a", driverId: "order", followerIds: ["stock"] },
      { letter: "b", driverId: "order", followerIds: ["gone"] },
    ];
    const restored = restoreWorkspace(JSON.stringify(state), "/messages", {
      origin,
    });
    expect(restored.tabs[0].links.map((link) => link.letter)).toEqual(["a"]);
  });
});

describe("saved layouts", () => {
  it("round-trips arrangement and destinations without history", () => {
    const state = initialWorkspace("/stock");

    const tab = {
      ...state.tabs[0],
      panes: [
        ...state.tabs[0].panes,
        {
          id: "b",
          href: "/customers",
          title: "Customers",
          trail: [{ href: "/x", title: "x" }],
          forward: [],
        },
      ],
      tree: applyPreset("columns-2", ["initial", "b"], "initial"),
    };

    const saved = layoutFromTab(tab, "layout-1", "Morning");
    const restored = restoreSavedLayouts(JSON.stringify([saved]), { origin });
    expect(restored).toHaveLength(1);
    const reopened = tabFromLayout(restored[0]);
    expect(reopened.name).toBe("Morning");
    expect(reopened.panes.every((pane) => pane.trail.length === 0)).toBe(true);

    expect(reopened.panes.map((pane) => pane.id)).not.toContain("initial");
    expect(listPaneIds(reopened.tree).sort()).toEqual(reopened.panes.map((pane) => pane.id).sort());
  });

  it("refuses a layout pointing outside the app", () => {
    const bad = [
      {
        id: "l",
        name: "x",
        panes: [{ id: "a", href: "https://evil.test", title: "t" }],
        tree: leaf("a"),
        primaryId: "a",
        savedAt: "2026-10-25T00:00:00Z",
      },
    ];

    expect(restoreSavedLayouts(JSON.stringify(bad), { origin })).toEqual([]);
  });
});

describe("restoreShelf", () => {
  it("returns kept records for this origin and null when nothing is saved", () => {
    expect(restoreShelf(null, { origin })).toBeNull();
    expect(restoreShelf("nope", { origin })).toBeNull();
    const saved = JSON.stringify([{ id: "a", href: "/customers/1", title: "S" }]);
    expect(restoreShelf(saved, { origin })?.map((i) => i.id)).toEqual(["a"]);
  });
});

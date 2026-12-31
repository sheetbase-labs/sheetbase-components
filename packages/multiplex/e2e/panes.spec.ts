import { expect, test } from "./workspace";

const SOIL = "Soil after the flood";
const HEDGE = "Hedge survey";
const OWL = "Barn owl boxes";

test("a page opens beside another, and each keeps its own place", async ({ workspace, page }) => {
  await workspace.open("/");
  await expect(page.locator(".mx-wsbar")).toHaveCount(0);
  await workspace.beside(workspace.focused, SOIL);
  await workspace.expectPath("/notes/N-1");

  // A plain click stays in the pane it was made in.
  const list = await workspace.inside(workspace.pane("All notes"));
  await list.getByRole("link", { name: HEDGE }).click();
  await expect(workspace.pane(HEDGE)).toBeVisible();
  await expect(workspace.pane(SOIL)).toBeVisible();
  await workspace.expectPath("/notes/N-2");

  // The app's own sidebar is drawn once.
  const beside = await workspace.inside(workspace.pane(SOIL));
  await expect(
    beside.getByRole("navigation", { name: "App" }).filter({ visible: true }),
  ).toHaveCount(0);
});

test("the sidebar and the address bar follow the focused pane", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);
  await page.getByRole("link", { name: "Search" }).click();

  // The focused pane goes there; the other stays.
  await expect(workspace.pane("Search")).toBeVisible();
  await expect(workspace.pane("All notes")).toBeVisible();
  await workspace.expectPath("/search?q=soil");

  await workspace.pane("All notes").locator(".mx-title").click();
  await workspace.expectPath("/");
  await workspace.pane("Search").locator(".mx-title").click();
  await workspace.expectPath("/search?q=soil");

  const search = await workspace.inside(workspace.pane("Search"));
  await search.getByLabel("Search notes").fill("owl");
  await expect(search.getByRole("link", { name: OWL })).toBeVisible();
  await workspace.expectPath("/search?q=owl");
});

test("Back and Forward go through the steps of each pane", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);

  const soil = await workspace.inside(workspace.pane(SOIL));
  await soil.getByRole("link", { name: HEDGE }).click();
  await expect(workspace.pane(HEDGE)).toBeVisible();
  await workspace.expectPath("/notes/N-2");

  await page.goBack();
  await expect(workspace.pane(SOIL)).toBeVisible();
  await workspace.expectPath("/notes/N-1");
  await expect(workspace.pane("All notes")).toBeVisible();

  await page.goForward();
  await expect(workspace.pane(HEDGE)).toBeVisible();
  await workspace.expectPath("/notes/N-2");

  await workspace.menu(workspace.pane(HEDGE), "Back");
  await expect(workspace.pane(SOIL)).toBeVisible();
  await expect(workspace.panes).toHaveCount(2);
});

test("Back in the first pane leaves the other alone", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);
  const list = await workspace.inside(workspace.pane("All notes"));
  await list.getByRole("link", { name: OWL }).click();
  await expect(workspace.pane(OWL)).toBeVisible();
  await workspace.expectPath("/notes/N-3");

  await page.goBack();
  await expect(workspace.pane("All notes")).toBeVisible();
  await expect(workspace.pane(SOIL)).toBeVisible();
  await expect(workspace.panes).toHaveCount(2);

  await page.goForward();
  await expect(workspace.pane(OWL)).toBeVisible();
  await expect(workspace.pane(SOIL)).toBeVisible();
});

test("Back undoes steps in the pane that made them", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);

  const list = await workspace.inside(workspace.pane("All notes"));
  await list.getByRole("link", { name: OWL }).click();
  await workspace.expectPath("/notes/N-3");
  const soil = await workspace.inside(workspace.pane(SOIL));
  await soil.getByRole("link", { name: HEDGE }).click();
  await workspace.expectPath("/notes/N-2");

  await page.goBack();
  await expect(workspace.pane(SOIL)).toBeVisible();
  await expect(workspace.pane(OWL)).toBeVisible();
  await page.goBack();
  await expect(workspace.pane("All notes")).toBeVisible();
  await expect(workspace.pane(SOIL)).toBeVisible();
  await expect(workspace.panes).toHaveCount(2);
});

test("a reload brings the panes back", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);
  await workspace.beside(workspace.pane(SOIL), HEDGE);
  await expect(workspace.panes).toHaveCount(3);

  await page.reload();
  await expect(workspace.panes).toHaveCount(3);

  for (const title of ["All notes", SOIL, HEDGE]) {
    const inside = await workspace.inside(workspace.pane(title));
    await expect(inside.getByRole("heading", { level: 1 })).toHaveText(title);
  }

  await workspace.expectPath("/notes/N-2");
  await expect(workspace.focused).toHaveAccessibleName(HEDGE);
});

for (const which of ["first", "second"] as const)
  test(`unsaved work in the ${which} pane is asked about`, async ({ workspace, page }) => {
    await workspace.open("/notes/N-1");
    await workspace.beside(workspace.pane(SOIL), HEDGE);
    const title = which === "first" ? SOIL : HEDGE;
    const pane = workspace.pane(title);
    const close = pane.getByRole("button", { name: `Close ${title}` });
    await workspace.write(pane, "Check the gate");

    const inside = await workspace.inside(pane);
    const question =
      which === "first"
        ? page.getByRole("dialog")
        : inside.getByRole("dialog").or(page.getByRole("dialog"));

    // A link in the page.
    await inside.getByRole("link", { name: OWL }).click();
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(inside.getByLabel("Remark")).toHaveValue("Check the gate");

    // The pane's own Close.
    await close.click();
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(workspace.panes).toHaveCount(2);
    await expect(inside.getByLabel("Remark")).toHaveValue("Check the gate");

    await close.click();
    await question.getByRole("button", { name: "Discard" }).click();
    await expect(workspace.panes).toHaveCount(1);
    await expect(pane).toHaveCount(0);
  });

test("the app carries on after its first pane is closed", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);
  await page.getByRole("button", { name: "Close All notes" }).click();
  await expect(workspace.panes).toHaveCount(1);
  await workspace.expectPath("/notes/N-1");

  await page.getByRole("link", { name: "Search" }).click();
  await expect(workspace.pane("Search")).toBeVisible();
  await workspace.expectPath("/search?q=soil");
  await workspace.beside(workspace.focused, SOIL);
  await page.reload();
  await expect(workspace.panes).toHaveCount(2);
});

test("the keyboard splits, moves between and closes panes", async ({ workspace, page }) => {
  await workspace.open("/");
  await page.keyboard.press("Control+\\");
  await expect(workspace.panes).toHaveCount(2);
  await expect(
    (await workspace.inside(workspace.focused)).getByRole("heading", {
      level: 1,
    }),
  ).toHaveText("All notes");

  await page.keyboard.press("Control+1");
  await expect(workspace.panes.first()).toHaveAttribute("data-focused", "true");
  await page.keyboard.press("Control+2");
  await expect(workspace.panes.nth(1)).toHaveAttribute("data-focused", "true");

  // From inside the second pane, where Next has another document.
  const second = await workspace.inside(workspace.panes.nth(1));
  await second.getByRole("link", { name: HEDGE }).focus();
  await page.keyboard.press("Alt+Enter");
  await expect(workspace.pane(HEDGE)).toBeVisible();
  await expect(workspace.panes).toHaveCount(3);
  await page.keyboard.press("Alt+w");
  await expect(workspace.panes).toHaveCount(2);
});

test("panes are resized by dragging and by arrow keys", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);
  const width = async () => (await workspace.pane("All notes").boundingBox())?.width ?? 0;
  const before = await width();
  const divider = page.getByRole("separator", { name: "Resize panes" });
  const box = await divider.boundingBox();
  if (!box) throw new Error("no divider");
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  // Over the second pane, whose iframe must not swallow the pointer.
  await page.mouse.move(box.x + 60, box.y + 220, { steps: 4 });
  await page.mouse.move(box.x + 150, box.y + 220, { steps: 4 });
  await page.mouse.up();
  expect(Math.abs((await width()) - before - 150)).toBeLessThan(12);

  const dragged = await width();
  await divider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(width).toBeLessThan(dragged);
});

test("a link dragged to an edge opens there", async ({ workspace }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);
  const soil = await workspace.inside(workspace.pane(SOIL));
  const target = workspace.pane("All notes");
  const box = await target.boundingBox();
  if (!box) throw new Error("no pane");
  await soil.getByRole("link", { name: HEDGE }).dragTo(target, {
    targetPosition: { x: box.width / 2, y: box.height - 20 },
  });
  await expect(workspace.panes).toHaveCount(3);
  const opened = await workspace.pane(HEDGE).boundingBox();
  expect(Math.abs((opened?.x ?? 0) - box.x)).toBeLessThan(12);
  expect(opened?.y ?? 0).toBeGreaterThan(box.y + 100);
});

test("linked panes scroll together", async ({ workspace, page }) => {
  await page.setViewportSize({ width: 1200, height: 500 });
  await workspace.open("/notes/N-1");
  await workspace.beside(workspace.pane(SOIL), HEDGE);
  await workspace.menu(workspace.pane(SOIL), "Link with next pane");
  const follower = await workspace.inside(workspace.pane(HEDGE));
  const lead = await workspace.inside(workspace.pane(SOIL));
  await expect(follower.getByLabel("Remark")).not.toBeInViewport();
  await lead.getByText("entry 3.").hover();
  await page.mouse.wheel(0, 4000);
  await expect(follower.getByLabel("Remark")).toBeInViewport();
});

test("a link is peeked at, kept on the shelf and opened from it", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);
  const soil = await workspace.inside(workspace.pane(SOIL));
  await soil.getByRole("link", { name: HEDGE }).focus();
  await page.keyboard.press("Space");
  const peek = page.getByRole("dialog", { name: `Peek at ${HEDGE}` });
  await expect(peek).toBeVisible();
  await page.keyboard.press("p");
  await expect(peek).toHaveCount(0);
  await page.locator(".mx-shelf").getByRole("button", { name: /Open/ }).first().click();
  await expect(workspace.pane(HEDGE)).toBeVisible();
});

test("a saved layout opens again, in tabs that keep their panes", async ({ workspace, page }) => {
  await workspace.open("/");
  await workspace.beside(workspace.focused, SOIL);
  await page.getByRole("button", { name: "Save layout" }).click();
  await page.getByLabel("Name this layout").fill("Morning walk");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: "New workspace" }).click();
  await expect(workspace.panes).toHaveCount(1);
  await workspace.expectPath("/");
  await page.getByRole("tab", { name: /Morning walk/ }).click();
  await expect(workspace.panes).toHaveCount(2);
  await workspace.expectPath("/notes/N-1");

  await page.getByRole("button", { name: "Layouts", exact: true }).click();
  await page.getByRole("menuitem", { name: "Morning walk 2 panes" }).click();
  await expect(page.getByRole("tab")).toHaveCount(3);
  await expect(workspace.panes).toHaveCount(2);
});

test("a phone shows one pane at a time", async ({ workspace, page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await workspace.open("/");
  const list = await workspace.inside(workspace.focused);
  await list.getByRole("link", { name: SOIL }).click({ modifiers: ["Alt"] });
  await expect(workspace.panes).toHaveCount(1);
  await expect(workspace.focused).toHaveAccessibleName(SOIL);
  await page.getByRole("button", { name: "Focus pane 1" }).last().click();
  await expect(workspace.focused).toHaveAccessibleName("All notes");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("modified clicks stay with the browser", async ({ workspace, context }) => {
  await workspace.open("/");
  const inside = await workspace.inside(workspace.focused);
  // The new tab asking for the page. Playwright's own `page` event can fail to
  // come for a tab the browser opened in the background.
  const opened = context.waitForEvent(
    "request",
    (request) => request.resourceType() === "document" && request.url().endsWith("/notes/N-1"),
  );
  await inside.getByRole("link", { name: SOIL }).click({ modifiers: ["Control"] });
  await opened;
  await expect(workspace.panes).toHaveCount(1);
  await workspace.expectPath("/");
});

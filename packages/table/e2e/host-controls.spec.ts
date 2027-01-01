import { expect, test, type Locator, type Page } from "@playwright/test";

const open = (page: Page, search = "") => page.goto(`/e2e/fixtures/host-controls.html${search}`);
const cell = (page: Page, row: number, column: number) =>
  page.locator(`[role="gridcell"][aria-rowindex="${row}"][aria-colindex="${column}"]`);
const rowMenu = (page: Page) => page.getByRole("menu", { name: "Row menu" });
const columnMenu = (page: Page) => page.getByRole("menu", { name: /column menu/ });
type Recorded = { selections: { range: string; active: boolean }[]; removed: unknown[]; inserted: unknown[]; picked: unknown[] };
const host = (page: Page) => page.evaluate(() => (window as unknown as { host: Recorded }).host);
const last = async (page: Page) => (await host(page)).selections.at(-1);

async function selectRows(page: Page, from: number, to: number) {
  await cell(page, from, 1).click();
  await cell(page, to, 2).click({ modifiers: ["Shift"] });
}

async function expectInsideWindow(page: Page, menu: Locator) {
  await expect(menu).toBeVisible();
  // Menus grow in, so an early measurement is smaller than the menu ends up.
  await menu.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
  const box = await menu.boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error("no menu to measure");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
}

test.describe("menus", () => {
  test("a cell opens the row menu, and delete and insert follow the selection", async ({ page }) => {
    await open(page);
    await selectRows(page, 2, 4);
    await cell(page, 3, 1).click({ button: "right" });
    await rowMenu(page).getByText("Delete 3 rows").click();
    await expect(rowMenu(page)).toHaveCount(0);
    expect((await host(page)).removed).toEqual([[1, 3]]);

    await cell(page, 3, 1).click({ button: "right" });
    await rowMenu(page).getByText("Insert 3 after").click();
    expect((await host(page)).inserted).toEqual([[4, 3]]);

    // Outside the selection, the menu is for the clicked cell's row alone.
    await cell(page, 6, 2).click({ button: "right" });
    expect(await last(page)).toMatchObject({ range: "B6", rowIds: ["rec-6"] });
    await rowMenu(page).getByText("Delete row", { exact: true }).click();
    expect((await host(page)).removed).toEqual([[1, 3], [5, 1]]);
  });

  test("a row header keeps a selection of whole rows", async ({ page }) => {
    await open(page);
    await selectRows(page, 2, 3);
    await page.keyboard.press("Shift+Space");
    await page.getByRole("rowheader", { name: "3", exact: true }).click({ button: "right" });
    await expect(rowMenu(page).getByText("Delete 2 rows")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("rowheader", { name: "5", exact: true }).click({ button: "right" });
    await expect(rowMenu(page).getByText("Delete row", { exact: true })).toBeVisible();
  });

  test("deleting under a local sort names the records on screen", async ({ page }) => {
    await open(page, "?sort=desc");
    await expect(cell(page, 1, 1)).toHaveText("Sample 6");
    await selectRows(page, 1, 2);
    expect(await last(page)).toMatchObject({ top: 0, bottom: 1, rowIds: ["rec-6", "rec-5"] });
    await cell(page, 1, 1).click({ button: "right" });
    await rowMenu(page).getByText("Delete 2 rows").click();
    expect((await host(page)).removed).toEqual([[4, 2]]);
  });

  test("hides and shows several rows at once", async ({ page }) => {
    await open(page);
    await selectRows(page, 2, 3);
    await cell(page, 2, 1).click({ button: "right" });
    await rowMenu(page).getByText("Hide 2 rows").click();
    await expect(cell(page, 2, 1)).toHaveAttribute("style", /height: 0px/);
    await cell(page, 4, 1).click({ button: "right" });
    await rowMenu(page).getByText("Unhide 2 rows").click();
    await expect(cell(page, 2, 1)).not.toHaveAttribute("style", /height: 0px/);
  });

  test("the host chooses the items", async ({ page }) => {
    await open(page, "?menus=custom");
    await selectRows(page, 1, 2);
    await cell(page, 2, 2).click({ button: "right" });
    await expect(rowMenu(page).getByRole("button")).toHaveText(["Delete 2 rows", "Print 2 labels"]);
    await rowMenu(page).getByText("Print 2 labels").click();
    expect((await host(page)).picked).toEqual([{ axis: "row", index: 1, fieldId: "volume", rows: [0, 1], rowIds: ["rec-1", "rec-2"] }]);

    await page.getByRole("columnheader").nth(1).click({ button: "right" });
    await expect(columnMenu(page).getByText("Sort", { exact: true })).toHaveCount(0);
    await expect(columnMenu(page).getByText("Hide column")).toHaveCount(0);
    await expect(columnMenu(page).getByText("Auto-fit width")).toBeVisible();
    // Typing in the menu's own box must not reach the grid's keys.
    await columnMenu(page).getByLabel("Filter value").click();
    await page.keyboard.type("3");
    await expect(columnMenu(page).getByLabel("Filter value")).toHaveValue("3");
    await expect(page.locator(".cell-editor")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("gridcell", { name: /^Sample/ })).toHaveCount(1);
  });

  test("turned off, the right-click is left to the host and the browser", async ({ page }) => {
    await open(page, "?menus=off");
    await page.evaluate(() => document.addEventListener("contextmenu", (event) => { document.body.dataset.prevented = String(event.defaultPrevented); }));
    for (const target of [cell(page, 2, 1), page.getByRole("rowheader").first(), page.getByRole("columnheader").first()]) {
      await target.click({ button: "right" });
      await expect(page.locator("body")).toHaveAttribute("data-prevented", "false");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await page.evaluate(() => { delete document.body.dataset.prevented; });
    }
  });

  test("menus stay inside the window", async ({ page }) => {
    await page.setViewportSize({ width: 620, height: 330 });
    await open(page);
    await cell(page, 6, 3).click({ button: "right" });
    await expectInsideWindow(page, rowMenu(page));
    await page.keyboard.press("Escape");
    await page.getByRole("columnheader").nth(2).click({ button: "right" });
    await expectInsideWindow(page, columnMenu(page));
    // Too tall for the window, so its last item is reached by scrolling.
    await columnMenu(page).getByText("Freeze through column").click();
    await expect(columnMenu(page)).toHaveCount(0);
  });

  test("Menu and Shift+F10 open the active column's menu under its header", async ({ page }) => {
    await open(page);
    for (const [column, key] of [[1, "ContextMenu"], [2, "Shift+F10"]] as const) {
      await cell(page, 2, column).click();
      await page.keyboard.press(key);
      const header = await page.getByRole("columnheader").nth(column - 1).boundingBox();
      const menu = await columnMenu(page).boundingBox();
      if (!header || !menu) throw new Error("nothing to measure");
      expect(Math.abs(menu.x - (header.x + header.width / 2))).toBeLessThan(2);
      expect(Math.abs(menu.y - (header.y + header.height + 4))).toBeLessThan(2);
      await page.keyboard.press("Escape");
    }
    // Whole rows get the row menu, and arrows move through it.
    await page.keyboard.press("Shift+Space");
    await page.keyboard.press("Shift+F10");
    await expect(rowMenu(page)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(rowMenu(page).getByText("Insert before")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("grid")).toBeFocused();
  });
});

test.describe("selection", () => {
  test("is drawn only while the grid is in use", async ({ page }) => {
    await open(page);
    const outline = page.locator(".selection-outline");
    await expect(page.getByRole("gridcell").first()).toBeVisible();
    await expect(outline).toHaveCount(0);
    await expect(page.locator(".selected-header, .in-selection, .active-cell")).toHaveCount(0);
    expect(await last(page)).toMatchObject({ active: false });

    await cell(page, 2, 2).click();
    await expect(outline).toBeVisible();
    expect(await last(page)).toMatchObject({ range: "B2", top: 1, left: 1, bottom: 1, right: 1, rowIds: ["rec-2"], active: true });

    // A control the host named keeps it; anything else lets it go.
    await page.getByLabel("Cell note").click();
    await page.keyboard.type("x");
    await expect(outline).toBeVisible();
    await page.locator("#outside").click();
    await expect(outline).toHaveCount(0);
    expect(await last(page)).toMatchObject({ range: "B2", active: false });

    await cell(page, 3, 1).click();
    await expect(outline).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(outline).toHaveCount(0);
  });

  test("stays drawn in the grid's own menu and editor", async ({ page }) => {
    await open(page);
    await cell(page, 2, 2).click({ button: "right" });
    await expect(rowMenu(page)).toBeFocused();
    await expect(page.locator(".selection-outline")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await expect(page.locator(".cell-editor")).toBeFocused();
    await expect(page.locator(".selection-outline")).toBeVisible();
  });

  test("is not reported again when only the callback changes", async ({ page }) => {
    await open(page, "?sort=desc");
    await cell(page, 2, 2).click();
    const before = (await host(page)).selections.length;
    await page.locator("#rerender").click();
    await page.locator("#rerender").click();
    await expect(page.locator(".selection-outline")).toBeVisible();
    expect((await host(page)).selections).toHaveLength(before);
  });
});

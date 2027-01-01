import { expect, test, type Page } from "@playwright/test";

/** A host that changes the columns of a mounted grid, has checkboxes and continues its own series. */
const header = (page: Page, name: string) => page.getByRole("columnheader").filter({ has: page.getByText(name, { exact: true }) });
const cell = (page: Page, row: number, column: number) => page.locator(`[role="gridcell"][aria-rowindex="${row}"][aria-colindex="${column}"]`);
const box = (page: Page, row: number, column = 4) => cell(page, row, column).getByRole("checkbox");
const width = async (page: Page, name: string) => Math.round((await header(page, name).boundingBox())?.width ?? 0);

const focusInGrid = (page: Page) => page.getByRole("grid").evaluate((element) => element.contains(document.activeElement));

// The grid keeps its own copy of the cells, or shows the ones the host owns.
for (const path of ["/plate", "/plate?cells=host"]) {
  test.describe(path, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("grid")).toBeVisible();
    });

    test("keeps scroll, selection, focus and widths when columns are hidden, shown and reordered", async ({ page }) => {
      const grid = page.getByRole("grid");
      await header(page, "Volume").getByRole("separator").focus();
      await page.keyboard.press("ArrowLeft");
      const volume = await width(page, "Volume");
      const notes = await width(page, "Notes");
      await grid.evaluate((element) => { element.scrollTop = 900; });
      await cell(page, 35, 3).click();
      await expect(cell(page, 35, 3)).toHaveClass(/active-cell/);
      await grid.evaluate((element) => { (element as HTMLElement & { mark?: boolean }).mark = true; });

      // Hide the column before the selected one through code, so focus isn't moved by the test.
      const toggle = (name: string) => page.getByRole("checkbox", { name, exact: true }).evaluate((element: HTMLElement) => element.click());
      await toggle("well");
      await expect(header(page, "Well")).toHaveCount(0);
      await expect(cell(page, 35, 2)).toHaveClass(/active-cell/);
      await expect(cell(page, 35, 2)).toContainText("44");
      expect(await width(page, "Volume")).toBe(volume);
      expect(await width(page, "Notes")).toBe(notes);
      expect(await focusInGrid(page)).toBe(true);
      expect(await grid.evaluate((element) => element.scrollTop)).toBe(900);
      expect(await grid.evaluate((element) => (element as HTMLElement & { mark?: boolean }).mark)).toBe(true);

      await toggle("well");
      await expect(cell(page, 35, 3)).toHaveClass(/active-cell/);
      expect(await width(page, "Well")).toBe(90);

      await page.getByRole("button", { name: "Reverse columns" }).evaluate((element: HTMLElement) => element.click());
      await expect(cell(page, 35, 4)).toHaveClass(/active-cell/);
      expect(await width(page, "Volume")).toBe(volume);
      expect(await focusInGrid(page)).toBe(true);

      // The keyboard carries on from the moved cell, and the resize undoes on the moved column.
      await page.keyboard.press("ArrowDown");
      await expect(cell(page, 36, 4)).toHaveClass(/active-cell/);
      await page.keyboard.press("ControlOrMeta+z");
      await expect.poll(() => width(page, "Volume")).toBe(160);
    });

    test("an open editor follows its column, and closes unsaved when that column goes", async ({ page }) => {
      const click = (name: string) => page.getByRole("checkbox", { name, exact: true }).evaluate((element: HTMLElement) => element.click());
      await cell(page, 1, 5).dblclick();
      await page.keyboard.type("draft");
      await click("well");
      await expect(page.locator(".cell-editor")).toHaveValue("draft");
      await page.keyboard.press("Enter");
      await expect(cell(page, 1, 4)).toContainText("draft");

      await cell(page, 2, 4).dblclick();
      await page.keyboard.type("lost");
      await click("notes");
      await expect(page.locator(".cell-editor")).toHaveCount(0);
      expect(await focusInGrid(page)).toBe(true);
      await expect(page.getByRole("grid")).not.toContainText("lost");

      // The last cell in a row is unmounted when a column goes; the keyboard still works.
      await cell(page, 3, 4).click();
      await click("sample");
      expect(await focusInGrid(page)).toBe(true);
      await page.keyboard.press("ArrowDown");
      await expect(cell(page, 4, 3)).toHaveClass(/active-cell/);
    });

    test("applies a new width from the host, within limits, and fits auto columns to their text", async ({ page }) => {
      await page.getByRole("button", { name: "Widen well" }).click();
      await expect.poll(() => width(page, "Well")).toBe(130);

      const clipped = () => cell(page, 4, 5).locator("span").first().evaluate((element) => element.scrollWidth > element.clientWidth);
      expect(await clipped()).toBe(false);
      const before = await width(page, "Notes");
      await cell(page, 4, 5).dblclick();
      await page.locator(".cell-editor").fill("Diluted twice before loading it");
      await page.keyboard.press("Enter");
      await expect.poll(() => width(page, "Notes")).toBeGreaterThan(before);
      expect(await clipped()).toBe(false);
      // One undo takes back the edit: fitting added no step of its own.
      await page.keyboard.press("ControlOrMeta+z");
      await expect(cell(page, 4, 5)).toHaveText("Diluted twice before loading");
      await expect.poll(() => width(page, "Notes")).toBe(before);

      await cell(page, 5, 5).dblclick();
      await page.locator(".cell-editor").fill("W".repeat(80));
      await page.keyboard.press("Enter");
      await expect.poll(() => width(page, "Notes")).toBe(300);
    });

    test("ticks with a click, Space and Shift+click, as single undo steps", async ({ page }) => {
      await expect(box(page, 2)).toHaveAttribute("aria-checked", "true");
      await expect(box(page, 1)).toHaveAccessibleName("Passed, not set");
      await box(page, 1).click();
      await expect(box(page, 1)).toHaveAttribute("aria-checked", "true");
      await expect(page.locator(".grid-announcer")).toContainText("D1 ticked");
      await expect(page.locator(".cell-editor")).toHaveCount(0);

      await box(page, 8).click({ modifiers: ["Shift"] });
      for (let row = 1; row <= 8; row++) await expect(box(page, row)).toHaveAttribute("aria-checked", "true");
      await expect(box(page, 9)).toHaveAttribute("aria-checked", "false");
      await page.keyboard.press("ControlOrMeta+z");
      await expect(box(page, 3)).toHaveAccessibleName("Passed");
      await expect(box(page, 3)).toHaveAttribute("aria-checked", "false");
      await expect(box(page, 8)).toHaveAccessibleName("Passed, not set");

      // Selecting beside the box and pressing Space does the same, for every cell selected.
      await cell(page, 10, 3).click();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Space");
      await expect(box(page, 10)).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("Space");
      await expect(box(page, 10)).toHaveAttribute("aria-checked", "false");
      await page.keyboard.press("Shift+ArrowDown");
      await page.keyboard.press("Shift+ArrowDown");
      await page.keyboard.press("Space");
      for (const row of [10, 11, 12]) await expect(box(page, row)).toHaveAttribute("aria-checked", "true");

      // Delete goes back to nothing recorded.
      await page.keyboard.press("Delete");
      await expect(box(page, 10)).toHaveAccessibleName("Passed, not set");
    });

    test("read-only checkboxes show their value and don't change; blanks and spare rows have none", async ({ page }) => {
      const locked = box(page, 2, 6);
      await expect(locked).toHaveAttribute("aria-readonly", "true");
      await locked.click();
      await page.keyboard.press("Space");
      await expect(locked).toHaveAttribute("aria-checked", "true");
      await expect(box(page, 1, 6)).toHaveCount(0);
      await page.getByRole("grid").evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await expect(box(page, 60)).toHaveCount(1);
      await expect(box(page, 61)).toHaveCount(0);
    });

    test("the fill handle continues the host's series and stops at its end", async ({ page }) => {
      await cell(page, 1, 1).click();
      await cell(page, 2, 1).click({ modifiers: ["Shift"] });
      const handle = await page.getByRole("button", { name: "Fill selection" }).boundingBox();
      const target = await cell(page, 10, 1).boundingBox();
      if (!handle || !target) throw new Error("no fill handle");
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x + 20, target.y + 10, { steps: 6 });
      await page.mouse.up();
      await expect(cell(page, 3, 1)).toHaveText("C1");
      await expect(cell(page, 8, 1)).toHaveText("H1");
      await expect(cell(page, 10, 1)).toHaveText("B2");

      await cell(page, 11, 1).dblclick();
      await page.locator(".cell-editor").fill("G12");
      await page.keyboard.press("Enter");
      await cell(page, 11, 1).click();
      await page.getByRole("button", { name: "Fill selection" }).dblclick();
      await expect(cell(page, 12, 1)).toHaveText("H12");
      await expect(cell(page, 13, 1)).toHaveText("");
    });
  });
}

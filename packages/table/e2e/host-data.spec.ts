import { expect, test, type Page } from "@playwright/test";

const columnNumber = (letter: string) => letter.charCodeAt(0) - 64;
/** A cell by its displayed position, e.g. "B2". */
const cell = (page: Page, address: string) =>
  page.locator(`.grid-cell[aria-colindex="${columnNumber(address)}"][aria-rowindex="${address.slice(1)}"]`);
/** The values a column shows, top to bottom. */
const column = (page: Page, letter: string) => page.locator(`.grid-cell[aria-colindex="${columnNumber(letter)}"]`).evaluateAll((cells) =>
  cells.filter((element) => element.textContent)
    .sort((a, b) => Number(a.getAttribute("aria-rowindex")) - Number(b.getAttribute("aria-rowindex")))
    .map((element) => element.textContent));
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const edit = async (page: Page, address: string, value: string) => {
  await cell(page, address).dblclick();
  const editor = page.locator(".cell-editor");
  await editor.fill(value);
  await editor.press("Enter");
  await expect(editor).toHaveCount(0);
};
const focusGrid = (page: Page) => page.getByRole("grid").focus();

test.beforeEach(async ({ page }) => {
  await page.goto("/host-data", { waitUntil: "domcontentloaded" });
  await expect(cell(page, "A1")).toContainText("Plasmid");
});

test("undo and redo follow the record after the host adds and removes rows", async ({ page }) => {
  await edit(page, "B2", "11");
  await expect(page.getByTestId("last-change")).toHaveText("edit: s2.volume=11");
  await press(page, "Add row on top");
  await expect.poll(() => column(page, "B")).toEqual(["5", "30", "11", "20", "40"]);

  await focusGrid(page);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("last-change")).toHaveText("undo: s2.volume=10");
  await expect.poll(() => column(page, "B")).toEqual(["5", "30", "10", "20", "40"]);

  await press(page, "Remove first row");
  await press(page, "Remove first row");
  await focusGrid(page);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("last-change")).toHaveText("redo: s2.volume=11");
  await expect.poll(() => column(page, "B")).toEqual(["11", "20", "40"]);
});

test("undo passes over an edit whose record the host removed", async ({ page }) => {
  await edit(page, "B3", "21");
  await edit(page, "B1", "31");
  await press(page, "Remove first row");
  await focusGrid(page);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("last-change")).toHaveText("undo: s3.volume=20");
  await expect.poll(() => column(page, "B")).toEqual(["10", "20", "40"]);
});

test("a refused edit shows the old value and leaves nothing to undo", async ({ page }) => {
  await edit(page, "B1", "31");
  await edit(page, "B2", "-4");
  await expect(cell(page, "B2")).toHaveText("10");
  await focusGrid(page);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("last-change")).toHaveText("undo: s1.volume=30");
});

test("undo of a typed new row follows it once the host has given it an id", async ({ page }) => {
  await page.locator(".append-row").click();
  await page.keyboard.type("Typed");
  await page.keyboard.press("Enter");
  await expect(cell(page, "A5")).toHaveText("Typed");
  await press(page, "Add row on top");
  await expect(cell(page, "A6")).toHaveText("Typed");
  await focusGrid(page);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("last-change")).toHaveText("undo: new1.name=");
  await expect(cell(page, "A5")).toHaveText("Control");
});

test("an open editor and the selection stay with their record when rows move", async ({ page }) => {
  await cell(page, "B2").dblclick();
  await page.locator(".cell-editor").fill("77");
  // The host changes its rows without the grid losing focus, as a live update would.
  await page.getByRole("button", { name: "Add row on top" }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(cell(page, "A1")).toHaveText("Added above");
  await expect(page.locator(".cell-editor")).toHaveAttribute("aria-label", "Edit B3");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("last-change")).toHaveText("edit: s2.volume=77");
  await expect.poll(() => column(page, "B")).toEqual(["5", "30", "77", "20", "40"]);
  // Enter moved on to the row below the edited record.
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("last-change")).toHaveText("clear: s3.volume=");
});

test("removing the record being edited drops the draft", async ({ page }) => {
  await cell(page, "B1").dblclick();
  await page.locator(".cell-editor").fill("77");
  await page.getByRole("button", { name: "Remove first row" }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator(".cell-editor")).toHaveCount(0);
  await expect(page.getByTestId("last-change")).toHaveText("none");
  await expect.poll(() => column(page, "B")).toEqual(["10", "20", "40"]);
});

test("sorted rows hold still while editing and sort again when asked", async ({ page }) => {
  const shown = page.getByTestId("shown-rows");
  await expect(shown).toHaveText("s1 s2 s3 s4");
  await press(page, "Sort volume");
  await expect(shown).toHaveText("s2 s3 s1 s4");

  await edit(page, "B1", "99");
  await expect.poll(() => column(page, "B")).toEqual(["99", "20", "30", "40"]);
  await expect(shown).toHaveText("s2 s3 s1 s4");

  await press(page, "Sort again");
  await expect(shown).toHaveText("s3 s1 s4 s2");
  await expect.poll(() => column(page, "B")).toEqual(["20", "30", "40", "99"]);

  await edit(page, "B3", "500");
  await expect(shown).toHaveText("s3 s1 s4 s2");
  await press(page, "Add row on top");
  await expect(shown).toHaveText("new1 s3 s1 s2 s4");
});

test("a filtered row stays while it is edited out of the filter", async ({ page }) => {
  const shown = page.getByTestId("shown-rows");
  await page.getByRole("columnheader", { name: "C Status" }).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Status column menu" });
  await menu.getByLabel("Filter value").fill("Ready");
  await menu.getByRole("button", { name: "Apply" }).click();
  await expect(shown).toHaveText("s1 s2");
  await page.keyboard.press("Escape");
  await edit(page, "C1", "Draft");
  await expect(cell(page, "C1")).toHaveText("Draft");
  await expect(shown).toHaveText("s1 s2");
  await press(page, "Sort again");
  await expect(shown).toHaveText("s2");
});

test("live view updates, the default, still sort after every edit", async ({ page }) => {
  await page.goto("/host-data?view=live", { waitUntil: "domcontentloaded" });
  const shown = page.getByTestId("shown-rows");
  await press(page, "Sort volume");
  await expect(shown).toHaveText("s2 s3 s1 s4");
  await edit(page, "B1", "99");
  await expect(shown).toHaveText("s3 s1 s4 s2");
});

test("a pasted block reaches the host as one change", async ({ page }) => {
  await cell(page, "A1").click();
  await page.getByRole("grid").evaluate((grid) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "One\t1\nTwo\t2");
    // Firefox empties the data of a ClipboardEvent made by a script, so attach it to a plain event.
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: clipboardData });
    grid.dispatchEvent(paste);
  });
  await expect(page.getByTestId("last-change")).toHaveText("paste: s1.name=One, s1.volume=1, s2.name=Two, s2.volume=2");
  await focusGrid(page);
  await page.keyboard.press("Control+z");
  await expect.poll(() => column(page, "A")).toEqual(["Plasmid", "Buffer", "Lysate", "Control"]);
});

test("formulas follow the cells the host passes in", async ({ page }) => {
  await edit(page, "A2", "=B1*2");
  await expect(cell(page, "A2")).toHaveText("60");
  await edit(page, "B1", "7");
  await expect(cell(page, "A2")).toHaveText("14");
  await press(page, "Remove first row");
  await expect(cell(page, "A1")).toHaveText("20");
});

test("a new row typed while sorted is kept, and undo finds it wherever it sorts", async ({ page }) => {
  const shown = page.getByTestId("shown-rows");
  await press(page, "Sort volume");
  await expect(shown).toHaveText("s2 s3 s1 s4");
  await page.locator(".append-row").click();
  await page.keyboard.type("Typed");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("last-change")).toHaveText("edit: new row.name=Typed");
  await expect(shown).toHaveText("new1 s2 s3 s1 s4");
  await expect(cell(page, "A1")).toHaveText("Typed");
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("last-change")).toHaveText("undo: new1.name=");
});

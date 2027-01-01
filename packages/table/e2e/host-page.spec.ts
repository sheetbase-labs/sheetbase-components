import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, name: string) => {
  await page.goto(`/e2e/host.html?case=${name}`);
  await expect(page.getByRole("grid")).toBeVisible();
};
const cell = (page: Page, row: number, column: number) => page.locator(`.grid-cell[aria-rowindex="${row}"][aria-colindex="${column}"]`);
const paste = (page: Page, text: string) => page.getByRole("grid").evaluate((grid, value) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", value);
  // Firefox empties the data of a ClipboardEvent made by a script, so attach it to a plain event.
  grid.dispatchEvent(Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData }));
}, text);

test("the stylesheet leaves the host's page alone", async ({ page }) => {
  await open(page, "options");
  const look = await page.evaluate(() => {
    const style = (selector: string) => getComputedStyle(document.querySelector(selector) as Element);
    return {
      margin: style("body").marginTop,
      minWidth: style("body").minWidth,
      font: style("h1").fontFamily,
      background: style("html").backgroundColor,
      button: style("#host-button").borderTopStyle,
      boxSizing: style("h1").boxSizing,
      toolbar: style(".toolbar").display,
      gridBoxSizing: style(".grid-cell").boxSizing,
    };
  });
  expect(look).toEqual({
    margin: "24px",
    minWidth: "0px",
    font: "Georgia, serif",
    background: "rgba(0, 0, 0, 0)",
    button: "outset",
    boxSizing: "content-box",
    toolbar: "block",
    gridBoxSizing: "border-box",
  });
});

for (const name of ["options", "optionsLow", "optionsDialog"]) {
  test(`an option list is whole and clickable outside a short grid (${name})`, async ({ page }) => {
    await open(page, name);
    await cell(page, 2, 2).locator(".cell-options-toggle").click();
    const list = page.getByRole("listbox");
    await expect(list).toBeVisible();
    // Every option is on top of whatever surrounds it, not cut off by the grid or the dialog.
    const reachable = await list.getByRole("option").evaluateAll((options) => options.map((option) => {
      const box = option.getBoundingClientRect();
      return option.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    }));
    expect(reachable).toEqual([true, true, true, true, true]);
    const gap = await list.evaluate((panel) => {
      const editor = document.querySelector(".cell-editor")?.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      return editor ? Math.min(Math.abs(box.top - editor.bottom), Math.abs(editor.top - box.bottom)) : -1;
    });
    expect(gap).toBeLessThan(6);
    await list.getByRole("option", { name: "Failed" }).click();
    await expect(cell(page, 2, 2)).toHaveText("Failed");
    await expect(list).toHaveCount(0);
  });
}

test("several options can be ticked before they are applied", async ({ page }) => {
  await open(page, "options");
  await cell(page, 1, 3).locator(".cell-options-toggle").click();
  const list = page.getByRole("group", { name: "Choose values" });
  await list.getByText("Protein").click();
  await list.getByText("RNA").click();
  await list.getByText("DNA").click();
  await list.getByRole("button", { name: "Apply" }).click();
  await expect(cell(page, 1, 3)).toHaveText("Protein, RNA");
});

test("only cells that can be edited show the arrow", async ({ page }) => {
  await open(page, "options");
  await expect(cell(page, 1, 1).locator(".cell-options-toggle")).toHaveCount(0);
  await expect(cell(page, 1, 2).locator(".cell-options-toggle")).toBeVisible();
  await expect(cell(page, 1, 4).locator(".cell-options-toggle")).toHaveCount(0);
});

test("a refused value says why, whole, beside a short grid", async ({ page }) => {
  await open(page, "options");
  await cell(page, 2, 2).click();
  await page.keyboard.type("Nope");
  await page.keyboard.press("Enter");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Choose one of");
  expect(await alert.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(box.left + 5, box.top + 5)) && node.contains(document.elementFromPoint(box.right - 5, box.bottom - 5));
  })).toBe(true);
});

test("a column that fits its text leaves room for the arrow", async ({ page }) => {
  await open(page, "optionsFit");
  const status = cell(page, 1, 2);
  await expect(status).toHaveText("Waiting for the instrument");
  const gap = () => status.evaluate((node) => {
    const text = document.createRange();
    text.selectNodeContents(node.lastElementChild as Element);
    return (node.querySelector(".cell-options-toggle svg") as Element).getBoundingClientRect().left - text.getBoundingClientRect().right;
  });
  await expect.poll(gap).toBeGreaterThan(0);
  expect(await gap()).toBeLessThan(30);
});

test("paste starts at the top left of the selection, whichever way it was made", async ({ page }) => {
  await open(page, "paste");
  await cell(page, 2, 2).click();
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("Shift+ArrowDown");
  await paste(page, "a\tb\nc\td");
  await expect(cell(page, 2, 2)).toHaveText("a");
  await expect(cell(page, 3, 3)).toHaveText("d");
  await expect(cell(page, 5, 2)).toHaveText("5-2");

  await cell(page, 9, 3).click();
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowLeft");
  await paste(page, "e\tf");
  await expect(cell(page, 8, 2)).toHaveText("e");
  await expect(cell(page, 8, 3)).toHaveText("f");
});

test("pasting something without text, such as a picture, leaves the cells alone", async ({ page }) => {
  await open(page, "paste");
  await cell(page, 2, 2).click();
  await page.keyboard.press("Shift+ArrowDown");
  await paste(page, "");
  await paste(page, "x");
  await expect(cell(page, 2, 2)).toHaveText("x");
  expect(await page.evaluate(() => window.events)).toEqual(["paste:2"]);
});

test("one pasted value fills the selection as one undoable change", async ({ page }) => {
  await open(page, "paste");
  await cell(page, 2, 2).click();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await paste(page, "same\n");
  for (const row of [2, 3, 4]) for (const column of [2, 3]) await expect(cell(page, row, column)).toHaveText("same");
  await expect(cell(page, 5, 2)).toHaveText("5-2");
  await expect(cell(page, 2, 4)).toHaveText("2-4");
  expect(await page.evaluate(() => window.events)).toEqual(["paste:6"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cell(page, 4, 3)).toHaveText("4-3");
});

test("headers cover what scrolls under them", async ({ page }) => {
  await open(page, "groups");
  await page.getByRole("grid").evaluate((grid) => { grid.scrollTop = 40; });
  const classAt = (x: number, y: number) => page.getByRole("grid").evaluate((grid, [dx, dy]) => {
    const box = grid.getBoundingClientRect();
    return (document.elementFromPoint(box.left + dx, box.top + dy) as HTMLElement).className;
  }, [x, y]);
  // Columns C and D have no group: the strip above their headers is header, not rows.
  await expect.poll(() => classAt(50 + 170 * 2 + 40, 8)).toContain("column-group-band");
  // Scrolled sideways, the frozen header and its group stay on top.
  await page.getByRole("grid").evaluate((grid) => { grid.scrollLeft = 600; });
  await expect(page.locator(".column-header.frozen-column")).toHaveCount(1);
  const frozen = () => page.evaluate(() => {
    const grid = document.querySelector(".spreadsheet")?.getBoundingClientRect() as DOMRect;
    const at = (x: number, y: number) => (document.elementFromPoint(grid.left + x, grid.top + y)?.closest(".column-header, .column-group-header") as HTMLElement | null)?.innerText;
    return [60, 130, 200].flatMap((x) => [at(x, 8), at(x, 32)?.slice(0, 1)]);
  });
  await expect.poll(frozen).toEqual(["Sample", "A", "Sample", "A", "Sample", "A"]);
});

test("menu text can be read", async ({ page }) => {
  await open(page, "groups");
  await page.getByRole("columnheader").first().click({ button: "right" });
  const item = page.getByRole("button", { name: "Host action" });
  await expect(item).toBeVisible();
  await expect(item).toHaveCSS("color", "rgb(36, 36, 36)");
});

test("an automatic height shows every row and leaves the wheel to the page", async ({ page, browserName }) => {
  await open(page, "auto");
  const grid = page.getByRole("grid");
  const size = await grid.evaluate((node) => ({ inner: node.clientHeight, content: node.scrollHeight, wide: node.scrollWidth > node.clientWidth }));
  expect(size).toEqual({ inner: 31 + 6 * 31, content: 31 + 6 * 31, wide: true });
  await expect(page.locator(".grid-cell[aria-colindex='1']")).toHaveCount(6);
  await cell(page, 3, 2).hover();
  await page.mouse.wheel(0, 300);
  if (browserName === "chromium") await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
});

test("a custom editor says where to go next", async ({ page }) => {
  await open(page, "next");
  const editor = page.getByLabel("Next editor");
  await cell(page, 1, 1).dblclick();
  await editor.fill("one");
  await editor.press("Enter");
  await expect(editor).toHaveValue("2-1");
  await expect(editor).toBeFocused();
  await editor.fill("two");
  await editor.press("Tab");
  await expect(editor).toHaveCount(0);
  await expect(cell(page, 1, 1)).toHaveText("one");
  await expect(cell(page, 2, 1)).toHaveText("two");
  await expect(cell(page, 2, 2)).toHaveClass(/active-cell/);
  // The last row has nothing below it: the value is saved and the edit ends.
  await cell(page, 3, 1).dblclick();
  await editor.fill("three");
  await editor.press("Enter");
  await expect(editor).toHaveCount(0);
  await expect(cell(page, 3, 1)).toHaveText("three");
});

test("rows can be left to the host without binding the grid", async ({ page }) => {
  await open(page, "hostRows");
  await page.getByRole("rowheader", { name: "2" }).click({ button: "right" });
  await page.getByRole("button", { name: "Delete row" }).click();
  await page.getByRole("rowheader", { name: "3" }).click({ button: "right" });
  await page.getByRole("button", { name: "Insert before" }).click();
  expect(await page.evaluate(() => window.events)).toEqual(["remove:1:1", "insert:2:1"]);
  await expect(cell(page, 2, 1)).toHaveText("2-1");
});

import type { FrameLocator, Locator, Page } from "@playwright/test";
import { test as base, expect } from "@playwright/test";

/** Reads the workspace the way a person does, whatever draws the pages. */
export class Workspace {
  constructor(readonly page: Page) {}

  /** Every pane on screen. */
  get panes() {
    return this.page.locator(".mx-pane:visible");
  }

  pane(title: string) {
    return this.page.getByRole("region", { name: title, exact: true });
  }

  get focused() {
    return this.page.locator(".mx-pane[data-focused]:visible");
  }

  /** The page inside a pane: in the app's document, or in an iframe. */
  async inside(pane: Locator): Promise<Locator | FrameLocator> {
    await expect(pane.locator(".mx-page > *").first()).toBeAttached();

    if ((await pane.locator("iframe").count()) === 0) return pane.locator(".mx-page");
    await expect(pane.locator("iframe")).toHaveAttribute("aria-busy", "false");

    return pane.frameLocator("iframe");
  }

  async open(path: string) {
    await this.page.goto(path);
    await expect(this.focused).toBeVisible();
  }

  /** Opens the first link with this text in a pane beside it. */
  async beside(from: Locator, link: string) {
    const before = await this.panes.count();
    const inside = await this.inside(from);
    await inside
      .getByRole("link", { name: link })
      .first()
      .click({ modifiers: ["Alt"] });
    await expect(this.panes).toHaveCount(before + 1);
    await expect(this.pane(link)).toBeVisible();
    const opened = await this.inside(this.pane(link));
    await expect(opened.getByRole("heading", { level: 1 })).toHaveText(link);
  }

  async write(pane: Locator, words: string) {
    const inside = await this.inside(pane);
    await inside.getByLabel("Remark").fill(words);
  }

  async menu(pane: Locator, item: string) {
    await pane.getByRole("button", { name: /^More actions/ }).click();
    await this.page.getByRole("menuitem", { name: item }).click();
  }

  path() {
    const url = new URL(this.page.url());

    return url.pathname + url.search;
  }

  async expectPath(path: string) {
    await expect.poll(() => this.path()).toBe(path);
  }
}

export const test = base.extend<{ workspace: Workspace }>({
  workspace: async ({ page }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    await use(new Workspace(page));
    // Hydration mismatches and React warnings count as failures.
    expect(problems).toEqual([]);
  },
});

export { expect };

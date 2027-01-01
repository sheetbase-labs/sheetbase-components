import { readdirSync, readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { scopeSelector, scopeTableCss } from "../../scripts/scope-css";

const inScope = ":where(.sheetbase-scope, .sheetbase-scope *)";

describe("the table's stylesheet", () => {
  it("limits each selector, before a pseudo-element, without splitting inside brackets", () => {
    expect(scopeSelector("button")).toBe(`button${inScope}`);
    expect(scopeSelector(".a:is(.b, .c) > i, .d::after")).toBe(`.a:is(.b, .c) > i${inScope}, .d${inScope}::after`);
  });

  it("has no rule that reaches the host's page", async () => {
    const folder = new URL("./styles/", import.meta.url);
    for (const name of readdirSync(folder)) {
      const file = new URL(name, folder);
      const from = `/repo/packages/table/src/ui/styles/${name}`;
      const { root } = await postcss([scopeTableCss()]).process(readFileSync(file, "utf8"), { from });
      root.walkRules((rule) => {
        if (rule.parent?.type === "atrule" && "name" in rule.parent && rule.parent.name === "keyframes") return;
        // A page-level selector could never match inside the scope: it is a rule that does nothing.
        expect(rule.selector).not.toMatch(/(^|,\s*)(:root|html|body)\b/);
        for (const selector of rule.selectors) expect(selector).toContain(inScope);
      });
    }
  });
});

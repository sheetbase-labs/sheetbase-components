import type { Plugin, Rule } from "postcss";

/**
 * Keeps the table's stylesheet inside the component. Every selector in
 * `src/ui/styles` gets a condition that it, or something around it, is a
 * `.sheetbase-scope`, so class names as plain as `.toolbar` and resets such as
 * `button { border: 0 }` never reach the host's page.
 *
 * The condition sits in `:where()`, which adds no specificity: a host's own
 * overrides weigh the same as before. Done at build time so the source stays
 * plain and a new rule can't be left out.
 */
const SCOPE = ":where(.sheetbase-scope, .sheetbase-scope *)";

/** Splits on `separator` outside brackets, parentheses and strings. */
function splitTopLevel(selector: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index];
    if (quote) { if (char === quote) quote = ""; continue; }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (char === separator && depth === 0) { parts.push(selector.slice(start, index)); start = index + 1; }
  }
  parts.push(selector.slice(start));
  return parts;
}

/** The selector list, each one limited to the scope. */
export function scopeSelector(selector: string): string {
  return splitTopLevel(selector, ",").map((part) => {
    const trimmed = part.trim();
    // A pseudo-element ends the selector, so the condition goes before it.
    const pseudo = trimmed.indexOf("::");
    return pseudo < 0 ? `${trimmed}${SCOPE}` : `${trimmed.slice(0, pseudo)}${SCOPE}${trimmed.slice(pseudo)}`;
  }).join(", ");
}

/** PostCSS plugin; touches only the table's own stylesheets. */
export function scopeTableCss(): Plugin {
  const done = new WeakSet<Rule>();
  return {
    postcssPlugin: "sheetbase-scope-table-css",
    Rule(rule) {
      if (done.has(rule)) return;
      const file = (rule.source?.input.file ?? "").replaceAll("\\", "/");
      if (!/\/table\/src\/ui\/styles(\/[^/]+)?\.css$/.test(file)) return;
      if (rule.parent?.type === "atrule" && "name" in rule.parent && /keyframes$/i.test(String(rule.parent.name))) return;
      done.add(rule);
      rule.selector = scopeSelector(rule.selector);
    },
  };
}

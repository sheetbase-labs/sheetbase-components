import { sourceBadgeLabel, type ColumnSource } from "./source-badge";

/**
 * Real-text column measuring. Values are ranked with a canvas (fast, no
 * layout) and the widest few are laid out in a hidden cell, so the result
 * includes the theme's font, padding and digit style.
 */

export type MeasuredText = Readonly<{ text: string; bold?: boolean }>;

export type ColumnContent = Readonly<{
  coordinate: string;
  label: string;
  source?: ColumnSource;
  sourceLabel?: string;
  computedMark?: string;
  sortable: boolean;
  /** Cells show the arrow that opens their list of options. */
  options?: boolean;
  /** Displayed cell texts. */
  values: Iterable<MeasuredText>;
}>;

/** How many of the widest values are laid out for the exact width. */
const LAID_OUT = 6;
/** Room for the sort control, which sits over the end of the header. */
const SORT_CONTROL = 22;

/** Width guess for a server render or a page that cannot lay text out. */
export function estimateColumnWidth(content: ColumnContent): number {
  let characters = content.label.length;
  for (const { text } of content.values) characters = Math.max(characters, longestLine(text));
  return characters * 8 + 28;
}

function longestLine(text: string): number {
  if (!text.includes("\n")) return text.length;
  return Math.max(...text.split("\n").map((line) => line.length));
}

function canvasContext(): CanvasRenderingContext2D | null {
  try {
    return document.createElement("canvas").getContext("2d");
  } catch {
    return null;
  }
}

/** The widest texts, longest first. Unique, and with no layout. */
function widestTexts(values: Iterable<MeasuredText>, width: (value: MeasuredText) => number): MeasuredText[] {
  const best: { value: MeasuredText; width: number }[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (value.text === "") continue;
    const key = value.bold ? `b${value.text}` : `n${value.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const measured = width(value);
    if (best.length === LAID_OUT && measured <= best[LAID_OUT - 1].width) continue;
    const at = best.findIndex((entry) => measured > entry.width);
    best.splice(at < 0 ? best.length : at, 0, { value, width: measured });
    if (best.length > LAID_OUT) best.pop();
  }
  return best.map((entry) => entry.value);
}

function element(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function headerProbe(content: ColumnContent): HTMLElement {
  const header = element("div", "column-header");
  header.append(element("span", "column-coordinate", content.coordinate));
  const heading = element("span", "column-heading");
  heading.append(element("span", "column-name", content.label));
  if (content.source) {
    const badge = element("span", `src ${content.source}`);
    const icon = element("span", "");
    icon.style.cssText = "flex:0 0 auto;width:10px;height:10px";
    badge.append(icon);
    const label = sourceBadgeLabel(content.source, content.sourceLabel);
    if (label) badge.append(element("span", "src-label", label));
    heading.append(badge);
  }
  header.append(heading);
  if (content.computedMark) header.append(element("span", "fx column-fx", content.computedMark));
  // A selected header is bolder; reserving for it stops the name clipping on click.
  header.style.fontWeight = "600";
  return header;
}

/**
 * Natural width of each column: its header or its widest value, whichever is
 * wider. `host` is the grid canvas, so every theme rule on a cell applies.
 */
export function measureColumnWidths(host: HTMLElement | null, contents: readonly ColumnContent[]): number[] {
  if (!host || typeof document === "undefined") return contents.map(estimateColumnWidth);
  const box = element("div", "");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none";
  const layOut = (node: HTMLElement) => {
    Object.assign(node.style, { width: "max-content", maxWidth: "none", left: "0", top: "0" });
    box.append(node);
    return node;
  };
  const sample = layOut(element("div", "grid-cell", "0"));
  host.append(box);
  try {
    const style = getComputedStyle(sample);
    const context = canvasContext();
    const fontOf = (bold?: boolean) => `${style.fontStyle} ${bold ? 600 : style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    let font = "";
    const textWidth = ({ text, bold }: MeasuredText) => {
      if (!context) return longestLine(text);
      const wanted = fontOf(bold);
      if (wanted !== font) { context.font = wanted; font = wanted; }
      return text.includes("\n") ? Math.max(...text.split("\n").map((line) => context.measureText(line).width)) : context.measureText(text).width;
    };
    const probes = contents.map((content) => {
      const cells = widestTexts(content.values, textWidth).map((value) => {
        const cell = element("div", content.options ? "grid-cell has-options" : "grid-cell");
        const span = element("span", value.text.includes("\n") ? "multiline" : "", value.text);
        if (value.bold) cell.style.fontWeight = "600";
        cell.append(span);
        return layOut(cell);
      });
      return { header: layOut(headerProbe(content)), cells, content };
    });
    return probes.map(({ header, cells, content }) => {
      if (header.offsetWidth === 0) return estimateColumnWidth(content);
      // `offsetWidth` rounds to the nearest pixel; one more keeps the last glyph.
      return Math.max(header.offsetWidth + (content.sortable ? SORT_CONTROL : 0), ...cells.map((cell) => cell.offsetWidth)) + 1;
    });
  } finally {
    box.remove();
  }
}

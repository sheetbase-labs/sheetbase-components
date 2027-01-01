/**
 * Column layout maths: the initial display order for a host-supplied column
 * list, and the width distribution that stretches columns to the viewport.
 *
 * Both are pure so the layout decisions are unit-testable without a DOM; the
 * component only measures the container and renders the result.
 */

/** How slack container width is distributed across columns. */
export type ColumnStretch = "none" | "last" | "all";

/**
 * Order `columns` by the stable ids in `order` — the initial display order a
 * host persists. Ids missing from `columns` are dropped, duplicates are
 * ignored, and columns not named by `order` keep their relative order after the
 * ordered ones. An empty/absent `order` returns the input order unchanged.
 *
 * The grid itself is positional (`fieldIds[i]`, `datasetHeader.fields[].column`
 * and cell addresses all index the same column), so the display order is
 * expressed by the array the host builds; this helper applies a saved order
 * without re-deriving the mapping.
 */
export function orderColumnsById<T extends { id: string }>(
  columns: readonly T[],
  order?: readonly string[],
): T[] {
  if (!order || order.length === 0) return [...columns];
  const byId = new Map(columns.map((column) => [column.id, column] as const));
  const ordered: T[] = [];
  const used = new Set<string>();
  for (const id of order) {
    if (used.has(id)) continue;
    const column = byId.get(id);
    if (!column) continue;
    used.add(id);
    ordered.push(column);
  }
  for (const column of columns) {
    if (!used.has(column.id)) ordered.push(column);
  }
  return ordered;
}

/**
 * Distribute `available` px of column space across `widths`.
 *
 * `"none"` returns the configured widths untouched; `"last"` gives the whole
 * slack to the last visible column; `"all"` shares it equally across visible
 * columns. Hidden columns (`width === 0`) stay hidden. When the columns already
 * overflow `available` (or nothing is available), the configured widths win —
 * stretching never shrinks a column below its configured width, nor takes it
 * past its `maxWidths` entry: what a full column cannot take goes to the others.
 */
export function stretchColumnWidths(
  widths: readonly number[],
  available: number,
  mode: ColumnStretch,
  maxWidths: readonly (number | undefined)[] = [],
): number[] {
  const next = [...widths];
  if (mode === "none" || widths.length === 0 || !(available > 0)) return next;
  let slack = available - widths.reduce((sum, width) => sum + width, 0);
  const room = (index: number) => Math.max(0, (maxWidths[index] ?? Number.POSITIVE_INFINITY) - next[index]);
  let open = next.flatMap((width, index) => width > 0 && room(index) > 0 ? [index] : []);
  while (slack > 0.01 && open.length > 0) {
    const takers = mode === "last" ? open.slice(-1) : open;
    const each = slack / takers.length;
    for (const index of takers) {
      const taken = Math.min(each, room(index));
      next[index] += taken;
      slack -= taken;
    }
    open = open.filter((index) => room(index) > 0);
  }
  return next;
}

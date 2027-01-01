/**
 * A host that owns its rows, for `host-controls.spec.ts`. `?menus=custom` picks
 * the menus' items, `?menus=off` turns them off, `?sort=desc` sorts locally.
 * `window.host` records what the grid told it.
 */
import { useMemo, useReducer, useState } from "react";
import { createRoot } from "react-dom/client";
import "@sheetbase-labs/sheetbase-shared/theme.css";
import "../../src/ui/styles.css";
import type { DatasetQuery } from "../../src/data";
import { Spreadsheet, type SpreadsheetProps, type SpreadsheetSelectionChange } from "../../src/ui/Spreadsheet";

const params = new URLSearchParams(window.location.search);
const menus = params.get("menus");
const host = {
  selections: [] as SpreadsheetSelectionChange[],
  removed: [] as [number, number][],
  inserted: [] as [number, number][],
  picked: [] as unknown[],
};
Object.assign(window, { host });

const fields = ["name", "volume", "state"];
const initialData = new Map(Array.from({ length: 6 }, (_, row) => [
  [`A${row + 1}`, `Sample ${row + 1}`], [`B${row + 1}`, String((row * 7) % 5)], [`C${row + 1}`, "ready"],
] as [string, string][]).flat());

const custom: Partial<SpreadsheetProps> = {
  rowMenu: (items, { rows = [] }) => [
    ...items.filter((item) => item.id === "delete"),
    { id: "label", label: `Print ${rows.length} labels`, onSelect: (context) => host.picked.push(context) },
  ],
  columnMenu: (items) => items.filter((item) => item.id === "filter" || item.id === "auto-fit"),
};

function Host() {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  const [query, setQuery] = useState<DatasetQuery>(params.get("sort") ? { sort: [{ fieldId: "name", direction: "desc" }] } : {});
  const menuProps = useMemo<Partial<SpreadsheetProps>>(() => menus === "custom" ? custom : menus === "off" ? { rowMenu: false, columnMenu: false } : {}, []);
  return <div style={{ padding: 20 }}>
    <button type="button" id="outside">Outside</button>
    <button type="button" id="rerender" className="keeps" onClick={rerender}>Render again</button>
    <input aria-label="Cell note" className="keeps" />
    <Spreadsheet
      height={260}
      initialData={initialData}
      rowCount={6}
      columnCount={3}
      fieldIds={fields}
      // Rebuilt every render, as hosts do.
      datasetHeader={{ recordIdForRow: (row) => `rec-${row + 1}`, fields: fields.map((id, column) => ({ id, label: id, column })) }}
      query={query}
      onQueryChange={setQuery}
      keepSelectionWithin=".keeps"
      onSelectionChange={(selection) => { host.selections.push(selection); }}
      onRowsInserted={(row, count) => { host.inserted.push([row, count]); }}
      onRowsRemoved={(row, count) => { host.removed.push([row, count]); }}
      {...menuProps}
    />
  </div>;
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Host />);

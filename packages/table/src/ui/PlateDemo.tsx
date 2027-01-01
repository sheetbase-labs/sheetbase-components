import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cellKey, type FillValue } from "../grid/model";
import { Spreadsheet, type DatasetFieldHeader, type SpreadsheetHandle } from "./Spreadsheet";
import type { SpreadsheetColumn } from "./column-sizing";
import { parseAddress } from "../engine/coordinates";
import { useResolvedTheme } from "./presentation-state";

type PlateRow = Record<string, string>;

const plateRows: PlateRow[] = Array.from({ length: 60 }, (_, index) => ({
  well: index < 2 ? `${"AB"[index]}1` : "",
  sample: `SMP-${2084 + index}`,
  volume: String(10 + index),
  passed: index === 1 ? "true" : index === 2 ? "false" : "",
  notes: index === 3 ? "Diluted twice before loading" : "",
  locked: index % 2 ? "true" : "",
}));

/** Down the plate a column at a time: A1…H1, then A2, and no further than H12. */
const nextWell: FillValue = ({ previous, step, defaultValue }) => {
  const match = /^([A-H])(\d+)$/.exec(previous);
  if (!match) return defaultValue;
  const index = (Number(match[2]) - 1) * 8 + "ABCDEFGH".indexOf(match[1]) + Math.sign(step);
  return index < 0 || index >= 96 ? undefined : `${"ABCDEFGH"[index % 8]}${Math.floor(index / 8) + 1}`;
};

const allFields: readonly Omit<DatasetFieldHeader, "column">[] = [
  { id: "well", label: "Well", fillValue: nextWell },
  { id: "sample", label: "Sample" },
  { id: "volume", label: "Volume", dataType: "number", unit: "µL" },
  { id: "passed", label: "Passed", dataType: "boolean" },
  { id: "notes", label: "Notes" },
  { id: "locked", label: "Locked", dataType: "boolean", writable: false },
];

/**
 * An app that owns the rows and changes the columns of a mounted grid. The grid
 * keeps a copy of the cells, or with `?cells=host` shows the app's own.
 */
export function PlateDemo() {
  const theme = useResolvedTheme("system");
  const tableRef = useRef<SpreadsheetHandle>(null);
  const hosted = new URLSearchParams(window.location.search).get("cells") === "host";
  const [hostRows, setHostRows] = useState(plateRows);
  const rowsRef = useRef(plateRows);
  const [order, setOrder] = useState(() => allFields.map((field) => field.id));
  const [wellWidth, setWellWidth] = useState(90);
  const fields = useMemo(() => order.flatMap((id, column) => {
    const field = allFields.find((item) => item.id === id);
    return field ? [{ ...field, column }] : [];
  }), [order]);
  const cells = useCallback(() => new Map(rowsRef.current.flatMap((row, index) => order.map((id, column) =>
    [`${String.fromCharCode(65 + column)}${index + 1}`, { display: row[id], binding: { kind: "literal" as const, value: row[id] } }] as const))), [order]);
  const [initialData] = useState(() => new Map([...cells()].map(([address, cell]) => [address, cell.display])));
  const data = useMemo(() => hosted
    ? new Map(hostRows.flatMap((row, index) => order.map((id, column) => [cellKey({ row: index, column }), row[id]] as const)))
    : undefined, [hostRows, hosted, order]);
  useLayoutEffect(() => tableRef.current?.replaceData(cells()), [cells]);
  const columns: SpreadsheetColumn[] = [
    { id: "well", width: wellWidth, minWidth: 48 },
    { id: "sample", width: "auto" },
    { id: "volume", maxWidth: 160 },
    { id: "notes", width: "auto", maxWidth: 300 },
  ];
  const toggle = (id: string) => setOrder((current) => current.includes(id) ? current.filter((item) => item !== id) : allFields.flatMap((field) => field.id === id || current.includes(field.id) ? [field.id] : []));
  return <section className="table-layout" data-theme={theme} style={{ display: "grid", gridTemplateRows: "auto 1fr", height: 420 }}>
    <div role="toolbar" aria-label="Columns" style={{ display: "flex", flexWrap: "wrap", gap: 12, padding: 8 }}>
      {["well", "sample", "notes"].map((id) => <label key={id}><input type="checkbox" checked={order.includes(id)} onChange={() => toggle(id)} /> {id}</label>)}
      <button type="button" onClick={() => setOrder((current) => [...current].reverse())}>Reverse columns</button>
      <button type="button" onClick={() => setWellWidth((width) => width + 40)}>Widen well</button>
    </div>
    <Spreadsheet
      ref={tableRef}
      theme={theme}
      initialData={initialData}
      data={data}
      onCellsChange={(changes) => hosted && setHostRows((current) => {
        const next = current.map((row) => ({ ...row }));
        for (const { row, fieldId, next: value = "" } of changes) if (next[row] && fieldId) next[row][fieldId] = value;
        return next;
      })}
      rowCount={plateRows.length + 5}
      columnCount={order.length}
      fieldIds={order}
      columns={columns}
      datasetHeader={{ fields, recordIdForRow: (row) => rowsRef.current[row]?.sample }}
      onMutation={(mutation) => {
        rowsRef.current = rowsRef.current.map((row) => ({ ...row }));
        for (const change of mutation.cells) {
          const { row, column } = parseAddress(change.address);
          if (rowsRef.current[row]) rowsRef.current[row][order[column]] = (mutation.direction ? change.before : change.after) ?? "";
        }
      }}
    />
  </section>;
}

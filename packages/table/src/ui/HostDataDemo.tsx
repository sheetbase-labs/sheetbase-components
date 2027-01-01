import { useMemo, useRef, useState } from "react";
import { cellKey } from "../grid/model";
import type { DatasetQuery } from "../data";
import { Spreadsheet, type DatasetFieldHeader, type SpreadsheetHandle } from "./Spreadsheet";
import type { SpreadsheetCellsChanged, SpreadsheetViewChange } from "./host-hooks";
import { useResolvedTheme } from "./presentation-state";

type Sample = Readonly<{ id: string; name: string; volume: string; status: string }>;
type SampleField = Exclude<keyof Sample, "id">;

const fields: readonly (DatasetFieldHeader & { id: SampleField })[] = [
  { id: "name", label: "Name", column: 0, writable: true },
  { id: "volume", label: "Volume", column: 1, dataType: "number", writable: true },
  { id: "status", label: "Status", column: 2, writable: true },
];
const fieldIds = fields.map((field) => field.id);

const startingSamples: readonly Sample[] = [
  { id: "s1", name: "Plasmid", volume: "30", status: "Ready" },
  { id: "s2", name: "Buffer", volume: "10", status: "Ready" },
  { id: "s3", name: "Lysate", volume: "20", status: "Draft" },
  { id: "s4", name: "Control", volume: "40", status: "Draft" },
];

/**
 * An app that owns its rows and edits them through the grid: `data` and
 * `onCellsChange`, with a rule of its own (volumes can't be negative) and
 * changes made outside the grid. `?view=live` sorts again after every edit.
 */
export function HostDataDemo() {
  const theme = useResolvedTheme("system");
  const viewUpdates = new URLSearchParams(window.location.search).get("view") === "live" ? "live" : "on-query";
  const table = useRef<SpreadsheetHandle>(null);
  const [samples, setSamples] = useState(startingSamples);
  const [query, setQuery] = useState<DatasetQuery>({});
  const [lastChange, setLastChange] = useState("none");
  const [shown, setShown] = useState<SpreadsheetViewChange>();
  const added = useRef(0);

  const data = useMemo(() => new Map(samples.flatMap((sample, row) =>
    fields.map((field) => [cellKey({ row, column: field.column }), sample[field.id]] as const))), [samples]);
  const datasetHeader = useMemo(() => ({ fields, recordIdForRow: (row: number) => samples[row]?.id }), [samples]);

  const newId = () => { added.current += 1; return `new${added.current}`; };
  const onCellsChange: SpreadsheetCellsChanged = (changes, source) => {
    setLastChange(`${source}: ${changes.map((change) => `${change.recordId ?? "new row"}.${change.fieldId}=${change.next ?? ""}`).join(", ")}`);
    if (changes.some((change) => change.fieldId === "volume" && Number(change.next ?? 0) < 0)) return;
    const next = [...samples];
    for (const { row, fieldId, next: value = "" } of changes) {
      const sample = next[row] ?? { id: newId(), name: "", volume: "", status: "" };
      next[row] = { ...sample, [fieldId as SampleField]: value };
    }
    setSamples(next);
  };

  return <section aria-label="Host data table">
    <p>The page owns these rows. It refuses a negative volume, and its buttons change rows outside the grid.</p>
    <div className="host-data-actions">
      <button type="button" onClick={() => setSamples([{ id: newId(), name: "Added above", volume: "5", status: "Ready" }, ...samples])}>Add row on top</button>
      <button type="button" onClick={() => setSamples(samples.slice(1))}>Remove first row</button>
      <button type="button" onClick={() => setSamples(samples.map((sample) => ({ ...sample, status: "Checked" })))}>Mark all checked</button>
      <button type="button" onClick={() => table.current?.refreshView()}>Sort again</button>
    </div>
    <p>Last change: <output data-testid="last-change">{lastChange}</output></p>
    <p>Rows shown: <output data-testid="shown-rows">{shown?.rowIds.join(" ")}</output></p>
    <Spreadsheet
      ref={table}
      data={data}
      onCellsChange={onCellsChange}
      viewUpdates={viewUpdates}
      onViewChange={setShown}
      datasetHeader={datasetHeader}
      fieldIds={fieldIds}
      query={query}
      onQueryChange={setQuery}
      rowCount={samples.length + 1}
      columnCount={fields.length}
      appendRow={{ label: "New sample" }}
      height={280}
      theme={theme}
    />
  </section>;
}

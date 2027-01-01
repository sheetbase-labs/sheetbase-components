/** Small tables in someone else's page, one per `?case=`, for host-page.spec.ts. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Spreadsheet, type SpreadsheetCustomEditor, type SpreadsheetProps } from "../src/index";

declare global { interface Window { events: string[] } }
window.events = [];

const cells = (rows: readonly (readonly string[])[]) => new Map(rows.flatMap((row, r) => row.map((value, c) => [`${String.fromCharCode(65 + c)}${r + 1}`, value] as const)));
const numbered = (rows: number, columns: number) => cells(Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => `${r + 1}-${c + 1}`)));

const optionFields: SpreadsheetProps["datasetHeader"] = {
  fields: [
    { id: "name", label: "Name", column: 0 },
    { id: "status", label: "Status", column: 1, options: ["Draft", "Ready", "Running", "Done", "Failed"] },
    { id: "tags", label: "Tags", column: 2, options: ["DNA", "RNA", "Protein"], multiple: true },
    { id: "locked", label: "Locked", column: 3, options: ["x", "y"], writable: false },
  ],
};

const Options = (props: Partial<SpreadsheetProps>) => <Spreadsheet
  initialData={cells([["Run 1", "Draft", "DNA", "x"], ["Run 2", "Ready", "", "y"]])}
  rowCount={2}
  columnCount={4}
  height={96}
  datasetHeader={optionFields}
  {...props}
/>;

function NextEditor({ initial, commit }: { initial: string; commit: Parameters<SpreadsheetCustomEditor["render"]>[0]["commit"] }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return <input ref={ref} aria-label="Next editor" value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => {
    event.stopPropagation();
    if (event.key === "Enter") commit(value, { move: "down", edit: true });
    if (event.key === "Tab") { event.preventDefault(); commit(value, { move: "right" }); }
  }} />;
}

const InDialog = ({ children }: { children: ReactNode }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return <dialog ref={ref} style={{ width: 760, height: 140 }}>{children}</dialog>;
};

const cases: Record<string, () => ReactNode> = {
  options: () => <Options />,
  optionsFit: () => <Options initialData={cells([["Run 1", "Waiting for the instrument"]])} columns={[{ id: "status", width: "auto" }]} />,
  optionsLow: () => <div style={{ marginTop: "calc(100vh - 200px)" }}><Options /></div>,
  optionsDialog: () => <InDialog><Options theme="dark" /></InDialog>,
  paste: () => <Spreadsheet initialData={numbered(12, 4)} rowCount={12} columnCount={4} height={460} beforeCellsChange={(changes, source) => { window.events.push(`${source}:${changes.length}`); }} />,
  groups: () => <Spreadsheet
    initialData={numbered(40, 9)}
    rowCount={40}
    columnCount={9}
    height={260}
    frozenColumns={1}
    columnGroups={[{ label: "Sample", columns: [0, 1] }, { label: "Result", columns: [4, 5] }]}
    contextMenuActions={[{ label: "Host action", onSelect: () => {} }]}
  />,
  auto: () => <>
    <Spreadsheet initialData={numbered(6, 9)} rowCount={6} columnCount={9} height="auto" />
    <p style={{ height: 2000 }}>After the table</p>
  </>,
  next: () => <Spreadsheet
    initialData={numbered(3, 3)}
    rowCount={3}
    columnCount={3}
    height={200}
    customEditors={[{ matches: ({ point }) => point.column === 0, render: (context) => <NextEditor initial={context.initialDraft} commit={context.commit} /> }]}
  />,
  hostRows: () => <Spreadsheet
    initialData={numbered(4, 3)}
    rowCount={4}
    columnCount={3}
    height={220}
    hostManagesRows
    onRowsInserted={(row, count) => window.events.push(`insert:${row}:${count}`)}
    onRowsRemoved={(row, count) => window.events.push(`remove:${row}:${count}`)}
  />,
};

const name = new URLSearchParams(window.location.search).get("case") ?? "options";
const root = document.getElementById("root");
if (!root) throw new Error("missing #root element");
createRoot(root).render(<>
  <h1>Host page</h1>
  <div className="toolbar"><button type="button" id="host-button">Host button</button></div>
  <div style={{ width: 760 }}>{cases[name]()}</div>
</>);

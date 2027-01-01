import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { columnLabel } from "../engine";
import type { DatasetQuery, FilterOperator } from "../data";
import { buildFilterValue, ensureOperator, operatorLabel, operatorsForField } from "./filter-conditions";
import { fitInWindow, isMenuControl, keepsNativeMenu, type SpreadsheetColumnMenuItem, type SpreadsheetMenuAction, type SpreadsheetMenuContext } from "./grid-menus";
import type { DatasetFieldHeader } from "./Spreadsheet";

/** The menu's shell: placed inside the window, focused on open, closed by Escape. */
function GridMenu({ x, y, className, label, onClose, children }: Readonly<{
  x: number; y: number; className: string; label: string; onClose(): void; children: ReactNode;
}>) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const place = () => {
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
      // Measured rather than assumed: inside a transformed ancestor a fixed
      // element is not positioned from the window's corner.
      const corner = menu.getBoundingClientRect();
      // The laid-out size: the box itself is still growing in from that corner.
      const { offsetWidth, offsetHeight } = menu;
      const { clientWidth, clientHeight } = document.documentElement;
      menu.style.left = `${x + fitInWindow(x, offsetWidth, clientWidth) - corner.left}px`;
      menu.style.top = `${y + fitInWindow(y, offsetHeight, Math.min(clientHeight, window.innerHeight)) - corner.top}px`;
    };
    place();
    window.addEventListener("resize", place);
    // The filter controls change the menu's height while it is open.
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place);
    observer?.observe(menu);
    return () => { window.removeEventListener("resize", place); observer?.disconnect(); };
  }, [x, y]);
  useLayoutEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The grid listens for the same keys: typing a filter must not edit a cell.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    const step = event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey) ? 1
      : event.key === "ArrowUp" || event.key === "Tab" ? -1 : 0;
    if (step === 0) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), select, input"));
    if (items.length === 0) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = current < 0 ? (step > 0 ? 0 : items.length - 1) : (current + step + items.length) % items.length;
    items[next]?.focus();
  };

  return <div
    className={className}
    role="menu"
    aria-label={label}
    tabIndex={-1}
    ref={ref}
    style={{ maxHeight: "calc(100vh - 16px)", overflowY: "auto" }}
    onKeyDown={onKeyDown}
    onPointerDown={(event) => event.stopPropagation()}
    onContextMenu={(event) => {
      event.stopPropagation();
      // The Menu key that opened this can still raise the browser's own menu here.
      if (!keepsNativeMenu(event.target)) event.preventDefault();
    }}
  >{children}</div>;
}

function MenuButtons({ items, context, onClose }: Readonly<{ items: readonly SpreadsheetMenuAction[]; context: SpreadsheetMenuContext; onClose(): void }>) {
  return <>{items.map((item) => <button type="button" key={item.id ?? item.label} onClick={() => { item.onSelect(context); onClose(); }}>{item.label}</button>)}</>;
}

export function RowMenu({ x, y, items, context, onClose }: Readonly<{
  x: number; y: number; items: readonly SpreadsheetMenuAction[]; context: SpreadsheetMenuContext; onClose(): void;
}>) {
  return <GridMenu x={x} y={y} className="grid-context-menu" label="Row menu" onClose={onClose}>
    <MenuButtons items={items} context={context} onClose={onClose} />
  </GridMenu>;
}

type QueryControlProps = Readonly<{ field: DatasetFieldHeader; query: DatasetQuery; onQueryChange(query: DatasetQuery): void }>;

function SortControl({ field, query, onQueryChange }: QueryControlProps) {
  const sorts = query.sort ?? [];
  const direction = sorts.find((sort) => sort.fieldId === field.id)?.direction;
  const setSort = (next?: "asc" | "desc") => {
    const other = sorts.filter((sort) => sort.fieldId !== field.id);
    onQueryChange({ ...query, sort: next ? [...other, { fieldId: field.id, direction: next }] : other });
  };
  return <section>
    <div className="column-menu-label"><span className="column-menu-title">Sort</span></div>
    <div className="column-menu-segment">
      <button type="button" className={direction === "asc" ? "active" : ""} onClick={() => setSort("asc")}>↑ Asc</button>
      <button type="button" className={direction === "desc" ? "active" : ""} onClick={() => setSort("desc")}>↓ Desc</button>
      <button type="button" onClick={() => setSort()}>Clear</button>
    </div>
  </section>;
}

function FilterControl({ field, query, onQueryChange }: QueryControlProps) {
  const existing = query.filters?.find((filter) => filter.fieldId === field.id);
  const [operator, setOperator] = useState<FilterOperator>(() => ensureOperator(field, existing?.operator ?? "eq"));
  const [value, setValue] = useState(existing && !Array.isArray(existing.value) && existing.value != null ? String(existing.value) : "");
  const [value2, setValue2] = useState(existing?.operator === "between" && Array.isArray(existing.value) && existing.value[1] != null ? String(existing.value[1]) : "");
  const [values, setValues] = useState<readonly string[]>(existing?.operator === "in" && Array.isArray(existing.value) ? existing.value.map(String) : []);
  const other = (query.filters ?? []).filter((filter) => filter.fieldId !== field.id);
  const applyFilter = () => {
    const built = buildFilterValue(field, operator, { value, value2, values });
    if (built === undefined) return;
    onQueryChange({ ...query, filters: [...other, { fieldId: field.id, operator, ...built }] });
  };
  const clearFilter = () => onQueryChange({ ...query, filters: other });
  const operators = operatorsForField(field);
  return <section><div className="column-menu-label"><span className="column-menu-title">Filter</span>{(query.filters?.length ?? 0) > 1 && <select aria-label="Filter logic" value={query.filterLogic ?? "and"} onChange={(event) => onQueryChange({ ...query, filterLogic: event.target.value as "and" | "or" })}><option value="and">Match all</option><option value="or">Match any</option></select>}</div>
    <select aria-label="Filter condition" value={operator} onChange={(event) => setOperator(event.target.value as FilterOperator)}>{operators.map((entry) => <option key={entry} value={entry}>{operatorLabel(entry, field)}</option>)}</select>
    {(operator === "isNull" || operator === "notNull") ? null
      : operator === "in" && field.options ? <select multiple aria-label="Filter values" size={Math.min(4, field.options.length)} value={[...values]} onChange={(event) => setValues(Array.from(event.target.selectedOptions, (option) => option.value))}>{field.options.map((option) => <option key={option}>{option}</option>)}</select>
      : operator === "between" ? <div className="column-menu-between">
        <input aria-label="Minimum value" type={field.dataType === "number" ? "number" : field.dataType === "date" ? "date" : field.dataType === "datetime" ? "datetime-local" : "text"} value={value} onChange={(event) => setValue(event.target.value)} />
        <input aria-label="Maximum value" type={field.dataType === "number" ? "number" : field.dataType === "date" ? "date" : field.dataType === "datetime" ? "datetime-local" : "text"} value={value2} onChange={(event) => setValue2(event.target.value)} />
      </div>
      : operator === "withinLastDays" ? <input aria-label="Number of days" type="number" min={1} value={value} onChange={(event) => setValue(event.target.value)} />
      : field.options && (operator === "eq" || operator === "neq") ? <select aria-label="Filter value" value={value} onChange={(event) => setValue(event.target.value)}><option value="">Choose…</option>{field.options.map((option) => <option key={option}>{option}</option>)}</select>
      : field.dataType === "boolean" ? <select aria-label="Filter value" value={value} onChange={(event) => setValue(event.target.value)}><option value="true">True</option><option value="false">False</option></select>
      : <input aria-label="Filter value" type={field.dataType === "number" ? "number" : field.dataType === "date" ? "date" : field.dataType === "datetime" ? "datetime-local" : "text"} value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => event.key === "Enter" && applyFilter()} />}
    <div className="column-menu-actions"><button type="button" className="primary" onClick={applyFilter}>Apply</button>{existing && <button type="button" onClick={clearFilter}>Remove</button>}</div>
  </section>;
}

export function ColumnMenu({ x, y, items, context, field, query, onQueryChange, onClose }: Readonly<{
  x: number; y: number; items: readonly SpreadsheetColumnMenuItem[]; context: SpreadsheetMenuContext;
  field?: DatasetFieldHeader; query: DatasetQuery; onQueryChange(query: DatasetQuery): void; onClose(): void;
}>) {
  const name = field?.label ?? columnLabel(context.index);
  const sortIndex = field ? (query.sort ?? []).findIndex((sort) => sort.fieldId === field.id) : -1;
  // Neighbouring actions share one list; a control between them starts another.
  const sections: ReactNode[] = [];
  let actions: SpreadsheetMenuAction[] = [];
  const flush = () => {
    if (actions.length > 0) sections.push(<section className="column-menu-list" key={`actions-${sections.length}`}><MenuButtons items={actions} context={context} onClose={onClose} /></section>);
    actions = [];
  };
  for (const item of items) {
    if (!isMenuControl(item)) { actions.push(item); continue; }
    flush();
    if (!field) continue;
    const Control = item.id === "sort" ? SortControl : FilterControl;
    sections.push(<Control key={item.id} field={field} query={query} onQueryChange={onQueryChange} />);
  }
  flush();
  return <GridMenu x={x} y={y} className="column-menu" label={`${name} column menu`} onClose={onClose}>
    <header><div><strong>{name}</strong><small>{field?.dataType ?? "column"}{sortIndex >= 0 ? ` · sort ${sortIndex + 1}` : ""}</small></div><button type="button" aria-label="Close menu" onClick={onClose}>×</button></header>
    {sections}
  </GridMenu>;
}

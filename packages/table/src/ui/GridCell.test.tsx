import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GridCell, type GridCellHandlers, type GridCellProps } from "./GridCell";

const handlers = createRef<GridCellHandlers>();
handlers.current = { pointerDown: () => {}, pointerEnter: () => {}, doubleClick: () => {}, openOptions: () => {}, checkboxDown: () => {}, checkboxClick: () => {}, badgeClick: () => {}, contextMenu: () => {} };
const handlersRef = handlers as React.RefObject<GridCellHandlers>;

const render = (props: Partial<GridCellProps>) => renderToStaticMarkup(<GridCell
  address="A1"
  row={0}
  column={0}
  display="true"
  isFormula={false}
  selected={false}
  active={false}
  loading={false}
  className="grid-cell"
  handlers={handlersRef}
  left={0}
  top={0}
  width={100}
  height={31}
  {...props}
/>);

describe("GridCell checkbox", () => {
  const field = { id: "passed", label: "Passed", column: 0, dataType: "boolean" as const };

  it("draws a ticked checkbox named after its column, not the literal text", () => {
    const html = render({ booleanValue: true, booleanEditable: true, field });
    expect(html).toContain('role="checkbox"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Passed"');
    expect(html).not.toContain(">true<");
  });

  it("tells no apart from nothing recorded", () => {
    expect(render({ booleanValue: false, display: "false", field })).toContain('data-boolean="false"');
    const unset = render({ booleanValue: null, display: "", field });
    expect(unset).toContain('data-boolean="unset"');
    expect(unset).toContain('aria-label="Passed, not set"');
  });

  it("is read-only unless the cell can be edited", () => {
    expect(render({ booleanValue: true })).toContain('aria-readonly="true"');
    expect(render({ booleanValue: true, booleanEditable: true })).toContain('aria-readonly="false"');
  });

  it("hands the checkbox to a renderCell that wraps it", () => {
    const html = render({ booleanValue: true, renderCell: ({ defaultContent }) => <b>{defaultContent}</b> });
    expect(html).toContain("<b><span");
    expect(html).toContain('role="checkbox"');
  });

  it("keeps the plain text rendering when no boolean is supplied", () => {
    expect(render({})).toContain(">true<");
  });

  it("lets a host renderCell override win over the boolean mark", () => {
    const html = render({ booleanValue: true, renderCell: ({ display }) => <em>{display}</em> });
    expect(html).toContain("<em>true</em>");
    expect(html).not.toContain("cell-boolean");
  });

  it("keeps a diff state ahead of the boolean mark", () => {
    const html = render({ booleanValue: true, cellState: { state: "diff", before: "false", after: "true" } });
    expect(html).toContain("cell-diff");
    expect(html).not.toContain("cell-boolean");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Spreadsheet } from "./Spreadsheet";

describe("Spreadsheet gridline background", () => {
  const render = (props: Partial<Parameters<typeof Spreadsheet>[0]>) =>
    renderToStaticMarkup(<Spreadsheet initialData={new Map()} rowCount={8} columnCount={3} {...props} />);

  it("keeps the default preset's 31px row rhythm", () => {
    expect(render({})).toContain("background-size:140px 31px");
  });

  it("follows an explicit row height instead of the literal 31px", () => {
    expect(render({ defaultRowHeight: 28 })).toContain("background-size:140px 28px");
  });

  it("accepts the host hooks without disturbing the default render", () => {
    const html = render({
      beforeCellsChange: () => false,
      clipboard: { onCopy: () => false, onCutStatusChange: () => {} },
      columnMenuItems: [{ label: "Open record", onSelect: () => {} }],
      onSortChange: () => {},
      onFiltersChange: () => {},
      datasetHeader: { fields: [{ id: "owner", label: "Owner", column: 0, displayText: () => undefined }] },
    });
    expect(html).toContain("grid-canvas");
  });
});

describe("Spreadsheet layout props", () => {
  const render = (props: Partial<Parameters<typeof Spreadsheet>[0]>) =>
    renderToStaticMarkup(<Spreadsheet initialData={new Map()} rowCount={8} columnCount={3} {...props} />);

  it("renders the corner and no explicit height by default", () => {
    const html = render({});
    expect(html).toContain("grid-corner");
    expect(html).not.toContain("height:320px");
  });

  it("honours a fixed height and the fill sentinel", () => {
    expect(render({ height: 320 })).toContain("height:320px");
    expect(render({ height: "fill" })).toContain("height:100%");
    expect(render({ height: "auto" })).toContain("auto-height");
  });

  it("drops the corner with the row header column when rowHeaders is false", () => {
    expect(render({ rowHeaders: false })).not.toContain("grid-corner");
  });

  it("accepts the stretch mode and formula-engine seams without disturbing the render", () => {
    const html = render({
      stretch: "all",
      formulaEngine: {
        referenceResolver: () => 0,
        formulaNormalizer: (expression) => expression,
      },
      onReady: () => {},
      onBeforeRowsInsert: () => false,
      onRowsInserted: () => {},
      onBeforeRowsRemove: () => false,
      onRowsRemoved: () => {},
    });
    expect(html).toContain("grid-canvas");
  });
});

describe("Spreadsheet column group bands", () => {
  const render = (props: Partial<Parameters<typeof Spreadsheet>[0]>) =>
    renderToStaticMarkup(<Spreadsheet initialData={new Map()} rowCount={8} columnCount={3} {...props} />);

  it("keeps a one-line 20px band when no group has a description", () => {
    const html = render({ columnGroups: [{ label: "DS-0311", columns: [0, 1] }] });
    expect(html).toContain("column-group-header");
    expect(html).toContain("height:20px");
    expect(html).not.toContain("two-line");
  });

  it("draws every band two lines (bold name, muted description) once one group has a description", () => {
    const html = render({
      columnGroups: [
        { label: "This experiment", description: "edits make a sheet revision", columns: [0] },
        { label: "Derived", columns: [1] },
      ],
    });
    expect(html).toContain("column-group-header two-line");
    expect(html).toContain("height:40px");
    expect(html).toContain("<b>This experiment</b><span>edits make a sheet revision</span>");
    expect(html).toContain("<b>Derived</b>");
  });
});

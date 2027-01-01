# Changelog

All notable changes to the Sheetbase packages. The eight libraries release in lockstep — one version line, all packages bump together.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [0.14.0] — 2027-01-01

### Added

- **Table**: `data` and `onCellsChange` let the host own the cells. The grid shows what `data` holds and proposes every change, undo and redo included (sources `"undo"` and `"redo"`). The selection and an open editor follow their record when the host adds, removes or reorders rows.
- **Table**: `viewUpdates="on-query"` keeps a local sort and filter still while cells are edited, `refreshView()` on the handle reapplies them, and `onViewChange` reports which records are shown.
- **Table**: `rowMenu` and `columnMenu` let the host choose what the menus hold: `false` turns one off, and a function gets the default items and returns the ones to show. Right-click on a cell opens the row menu.
- **Table**: `onSelectionChange` also reports `top`, `left`, `bottom`, `right`, the selected records as `rowIds`, and whether the grid is in use as `active`. `keepSelectionWithin` names outside controls that count as using it.
- **Table**: columns can change after mount with no new `key`. Widths, painted formats, the selection and an open editor follow their field when the host shows, hides or reorders columns, and scroll and focus stay put. The new `columns` prop sets `width`, `minWidth` and `maxWidth` by field id; `width: "auto"` fits the real text and keeps fitting.
- **Table**: boolean columns have real checkboxes. A click or Space ticks one, Space ticks a whole selection, and Shift+click sets every row from the last one ticked. Each is one undo step. A blank in a row in use shows a dashed box, so "not recorded" never looks like "no".
- **Table**: `fillValue` on a dataset field continues the host's own series from the fill handle, such as plate positions, and stops where it returns `undefined`.
- **Table**: `onColumnWidthsChange` also receives the column that changed and fires on undo and redo; `renderCell` receives `defaultContent`, to add to a cell instead of replacing it.
- **Table**: cells with `options` show a small arrow that opens their list.
- **Table**: `height="auto"` makes the grid as tall as its rows, so the page scrolls instead of the grid.
- **Table**: a custom editor's `commit(value, { move: "down", edit: true })` saves, moves to the next cell and opens it.
- **Table**: `hostManagesRows` leaves adding and removing rows to the host without needing record ids.

### Changed

- **Table**: the selection is drawn only while the grid is in use, so a page that opens with a grid no longer shows a chosen cell. `showSelection="always"` keeps the old look.
- **Table**: every rule in `styles.css` applies only inside `.sheetbase-scope`. It no longer sets the page's fonts, `body` margin and width, or its buttons and inputs. An app that leaned on those rules needs its own, and parts used outside a grid, such as `FormulaBar` or `TableControls`, need a parent with that class.
- **Table**: insert, delete, auto-fit and hide in the row menu act on every selected row.
- **Table**: `onSelectionChange` fires when the selection changes and no longer when only the callback does.
- **Table**: fitting a column (double-click its edge, the column menu or `autoFitColumn`) measures the text instead of counting characters, and no longer adds an undo step.
- **Table**: checkboxes stay checkboxes while a cell is flagged, pending, unsynced or invalid, where they used to turn into the word "true".
- **Table**: a paste starts at the top left of the selection, whichever way it was dragged, and a single copied value fills the whole selection. Pasting something without text, such as a picture, no longer clears the cell.

### Fixed

- **Table**: undo and redo in a grid with record ids follow the record and field. They used to write to the old address, which was the wrong record once rows had been added, removed or reordered.
- **Table**: a value typed into the append row of a sorted or filtered grid is kept. It used to be dropped without a word.
- **Table**: a sorted or filtered grid no longer redraws without end when the host builds a new `datasetHeader` on every render and keeps the reported selection in state.
- **Table**: the Menu key and Shift+F10 open the menu under the active column's header, or the row menu when whole rows are selected. It used to open near the top left of the window.
- **Table**: menus stay inside the window, and typing in the column menu's filter no longer reaches the grid.
- **Table**: deleting several rows, or inserting after a row, under a local sort or filter acts on the records on screen.
- **Table**: adding columns to a mounted grid no longer leaves them without a width.
- **Table**: option lists, the multi-select picker, validation messages and formula suggestions are no longer cut off by a short grid, a scrolling parent or a dialog.
- **Table**: clicking an option's label in the multi-select picker ticks it instead of closing the list.
- **Table**: columns without a group have the header background above them when other columns are grouped, and frozen headers and groups stay on top while the rest scroll.
- **Table**: text in the column menu, the column picker and the conflict panel uses the text colour, so it can be read in every theme.

## [0.13.3] — 2027-01-01

### Changed

- Each package installs from one link on the GitHub release and brings in the Sheetbase packages it needs, such as shared with the table. With pnpm 11 or later the app sets `blockExoticSubdeps: false` first.

## [0.13.2] — 2027-01-01

### Fixed

- **Table and explorer**: a new Vite app builds with them installed. Their workers were looked for at the root of the host app instead of beside the library.

## [0.13.1] — 2027-01-01

### Added

- Every package is attached to the GitHub release and installs from its link with no account or token. The README lists the links.

## [0.13.0] — 2026-12-31

### Added

- **Multiplex**: a new package, `@sheetbase-labs/sheetbase-multiplex`. It gives the pages of any TanStack Router, TanStack Start or Next app split panes, tabs, saved layouts, a shelf, peek, linked panes and unsaved-work questions. AGPL-3.0-or-later, and also attached to each GitHub release.

## [0.12.7] — 2026-12-25

### Fixed

- **Table**: after Enter on the append row ("New run"), the selection moves to the next empty row, so the next typed value starts a new row instead of replacing the one just made. Rows that hold a value are also drawn at once when they reach past the host's `rowCount`, so typing faster than the host saves no longer draws each value over the last one.

## [0.12.6] — 2026-12-07

### Fixed

- **Table**: pasting a block taller than the sheet no longer drops the rows past the end. A grid with the append row on now takes every pasted row (the host creates them as it does for typing in the append row). Sorted or filtered views keep the old clip.

### Added

- **Table**: `clipboard.onPasteOverflow` runs when a paste is wider than the grid's remaining columns. A host that can add columns applies the whole paste itself and returns `true`; otherwise the grid pastes what fits and the host can say what was left out.

## [0.12.5] — 2026-11-23

### Fixed

- **All packages**: hover, focus, selected and active styles no longer use the accent blue directly. They read `--state-ink` and `--state-edge` (falling back to the accent), so a host can keep those states neutral. A test in `shared` fails if a state rule reads the bare accent.
- **Table**: the option list of a controlled or relationship cell editor no longer pops in. Its entry animation made the first option click miss in Firefox, which failed the e2e run intermittently.

## [0.12.4] — 2026-11-22

### Changed

- **Table**: context, column, sheet and cell-option menus ease in from the corner they open at, and toolbar and menu buttons ease their hover colour and give press feedback. All of it is inside `prefers-reduced-motion: no-preference`.

## [0.12.3] — 2026-11-17

### Fixed

- **Table**: the `onMutation` callback's type now declares `direction?: "backward"`, which 0.12.2 already sends for an undo. A host can read `mutation.direction` without a type error.

## [0.12.2] — 2026-11-13

### Fixed

- **Table**: an undo now tells the host. The audited mutation passed to `onMutation` carries `direction: "backward"` when it comes from undo (absent for commit, redo and conflict resolution). A host that saves from `onMutation` swaps `before` and `after` for a backward mutation, so undoing an edit no longer writes the removed value back.

## [0.12.1] — 2026-11-13

### Fixed

- **Table**: a column header's name and source badge sit on one line, as on the tables board. In a narrow column the badge's label shrinks to an ellipsis first (the icon stays) instead of being cut off, then the name. A calculated column shows one ƒx mark, whatever label its badge carries.

## [0.12.0] — 2026-11-12

### Added

- **Table**: a `Spreadsheet` column group takes an optional `description`. When any group has one, every owner band is two lines tall: the name in bold and the description muted beneath it. Without one, bands stay a single 20px line.

## [0.11.0] — 2026-11-08

### Added

- **Table**: `Spreadsheet` takes `cellDisplays`, a declarative look for a column's cells (text, number, badge, bar, sparkline or svg), drawn without running any code. Plugin-supplied SVG goes through `sanitizeSvg`, a fixed allowlist of elements and attributes. The row menu's `onSelect` now also receives the chosen `rows`, so an action can work on one row or many. Also exported: `CellDisplay`, `sanitizeSvg`.

## [0.10.0] — 2026-11-06

### Changed

- **Shared**: `.sb-spinner` is now the Sheetbase mark with a bright arc chasing round the ring a spoke at a time, coloured from `--muted`, fading in place under reduced motion. It moves from explorer's styles into `shell.css`, so studio's loading lines are styled too.

## [0.9.0] — 2026-11-02

### Added

- **Advanced search**: the rule builder's field chooser is a type-to-search panel grouped by model (General first) instead of a flat select. `SheetbaseField` gains an optional `group`; without it, "Model · Field" labels are split on the dot. The root And pill is now a button: Or wraps the rows in an Any of group. Also exported: `matchAnyOfRoot`.

## [0.8.0] — 2026-10-31

### Added

- **Advanced search**: `FilterBuilder` is rebuilt as an inline rule builder. Conditions are rounded row cards (grip, field, "is", operator in words, value), lists of two or more rows hang off an And / Or rail whose pill switches a group between And and Or, and groups are larger cards headed "Group · 3 conditions" with their own Add condition, a "None of these" switch and remove. "Any of" shows removable chips inline in one value box, including over a fixed option list. Rows and groups reorder by the grip (native drag, or Alt+ArrowUp / Alt+ArrowDown) via the new `moveNode`; narrow containers wrap each row. New `variant?: "popover" | "inline"` (default `"popover"` keeps the 360px card). Also exported: `toggleCombinator`, `groupSummary`, `connectorLabel`, `ruleOperatorLabel`.

### Changed

- **Advanced search**: the footer is now **Add rule** / **Add group** (was Add condition / Add group), and the group "Match" select is replaced by the rail pill and the None of these switch.

## [0.7.0] — 2026-10-30

### Added

- **Advanced search**: `FilterBuilder` groups — **Add group** rows that match All of, Any of or None of their conditions (AND / OR / NOT), with `addGroup`, `setCombinator`, `removeGroup` and `pruneEmptyGroups`. OR and NOT roots are no longer flattened to AND. `FilterChips` shows a group as one chip, removed as a unit, with `onEdit` and `FilterBuilder` `focusId` to open the builder at it; `describeNode` phrases any node.
- **Advanced search**: async options — `SheetbaseField.loadOptions(query)` drives a debounced combobox in the value editor for equals, does not equal and any of, and chips show option labels via `useOptionLabels`. `FilterBuilder` `matchCount` turns Apply into "Show 42 results".
- **Shared**: search box syntax — `parseSearchQuery`, `formatSearchQuery` and `isQueryExpressible` for `key:value`, quoted values, `-key:value`, `key:a,b`, comparisons and `a..b` ranges, leaving other text verbatim.
- **Shared**: `FieldOption` and `SheetbaseField.loadOptions`; `operatorsForField` treats a field with `loadOptions` like one with options.

### Changed

- **Shared**: the short label for the `in` operator reads "is any of" (was "is one of").

- **Studio** (`@sheetbase-labs/sheetbase-studio`, new package): explore and chart any table. A field browser profiles every column (missing, distinct, quantiles, top values, bins) and filters on click; the explorer, advanced search, a read-only paged grid and a SQL pane follow one `AnalysisView`. Small tables explore locally; large ones stay at the source with exact aggregates and bins and labelled samples. Read-only SQL opens results as new tables, and the view is shown as SQL, Ibis and pandas. Chart exports embed provenance (source, table, query SQL, filter tree, chart spec, row count).
- **Studio sources**: `MemorySource` (host rows), `DuckDbSource` (DuckDB-WASM; CSV, TSV, JSON, Excel and Parquet uploads, offline-safe) and `HttpSource` over a documented wire contract (`/api/studio/*` plus the existing pages and aggregate routes).
- **Shared**: `StudioDataSource`, `TableInfo`, `FieldProfile` and the studio wire types; `workspaceSourceFor`.
- **Filter parity**: `filterToSql` compiles filter trees to DuckDB SQL with `buildPredicate` semantics; `packages/studio/fixtures/filter-parity.json` pins JS, DuckDB and Python (Ibis) executors to the same results.
- **Python** (`python/`, `sheetbase-studio`): `sheetbase.serve(df)` / `sheetbase serve` and the `sheetbase.explore(df)` notebook widget, backed by Ibis — pandas, polars, pyarrow, files or any Ibis backend. SQL is checked read-only with sqlglot; `apply_view` reproduces a Studio view in code.
- **Explorer**: `RemoteDatasetSource.histogram` (exact server bins) and `.sample` (seeded samples, labelled on the chart) so remote datasets draw histograms, scatter, box, violin and heatmap; count charts plot group sizes without a measure; `shareUrl` lets embedding hosts opt out of URL hash writes; `defaultChartSpec`, `smartKindFor`, `binsToRows`, `bucketsToRows`, `ROW_ID` and `HISTOGRAM_BIN` are exported.

- **Table**: host-driven layout and control on `Spreadsheet` — `height` (`number | "fill"`), `stretch` (`"none" | "last" | "all"`, measured against the scroll container), `rowHeaders: false` to drop the row-number column and corner, and `formulaEngine` seams (cross-sheet `referenceResolver`, host `formulaNormalizer`). `orderColumnsById(columns, order)` applies a saved initial column order at the composition boundary. Structural row hooks `onBeforeRowsInsert`/`onRowsInserted`/`onBeforeRowsRemove`/`onRowsRemoved` now fire from the row menu and the handle — including for bound grids, where the row menu's insert/delete are no longer hidden and the hooks report stored rows for the host to persist. `SpreadsheetHandle` gains `selectCell`/`selectCellAddress`/`scrollCellIntoView`, and `onReady(handle)` hands the handle to hosts that hold no ref. The clipboard hooks' existing replacement payload (copy/cut/paste) is documented with a formula-rewrite example.
- **Explorer**: standalone v3 chart figures — `Chart` (one figure) and `ChartGroup` (charts sharing an x axis), spec in and SVG out with no explorer `App`. Series colours come from `series-a/b/c` with circle/square/triangle markers by series index, `excludeField` points draw hollow (and are pinned at the plot edge with a value label when off-scale), reference lines are dashed and labelled with value and unit, and axis titles carry units (`xUnit`/`yUnit`). `buildFigure`/`buildFigureGroup` expose the geometry model.
- **Explorer**: `FieldRolePanel` — the Analysis screen's field list and axis wells (drag or pick a field onto x, y, y2 or series, plus calculated `ƒx` fields), with `rolesFromSpec`/`specWithRole`/`chartFieldsFromDataset` mapping the panel onto `ChartSpec`.
- **Schema editor**: SQL query import — `analyzeSql`/`sqlToGraph` turn pasted or dropped SQL into an ERD (source tables, joins, CTEs/subqueries, result columns) with dbt support (`{{ ref }}`/`{{ source }}` expansion, `-- model.sql` headers, any file order). Query nodes (`kind: cte | subquery | query | view`) are design-time only and skipped by `graphToDdl`/`graphToProvision`/`diffGraphs`. The Import SQL dialog gains file pick/drop and a live preview.
- **Schema editor**: filled per-kind edge arrowheads that stop short of the target node, with staggered entry points for parallel edges.
- **Schema editor**: canvas navigation — the wheel zooms anchored at the cursor, drag pans (middle button anywhere, left button on empty canvas), and a Focus toggle that greys out models which are not upstream or downstream of the selection (full chain, not just neighbours).

- **Studio binary** (`packages/studio-cli`, new): `sheetbase-studio`, one executable for Linux (x64, arm64), macOS (Apple Silicon, Intel) and Windows that serves the Studio over files (CSV, TSV, Parquet, JSON, Excel), SQLite, DuckDB, Postgres and MySQL — no Python, Node or drivers, nothing downloaded at runtime. Read-only: databases attach read-only and DuckDB is locked down after startup. Localhost by default with DNS-rebinding protection; an access token is required beyond localhost. Database tables get SQL-friendly names and are counted on first use. Pull requests build and smoke-test the Linux binary and run it against Postgres 16 and MySQL 8.4; macOS, Windows and Linux arm64 build on main and in releases (smoke-tested on macOS and Windows runners), and releases attach all five binaries with checksums.
- **Studio**: `DuckDbSource.openPath` (Parquet as a view, CSV/TSV read from disk), a server-side entry (`src/node.ts`), `registerTable({ countRows: false })` for uncounted database tables, and a `sql` option on `DuckDbSource`.

### Fixed

- **Explorer**: the chart draws at its stage's real height. It was measured once, before the stage mounted, so hosts that render the explorer after a load got a fixed 420px figure that the browser scaled — unreadable text on short screens, letterboxing on tall ones. `stageChartHeight` is exported for hosts that size it themselves.
- **Explorer**: the command bar wraps instead of clipping tools at narrow widths.
- **Explorer**: narrow canvases tighten both toolbars so the tools fit in two rows on a phone. `showImport={false}` hides the Import menu for hosts that own the data (Studio does), so the chart can't diverge from the page.
- **Studio**: a multi-sheet Excel file names its tables after the sheets (`runs_runs`, `runs_plates`) — the sheet name was being stripped with the extension. An upload can no longer take a table id a database table already uses, and a failed Parquet read reports DuckDB's error when no fallback reader is available.
- **Table**: copy, cut and paste work whenever the grid has focus. Browsers aim clipboard events at the page's text selection, which a cell click doesn't move — after an editor closed it could sit outside the grid, so Ctrl+C silently did nothing (seen on Chromium 141). Stray events are now taken by the focused grid; events inside it are unchanged.
- **Table**: in the default dark theme the selected row number and column label were drawn in their own background colour (fallback ink was `--accent-soft`); they now use `--accent-ink`. Presets that set `--grid-*-selected-ink` (v3) are unchanged.
- **Studio**: on phones and narrow embeds the top bar is one row — table, source and a "⋯ More actions" menu holding the row count, Open file, Export chart, Provenance and the theme; notices float under the bar. A single tabbed stack drops the redundant pane menu, and section headers (SQL "This view as code") wrap their actions under the title.
- **Advanced search**: the summary agrees with its counts — "1 condition · 1 group" — and its status text truncates before the Preview/Clear actions are pushed out of a narrow bar.
- **Shared**: `.sb-subbar` and the shell frame's topbar row keep their 31/33px minimum but grow when a host's bar wraps, instead of clipping the second row.

### Changed

- **Packaging**: the six libraries are now scoped `@sheetbase-labs/*` and publish privately to GitHub Packages (each manifest sets `publishConfig` to `https://npm.pkg.github.com` with `access: restricted`). The release workflow authenticates with the built-in Actions token (`permissions: packages: write`, `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`) instead of a public-npm `NPM_TOKEN`, and no publish path passes `--access public`.
- Schema editor dev demo fills the viewport with a small margin.
- Schema editor query-import nodes drop the green left stripe; the green header and kind chip carry the distinction.
- Schema editor dev server pre-bundles `@sheetbase-labs/sheetbase-shared` (one library module instead of ~20 source modules) and gains `bun run dev:bundled`, a watch-build
  + preview mode the orb portal uses: the page went from 40 requests / 4.0s to 3 requests / ~0.6s at 250ms RTT. Production builds are byte-identical.

## [0.1.0] — pending first publish

### Added

- **Table**: virtualised grid (million-row capable), paged `DataAdapter` contract with revision-gated cache invalidation, bound-grid write boundary (`recordIdForRow` → `onFieldWrite(s)`/`commitWrites`), formulas, conditional formats, presentation persistence.
- **Explorer**: chart spec editor, local + remote datasets (`remote.aggregate`), SQL workspace over loaded rows, remote first-page row preview via `remote.page`, loading/retry surfaces.
- **Schema editor**: model canvas with relationship edges, inspector editing, `graphToDdl` / `graphToProvision` emission, `ddlToGraph` import (Postgres `create table` → graph), schema→grid materialisation via `onHeaderFieldsChange`.
- **Rules engine**: natural-language rule pipeline, dry-run pane with per-rule match counts, transform writes through the `onApplyWrites` commit boundary, auto-apply with convergence + circuit breaker.
- **Advanced search**: nested boolean filter trees compiling to `DatasetQuery` (authoritative `filterTree`), live match preview.
- **Shared**: `FilterNode` trees + `buildPredicate`, `DatasetQuery`/`queryKey`, `useWorkbench` composition hook, `createHttpAdapter`, `PaneLayout` multiplexer (tab stacks, splits, drag-to-detach), theme/shell CSS.
- **Demo**: workbench composing all five components on one dataset, stacked reference page, docs site with live instances.
- CI: typecheck/lint/tests/builds per package, table e2e on Chromium/Firefox/WebKit, demo e2e, pack smoke (tarballs typecheck as an external consumer), table/explorer bundle budgets and benches.

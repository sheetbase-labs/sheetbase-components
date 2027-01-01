# Sheetbase Components

Monorepo for the Sheetbase UI packages. Shared field types, filter operators, predicate evaluation and chrome live in `packages/shared` so table, explorer, schema editor, rules engine and advanced search stay consistent.

## Packages

| Package | Role |
| --- | --- |
| `@sheetbase-labs/sheetbase-shared` | Canonical `SheetbaseField`, `FilterOperator`, `DatasetQuery`, predicate/tree evaluators, theme tokens, framed-shell CSS, pane multiplexer/shell, theme toggle |
| `@sheetbase-labs/sheetbase-table` | Spreadsheet / paged dataset table |
| `@sheetbase-labs/sheetbase-explorer` | Chart-first exploration workspace |
| `@sheetbase-labs/sheetbase-schemaeditor` | Zoomable schema graph |
| `@sheetbase-labs/sheetbase-rulesengine` | Natural-language pipeline rules |
| `@sheetbase-labs/sheetbase-advanced-search` | Nested AND/OR/NOT search |
| `@sheetbase-labs/sheetbase-studio` | Data exploration: field profiles, explorer, filters, rows and read-only SQL over any data source |
| `@sheetbase-labs/sheetbase-multiplex` | Split panes, tabs and saved layouts for the pages of any TanStack Router, TanStack Start or Next app (AGPL) |

The `sheetbase-studio` Python package (`python/`) serves the Studio over pandas, polars, files or any Ibis backend — `sheetbase serve` in the browser, `sheetbase.explore(df)` in a notebook. See `python/README.md`.

The `sheetbase-studio` binary (`packages/studio-cli`) is the zero-install option: one executable for Linux, macOS and Windows that serves the Studio over files, SQLite, DuckDB, Postgres and MySQL, read-only and offline. See `packages/studio-cli/README.md`.

## Install

Each package installs from one link to its [release](https://github.com/sheetbase-labs/sheetbase-components/releases), with no account or token, and brings in the Sheetbase packages it needs. The table, for example:

```sh
npm install https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-table-0.14.0.tgz
```

| Package | Link | Brings in |
| --- | --- | --- |
| Shared | [shared](https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-shared-0.14.0.tgz) | – |
| Table | [table](https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-table-0.14.0.tgz) | shared |
| Advanced search | [advanced-search](https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-advanced-search-0.14.0.tgz) | shared, table |
| Explorer | [explorer](https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-explorer-0.14.0.tgz) | shared, table |
| Schema editor | [schemaeditor](https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-schemaeditor-0.14.0.tgz) | shared |
| Rules engine | [rulesengine](https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-rulesengine-0.14.0.tgz) | shared |
| Studio | [studio](https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-studio-0.14.0.tgz) | shared, table, advanced search, explorer |
| Multiplex | [multiplex](https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.14.0/sheetbase-labs-sheetbase-multiplex-0.14.0.tgz) | – |

pnpm, Yarn and Bun take the same links. With pnpm 11 or later, first add this line to the app's `pnpm-workspace.yaml`. pnpm otherwise refuses a package whose own dependencies are links, as the shared package is here:

```yaml
blockExoticSubdeps: false
```

To update, install the links of a newer release. Use one release for all of them, so the app has one copy of each package.

## Run

```bash
bun install
bun run test           # vitest, every package
bun run typecheck      # tsc -b, every package
bun run lint           # biome ci
bun run build          # app/demo builds
bun run build:lib      # library builds, in dependency order
bun run dev:table      # Vite, proxies /api/table
bun run dev:explorer   # :5199
bun run dev:schema     # :5201
bun run dev:rules      # :5202
bun run dev:search     # :5203
bun run dev:studio     # :5204
```

The million-row paged demo and the explorer's remote source need the example API running too: `cd packages/table && bun run dev:api` (:8787).

GitHub Actions on this repo run unit tests for every package, table/explorer/schema/rules/search production and library builds, table bundle budget and benches, explorer benches, a pack smoke test (tarballs install + typecheck as an external consumer), and table Playwright e2e on Chromium, Firefox and WebKit.

The eight libraries are publish-shaped npm packages — see `docs/publishing.md` for how they are published and release flow. The shared accessibility contract (grid, panes, schema canvas, charts, forms) is documented in `docs/accessibility.md`.

Table `PORT` / `SHEETBASE_API_PORT` / `E2E_PORT` overrides from `@sheetbase-labs/sheetbase-table` #23 are honoured by Vite, the Herdr helper and Playwright.

## Shared contract

Import from `@sheetbase-labs/sheetbase-shared`:

- `FieldDataType`, `SheetbaseField`, `toFieldDataType`
- `FilterOperator`, `operatorsForField`, `normaliseOperator` (`isEmpty` → `isNull`)
- `FilterClause`, `DatasetQuery`, `queryKey`, `buildFilterValue`
- `testCondition`, `toFilterClause`, `filterRows`
- `buildPredicate`, `applySearch`, `compileToDatasetQuery`, `toDatasetQuery` (emits `filterTree` for nested/NOT trees; the tree is authoritative over flat `filters` for executors)
- `ThemeToggleButton`, `theme.css`, `shell.css`, `panes.css`
- `PaneLayout`, `SheetbaseShell`, layout tree helpers and `PaneLayoutState` persistence
- `StudioDataSource`, `TableInfo`, `FieldProfile` and the studio wire types

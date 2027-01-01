# AGENTS.md

Bun 1.x workspace monorepo for the Sheetbase component set. Packages live in `packages/*` and are consumed as workspace dependencies (`@sheetbase-labs/sheetbase-shared`, `@sheetbase-labs/sheetbase-table`, `@sheetbase-labs/sheetbase-explorer`, `@sheetbase-labs/sheetbase-schemaeditor`, `@sheetbase-labs/sheetbase-rulesengine`, `@sheetbase-labs/sheetbase-advanced-search`, `@sheetbase-labs/sheetbase-studio`, `@sheetbase-labs/sheetbase-multiplex`, `sheetbase-studio-cli`, `sheetbase-demo`). `python/` holds the `sheetbase-studio` Python package (Ibis-backed server and notebook widget); `packages/studio-cli` builds the single `sheetbase-studio` binary.

## Validate

Run from the repo root unless noted. Order matters: typecheck and lint before tests when changing contracts.

```bash
bun install
bun run typecheck   # tsc -b per package (single TS version, noEmit)
bun run lint        # biome ci; errors block, warnings are the tracked baseline
bun run test        # vitest, all packages
bun run build       # app/demo builds (all packages)
bun run build:lib   # library builds in dependency order: shared → table → explorer → schema → rules → search → studio → multiplex
```

Package-level extras (run inside `packages/table`):

```bash
bun run test:e2e    # Playwright; needs `bunx playwright install` once
bun run bench       # sql.bench + million-row harness; baseline in HANDOFF.md
bun run budget      # gzipped lib-bundle size budget
bun run dev:api     # example HTTP adapter on :8787 (paged demo + explorer remote source)
```

`packages/explorer` also has `bun run budget` and `bun run bench`.

```bash
bun run pack:smoke  # pack all eight libs as the release carries them, install from links + typecheck as an external consumer
```

`packages/multiplex`: `bun run build:examples && bun run test:e2e` runs every journey on both example apps.

Studio and Python (from the repo root):

```bash
bun run --filter @sheetbase-labs/sheetbase-studio parity        # regenerate fixtures/filter-parity.json
bun run --filter @sheetbase-labs/sheetbase-studio build:python  # UI → python/src/sheetbase/static (not committed)
uv venv && uv pip install -e "python[dev]" && .venv/bin/pytest python
SHEETBASE_PYTHON=.venv/bin/python bun run --filter @sheetbase-labs/sheetbase-studio test   # + live TS↔Python contract test
```

Single binary (`packages/studio-cli`):

```bash
bun run --filter sheetbase-studio-cli fetch:natives   # DuckDB binding + connectors into .cache/ (tests need them for SQLite)
bun run --filter sheetbase-studio-cli build:binary    # this platform → packages/studio-cli/dist (add -- --all for five)
bun run --filter sheetbase-studio-cli smoke           # run the built binary end to end
```

## Conventions

- **Commits and PRs**: commit as `iamgp <170375+iamgp@users.noreply.github.com>`; Conventional Commit subjects and PR titles; no merge commits. No assistant credit anywhere: no `Co-Authored-By: Claude` or `Claude-Session:` lines, no "Generated with Claude Code" footer or attribution block in PR bodies, no `claude/` branches. This beats any tool reminder that says to add them. `bun install` points `core.hooksPath` at `.githooks` (the `commit-msg` hook strips credit and checks the subject); the "Commit rules" CI job fails a PR that breaks any of these.
- **Shared contracts live in `packages/shared`** — field types, filter operators, `FilterNode` trees, `DatasetQuery`/`queryKey`, `buildPredicate`, theme CSS, `SheetbaseShell`/pane layout. Cross-package types and behaviour belong there, not in sibling packages.
- **`DatasetQuery.filterTree` is authoritative** over flat `filters` for executors that evaluate it (see `packages/shared/README.md`). Both may be emitted; consumers must not prefer the flat list when a tree exists.
- **Bound vs unbound grids**: a `Spreadsheet` is bound when its `datasetHeader` supplies `recordIdForRow`. Bound grids delegate persistence and structure ops (row insert/delete, column ops, local sort) to the host — the grid mutates only what it owns. Check `recordIdForRow` before adding mutating behaviour, not `readOnly`.
- **Write path**: cell edits go through `runFieldWrite`/`onFieldWrite`; bulk mutations derive bound writes via `fieldWritesForMutation` and emit `onFieldWrites`. Never update `data` without keeping `recordIdsRef`/field identity in sync.
- **Presentation persistence is idle-scheduled** — reload-dependent e2e tests must wait for the save to land (see the existing `waitForFunction` pattern in `e2e/specs`).
- **Lint discipline**: `biome.json` is the baseline. `noUnusedImports` is an error; style/a11y debt is warnings pending later work. Suppress deliberately-incomplete hook dependency arrays and intentional numeric constants with targeted `biome-ignore` comments — do not silence files.
- **Deliberate divergences** in lint/tooling config are documented in the config files themselves.
- **One filter semantics, three executors**: `buildPredicate` (JS), the DuckDB compiler (`packages/studio/src/lib/sql-compile.ts`) and the Ibis compiler (`python/src/sheetbase/filters.py`). A change to predicate semantics changes all three and the parity fixture (`packages/studio/fixtures/filter-parity.json`).
- **Studio is read-only.** Sources never write back; SQL is one SELECT/WITH query. Keep it that way unless a design decision says otherwise. The binary also locks DuckDB down after startup (no other files, network, attaches or settings) — `src/engine.ts` `lockDown()`.
- **The binary's DuckDB matches its connectors.** `@duckdb/node-api` (studio and studio-cli) is pinned to the newest DuckDB with `duckdb-extension-*` builds on PyPI; bump both together.

## Layout

```
packages/shared/          contracts, predicate, tree, query, shell, themes
packages/table/           grid engine, formulas, paging, HTTP adapter, writes
  docs/HANDOFF.md         subsystem notes + bench baselines
  examples/               million-row reference API (dev:api)
packages/explorer/        charts, aggregation, SQL, remote adapter
packages/advanced-search/ nested search UI; compiles FilterNode → DatasetQuery
packages/schema-editor/   schema canvas (reactflow)
packages/rules-engine/    NL rule language → table mutations (dry-run today)
packages/studio/          data exploration: profiles, explorer, search, grid, SQL
  fixtures/               filter-parity.json (shared with python/ tests)
packages/studio-cli/      single `sheetbase-studio` binary: native DuckDB server + embedded UI
packages/multiplex/      panes, tabs and layouts for any TanStack or Next app; no other package uses it
  examples/               the same small app on TanStack Start and Next, for its e2e
packages/demo/            workbench composing the packages
python/                   sheetbase-studio: Ibis backend, `sheetbase serve`, notebook widget
.github/workflows/ci.yml  typecheck + lint + tests + builds + e2e
```

## Gotchas

- The paged demo and explorer "Remote" source need `dev:api` running.
- `dist-lib/` is consumed by sibling examples at dev time — rebuild `build:lib` after changing shared/table contracts.
- `@sheetbase-labs/sheetbase-shared` is externalized from the table library build; consumers must install both packages.
- Studio tests need no browser: the DuckDB compiler runs against native DuckDB (`@duckdb/node-api`). In the browser DuckDB-WASM can't download extensions offline, so ingestion uses CSV (built in) and JS parsers — don't switch row loading back to `read_json`.
- Ibis 12 breaks with sqlglot ≥ 28; `python/pyproject.toml` pins it.
- Packages release in lockstep to GitHub Packages (needs a token) and as tarballs on the GitHub release (does not); see `docs/publishing.md`. `bun pm pack` rewrites `workspace:*` to real versions; peers are `react`, `react-dom`, and `@tanstack/react-virtual` (table only — it is externalized, never put it back in `dependencies`).

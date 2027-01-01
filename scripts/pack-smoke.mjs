#!/usr/bin/env node
/**
 * Pack smoke: pack every publishable package as the GitHub release carries it,
 * install the tarballs from links into a scratch consumer that has no token,
 * typecheck an entry file that imports each one, and build it with Vite and Next.
 * This is the test that catches manifest bugs (missing dist-types, wrong
 * exports, un-rewritten workspace: deps, missing peers) before publish.
 *
 * Usage: node scripts/pack-smoke.mjs [--skip-build]
 * Requires: bun (pack + install) and a network connection for peer deps.
 */
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { packForRelease } from "./lib/pack.mjs";

const root = resolve(new URL("..", import.meta.url).pathname);
const skipBuild = process.argv.includes("--skip-build");
const run = (cmd, args, cwd = root) => {
  console.log(`$ ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, { cwd, stdio: "inherit" });
};

if (!skipBuild) run("bun", ["run", "build:lib"]);

// Outside the repo: Next will not build an app that sits in node_modules.
const scratch = mkdtempSync(join(tmpdir(), "sheetbase-pack-smoke-"));
const tarballs = join(scratch, "tarballs");
mkdirSync(tarballs);

// Serve them as the release does. A process of its own, because the installs
// below block this one.
const server = spawn(process.execPath, ["-e", `
  const { createReadStream } = require("node:fs");
  const { basename, join } = require("node:path");
  const server = require("node:http").createServer((req, res) =>
    createReadStream(join(process.argv[1], basename(req.url))).on("error", () => res.writeHead(404).end()).pipe(res));
  server.listen(0, "127.0.0.1", () => console.log(server.address().port));
`, tarballs], { stdio: ["ignore", "pipe", "inherit"] });
process.on("exit", () => {
  server.kill();
  rmSync(scratch, { recursive: true, force: true });
});
const [port] = await once(server.stdout, "data");
const baseUrl = `http://127.0.0.1:${String(port).trim()}`;
const packed = packForRelease(tarballs, baseUrl);

// A scratch consumer: real peers, and links to only the packages that no other
// package brings in. The rest have to arrive by themselves.
const broughtIn = ["shared", "table", "advanced-search", "explorer"].map((pkg) => `@sheetbase-labs/sheetbase-${pkg}`);
const deps = {
  react: "^19.1.0",
  "react-dom": "^19.1.0",
  "@tanstack/react-virtual": "^3.14.10",
  // Multiplex's optional peers, one for each of its routers.
  "@tanstack/react-router": "^1.172.1",
  next: "^16.5.3",
  ...Object.fromEntries(packed.filter(({ name }) => !broughtIn.includes(name)).map(({ name, file }) => [name, `${baseUrl}/${file}`])),
};
writeFileSync(join(scratch, "package.json"), JSON.stringify({
  name: "pack-smoke-consumer",
  private: true,
  dependencies: deps,
  devDependencies: { typescript: "^5.7.2", "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0", vite: "^6.0.5" },
}, null, 2));
writeFileSync(join(scratch, "tsconfig.json"), JSON.stringify({
  compilerOptions: {
    strict: true, noEmit: true, module: "esnext", moduleResolution: "bundler",
    jsx: "react-jsx", target: "es2022", skipLibCheck: false,
  },
  include: ["smoke.tsx"],
}));

writeFileSync(join(scratch, "smoke.tsx"), `
import { buildPredicate, toFieldDataType } from "@sheetbase-labs/sheetbase-shared";
import { createMemoryPagedAdapter, DataPageCache } from "@sheetbase-labs/sheetbase-table";
import { AdvancedSearch } from "@sheetbase-labs/sheetbase-advanced-search";
import { App as Explorer } from "@sheetbase-labs/sheetbase-explorer";
import { SchemaEditor } from "@sheetbase-labs/sheetbase-schemaeditor";
import { RulesEngine, ruleWritesForRows } from "@sheetbase-labs/sheetbase-rulesengine";
import { MemorySource, SheetbaseStudio, createHttpSource, filterToSql } from "@sheetbase-labs/sheetbase-studio";
import { openInMultiplex } from "@sheetbase-labs/sheetbase-multiplex";
import { restoreWorkspace } from "@sheetbase-labs/sheetbase-multiplex/core";
import { NextMultiplex } from "@sheetbase-labs/sheetbase-multiplex/next";
import { MultiplexBoot } from "@sheetbase-labs/sheetbase-multiplex/next/boot";
import { TanStackMultiplex } from "@sheetbase-labs/sheetbase-multiplex/tanstack";

export const smoke = {
  buildPredicate, toFieldDataType, createMemoryPagedAdapter, DataPageCache,
  AdvancedSearch, Explorer, SchemaEditor, RulesEngine, ruleWritesForRows,
  MemorySource, SheetbaseStudio, createHttpSource, filterToSql,
  openInMultiplex, restoreWorkspace,
};
export const panes = [
  <MultiplexBoot key="boot" />,
  <NextMultiplex key="next" storageKey="a">page</NextMultiplex>,
  <TanStackMultiplex key="tanstack" storageKey="a">page</TanStackMultiplex>,
];
export const studio = <SheetbaseStudio sources={new MemorySource({ tables: [{ id: "t", rows: [{ a: 1 }] }] })} />;
export const element = <AdvancedSearch />;
`);

// An app on each bundler. A worker that a library points at the wrong place
// typechecks, and only fails here.
writeFileSync(join(scratch, "index.html"), '<div id="root"></div><script type="module" src="/main.tsx"></script>');
writeFileSync(join(scratch, "main.tsx"), `
import { createRoot } from "react-dom/client";
import "@sheetbase-labs/sheetbase-table/styles.css";
import { smoke, studio } from "./smoke";

Object.assign(window, { smoke });
createRoot(document.getElementById("root")!).render(studio);
`);
mkdirSync(join(scratch, "app"));
writeFileSync(join(scratch, "app", "layout.tsx"), `
import "@sheetbase-labs/sheetbase-table/styles.css";
import type { ReactNode } from "react";

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
`);
writeFileSync(join(scratch, "app", "page.tsx"), `"use client";
import { App as Explorer } from "@sheetbase-labs/sheetbase-explorer";
import { Spreadsheet } from "@sheetbase-labs/sheetbase-table";

const data = new Map([["A1", "=6*7"]]);

export default function Page() {
  return <><Spreadsheet initialData={data} /><Explorer /></>;
}
`);
// tsc has checked the packages' types already; this is about the bundle.
writeFileSync(join(scratch, "next.config.mjs"), "export default { typescript: { ignoreBuildErrors: true } };");

run("bun", ["install"], scratch);
// One copy of each: a second copy of shared would have its own React context.
const copies = readdirSync(join(scratch, "node_modules"), { recursive: true })
  .filter((path) => /(^|\/)@sheetbase-labs\/[^/]+$/.test(path));
if (copies.length !== packed.length) throw new Error(`expected one copy of each package, found:\n${copies.join("\n")}`);
run("bun", ["x", "tsc", "-p", "tsconfig.json"], scratch);
run("node", ["node_modules/vite/bin/vite.js", "build"], scratch);
run("node", ["node_modules/next/dist/bin/next", "build"], scratch);
// Multiplex ships its files as tsc wrote them, so Node must find each import.
run("node", ["--input-type=module", "-e", ["", "/core", "/tanstack", "/next", "/next/boot"]
  .map((entry) => `await import("@sheetbase-labs/sheetbase-multiplex${entry}");`).join("")], scratch);
console.log("\npack smoke passed: all tarballs install from links, typecheck and build as a consumer.");
server.kill();

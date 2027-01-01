#!/usr/bin/env node
/**
 * Pack every published package for the GitHub release, where anyone can install
 * it from a link with no account or token. See scripts/lib/pack.mjs.
 *
 * Usage: node scripts/pack-release.mjs <out-dir>   (after `bun run build:lib`)
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { packForRelease } from "./lib/pack.mjs";

const out = process.argv[2];
if (!out) {
  console.error("usage: node scripts/pack-release.mjs <out-dir>");
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(new URL("../packages/shared/package.json", import.meta.url), "utf8"));
packForRelease(resolve(out), `https://github.com/sheetbase-labs/sheetbase-components/releases/download/v${version}`);

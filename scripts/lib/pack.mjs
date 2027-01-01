/**
 * Pack the publishable packages as tarballs that install from a link.
 *
 * A package published to a registry asks that registry for its siblings, and
 * GitHub Packages answers nobody who has not signed in. In these tarballs each
 * sibling is the link to its own tarball, so one link brings in the rest, and an
 * app with several packages still gets one copy of each. pnpm 11 and later take
 * that only with `blockExoticSubdeps: false`.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(new URL("../..", import.meta.url).pathname);

/** Every published package, in dependency order. */
export const publishable = ["shared", "table", "advanced-search", "explorer", "schema-editor", "rules-engine", "studio", "multiplex"];

/** `@scope/name` at 1.2.3 → `scope-name-1.2.3.tgz`, as `npm pack` names it. */
export const tarballName = (name, version) => `${name.replace("@", "").replace("/", "-")}-${version}.tgz`;

/**
 * Pack every package into `out`, with its siblings as links under `baseUrl`.
 * @returns {{ name: string, file: string }[]}
 */
export function packForRelease(out, baseUrl) {
  mkdirSync(out, { recursive: true });
  const packages = publishable.map((pkg) => {
    const dir = join(root, "packages", pkg);
    const text = readFileSync(join(dir, "package.json"), "utf8");
    const manifest = JSON.parse(text);
    const file = tarballName(manifest.name, manifest.version);
    return { dir, text, manifest, name: manifest.name, file };
  });

  const links = Object.fromEntries(packages.map(({ name, file }) => [name, `${baseUrl}/${file}`]));

  for (const { dir, text, manifest, name, file } of packages) {
    const dependencies = Object.fromEntries(
      Object.entries(manifest.dependencies ?? {}).map(([dep, range]) => {
        if (!range.startsWith("workspace:")) return [dep, range];
        if (!links[dep]) throw new Error(`${name} depends on ${dep}, which is not published`);
        return [dep, links[dep]];
      }),
    );
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify({ ...manifest, dependencies }, null, 2));
      execFileSync("bun", ["pm", "pack"], { cwd: dir, stdio: ["ignore", "ignore", "inherit"] });
    } finally {
      writeFileSync(join(dir, "package.json"), text);
    }
    renameSync(join(dir, file), join(out, file));
    console.log(`packed ${name} -> ${file}`);
  }
  return packages.map(({ name, file }) => ({ name, file }));
}

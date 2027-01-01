/**
 * Pack the publishable packages as tarballs that install from a link.
 *
 * A package published to a registry asks that registry for its siblings, and
 * GitHub Packages answers nobody who has not signed in. These tarballs name
 * their siblings as peers instead, so the app lists every link in one command:
 * no token, and one copy of shared. A link to the sibling as a dependency would
 * be shorter, but pnpm 11 and later refuse links that a dependency brings in.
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
 * Pack every package into `out`, with its siblings as peers.
 * @returns {{ name: string, file: string }[]}
 */
export function packForRelease(out) {
  mkdirSync(out, { recursive: true });
  const packages = publishable.map((pkg) => {
    const dir = join(root, "packages", pkg);
    const text = readFileSync(join(dir, "package.json"), "utf8");
    const manifest = JSON.parse(text);
    const file = tarballName(manifest.name, manifest.version);
    return { dir, text, manifest, name: manifest.name, file };
  });

  for (const { dir, text, manifest, name, file } of packages) {
    const own = Object.entries(manifest.dependencies ?? {});
    const isSibling = ([, range]) => range.startsWith("workspace:");
    const released = {
      ...manifest,
      dependencies: Object.fromEntries(own.filter((entry) => !isSibling(entry))),
      peerDependencies: {
        ...manifest.peerDependencies,
        ...Object.fromEntries(own.filter(isSibling).map(([dep]) => [dep, manifest.version])),
      },
    };
    try {
      writeFileSync(join(dir, "package.json"), JSON.stringify(released, null, 2));
      execFileSync("bun", ["pm", "pack"], { cwd: dir, stdio: ["ignore", "ignore", "inherit"] });
    } finally {
      writeFileSync(join(dir, "package.json"), text);
    }
    renameSync(join(dir, file), join(out, file));
    console.log(`packed ${name} -> ${file}`);
  }
  return packages.map(({ name, file }) => ({ name, file }));
}

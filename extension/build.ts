// Builds the unpacked extension into dist/: public/ as it is, the two scripts in X's pages as
// classic scripts, the worker as a module, and the popup.

import { cpSync, rmSync } from "node:fs";

const root = import.meta.dir;
const dist = `${root}/dist`;

// Bun resolves the "development" export condition unless NODE_ENV is production.
const shared = {
  target: "browser",
  conditions: "production",
  define: { "process.env.NODE_ENV": '"production"' },
  minify: { syntax: true },
} satisfies Partial<Bun.BuildConfig>;

/** One build each: content scripts can't be modules, and one classic-script build for both would put all of each in both. */
export const buildPageScripts = (outdir?: string) =>
  Promise.all(["page", "content"].map((name) => Bun.build({ ...shared, entrypoints: [`${root}/src/${name}.ts`], format: "iife", outdir })));

if (import.meta.main) {
  rmSync(dist, { recursive: true, force: true });
  cpSync(`${root}/public`, dist, { recursive: true, filter: (src) => !/\/\.[^/]+$/.test(src) });
  cpSync(`${root}/src/content.css`, `${dist}/content.css`);
  const builds = await Promise.all([
    buildPageScripts(dist),
    Bun.build({ ...shared, entrypoints: [`${root}/src/background.ts`], format: "esm", outdir: dist }),
    Bun.build({ ...shared, entrypoints: [`${root}/src/popup.html`], outdir: dist, naming: { entry: "[name].[ext]", chunk: "[name].[ext]", asset: "[name].[ext]" } }),
  ]);
  const files = builds.flat().flatMap((b) => b.outputs.map((o) => o.path.slice(dist.length + 1)));
  console.log(["manifest.json", "icons/", "content.css", ...files].join("\n"));
}

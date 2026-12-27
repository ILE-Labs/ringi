// Makes `dist/`, the package that goes to npm. All of Ringi is in one file there, `ringi.mjs`, which also runs alone:
// `npm run pack`
//
// The same source gives the same bytes on every computer, so anybody can check a release. Nothing gets in that isn't in
// the source or in a library that the lock file names, and nothing about the computer that made it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import type { Plugin } from "esbuild";

import { textOf } from "../src/program/code.ts";
import { PATHS } from "../src/program/page.ts";
import { Libraries } from "./libraries.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const at = (path: string): string => join(ROOT, path);
/** Every file ends its lines in the same way, or the bytes would depend on the computer. */
const alike = (path: string, text: string): string => {
  if (text.includes("\r")) throw new Error(`${path} has Windows line ends. Get the source anew with git, which keeps them out.`);
  return text;
};
const read = (path: string): string => alike(path, readFileSync(at(path), "utf8"));
const { name, version, description, license, engines } = JSON.parse(read("package.json"));
const minimum = /^>=(\d+)$/.exec(engines.node)?.[1];
if (minimum === undefined) throw new Error("package.json has to say from which version of Node.js on Ringi runs, as >=26");

/** A text as it is, over several lines, so that whoever reads the packed file can read this too. */
const literal = (text: string): string => `\`${text.replace(/[\\`]|\$(?=\{)/g, "\\$&")}\``;
const texts = `export const VERSION = ${JSON.stringify(version)};
export const TEXTS = {
${PATHS.map((path) => `  ${JSON.stringify(path)}: ${literal(alike(`src${path}`, textOf(path)))},`).join("\n")}
};`;

const ringi: Plugin = {
  name: "ringi",
  setup({ onResolve, onLoad }) {
    onResolve({ filter: /^\.\/code\.ts$/ }, () => ({ path: at("pack/code.ts") }));
    onResolve({ filter: /^ringi:texts$/ }, ({ path }) => ({ path, namespace: "ringi" }));
    onLoad({ filter: /^ringi:texts$/, namespace: "ringi" }, () => ({ contents: texts, loader: "js" }));
    // Node's own modules are asked for one after the other, behind the lines that an old Node ends at. It looks for an
    // `import` before it runs anything. Libraries call them by their old names, without "node:".
    onResolve({ filter: /^[^./]/ }, ({ path }) => (isBuiltin(path) ? { path: path.replace(/^(?:node:)?/, "node:"), namespace: "node" } : undefined));
    onLoad({ filter: /^node:/, namespace: "node" }, ({ path }) => ({ contents: `module.exports = process.getBuiltinModule(${JSON.stringify(path)});`, loader: "js" }));
    // Two programs in C that `ws` takes if they happen to be there, and goes on without. In the packed file it looks for
    // them nowhere, or whatever lies beside that file under such a name would run.
    onResolve({ filter: /^(?:bufferutil|utf-8-validate)$/ }, ({ path }) => ({ path, namespace: "nowhere" }));
    onLoad({ filter: /./, namespace: "nowhere" }, ({ path }) => ({ contents: `throw new Error(${JSON.stringify(`${path} isn't part of Ringi`)});`, loader: "js" }));
  },
};

const libraries = new Libraries(ROOT);
const ESBUILD = "node_modules/esbuild";
for (const folder of [ESBUILD, `node_modules/@esbuild/${process.platform}-${process.arch}`]) await libraries.check(folder);
// With this, another program would run in its place.
delete process.env["ESBUILD_BINARY_PATH"];
const { build } = await import("esbuild");

const { outputFiles, metafile } = await build({
  absWorkingDir: ROOT,
  entryPoints: ["pack/ringi.ts"],
  outfile: "dist/ringi.mjs",
  bundle: true,
  write: false,
  metafile: true,
  format: "esm",
  platform: "node",
  // Only so that an old Node can read all of it and says what's missing. It knows `?.`, but esbuild avoids it there.
  target: "node14.21",
  supported: { "optional-chain": true },
  charset: "utf8",
  legalComments: "none",
  logLevel: "warning",
  plugins: [ringi],
});

const inputs = Object.keys(metafile.inputs);
const folders = new Set(inputs.flatMap((path) => /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/.exec(path)?.[0] ?? []));
const known = new Set<string>();
for (const folder of folders) for (const file of await libraries.check(folder)) known.add(file);
const strange = inputs.filter((path) => !/^(?:src|pack|node|nowhere|ringi)[/:](?!.*node_modules)/.test(path) && !known.has(path));
if (strange.length > 0) throw new Error(`These files don't belong to Ringi: ${strange.join(", ")}`);
const outside = Object.values(metafile.outputs).flatMap(({ imports }) => imports.map(({ path }) => path));
if (outside.length > 0) throw new Error(`The packed file would still have to load ${outside.join(", ")}`);

const LINE = `// ${"-".repeat(110)}`;
const licenceOf = (title: string, path: string): string =>
  [LINE, `// ${title}`, "//", ...read(path).trimEnd().split("\n").map((line) => `// ${line}`.trimEnd())].join("\n");
const licences = [
  licenceOf("Ringi's own licence", "LICENSE"),
  ...[...folders].sort().map((folder) => licenceOf(`${relative("node_modules", folder).replaceAll("\\", "/")} ${libraries.versionOf(folder)}`, `${folder}/LICENSE`)),
  licenceOf(`esbuild ${libraries.versionOf(ESBUILD)}, which put all this together and added a few lines of its own at the beginning`, `${ESBUILD}/LICENSE.md`),
];

const first = read("pack/first.js").replaceAll("VERSION", version).replaceAll("MINIMUM", minimum);
const packed = `${first}\n${outputFiles[0]?.text ?? ""}\n${licences.join("\n")}\n`;
if (packed.includes(ROOT) || packed.includes(JSON.stringify(ROOT).slice(1, -1))) throw new Error("The packed file names a folder of this computer");

const HOME = "https://github.com/ILE-Labs/ringi";
const manifest = {
  name,
  version,
  description,
  license,
  homepage: `${HOME}#readme`,
  repository: { type: "git", url: `git+${HOME}.git` },
  type: "module",
  bin: { ringi: "ringi.mjs" },
  files: ["ringi.mjs"],
};
// On npm the README stands alone, so each link of it has to lead to the repository by itself.
const readme = read("README.md").replace(/\]\((?!https:)/g, `](${HOME}/blob/main/`);
if (!existsSync(at("dist"))) mkdirSync(at("dist"));
for (const [file, text] of [
  ["ringi.mjs", packed],
  ["package.json", `${JSON.stringify(manifest, null, 2)}\n`],
  ["README.md", readme],
  ["LICENSE", read("LICENSE")],
] as const) {
  writeFileSync(at(`dist/${file}`), text);
}
console.log(`dist/ringi.mjs: ${Buffer.byteLength(packed).toLocaleString("en-US")} bytes`);

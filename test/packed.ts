// With this loaded, the tests run against the packed Ringi: `npm run test:packed`. Whatever a test takes from one of the
// modules below comes out of `dist/ringi.mjs` then. What it expects still comes from the source, so the two are compared.

import * as module from "node:module";

interface Resolved {
  readonly url: string;
  readonly format?: string | null;
}
type Resolve = (specifier: string, context: { readonly parentURL?: string }, next: (specifier: string, context: object) => Resolved) => Resolved;
// The types for Node that this repository has don't know it yet.
const { registerHooks } = module as unknown as { registerHooks: (hooks: { readonly resolve: Resolve }) => void };

/** For the tests that start Ringi as somebody does (`program/started.ts`). */
const MAIN = "dist/ringi.mjs";
process.env["RINGI_PACKED"] = MAIN;

const TESTS = new URL(".", import.meta.url).href;
const PACKED = new URL(`../${MAIN}`, import.meta.url).href;
/** The parts that `pack/ringi.ts` gives out: what opens the browser, the checker, the end, the page's files, all of Ringi, and the server. */
const PARTS = new Set(["browser", "checker", "end", "page", "ringi", "server"].map((name) => new URL(`../src/program/${name}.ts`, import.meta.url).href));

registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context);
    return PARTS.has(found.url) && context.parentURL?.startsWith(TESTS) ? { ...found, url: PACKED, format: "module" } : found;
  },
});

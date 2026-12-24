// The page's own files, read once when Ringi starts. No request ever names a file on the disk.

import { readFileSync } from "node:fs";
import * as module from "node:module";

export interface PageFile {
  readonly type: string;
  readonly body: string;
}

// The types for Node that this repository has don't know it yet.
const { stripTypeScriptTypes } = module as unknown as { stripTypeScriptTypes: (code: string) => string };

const read = (path: string): string => readFileSync(new URL(`..${path}`, import.meta.url), "utf8");
const html = (body: string): PageFile => ({ type: "text/html; charset=utf-8", body });

/** Each file is served under its path in `src`. A script goes out as it is, with only its types taken away. */
const TYPES = [
  ["/page/style.css", "text/css; charset=utf-8"],
  ["/page/icon.svg", "image/svg+xml"],
  ["/page/page.ts", "text/javascript; charset=utf-8"],
  ["/page/compare.ts", "text/javascript; charset=utf-8"],
  ["/page/dom.ts", "text/javascript; charset=utf-8"],
  ["/page/group.ts", "text/javascript; charset=utf-8"],
  ["/page/home.ts", "text/javascript; charset=utf-8"],
  ["/page/ask.ts", "text/javascript; charset=utf-8"],
  ["/page/payment.ts", "text/javascript; charset=utf-8"],
  ["/page/press.ts", "text/javascript; charset=utf-8"],
  ["/page/renew.ts", "text/javascript; charset=utf-8"],
  ["/page/talk.ts", "text/javascript; charset=utf-8"],
  ["/program/shapes.ts", "text/javascript; charset=utf-8"],
  ["/words/labels.ts", "text/javascript; charset=utf-8"],
  ["/words/refusals.ts", "text/javascript; charset=utf-8"],
] as const;

/** With a group, its page comes first, and the one for files is at `/check`. */
export function pageFiles(hasGroup: boolean) {
  const pages = new Map([[hasGroup ? "/check" : "/", read("/page/index.html")]]);
  if (hasGroup) pages.set("/", read("/page/group.html"));
  const files = new Map(
    TYPES.map(([path, type]): [string, PageFile] => {
      const text = read(path);
      return [path, { type, body: path.endsWith(".ts") ? stripTypeScriptTypes(text) : text }];
    }),
  );
  return {
    /** For a browser that Ringi didn't open. */
    closed: html(read("/page/closed.html")),
    /** What a path stands for in the browser that Ringi opened. */
    open: (path: string, token: string): PageFile | undefined => {
      const page = pages.get(path);
      return page === undefined ? files.get(path) : html(page.replace("TOKEN", token));
    },
  };
}

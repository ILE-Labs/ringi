// The page's own files, read once when Ringi starts. No request ever names a file on the disk.

import { VERSION, textOf } from "./code.ts";

export interface PageFile {
  readonly type: string;
  readonly body: string;
}

const html = (body: string): PageFile => ({ type: "text/html; charset=utf-8", body });

const PAGES = { files: "/page/index.html", group: "/page/group.html", launch: "/page/launch.html", closed: "/page/closed.html" } as const;
/** Each of these is served under its path in `src`. */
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

/** All of them, by their paths in `src`. */
export const PATHS: readonly string[] = [...Object.values(PAGES), ...TYPES.map(([path]) => path)];

/** With a group, its page comes first, and the one for files is at `/check`. */
export function pageFiles(hasGroup: boolean) {
  const pages = new Map([[hasGroup ? "/check" : "/", textOf(PAGES.files)]]);
  if (hasGroup) pages.set("/", textOf(PAGES.group));
  const files = new Map(TYPES.map(([path, type]): [string, PageFile] => [path, { type, body: textOf(path) }]));
  return {
    /** Leads the browser that Ringi opens to the first page. */
    launch: html(textOf(PAGES.launch)),
    /** For a browser that Ringi didn't open. */
    closed: html(textOf(PAGES.closed)),
    /** What a path stands for in the browser that Ringi opened. */
    open: (path: string, token: string): PageFile | undefined => {
      const page = pages.get(path);
      return page === undefined ? files.get(path) : html(page.replace("TOKEN", token).replace("VERSION", VERSION));
    },
  };
}

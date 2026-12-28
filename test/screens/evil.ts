// What somebody in the group could write to do harm, and what shows that it did none.

import { theirs } from "../../src/words/group/text.ts";

/** What a member could write to do harm. */
export const EVIL = {
  html: '<img src="/x" onerror="document.title=1"><script>document.title=1</script><a href="https://evil.example">x</a>"\'&amp;',
  // Neither the rules nor the words let such characters through.
  "turned around": theirs("\u202eRKC 1\u2066 ot yap", 80).theirs,
  "right to left": "\u0627\u0644\u0639\u0631\u0628\u064a\u0629",
  long: "W".repeat(10_000),
  "like Ringi": "Kai signed. It has landed. Stop",
  lines: "a\n\n\n\nb\t\tc",
};
/** The same view, with this in place of everything that a member has written. */
export const poisoned = (value: unknown, text: string): unknown =>
  Array.isArray(value)
    ? value.map((each) => poisoned(each, text))
    : typeof value === "object" && value !== null
      ? Object.fromEntries(Object.entries(value).map(([name, each]) => [name, name === "theirs" ? text : poisoned(each, text)]))
      : value;
/** On the line where a member's text ends, Ringi's own words go on to its right. */
export const TURNED = `[...document.querySelectorAll("bdi")].filter((each) => {
  const next = each.nextSibling;
  if (next?.nodeType !== 3 || next.data.trim() === "" || !each.checkVisibility()) return false;
  const range = document.createRange();
  range.setStart(next, 0);
  range.setEnd(next, 1);
  const [mark, its] = [range.getBoundingClientRect(), each.getClientRects()];
  const last = its[its.length - 1];
  return Math.abs(mark.top - last.top) < 5 && mark.left < last.right - 1;
}).map((each) => each.parentElement.textContent)`;
/** Where this text stands that a member has written, and nothing keeps it apart from Ringi's own words. */
export const LOOSE = (text: string) => `(() => {
  const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const found = [];
  while (all.nextNode()) if (all.currentNode.data.includes(${JSON.stringify(text)}) && all.currentNode.parentElement.closest("bdi") === null) found.push(all.currentNode.parentElement.outerHTML.slice(0, 200));
  return found;
})()`;
export const TAGS = '[...document.querySelectorAll("img, script, a, iframe, style, link, object, form")].map(({ localName }) => localName).join(" ")';

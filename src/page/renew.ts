// Parts of the page that are drawn from what the program says, and drawn anew only when that has changed. So whatever
// somebody reads, has marked, or has the keyboard on stays as it is, however often the page asks.

import { goTo, make } from "./dom.ts";

export interface Part<Data> {
  readonly element: HTMLElement;
  readonly show: (data: Data) => void;
}

type Tag = "div" | "p" | "span" | "ul" | "ol" | "li" | "h1" | "h2";

/** Whoever had the keyboard on something in there has it on the same thing afterwards, or at least still there. */
function keeping(element: HTMLElement, change: () => void) {
  const { activeElement } = document;
  const id = activeElement !== null && element.contains(activeElement) ? activeElement.id : null;
  change();
  if (id === null || element.contains(document.activeElement)) return;
  goTo(document.getElementById(id) ?? element);
}

export function part<Data>(name: Tag, kind: string, draw: (data: Data) => readonly (Node | string)[]): Part<Data> {
  const element = make(name, kind);
  let last = "";
  return {
    element,
    show(data) {
      const now = JSON.stringify(data);
      if (now === last) return;
      last = now;
      keeping(element, () => element.replaceChildren(...draw(data)));
    },
  };
}

/** One part for each of these, which stays the same one wherever it moves. */
export function parts<Data>(name: Tag, kind: string, keyOf: (data: Data) => string, make_: (data: Data) => Part<Data>): Part<readonly Data[]> {
  const element = make(name, kind);
  const all = new Map<string, Part<Data>>();
  return {
    element,
    show(items) {
      keeping(element, () => {
        const keys = new Set(items.map(keyOf));
        for (const [key, its] of all) {
          if (keys.has(key)) continue;
          its.element.remove();
          all.delete(key);
        }
        let next = element.firstElementChild;
        for (const item of items) {
          const key = keyOf(item);
          const its = all.get(key) ?? make_(item);
          all.set(key, its);
          its.show(item);
          if (its.element === next) next = next.nextElementSibling;
          else element.insertBefore(its.element, next);
        }
      });
    },
  };
}

// Somebody who uses no mouse.

import assert from "node:assert/strict";

import type { Hands } from "./player.ts";

/** Where the keyboard is: its name, how far down on the page it stands, and whether that can be seen. */
const STOP = `(() => {
  const at = document.activeElement;
  const shown = at.id === "neuron-file" ? at.labels[0] : at;
  const { outlineStyle, outlineWidth } = getComputedStyle(shown);
  const { top, bottom, left, right } = shown.getBoundingClientRect();
  return {
    name: at.labels?.[0]?.textContent ?? at.textContent,
    top: top + scrollY,
    left,
    isMarked: outlineStyle !== "none" && parseFloat(outlineWidth) >= 2,
    outside: top >= -1 && bottom <= innerHeight + 1 && left >= 0 && right <= innerWidth ? null : { top, bottom, left, right, innerHeight, innerWidth },
  };
})()`;

/** Goes on with the Tab key until something with this name has the keyboard. */
export async function tabTo({ tab, key }: Hands, name: string) {
  let last: { top: number; left: number } | null = null;
  for (let i = 0; i < 40; i++) {
    await key("Tab");
    const stop = await tab.run(STOP);
    assert.ok(stop.isMarked, `nobody sees that the keyboard is on "${stop.name}"`);
    assert.equal(stop.outside, null, `"${stop.name}" isn't on the screen: ${JSON.stringify(stop.outside)}`);
    assert.ok(last === null || stop.top > last.top - 5 || stop.left > last.left, `the keyboard jumps up to "${stop.name}"`);
    last = stop;
    if (stop.name.startsWith(name)) return;
  }
  assert.fail(`no way to "${name}"`);
}
/** Enter that only chooses a Chinese or a Japanese character: as most browsers tell it, and as Safari does. */
export async function chooseCharacter({ tab }: Hands) {
  for (const how of ["isComposing: true", "keyCode: 229"]) await tab.run(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ${how} }));`);
  await new Promise((resolve) => setTimeout(resolve, 300));
}
/** Somebody types: whole words at once, as an input method does. */
export const write = ({ tab }: Hands, text: string) => tab.send("Input.insertText", { text });

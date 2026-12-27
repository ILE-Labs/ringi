// The ten ways in which a first draft of the rules broke, on the screen: played with the real rules (`screens/rows.ts`).
// People do what their Ringi says. So a wrong word in one of these ends in a second payment, or somebody waits for ever.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import type { View } from "../src/program/calls.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { openedOnPage } from "./screens/onpage.ts";
import { against } from "./screens/player.ts";
import { rows } from "./screens/rows.ts";
import type { SceneOf } from "./screens/scenes.ts";
import { homeText, openedText, viewFor } from "./screens/text.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const ROWS = rows();

/** What each of them has to read, and what would be wrong. */
const TOLD: Readonly<Record<string, readonly [says: readonly string[], never: RegExp]>> = {
  "1. Kai, who hasn't heard of Lin's signature, sees the payment in a block": [["Nothing waits for you.", "In a block since 09:04 today, 0 of 24"], /turn \(since|Check and sign|Landed 24 Dec/],
  "1. Kai, who hasn't heard of Lin's signature, sees that it has landed": [["Nothing waits for you.", "Landed 24 Dec, 09:04"], /turn \(since|Check and sign/],
  "1. Kai opens it": [["The money has arrived. Nothing is left to do.", "No signature for it is here: it was signed outside Ringi, or the news of it hasn't come yet."], /Sign in Neuron|Ask anew|Take it back|Correct it/],
  "1b. Kai, after a payment by hand": [["! Somebody has to look at this payment", "Until it's cleared up, nothing can be signed for “Hall for the meeting”.", "Only what's above waits for you."], /Check and sign|turn \(since/],
  "1b. Kai has said that it was by hand": [["Lin's turn (since", "Sam's turn (since", "Rui's turn (since", "You're the backup"], /has to look|signed/],
  "1b. Kai opens the request that waited": [["Signed this already? Then sign it once more: another payment came first", "[Sign in Neuron]"], /has to look/],
  "2. Sam, before one payment ends two requests": [["Kai asked for the same. One payment ends both.", "Lin asked for the same. One payment ends both."], /Landed/],
  "2. Sam, after it": [["One payment was for both: this and “Lamps”", "One payment was for both: this and “Hall”"], /turn \(since|Check and sign/],
  "2. Kai opens the one that wasn't signed": [["One payment was for both: this request and Lin's “Lamps”. If the second one is still needed, ask for it again."], /Ask anew/],
  "3. Sam, after a signature and a no": [["(X) K Kai signed, 24 Dec", "(-) L Lin said no, 24 Dec", "( ) S Your turn (since"], /Refused/],
  "3. Kai, who has to sign once more": [["( ) K Your turn (since", "( ) S Sam's turn (since"], /Kai signed|You signed|Refused/],
  "3. Kai opens it": [["Signed this already? Then sign it once more: another payment came first", "Lin said no: “Too much.”", "[Sign in Neuron]"], /You signed|Refused/],
  "4. Lin, four requests at once": [["Hall  100 CKB", "Chairs  90 CKB", "Lamps  80 CKB", "Doors  70 CKB"], /Waits|enough money/],
  "4. Lin, more than there is": [["Nothing waits for you.", "The group doesn't have enough money for this"], /Check and sign/],
  "4. Lin opens it": [["Ringi goes on by itself when there's more."], /\[Sign in Neuron\]/],
  "5. Lin, after trying to take Kai out": [["You are Lin", "Kai's turn (since"], /taken out|isn't in the group/],
  "5. Kai, whom Lin tried to take out": [["You are Kai", "( ) K Your turn (since"], /taken out|isn't in the group/],
  "6. Sam, taken back when enough had signed": [["Taken back by Kai, 24 Dec, but it can still land", "Lamps  70 CKB  <New address>  [Check and sign]", "Hall  100 CKB  [Open]"], /Not paid/],
  "6. Sam opens it": [["Kai took it back on 24 Dec: “They paid it themselves”", "Enough had signed it before, so it can still land."], /\[Sign in Neuron\]|[Aa]sk .*(again|anew)/],
  "6. Sam, when its money has gone elsewhere": [["# Not paid", "Taken back by Kai, 24 Dec"], /can still land|[Aa]sk .*(again|anew)/],
  "6. Sam opens it once more": [["Kai took it back on 24 Dec: “They paid it themselves”"], /can still land|\[Sign in Neuron\]|[Aa]sk .*(again|anew)/],
  "7. Lin, when Kai's Ringi has written too much": [["Kai's Ringi has written 2,000 messages, and nobody's Ringi takes more from one.", "Hall  100 CKB", "Chairs  90 CKB"], /Nothing waits/],
  "8. Sam, before the news that Sam is in": [["This Ringi isn't in the group yet", "There's no request here yet."], /Nobody has asked|Ask for a payment/],
  "8. Sam, after it": [["You are Sam", "Lin signed, 24 Dec", "Kai's turn (since"], /isn't in the group/],
  "9. Sam, a payment out of a hundred cells": [["6,100 CKB", "Lin signed, 24 Dec"], /too large|enough money/],
  "9. Kai opens it when it has landed": [["The money has arrived.", "6,100 CKB to this address", "Lin signed", "Sam signed"], /Careful|CAREFUL/],
  "10. Lin, when something of another group comes": [["Nobody has asked for a payment yet. Everybody in the group can.", "500 CKB"], /90 CKB|CAREFUL/],
};

test("in each of the ten, everybody reads what's so, and nothing that would make them pay again or wait for ever", () => {
  assert.deepEqual(Object.keys(ROWS), Object.keys(TOLD));
  for (const [name, [says, never]] of Object.entries(TOLD)) {
    const view = viewFor(ROWS[name] as SceneOf);
    const text = (view.opened === null ? homeText(view) : openedText(view.opened)).join("\n").replace(/[‹›]/g, "");
    for (const each of says) assert.ok(text.includes(each), `${name}: "${each}" isn't in\n${text}`);
    assert.doesNotMatch(text, never, name);
  }
});

test("each of the ten is on the screen as it's told, also on the smallest one", CHROME, async () => {
  let scene = Object.values(ROWS)[0] as SceneOf;
  const view = (open: string | null): View => JSON.parse(JSON.stringify(viewFor({ ...scene, open }))) as View;
  const { tab, text, open, home, outside } = await against(chrome, { view: async (its) => view(its.open) });
  for (const [name, each] of Object.entries(ROWS)) {
    scene = each;
    const wanted = view(scene.open);
    if (wanted.opened === null) {
      await home(wanted).catch((error: Error) => assert.fail(`${name}: ${error.message}`));
    } else {
      await open(scene.open as string);
      assert.equal(await text(), openedOnPage(wanted.opened), name);
    }
    assert.deepEqual(await outside(320), [], name);
  }
  assert.deepEqual([...tab.problems], []);
});

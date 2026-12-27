// The whole way through both programs: what the page showed is in the file that Neuron opens, Neuron signs it, and the
// page says who has signed only when the signature is there.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { transactionHash } from "../src/engine/hash.ts";
import { read, type Hex, type RawTransaction } from "../src/engine/index.ts";
import { readFromNeuron } from "../src/neuron/index.ts";
import { LABELS } from "../src/words/labels.ts";
import { sign } from "./build.ts";
import { keyOf } from "./chain.ts";
import { openInNeuron, type MultisigConfig } from "./neuron/scripted.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { KAI, LIN, SAM, SETTINGS, at, paid, signed, signerOf, turn } from "./screens/answers.ts";
import { play, type Player } from "./screens/player.ts";
import type { Stage } from "./screens/stage.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false, timeout: 170_000 };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const CONFIG: MultisigConfig = {
  r: SETTINGS.config.require_first_n,
  m: SETTINGS.config.threshold,
  blake160s: SETTINGS.config.public_key_hashes,
  lockCodeHash: SETTINGS.lock.code_hash,
};

/** A member's own Neuron with the file that the page has put into "Sign here". */
function neuronOf({ stage }: { readonly stage: Stage }, seat: number, signed: readonly Hex[]) {
  const { made } = stage.placed.at(-1) ?? assert.fail("there's no file");
  assert.ok(made.neuron.outcome === "written");
  const wallet = { blake160s: [signerOf(seat)], signRecoverable: (message: Hex, member: Hex) => sign(message, keyOf(member)) };
  const earlier = (hash: Hex) => ({ ...stage.ledger.transactions.get(hash), hash, witnesses: [] });
  return { made, neuron: openInNeuron(made.neuron.file, CONFIG, wallet, signed, earlier) };
}

/** From "Check and sign" to the steps in Neuron. */
async function toNeuron({ press, sees }: Player): Promise<void> {
  await press("Check and sign");
  await sees(LABELS.compare);
  await press(LABELS.sign);
  await sees(LABELS.isNew);
  await press(LABELS.signAnyway);
  await sees("Now sign it in Neuron");
}

test("the first one signs in Neuron, and the page says so only once the signature is there", CHROME, async () => {
  const lin = await play(chrome, LIN, (stage) => {
    const asked = stage.ask(1);
    // It takes the signature out of the file, as the real program does.
    stage.load = async (request, file) => {
      stage.loaded.push({ request, file });
      const { made } = stage.placed.at(-1) ?? assert.fail("there's no file");
      const found = read(made.file);
      assert.ok(found.outcome === "accepted");
      const answer = readFromNeuron(file, found.payment);
      if (answer.outcome !== "signed") return { outcome: "can't", reason: answer.reason, sentence: answer.sentence };
      assert.deepEqual(answer.signatures.map(({ signer }) => signer), [signerOf(LIN)]);
      const signing = { payment: made.payment, cells: [stage.money.out_point], signed: signed([LIN, stage.now]), isComplete: false, heldBy: null };
      stage.replace(asked.id, { signing, missing: 1, turn: turn([[KAI, stage.now]], [SAM]) });
      return { outcome: "signed" };
    };
  });
  await toNeuron(lin);
  const { made, neuron } = neuronOf(lin, LIN, []);
  // The page names the button that Neuron shows, and the payment is the one on the screen.
  assert.equal(neuron.button, "Sign & Export");
  assert.ok((await lin.text()).includes(neuron.button) && !(await lin.text()).includes("Sign & Broadcast"));
  await lin.tab.run('document.querySelector("summary").click();');
  await lin.sees(made.payment);
  // Whoever presses "Export Tx" in Neuron saves a file without a signature.
  await lin.choose(neuron.exportUnsigned());
  await lin.sees("Nothing was signed.");
  assert.doesNotMatch(await lin.text(), /You signed/);
  await lin.choose(neuron.signAndExport());
  await lin.sees("You signed");
  await lin.sees("Waiting for Kai");
  assert.equal(lin.stage.loaded.length, 2);
  assert.equal(await lin.button(LABELS.sign), null);
});

test("the last one sends it from Neuron, and the page says sent, in a block and landed, each when it's so", CHROME, async () => {
  const kai = await play(chrome, KAI, (stage) => void stage.ask(1, { by: [[LIN, at(12)]] }));
  const { stage, sees, text, renew } = kai;
  const [asked] = stage.requests;
  assert.ok(asked !== undefined);
  await toNeuron(kai);
  const { made, neuron } = neuronOf(kai, KAI, [signerOf(LIN)]);
  assert.equal(neuron.button, "Sign & Broadcast");
  assert.ok((await text()).includes(neuron.button) && !(await text()).includes("Sign & Export"));
  // What Neuron sends is the payment that was on the screen.
  const sent = neuron.confirm() as RawTransaction;
  assert.equal(transactionHash(sent), made.payment);
  assert.doesNotMatch(await text(), /\bSent\b|You signed/);
  const both = signed([LIN, at(12)], [KAI, stage.now]);
  const signing = { payment: made.payment, cells: [stage.money.out_point], signed: both, isComplete: true, heldBy: null };
  stage.replace(asked.id, { signing, missing: 0, turn: turn([], [SAM]) });
  stage.so = { atNeuron: [], sent: new Map([[made.payment, stage.now]]) };
  await renew();
  await sees("Sent");
  await sees("You signed");
  assert.doesNotMatch(await text(), /The money has arrived|In a block/);
  const block = paid(1, asked.id, stage.now, 3n, { payment: made.payment, signed: both });
  stage.replace(asked.id, { paid: block, turn: null });
  stage.so = {};
  await renew();
  await sees("In a block, 3 of 24");
  assert.doesNotMatch(await text(), /The money has arrived/);
  stage.replace(asked.id, { state: "landed", paid: { ...block, depth: 24n, isSettled: true } });
  await renew();
  await sees("The money has arrived.");
});

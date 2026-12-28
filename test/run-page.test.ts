// The page's own calls over real running programs: what three members read and press, from asking to "landed".

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { Calls, Opened, View } from "../src/program/calls.ts";
import { deskOf } from "../src/program/desk.ts";
import type { Running } from "../src/program/run.ts";
import { plain } from "../src/words/group/text.ts";
import { PAYEE, addressOf, groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { openFor, peopleOf, told, type Person } from "./run/people.ts";
import { quickCheck } from "./screens/stage.ts";

after(closeAll);

function viewOf(answer: { readonly outcome: string }): View {
  assert.equal(answer.outcome, "view", told(answer));
  return answer as View;
}

async function openedIn(desk: Calls, id: string): Promise<Opened> {
  const { opened } = viewOf(await desk.view({ open: id }));
  assert.ok(opened !== null);
  return opened;
}
const read = (opened: Opened): string => [plain(opened.heading), ...opened.says.map(({ text }) => plain(text))].join(" ");

test("three members ask, check and sign on their pages, one saves a file in Neuron, and the last one's Neuron sends it", async (t) => {
  const settings = groupOf();
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, all } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person, Person];
  const running = await all();
  const look = async (): Promise<void> => {
    for (const each of running) await each.look();
  };
  const now = () => Number(chain.blocks.at(-1)!.header.timestamp) + 4000;
  const desks = running.map(({ program }) => deskOf(program, { check: quickCheck, zone: "UTC", now, patience: 20_000, limit: 60_000 }));
  const [first, second, asking] = desks as [Calls, Calls, Calls];
  const atStart = await first.view({ open: null });
  assert.ok(atStart.outcome === "view" && !atStart.fresh.isNow && atStart.blocks.every(({ cards }) => cards.length === 0), "before the first look there's what's on the disk, and that's no request yet");
  await look();

  const form = { purpose: "Hall for the meeting", recipient: "", link: "", payee: addressOf(PAYEE), amount: "100", due: "", note: "" };
  const looked = await asking.look({ form, corrects: null, isOneMore: false });
  assert.ok(looked.outcome === "look", told(looked));
  const sent = await asking.ask({ draft: looked.draft });
  assert.ok(sent.outcome === "asked", told(sent));
  await look();
  await look();
  const id = sent.request;

  const press = async (desk: Calls, person: Person) => {
    const opened = await openedIn(desk, id);
    assert.ok(opened.payment !== null && "shown" in opened.payment, `${person.name} can sign: ${told(opened)}`);
    const done = await desk.sign({ request: id, shown: opened.payment.shown as string });
    assert.equal(done.outcome, "done", told(done));
    return openFor(person, id, settings, chain);
  };
  const waitUntil = async (what: string, isSo: () => boolean): Promise<void> => {
    for (let i = 0; i < 2400 && !isSo(); i += 1) await sleep(25);
    assert.ok(isSo(), what);
  };
  const isWaiting = ({ program }: Running) => program.facts().atNeuron.length > 0;

  const one = await press(first, ada);
  assert.equal(one.button, "Sign & Export");
  writeFileSync(join(ada.signHere, "transaction_1766600000000.json"), one.signAndExport());
  await waitUntil("Ringi finds the file that Neuron saved", () => !isWaiting(running[0]!));
  await look();
  const other = await press(second, ben);
  assert.equal(other.button, "Sign & Broadcast");
  assert.ok("result" in chain.send(other.confirm()));
  await look();
  assert.ok(!isWaiting(running[1]!), "the last signature came from a node");
  await look();
  assert.match(read(await openedIn(asking, id)), /on its way|Sent|sent/);
  chain.mine(27);
  await look();
  const texts = await Promise.all(desks.map(async (desk) => read(await openedIn(desk, id))));
  for (const text of texts) assert.match(text, /[Ll]anded|on the chain/, text);
  t.diagnostic(texts[2] ?? "");
});

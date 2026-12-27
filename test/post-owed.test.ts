// Who still has to get what: nothing that was shown as sent is lost, nothing goes out for ever, and a new start goes on
// where the last one ended. Two relays that do as strfry does, and a disk in memory.

import assert from "node:assert/strict";
import { test } from "node:test";

import { publicKeyOf, type NostrEvent } from "../src/nostr/event.ts";
import { Desk } from "../src/post/clock.ts";
import { ASK } from "../src/post/limits.ts";
import { Notebook } from "../src/post/notebook.ts";
import type { Item } from "../src/post/outside.ts";
import { Owed } from "../src/post/owed.ts";
import { Relay } from "../src/post/relay.ts";
import { Sending } from "../src/post/send.ts";
import { open } from "../src/post/wrap.ts";
import { Disk } from "./post/disk.ts";
import { Keeper, readerOf } from "./post/keeper.ts";
import { Time } from "./post/time.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** The time outside when a test begins, in seconds. */
const START = 1_800_000_000;

const secrets = [1, 2, 3, 4].map((i) => new Uint8Array(32).fill(i));
const [me, lin, kai, rui] = secrets.map(publicKeyOf) as [string, string, string, string];

/** One computer, whose program can be started again. */
class Computer {
  readonly time = new Time();
  readonly disk = new Disk(this.time);
  readonly keepers = ["a", "b"].map((name) => new Keeper(`wss://${name}.relay.example/`, this.time, () => this.now()));
  /** All that's on the disk, as the rules part would have read it. */
  readonly items = new Map<string, Item>();
  relays: readonly Relay[] = [];
  owed!: Owed;
  notebook!: Notebook;
  changes = 0;

  now(): number {
    return START + Math.floor(this.time.now() / 1_000);
  }

  /** An item that's on the disk, made so many seconds ago. */
  item(name: string, key = me, age = 0): Item {
    const id = Buffer.from(name.padEnd(32, " ")).toString("hex");
    const item = { id, key, time: (this.now() - age) * 1_000 };
    this.items.set(id, item);
    this.disk.items.set(id, JSON.stringify({ name }));
    return item;
  }

  start(readers: readonly string[]): Computer {
    const { time, disk, items } = this;
    const store = disk.open();
    const desk = new Desk(time);
    this.relays = this.keepers.map(({ address, dial }) => new Relay(address, dial, time, desk, () => 0.5));
    const sending = new Sending(this.relays, time, () => this.now());
    this.notebook = new Notebook(store, time);
    const owed = new Owed({
      me,
      relays: this.relays.map(({ address }) => address),
      sending,
      notebook: this.notebook,
      clock: time,
      time: () => this.now(),
      items,
      text: (id) => store.items.get(id),
      changed: () => void (this.changes += 1),
    });
    this.owed = owed;
    owed.start(readers);
    for (const [i, relay] of this.relays.entries()) {
      relay.start({ opened: () => sending.opened(i), lost: () => sending.lost(i), next: () => sending.next(i) });
    }
    return this;
  }

  /** The program is gone, without a word. */
  kill(): Computer {
    this.disk.kill();
    this.owed.stop();
    for (const relay of this.relays) relay.stop();
    return this;
  }
}

/** Which items came to a relay for whom, in order. */
const came = ({ handedIn }: { readonly handedIn: readonly NostrEvent[] }, from = 0): string[] =>
  handedIn.slice(from).map((event) => {
    const reader = [me, lin, kai, rui].indexOf(readerOf(event)!);
    const opened = open(event, secrets[reader]!, readerOf(event)!);
    return `${(JSON.parse("text" in opened ? opened.text : "{}") as { name: string }).name} for ${["me", "Lin", "Kai", "Rui"][reader]}`;
  });
const sorted = <T>(texts: Iterable<T>) => [...texts].sort();

test("my item goes to everybody who counts, and it's shown as sent once that's on the disk", async () => {
  const at = new Computer().start([lin, kai]);
  at.disk.takes = 5 * SECOND;
  const item = at.item("request");
  at.owed.send(item);
  at.owed.send(at.item("older", rui));
  await at.time.pass(5 * SECOND);
  assert.deepEqual(at.owed.shown(item.id), { sent: [], has: [] });
  await at.time.pass(10 * SECOND);
  assert.deepEqual(sorted(at.owed.shown(item.id).sent), sorted([lin, kai]));
  assert.ok(at.changes > 0);
  for (const keeper of at.keepers) {
    assert.deepEqual(sorted(came(keeper)), ["older for Kai", "older for Lin", "request for Kai", "request for Lin"]);
  }
});

test("a full disk: not shown as sent, until it could be noted", async () => {
  const at = new Computer().start([lin]);
  at.disk.isFull = true;
  const item = at.item("request");
  at.owed.send(item);
  await at.time.pass(10 * MINUTE);
  assert.deepEqual(at.owed.shown(item.id).sent, []);
  at.disk.isFull = false;
  await at.time.pass(2 * MINUTE);
  assert.deepEqual(at.owed.shown(item.id).sent, [lin]);
});

test("a new start sends what isn't there yet, and nothing else", async () => {
  const at = new Computer();
  const [a, b, c] = ["a", "b", "c"].map((name) => at.item(name));
  // At this relay only one of them arrives, and only for Lin. At the other one nothing.
  const [first, second] = at.keepers;
  first!.refuses = (event) => (came({ handedIn: [event] })[0] === "a for Lin" ? undefined : "error: no");
  second!.isDown = true;
  at.start([lin, kai]);
  await at.time.pass(MINUTE);
  assert.deepEqual(at.owed.shown(a!.id).sent, [lin]);

  at.kill();
  first!.refuses = () => undefined;
  const before = first!.handedIn.length;
  at.start([lin, kai]);
  // Whatever was shown as sent is still shown, before anything has happened.
  assert.deepEqual([a, b, c].map((item) => at.owed.shown(item!.id).sent), [[lin], [], []]);
  second!.isDown = false;
  await at.time.pass(MINUTE);
  assert.deepEqual(sorted(came(first!, before)), ["a for Kai", "b for Kai", "b for Lin", "c for Kai", "c for Lin"]);
  assert.equal(came(second!).length, 6);

  at.kill().start([lin, kai]);
  await at.time.pass(DAY);
  assert.deepEqual([first!.handedIn.length - before, second!.handedIn.length], [5, 6]);
});

test("killed at any moment: what was shown as sent stays so, and all of it arrives", async () => {
  for (let moment = 0; moment < 3_000; moment += 230) {
    const at = new Computer();
    const items = ["a", "b"].map((name) => at.item(name));
    at.start([lin, kai]);
    await at.time.pass(moment);
    const shown = items.map(({ id }) => at.owed.shown(id).sent);
    at.kill().start([lin, kai]);
    items.forEach(({ id }, i) => {
      for (const key of shown[i]!) assert.ok(at.owed.shown(id).sent.includes(key), `killed after ${moment} ms`);
    });
    await at.time.pass(MINUTE);
    for (const { id } of items) assert.deepEqual(sorted(at.owed.shown(id).sent), sorted([lin, kai]));
    for (const { kept } of at.keepers) {
      assert.deepEqual(sorted(new Set(came({ handedIn: kept }))), ["a for Kai", "a for Lin", "b for Kai", "b for Lin"]);
    }
  }
});

test("an old item that one relay has isn't offered to the others any more; one that nobody has is", async () => {
  const at = new Computer();
  const old = at.item("old", me, 4 * 86_400);
  at.disk.notes.set(`back ${old.id}`, { [at.keepers[0]!.address]: [lin] });
  at.start([lin, kai]);
  await at.time.pass(HOUR);
  assert.deepEqual([...new Set(at.keepers.flatMap((keeper) => came(keeper)))], ["old for Kai"]);
});

test("whoever has shown that they hold it doesn't get it again, and that's remembered", async () => {
  const at = new Computer();
  const item = at.item("request");
  at.keepers.forEach((keeper) => (keeper.isDown = true));
  at.start([lin, kai]);
  await at.time.pass(MINUTE);
  at.owed.shows(lin, [item.id, "f".repeat(64)]);
  assert.deepEqual(at.owed.shown(item.id), { sent: [], has: [lin] });
  await at.time.pass(SECOND);
  const [first, second] = at.keepers;
  first!.isDown = false;
  await at.time.pass(HOUR);
  assert.deepEqual(came(first!), ["request for Kai"]);
  second!.isDown = false;
  at.kill().start([lin, kai]);
  assert.deepEqual(at.owed.shown(item.id), { sent: [kai], has: [lin] });
  await at.time.pass(HOUR);
  assert.deepEqual(came(second!), ["request for Kai"]);
});

test("a key that's new gets my older items a little later, and one that's gone gets nothing more", async () => {
  const at = new Computer();
  const [old, held] = [at.item("old", me, 86_400), at.item("held", me, 86_400)];
  at.start([lin]);
  await at.time.pass(MINUTE);
  const before = at.keepers[0]!.handedIn.length;
  at.owed.counts([lin, rui]);
  const news = at.item("new");
  at.owed.send(news);
  await at.time.pass(MINUTE);
  assert.deepEqual(sorted(came(at.keepers[0]!, before)), ["new for Lin", "new for Rui"]);
  at.owed.shows(rui, [held.id]);
  await at.time.pass(2 * MINUTE);
  assert.deepEqual(came(at.keepers[0]!, before + 2), ["old for Rui"]);
  assert.deepEqual(sorted(at.owed.shown(old.id).sent), sorted([lin, rui]));

  at.keepers.forEach((keeper) => ((keeper.isDown = true), keeper.hangUp()));
  at.owed.send(at.item("last"));
  at.owed.counts([rui]);
  at.keepers.forEach((keeper) => (keeper.isDown = false));
  await at.time.pass(DAY);
  assert.deepEqual(came(at.keepers[0]!, before + 3), ["last for Rui"]);
});

test("everything for somebody who was just let in, also over several starts", async () => {
  const at = new Computer();
  for (let i = 0; i < 40; i += 1) at.item(`item ${i}`, i % 2 ? me : kai, 10 * 86_400);
  for (const { id, key } of at.items.values()) {
    if (key === me) at.disk.notes.set(`back ${id}`, Object.fromEntries(at.keepers.map(({ address }) => [address, [kai]])));
  }
  at.start([kai]);
  at.owed.counts([kai, rui]);
  at.owed.sendAll(rui);
  // What comes afterwards isn't among them.
  at.item("later", kai);
  for (const _ of [1, 2, 3]) {
    await at.time.pass(12 * SECOND);
    at.kill().start([kai, rui]);
    // Whoever let them in may say it at every start: a program can end at any moment.
    at.owed.sendAll(rui);
  }
  await at.time.pass(5 * MINUTE);
  for (const keeper of at.keepers) {
    const names = came(keeper);
    assert.equal(new Set(names).size, 40);
    assert.ok(names.every((name) => name.endsWith("for Rui")));
    // Only what was on its way at a kill came twice: what had been given back was noted seconds before.
    assert.ok(names.length <= 40 + 2 * 8, `${names.length} came`);
  }
  assert.equal(at.disk.notes.get(`all ${rui}`), "sent");
  at.kill().start([kai, rui]);
  at.owed.sendAll(rui);
  const before = at.keepers[0]!.handedIn.length;
  await at.time.pass(HOUR);
  assert.equal(at.keepers[0]!.handedIn.length, before);
});

test("everything for a newcomer: three days for a relay that's away, then it's done", async () => {
  const at = new Computer();
  const items = ["a", "b"].map((name) => at.item(name, kai, 10 * 86_400));
  at.start([kai, rui]);
  at.keepers[1]!.isDown = true;
  at.keepers[1]!.hangUp();
  at.owed.sendAll(rui);
  await at.time.pass(3 * DAY + HOUR);
  assert.equal(came(at.keepers[0]!).length, items.length);
  at.kill().start([kai, rui]);
  await at.time.pass(MINUTE);
  assert.equal(at.disk.notes.get(`all ${rui}`), "sent");
});

test("what somebody lacks goes there once, by another relay the next time, and seldom to whoever always lacks it", async () => {
  const at = new Computer();
  const item = at.item("theirs", kai, 86_400);
  at.start([lin, kai, rui]);
  await at.time.pass(SECOND);
  assert.equal(at.owed.repair(item.id, lin), true);
  assert.equal(at.owed.repair(item.id, lin), false);
  assert.equal(at.owed.repair("f".repeat(64), lin), false);
  await at.time.pass(MINUTE + SECOND);
  assert.equal(at.owed.repair(item.id, lin), true);
  await at.time.pass(MINUTE);
  assert.deepEqual(at.keepers.map((keeper) => came(keeper)), [["theirs for Lin"], ["theirs for Lin"]]);

  let times = 0;
  for (let i = 0; i < 7 * 24 * 60; i += 1) {
    if (at.owed.repair(item.id, rui)) times += 1;
    await at.time.pass(MINUTE);
  }
  assert.ok(times >= 11 && times <= 18, `${times} times in a week`);
  // They can say in between that they have it: that doesn't make it go there sooner.
  at.owed.shows(rui, [item.id]);
  assert.equal(at.owed.repair(item.id, rui), false);
  await at.time.pass(DAY);
  assert.equal(at.owed.repair(item.id, rui), true);
});

test("only so many repairs are on their way to one key, and the next ones follow", async () => {
  const at = new Computer();
  ASK.items = 5;
  const items = Array.from({ length: 8 }, (_, i) => at.item(`theirs ${i}`, kai, 86_400));
  at.start([lin, kai, rui]);
  await at.time.pass(SECOND);
  // They take it, and never give it back.
  for (const keeper of at.keepers) keeper.hides = () => true;
  const repair = (from: number) => items.slice(from).filter(({ id }) => at.owed.repair(id, lin)).length;
  assert.equal(repair(0), 5);
  await at.time.pass(2 * MINUTE);
  assert.equal(repair(5), 0);
  // Another key doesn't have to wait for that.
  assert.equal(at.owed.repair(items[7]!.id, rui), true);
  for (const keeper of at.keepers) keeper.hides = () => false;
  await at.time.pass(HOUR);
  assert.equal(repair(5), 3);
  ASK.items = 100;
});

test("a repair goes out although the first errand still waits for a relay that's away", async () => {
  const at = new Computer();
  const [there, away] = at.keepers as [Keeper, Keeper];
  away.isDown = true;
  const item = at.item("mine");
  at.start([lin]);
  await at.time.pass(MINUTE);
  assert.deepEqual(came(there), ["mine for Lin"]);
  there.forget();
  assert.equal(at.owed.repair(item.id, lin), true);
  await at.time.pass(MINUTE);
  assert.deepEqual(there.kept.map(readerOf), [lin]);
});

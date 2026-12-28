// Several members of one group, each with a program of their own that runs it (`src/program/run.ts`), on mock nodes and
// with folders on this computer's disk. They sign with test keys.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { Nodes } from "../../src/chain/index.ts";
import { read, type GroupSettings, type Payment } from "../../src/engine/index.ts";
import type { Hex, OutPoint } from "../../src/engine/sheet.ts";
import { copyWith } from "../../src/neuron/index.ts";
import { publicKeyOf } from "../../src/nostr/event.ts";
import type { Cannot, GroupProgram, Made } from "../../src/program/group.ts";
import { runWithOthers, type Own } from "../../src/program/others.ts";
import { nodesWith, type Clocks, type Others, type Outside } from "../../src/program/outside.ts";
import { runGroup, type Running } from "../../src/program/run.ts";
import { createStore, openStore, type Disk } from "../../src/store/index.ts";
import { readItem, writeItem, type Draft, type Request, type Wish } from "../../src/group/index.ts";
import { transactionHash } from "../../src/engine/hash.ts";
import { sign } from "../build.ts";
import { PAYEE, addressOf, groupOf, keyOf } from "../chain.ts";
import type { Chain } from "../chain/node.ts";
import { ROOMY } from "../chain/servers.ts";
import { AT, groupContent } from "../group/items.ts";
import { openInNeuron, type Opened } from "../neuron/scripted.ts";
import type { Loose } from "../vectors.ts";

/** Anything as text, for messages. */
export const told = (value: unknown): string => JSON.stringify(value, (_, each) => (typeof each === "bigint" ? `${each}` : each));

const idOf = (text: string): string | null => {
  const read = readItem(text);
  return read.outcome === "refused" ? null : read.item.id;
};

/** One member: their folder, their key, and their program while it runs. */
export interface Person {
  readonly name: string;
  readonly seat: number;
  readonly data: string;
  readonly signHere: string;
  /** "0x" for whoever has no key. */
  readonly signer: Hex;
  /** Their program's message key, for tests in which somebody writes what no Ringi would. */
  key: Uint8Array;
  /** A disk of their own in this program's memory, if a test wants to pull its plug. */
  disk: Disk | undefined;
  running: Running | null;
}

export interface People {
  readonly group: string;
  readonly settings: GroupSettings;
  readonly people: readonly Person[];
  /** Starts somebody's program, with something else in place of what's outside if a test wants that. */
  readonly start: (person: Person, change?: (outside: Outside) => Outside) => Promise<Running>;
  /** Starts everybody. */
  readonly all: () => Promise<Running[]>;
}

/** What the others have: everything that the running programs have on their disks. */
const othersOf = (people: readonly Person[], self: Person): Others => ({
  give: async () => {},
  ask: async () => {
    const running = people.flatMap((person) => (person === self || person.running === null ? [] : [person.running]));
    return running.length === 0 ? null : { texts: running.flatMap((each) => each.texts()), isAll: true };
  },
});

const on = ({ disk }: Person): { readonly disk?: Disk } => (disk === undefined ? {} : { disk });

/** A clock that's right: a few seconds after the newest block of this chain. */
export const clocksWith = (chain: Chain): Clocks => ({
  now: () => Number(chain.blocks.at(-1)?.header.timestamp) + 4000,
  passed: () => performance.now(),
});

/**
 * Sets up a group: the first one makes it and lets the others in, and everybody has a folder with the same items.
 * `content`: a group with other names, or with somebody who has no key and can only ask. `own`: the delivery is in their
 * programs, and at each start one gets this for it (`relays.ts`). Otherwise each has at every look what the others' programs
 * hold.
 */
export async function peopleOf(
  t: TestContext,
  chain: Chain,
  nodes: Nodes,
  settings: GroupSettings = groupOf(),
  diskFor: (seat: number) => Disk | undefined = () => undefined,
  content = groupContent(settings),
  own?: (person: Person) => Own,
): Promise<People> {
  const home = await mkdtemp(join(tmpdir(), "ringi-run-"));
  const people = content.seats.map(({ signer = "0x" }, seat): Person => {
    const name = ["Ada", "Ben", "Cleo", "Dan"][seat] ?? `Member ${seat}`;
    return { name, seat, data: join(home, name, "data"), signHere: join(home, name, "Sign here"), signer, key: new Uint8Array(), disk: diskFor(seat), running: null };
  });
  // First everybody stops, and then the folders go: a lock is named after its folder's number on the disk, and the next new
  // folder can get the number of one that's gone. Another test would find its own folder in use.
  t.after(async () => {
    for (const { name, running } of people) {
      const end = await Promise.race([running?.close(), sleep(30_000, "late", { ref: false })]);
      assert.notEqual(end, "late", `${name}'s program doesn't end`);
    }
    await rm(home, { recursive: true, force: true });
  });
  let first = "";
  const creator = people[0] as Person;
  let secret: Uint8Array = new Uint8Array();
  const store = await createStore(creator.data, idOf, (key) => {
    secret = key;
    const made = writeItem({ type: "group", group: null, content }, key, AT);
    assert(made.outcome === "written");
    first = made.text;
    return { id: made.item.id, text: made.text };
  }, on(creator));
  assert(store.outcome === "opened", told(store));
  const group = [...store.items.keys()][0] as string;
  const texts = [first];
  const stores = [store];
  for (const person of people.slice(1)) {
    const other = await openStore(person.data, group, idOf, { create: true, ...on(person) });
    assert(other.outcome === "opened", told(other));
    stores.push(other);
  }
  for (const [seat, each] of stores.entries()) {
    (people[seat] as Person).key = each.key();
    const made = writeItem({ type: "joined", group, content: { seat, key: publicKeyOf(each.key()) } }, secret, AT + 1);
    assert(made.outcome === "written");
    texts.push(made.text);
  }
  for (const each of stores) {
    const kept = await each.add(texts.map((text) => ({ id: idOf(text) as string, text })));
    assert.equal(kept.outcome, "saved");
    await each.close();
  }
  const start: People["start"] = async (person, change = (outside) => outside) => {
    const outsideWith = (others: Others): Outside =>
      change({
        nodes: nodesWith({ nodes, limits: ROOMY }),
        others,
        clocks: clocksWith(chain),
        signHere: person.signHere,
        usual: async () => [],
        filePause: 20,
        ...on(person),
      });
    const where = { data: person.data, group };
    const running = await (own === undefined ? runGroup(where, outsideWith(othersOf(people, person))) : runWithOthers(where, outsideWith, own(person)));
    assert(running.outcome === "running", told(running));
    person.running = running;
    return running;
  };
  return { group, settings, people, start, all: () => Promise.all(people.map((person) => start(person))) };
}

/** Takes what has to work. */
export function good<T extends { readonly outcome: string }>(answer: T): Exclude<T, Cannot> {
  assert.notEqual(answer.outcome, "can't", told(answer));
  return answer as Exclude<T, Cannot>;
}

/** Asks for a payment, as the page does it. */
export async function ask(program: GroupProgram, changes: Partial<Wish> = {}, purpose = "Hall for the meeting"): Promise<string> {
  const wish: Wish = { payee: addressOf(PAYEE), amount: 100_00000000n, link: null, corrects: null, ...changes };
  const can = program.before(wish);
  assert(can.outcome === "can ask", told(can));
  const { payee, amount } = wish;
  const made = program.write("request", { rules: 1, payee, amount, purpose, first: can.first, earlier: can.earlier });
  assert(made.outcome === "written", told(made));
  good(await program.add(made));
  return made.item.id;
}

/** An item that this member's message key has signed, whatever it says, as text. */
export function itemBy({ key }: Person, draft: Draft, time = AT + 60_000): string {
  const made = writeItem(draft, key, time);
  assert(made.outcome === "written", told(made));
  return made.text;
}

/** So many signatures in this member's name that nobody's key has made. */
export const madeUp = (person: Person, group: string, request: string, count: number, cells: readonly OutPoint[]): string[] =>
  Array.from({ length: count }, (_, i) => {
    const signature: Hex = `0x${"7".repeat(120)}${(i + 1).toString(16).padStart(8, "0")}00`;
    const payment: Hex = `0x${(i % 7).toString(16).padStart(64, "5")}`;
    return itemBy(person, { type: "signature", group, content: { request, cells: [...cells], payment, signer: person.signer, signature } });
  });

export function requestIn(program: GroupProgram, id: string): Request {
  const { answer } = program.facts();
  assert(answer?.outcome === "worked out", told(answer));
  const request = answer.requests.find((each) => each.id === id);
  assert(request !== undefined, "the request is there");
  return request;
}

export function paymentIn(made: Made): Payment {
  const accepted = read(made.file);
  assert(accepted.outcome === "accepted", told(accepted));
  return accepted.payment;
}

/** The payment's file with this member's signature, made by test code that knows nothing of Ringi. */
export function signedFile(made: Made, signer: Hex): Uint8Array {
  const payment = paymentIn(made);
  const [group] = payment.groups;
  assert(group !== undefined && group.kind !== null);
  return copyWith(payment, [{ group: group.lockHash, signer, signature: sign(group.message, keyOf(signer)) }]);
}

/** Makes what's offered and signs it, and hands the file back as somebody would who chose it by hand. */
export async function signByFile(person: Person, id: string): Promise<Made> {
  const { program } = person.running as Running;
  const { offer } = requestIn(program, id);
  assert(offer?.do === "sign" || offer?.do === "build", `${person.name} can sign: ${told(offer)}`);
  const made = good(await program.make(offer));
  assert.equal(made.outcome, "made");
  good(await program.load(id, signedFile(made as Made, person.signer)));
  return made as Made;
}

/** Makes what's offered and has its file for Neuron written into "Sign here", as the page does it after one press. */
export async function placeFor(person: Person, id: string): Promise<Made> {
  const { program } = person.running as Running;
  const { offer } = requestIn(program, id);
  assert(offer?.do === "sign" || offer?.do === "build", `${person.name} can sign: ${told(offer)}`);
  const made = good(await program.make(offer)) as Made;
  good(await program.place(id, made));
  return made;
}

/** Opens the file that lies there for a request in this member's Neuron. */
export function openFor({ running, signer, signHere }: Person, id: string, { config, lock }: GroupSettings, chain: Chain): Opened {
  const at = running?.program.facts().atNeuron.find(({ request }) => request === id);
  assert(at !== undefined, "there's a file for it");
  const file = readFileSync(join(signHere, at.file));
  const signed = Object.values<Hex[]>(JSON.parse(file.toString()).transaction.signatures).flat();
  const transactions = new Map(chain.blocks.flatMap(({ txs }) => txs.map((tx) => [transactionHash(tx), tx] as const)));
  const { require_first_n: r, threshold: m, public_key_hashes: blake160s } = config;
  const wallet = { blake160s: [signer], signRecoverable: (message: Hex, member: Hex) => sign(message, keyOf(member)) };
  const earlier = (hash: Hex): Loose => ({ ...transactions.get(hash), hash, witnesses: [] });
  return openInNeuron(file, { r, m, blake160s, lockCodeHash: lock.code_hash }, wallet, signed, earlier);
}

/** What a member sees, as text: everybody has to see the same. Amounts and blocks are written out. */
export const seen = (program: GroupProgram): string => {
  const { answer } = program.facts();
  if (answer?.outcome !== "worked out") return told(answer);
  const { requests, balance, unexplained } = answer;
  const same = requests.map(({ offer: _, turn, ...request }) => ({ ...request, turn: turn === null ? null : { ...turn, me: null } }));
  return told({ requests: same, balance, unexplained });
};

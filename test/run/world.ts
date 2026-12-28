// A group's life, by chance: every member's whole program, on mock nodes and a disk in memory. Items come late, twice and in any
// order. One of the two nodes is silent, lags or lies. Programs are killed and computers lose their power in the middle of
// anything, the rules throw now and then, old backups come back, clocks jump, blocks are undone. People correct and refuse, take back, pay by hand, and
// sign last in Neuron. In the end everything arrives, everybody is willing, and it's counted: was anything paid twice,
// forgotten, or said wrongly? What's true is worked out here from the mock chain alone.
//
// Between the programs there's either a post box that's made here, or the whole delivery with three relays. Those lie,
// refuse, forget and go away, computers sleep, and some have no network.

import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { transactionHash } from "../../src/engine/hash.ts";
import type { CellOutput, Hex, OutPoint } from "../../src/engine/sheet.ts";
import type { Answer, Request } from "../../src/group/index.ts";
import { ENGINE } from "../../src/group/signatures.ts";
import { publicKeyOf } from "../../src/nostr/event.ts";
import { nodesWith } from "../../src/program/outside.ts";
import type { Running } from "../../src/program/run.ts";
import { singleKey } from "../build.ts";
import { addressOf, groupOf } from "../chain.ts";
import { Chain, type MockNode } from "../chain/node.ts";
import { ROOMY } from "../chain/servers.ts";
import { money, pay, to, two } from "../chain/story.ts";
import { AT, groupContent } from "../group/items.ts";
import { FAULTS, mend } from "../post/story.ts";
import { Random } from "../random.ts";
import { MemoryDisk } from "../store/disk.ts";
import { Life } from "./life.ts";
import { openFor, paymentIn, peopleOf, seen, signedFile, told, type Person } from "./people.ts";
import { MINUTE, Relays } from "./relays.ts";

const DAY = 86_400_000;
const nameOf = ({ tx_hash, index }: OutPoint): string => `${tx_hash}:${Number(index)}`;
const short = (id: string): string => id.replace("0x", "").slice(0, 6);
/** Killed in the middle of it, or it failed. */
const DEAD = Symbol("dead");
/** A fault that nobody has thought of. */
const FAULT = "a fault made for the test";

/** What one of the two nodes does wrong. The other one is right all the time, but for a few moments of silence. */
export const MOODS: Readonly<Record<string, (node: MockNode, random: Random) => void>> = {
  right: () => {},
  silent: (node) => void (node.how = (socket) => socket.destroy()),
  behind: (node, random) => void (node.eyes.behind = random.pick([1, 3, 10, 40])),
  "behind with its lists": (node, random) => void (node.eyes.listBehind = random.pick([1, 3, 10])),
  "without what waits": (node) => void (node.eyes.hidesWaiting = true),
  "hides cells": (node, random) => {
    const place = random.int(0, 2);
    node.lie = to("get_cells", (page) => ({ ...page, objects: page.objects.filter((_: unknown, i: number) => i !== place) }));
  },
  "hides what was paid": (node) => {
    node.lie = to("get_transactions", (page) => ({ ...page, objects: page.objects.slice(0, 1) }));
  },
  "takes nothing": (node) => {
    node.lie = (call, answer) => (call.method === "send_transaction" ? { error: { code: -302, message: "no" } } : answer);
  },
  "says it has it, and hasn't": (node) => {
    const honest = node.eyes.answer.bind(node.eyes);
    node.eyes.answer = (call) => (call.method === "send_transaction" ? { result: transactionHash(call.params[0]) } : honest(call));
  },
};

export function become(node: MockNode, mood: string, random: Random): void {
  Object.assign(node, { how: null, lie: (_: unknown, answer: unknown) => answer });
  Object.assign(node.eyes, { behind: 0, listBehind: 0, hidesWaiting: false });
  delete (node.eyes as { answer?: unknown }).answer;
  (MOODS[mood] as (typeof MOODS)[string])(node, random);
}

/** The mock chain keeps the real one's first rule, or whatever goes wrong here isn't the program's fault. */
function checkChain({ blocks }: Chain): void {
  const [made, spent] = [new Set<string>(), new Set<string>()];
  for (const [height, { txs }] of blocks.entries()) {
    for (const tx of txs) {
      for (const { previous_output } of tx.inputs) {
        const name = nameOf(previous_output);
        // The first money comes from nowhere.
        assert.ok(height === 1 || (made.has(name) && !spent.has(name)), `the mock chain spends ${name} in block ${height}, and it isn't there`);
        spent.add(name);
      }
      for (const index of tx.outputs.keys()) made.add(`${transactionHash(tx)}:${index}`);
    }
  }
}

interface Member {
  readonly person: Person;
  life: Life;
  /** So far this computer's clock is off. */
  off: number;
  /** What its program said is kept: its own requests, and the payments that it has signed. */
  kept: Set<string>;
  backup: { readonly disk: MemoryDisk; readonly kept: ReadonlySet<string>; readonly byHand: ReadonlySet<Hex> } | null;
  byHand: Set<Hex>;
  lostPower: boolean;
  hadFault: boolean;
}
interface Signed {
  readonly who: Set<Hex>;
  readonly requests: Set<string>;
  readonly debts: Set<number>;
  readonly byHand: boolean;
}

export interface Told {
  readonly story: string[];
  readonly count: Map<string, number>;
}

export async function live(t: TestContext, seed: number, { story, count }: Told, isDelivered = false): Promise<void> {
  // What a program does at the same time as others mustn't change what happens next here.
  const [random, mail, faults, weather] = [0, 1, 2, 3].map((i) => new Random(seed + i * 1_000_000)) as [Random, Random, Random, Random];
  const say = (line: string): void => void story.push(line);
  const add = (what: string): void => void count.set(what, (count.get(what) ?? 0) + 1);
  const [threshold, keys] = random.pick([[2, [11, 12, 13]], [2, [11, 12, 13]], [1, [11, 12]], [2, [11, 12]], [3, [11, 12, 13]]] as const);
  const settings = groupOf(random.pick(["multisig-v2", "multisig-genesis"] as const), 0, threshold, keys);
  const amounts = Array.from({ length: random.int(1, 4) }, () => random.int(150, 900));
  const chain = new Chain();
  if (isDelivered) chain.late = AT + DAY - Number(chain.blocks[0]!.header.timestamp);
  chain.land(money(amounts, settings.lock)).mine(30);
  const { one, other, nodes } = await two(chain);
  const relays = isDelivered ? new Relays(chain, seed) : null;
  const [bad, fair] = random.chance(0.5) ? [one, other] : [other, one];
  const content = groupContent(settings, relays === null ? {} : { relays: relays.keepers.map(({ address }) => address) });
  const { people, start } = await peopleOf(t, chain, nodes, settings, (seat) => new MemoryDisk(new Random(seed * 10 + seat)), content, relays?.own);
  const payees = [201, 202, 203].map(singleKey);
  say(`${threshold} of ${keys.length}, cells of ${amounts} CKB`);

  let isCalm = false;
  let skipped = 0;
  let debts = 0;
  const debtOf = new Map<string, number>();
  const payments = new Map<Hex, Signed>();
  const post = new Set<string>();
  const over = new Set<string>();
  const first = nodesWith({ nodes: [one.url, "http://127.0.0.1:1"], limits: ROOMY }).send;

  // ---- What's true, from the chain alone.
  const truth = () => {
    const { made, spent, seen: landed } = chain.cells();
    const isOurs = (name: string): boolean => made.get(name)?.output.lock.args === settings.lock.args;
    const alive = [...made.keys()].filter((name) => isOurs(name) && !spent.has(name));
    /** Where a request's path ends: null if a payment left nothing for the group. */
    const endOf = (name: string): string | null => {
      const next = spent.get(name);
      if (next === undefined) return name;
      const index = landed.get(next)!.tx.outputs.findIndex(({ lock }) => lock.args === settings.lock.args);
      return index < 0 ? null : endOf(`${next}:${index}`);
    };
    return { made, landed, alive, endOf };
  };
  /** Whether more payments have landed than there are debts that they were signed for. */
  const isPaidTwice = (): boolean => {
    const by = new Map<number, Signed>();
    const place = (payment: Signed, tried: Set<number>): boolean => {
      for (const debt of payment.debts) {
        if (tried.has(debt)) continue;
        tried.add(debt);
        const there = by.get(debt);
        if (there !== undefined && !place(there, tried)) continue;
        by.set(debt, payment);
        return true;
      }
      return false;
    };
    const { landed } = truth();
    return [...payments].some(([hash, payment]) => !payment.byHand && landed.has(hash) && !place(payment, new Set()));
  };

  // ---- The members and their programs.
  const members = people.map((person): Member => ({ person, life: new Life(), off: 0, kept: new Set(), backup: null, byHand: new Set(), lostPower: false, hadFault: false }));
  /** With relays in between, time has to pass until something is done. */
  const during = <T>(work: Promise<T>): Promise<T> => relays?.during(work) ?? work;
  /** So much time passes. */
  const pass = async (milliseconds: number): Promise<void> => {
    skipped += milliseconds;
    if (relays === null) return;
    chain.late += milliseconds;
    await relays.pass(milliseconds);
  };
  const everything = (): string[] => [...new Set([...post, ...members.flatMap(({ person }) => person.running?.texts() ?? [])])];

  async function begin(member: Member): Promise<Running> {
    const { person } = member;
    const life = new Life();
    member.life = life;
    const running = await start(person, (outside) => ({
      ...outside,
      nodes: life.nodes(relays?.nodes(person, outside.nodes) ?? outside.nodes, first),
      disk: life.disk(person.disk as MemoryDisk),
      engine: {
        ...ENGINE,
        signerOf: (...asked) => {
          if (isCalm || !faults.chance(0.004)) return ENGINE.signerOf(...asked);
          add("faults");
          member.hadFault = true;
          throw new Error(FAULT);
        },
      },
      clocks:
        relays === null
          ? { now: () => outside.clocks.now() + member.off, passed: () => performance.now() + skipped }
          : { now: () => relays.date() + member.off, passed: relays.clocks(person).passed },
      others: relays !== null ? outside.others : {
        give: async (text) => {
          if (isCalm || mail.chance(0.7)) post.add(text);
        },
        ask: async () => {
          if (isCalm) return { texts: everything(), isAll: true };
          if (mail.chance(0.1)) return null;
          const some = mail.shuffled(everything().filter(() => mail.chance(0.6)));
          return { texts: [...some, ...some.slice(0, 2)], isAll: false };
        },
      },
      log: (line) => assert.ok(member.life !== life || line.includes(FAULT), `${person.name}: ${line}`),
    }));
    const texts = running.texts();
    for (const kept of member.kept) assert.ok(texts.some((text) => text.includes(kept)), `${person.name}'s program had said that ${short(kept)} is kept`);
    return running;
  }

  /** Does something, unless the program is killed in the middle of it. Then it's started again. */
  async function alive<T>(member: Member, work: () => Promise<T>): Promise<T | typeof DEAD> {
    const { person, life } = member;
    const done = work().catch((error: Error): typeof DEAD => {
      assert.ok(error.message === FAULT, error);
      return DEAD;
    });
    const answer = await during(Promise.race([done, life.end.then((): typeof DEAD => DEAD)]));
    if (answer !== DEAD || !life.isOver) return answer as T;
    const isPower = random.chance(0.5);
    say(`${person.name}'s ${isPower ? "computer loses its power" : "program is killed"} in the middle of "${life.calls.at(-1)}"`);
    add(isPower ? "power cuts" : "kills");
    // It stays so: what was damaged is told once somebody looks, and that can be several starts later.
    member.lostPower ||= isPower;
    await restart(member, isPower ? (person.disk as MemoryDisk).afterPowerCut() : (person.disk as MemoryDisk).afterKill());
    return DEAD;
  }
  async function restart(member: Member, disk: MemoryDisk): Promise<void> {
    // Nothing that the old one does gets through any more. This only ends what's left of it here.
    const { life, person } = member;
    life.endIn(0);
    relays?.kill(person);
    const last = person.running;
    Object.assign(person, { disk, running: null });
    await begin(member);
    life.bury();
    void last?.close().catch(() => {});
  }

  const answerOf = ({ person, lostPower, hadFault }: Member): Answer | null => {
    const { answer, troubles } = (person.running as Running).program.facts();
    // Only when the power goes in the middle of writing, some of it may be damaged.
    assert.ok(!troubles.some(({ reason }) => (reason === "look.failed" && !hadFault) || (reason.startsWith("files.") && !lostPower)), told(troubles));
    if (answer?.outcome === "worked out") return answer;
    assert.ok(answer === null || (hadFault && answer.reason === "group.failed"), told(answer));
    return null;
  };

  /** Nothing that a member reads may be wrong. */
  function judge({ person, byHand }: Member, { requests, unexplained, nodes }: Answer): void {
    const { landed, alive: there, endOf } = truth();
    const texts = (person.running as Running).texts();
    for (const { id, state, content, paid, offer } of requests) {
      const what = `${person.name} reads "${state}" for ${short(id)}`;
      if (paid !== null) {
        const tx = landed.get(paid.payment)?.tx;
        if (state === "landed") assert.ok(tx !== undefined, `${what}, and no block has it`);
        const isRight = tx?.outputs.some(({ lock, capacity }) => addressOf(lock) === content.payee && BigInt(capacity) === content.amount) ?? true;
        assert.ok(isRight || paid.version !== id, `${what}, and something else was paid`);
      }
      if (state === "over") {
        const end = endOf(nameOf(content.first));
        assert.ok(end === null || !there.includes(end), `${what}, and its money is there`);
        if (end !== null) over.add(end);
      }
      if (state !== "open" && state !== "refused") assert.equal(offer, null, `${what}, and something is offered`);
    }
    for (const { payment } of unexplained) {
      assert.ok(!byHand.has(payment), `${person.name} has said already that ${short(payment)} was by hand`);
      // Without a node it's from the last look, and the page says so.
      if (nodes.answered === 0) continue;
      const signed = payments.get(payment);
      // Whoever has the request and enough signatures knows what it was for.
      const known = texts.filter((text) => text.includes(payment) && text.includes('\\"signature\\"')).length;
      const isHere = [...(signed?.requests ?? [])].some((id) => texts.some((text) => text.includes(`"id":"${id}"`)));
      assert.ok(signed === undefined || signed.byHand || known < threshold || !isHere, `${person.name} is asked about ${short(payment)}, and has all that explains it`);
    }
  }

  // ---- What people do.
  async function sign(member: Member, request: Request): Promise<void> {
    const { person } = member;
    const { program } = person.running as Running;
    const { offer } = request;
    if (offer?.do !== "sign" && offer?.do !== "build") return;
    const made = await alive(member, () => program.make(offer));
    if (made === DEAD) return;
    if (made.outcome === "can't") {
      add(`can't be made: ${made.reason}`);
      return;
    }
    const hash = paymentIn(made).transactionHash;
    if (offer.do === "sign") assert.equal(hash, offer.payment);
    const signed = payments.get(hash) ?? { who: new Set(), requests: new Set(), debts: new Set(), byHand: false };
    payments.set(hash, signed);
    signed.debts.add(debtOf.get(request.id) as number);
    signed.requests.add(request.id);
    if (made.neuron.outcome === "written" && made.neuron.last && !isCalm && random.chance(0.4)) {
      if ((await alive(member, () => program.place(request.id, made))) === DEAD) return;
      if (!program.facts().atNeuron.some((each) => each.request === request.id)) return;
      const opened = openFor(person, request.id, settings, chain);
      signed.who.add(person.signer);
      chain.send(opened.confirm());
      add("signed last in Neuron");
      say(`${person.name} signs ${short(hash)} for ${short(request.id)} in Neuron, which sends it`);
      return;
    }
    const file = signedFile(made, person.signer);
    signed.who.add(person.signer);
    say(`${person.name} signs ${short(hash)} for ${short(request.id)}, ${signed.who.size} of ${threshold}`);
    const answer = await alive(member, () => program.load(request.id, file));
    if (answer === DEAD) return;
    if (answer.outcome === "can't") add(`can't be taken: ${answer.reason}`);
    else member.kept.add(hash);
  }

  async function act(member: Member): Promise<boolean> {
    const running = member.person.running as Running;
    if ((await alive(member, () => running.look())) === DEAD) return true;
    const answer = answerOf(member);
    if (answer === null) return false;
    judge(member, answer);
    for (const request of random.shuffled(answer.requests)) {
      const { offer } = request;
      if (offer?.do === "explain") {
        for (const payment of offer.payments) {
          const isByHand = payments.get(payment)?.byHand ?? true;
          if (!isCalm && !(isByHand && random.chance(0.5))) continue;
          const kept = await alive(member, () => running.program.byHand(payment));
          if (kept === DEAD) return true;
          member.byHand.add(payment);
          add("by hand, says somebody");
          say(`${member.person.name} says that ${short(payment)} was by hand`);
        }
        if (isCalm) return true;
      }
      if ((offer?.do === "sign" || offer?.do === "build") && (isCalm || random.chance(0.7))) {
        await sign(member, request);
        return true;
      }
    }
    return false;
  }

  async function ask(member: Member, corrects: Request | null): Promise<void> {
    const { program } = member.person.running as Running;
    if (answerOf(member) === null) return;
    const payee = corrects !== null && random.chance(0.5) ? corrects.content.payee : addressOf(random.pick(payees));
    let amount = BigInt(random.int(62, 66)) * 100_000_000n;
    const wish = { payee, amount, link: null, corrects: corrects?.id ?? null };
    let can = program.before(wish);
    if (can.outcome === "can ask" && can.same.length > 0) {
      amount = can.oneMore;
      can = program.before({ ...wish, amount });
      assert.ok(can.outcome !== "can ask" || can.same.length === 0, "one more is another one");
    }
    if (can.outcome !== "can ask") return add(`can't be asked: ${can.reason}`);
    const made = program.write("request", { rules: 1, payee, amount, purpose: "By chance", first: can.first, earlier: can.earlier });
    assert.ok(made.outcome === "written", told(made));
    const debt = corrects === null ? (debts += 1) : (debtOf.get(corrects.id) as number);
    debtOf.set(made.item.id, debt);
    say(`${member.person.name} asks ${short(made.item.id)}: ${amount} for debt ${debt}${corrects === null ? "" : `, instead of ${short(corrects.id)}`}, from ${short(can.first.tx_hash)}:${can.first.index}`);
    if ((await alive(member, () => program.add(made))) !== DEAD) member.kept.add(made.item.id);
  }

  async function payByHand(): Promise<void> {
    const { made, alive: there } = truth();
    const [name] = random.shuffled(there);
    if (name === undefined) return;
    const { output } = made.get(name)!;
    const ckb = Number(BigInt(output.capacity) / 100_000_000n);
    if (ckb < 130) return;
    const [tx_hash, index] = name.split(":") as [Hex, string];
    const some = pay([{ out_point: { tx_hash, index: `0x${Number(index).toString(16)}` }, output }], random.int(61, ckb - 65));
    const [their, rest] = some.outputs as [CellOutput, CellOutput];
    // Now and then nothing comes back to the group, and the path of every request for this money ends.
    const all = { ...their, capacity: `0x${(BigInt(their.capacity) + BigInt(rest.capacity)).toString(16)}` as const };
    const tx = random.chance(0.3) ? { ...some, outputs: [all], outputs_data: ["0x" as const] } : some;
    payments.set(transactionHash(tx), { who: new Set(), requests: new Set(), debts: new Set(), byHand: true });
    chain.send(tx);
    say(`by hand: ${short(transactionHash(tx))}${tx === some ? "" : ", everything"}`);
    add("paid by hand");
  }

  /** Something happens to a relay, or to somebody's network or computer. */
  async function disturb(relays: Relays): Promise<void> {
    const [keeper, member, dice] = [weather.pick(relays.keepers), weather.pick(members), weather.next()];
    const at = { random: () => weather.next(), members: people.map(({ key }) => ({ key: publicKeyOf(key) })) };
    if (dice < 0.35) weather.pick(FAULTS)(keeper, at);
    else if (dice < 0.6) mend(keeper);
    else if (dice < 0.7) keeper.forget();
    else if (dice < 0.75) keeper.hangUp();
    else if (dice < 0.8) keeper.forgetQuestions();
    else if (dice < 0.95) relays.network(member.person, weather.chance(0.6));
    else {
      say(`${member.person.name}'s computer sleeps for a while`);
      add("sleeps");
      relays.sleep(member.person);
      await pass(weather.int(1, 600) * MINUTE);
      relays.wake(member.person, weather.chance(0.5));
    }
  }

  // ---- The life itself.
  const mood = random.pick(Object.keys(MOODS));
  const isAlwaysSo = random.chance(0.5);
  become(bad, mood, random);
  say(`${bad === one ? "the first" : "the second"} node: ${mood}${isAlwaysSo ? ", all the time" : ""}`);
  add(`a node: ${mood}`);
  for (const member of members) await begin(member);
  for (let step = 0; step < 70; step += 1) {
    await pass(random.int(5, 200) * 1000);
    if (relays !== null && weather.chance(0.4)) await disturb(relays);
    const member = random.pick(members);
    const { person } = member;
    const dice = random.next();
    if (dice < 0.1 && debts < 4) await ask(member, null);
    else if (dice < 0.16) {
      const own = (answerOf(member)?.requests ?? []).filter(({ state, seat }) => state === "open" && seat === person.seat);
      const request = own.length === 0 ? null : random.pick(own);
      if (request !== null && random.chance(0.6)) await ask(member, request);
      else {
        const any = random.pick([request, ...(answerOf(member)?.requests ?? [])]);
        if (any === null || (any.state !== "open" && any.state !== "refused")) continue;
        say(`${person.name} says no to ${short(any.id)}`);
        const { program } = person.running as Running;
        const no = program.write("refused", { request: any.id });
        if (no.outcome === "written") await alive(member, () => program.add(no));
      }
    } else if (dice < 0.18) await payByHand();
    else if (dice < 0.56) await act(member);
    else if (dice < 0.6) await Promise.all([act(member), relays === null && (person.running as Running).take(random.shuffled(everything()).slice(0, 5))]);
    else if (dice < 0.78) chain.mine(random.pick([1, 1, 2, 5, 13, 30]));
    else if (dice < 0.81) {
      const blocks = random.pick([1, 2, 3, 8, 20]);
      chain.undo(Math.max(30, chain.height - blocks), Array.from({ length: blocks + 1 }, () => []));
      say(`${blocks} blocks are undone`);
    } else if (dice < 0.86) {
      if (!isAlwaysSo) become(bad, random.pick(Object.keys(MOODS)), random);
      become(fair, random.chance(0.4) ? "silent" : "right", random);
    } else if (dice < 0.89) member.off = random.pick([0, DAY, -DAY, 10 * DAY]);
    else if (dice < 0.91) {
      if (member.backup === null) member.backup = { disk: (person.disk as MemoryDisk).afterKill(), kept: new Set(member.kept), byHand: new Set(member.byHand) };
      else {
        say(`${person.name} goes back to a backup`);
        add("backups");
        const { disk, kept, byHand } = member.backup;
        Object.assign(member, { kept: new Set(kept), byHand: new Set(byHand), backup: null });
        await restart(member, disk);
      }
    } else {
      member.life.endIn(random.int(1, 30));
      for (let i = 0; i < 4 && member.life.calls.length > 0 && !member.life.isOver; i += 1) if (await act(member)) break;
      // It can also end in what's done in the background, when nobody waits for that any more. Then it starts again as well.
      if (member.life.isOver) await act(member);
      else member.life.endIn(Infinity);
    }
    checkChain(chain);
    assert.ok(!isPaidTwice(), "paid twice");
  }

  // ---- The end: everything arrives, everybody is willing, the nodes are right, and the chain only grows.
  isCalm = true;
  become(one, "right", random);
  become(other, "right", random);
  for (const member of members) member.off = 0;
  if (relays !== null) {
    // Whoever lacks something hears of it by the others' first lists.
    relays.keepers.forEach(mend);
    for (const member of members) {
      relays.network(member.person, true);
      await during((member.person.running as Running).close());
      await begin(member);
    }
    for (let i = 0; i < 15; i += 1) {
      await pass(2 * MINUTE);
      chain.mine();
      await during(Promise.all(members.map(({ person }) => (person.running as Running).look())));
    }
  }
  // What a wrong node once said stays for so many looks at most (`LIMITS.looks` in `src/chain/nodes.ts`).
  for (const { person } of members) for (let i = 0; i <= ROOMY.looks; i += 1) await during((person.running as Running).look());
  for (let round = 0, idle = 0; idle < 3; round += 1) {
    assert.ok(round < 80, "it never comes to an end");
    await pass(61_000);
    let isBusy = false;
    for (const member of members) for (let i = 0; i < 4 && (await act(member)); i += 1) isBusy = true;
    chain.mine(isBusy ? 3 : 27);
    idle = isBusy ? 0 : idle + 1;
  }
  for (const member of members) await act(member);
  assert.ok(!isPaidTwice(), "paid twice");
  const { landed, alive: there } = truth();
  for (const end of over) assert.ok(!there.includes(end), `${short(end)} was over, and its money came back`);
  const paidDebts = new Set([...payments].flatMap(([hash, { debts: all }]) => (landed.has(hash) ? [...all] : [])));
  for (const member of members) {
    const { program } = member.person.running as Running;
    for (const { id, state, offer } of (answerOf(member) as Answer).requests) {
      const what = `${member.person.name}, ${short(id)}: ${state}, ${told(offer)}`;
      add(`end: ${state}${state === "open" ? ` ${offer?.do ?? "nothing offered"}${offer?.do === "wait" ? ` ${offer.reason}` : ""}` : ""}`);
      if (state === "open") assert.ok(offer?.do === "wait" && offer.reason.startsWith("money."), what);
      if (state === "over") assert.ok(!paidDebts.has(debtOf.get(id) as number), what);
    }
    assert.deepEqual([...program.facts().sent.keys()], [], "nothing is on its way any more");
  }
  const ends = new Map<string, unknown>();
  for (const { byHand, person } of members) {
    const [known, end] = [[...byHand].toSorted().join(), JSON.parse(seen((person.running as Running).program))];
    if (ends.has(known)) assert.deepEqual(end, ends.get(known), "all who know the same see the same");
    ends.set(known, end);
  }
  await during(Promise.all(members.map(({ person }) => (person.running as Running).close())));
  for (const { person } of members) person.running = null;
  await Promise.all([one.close(), other.close()]);
}

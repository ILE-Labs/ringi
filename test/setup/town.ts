// People who set up a group and join it by themselves. Each has a computer with everything that stands behind the pages'
// calls, over relays for tests, and time passes only when a test says so (`test/run/relays.ts`).

import assert from "node:assert/strict";
import { join } from "node:path";
import type { TestContext } from "node:test";

import type { GroupSettings } from "../../src/engine/index.ts";
import { encodeAddress } from "../../src/engine/address.ts";
import type { Calls, Words } from "../../src/program/calls.ts";
import { deskOf } from "../../src/program/desk.ts";
import { openGroups, type Groups, type Here } from "../../src/program/groups.ts";
import { runWithOthers } from "../../src/program/others.ts";
import { nodesWith, type Nodes, type Outside } from "../../src/program/outside.ts";
import type { GroupForm, SetupCalls } from "../../src/program/setup-calls.ts";
import { setupOf } from "../../src/program/setup.ts";
import { plain } from "../../src/words/group/text.ts";
import { singleKey } from "../build.ts";
import { groupOf } from "../chain.ts";
import { Chain } from "../chain/node.ts";
import { ROOMY } from "../chain/servers.ts";
import { money, two } from "../chain/story.ts";
import { AT } from "../group/items.ts";
import { Random } from "../random.ts";
import { Life } from "../run/life.ts";
import { DAY, MINUTE, Relays, SECOND, type Somebody } from "../run/relays.ts";
import { quickCheck } from "../screens/stage.ts";
import { MemoryDisk } from "../store/disk.ts";
import { EMPTY } from "./scenes.ts";

export interface Neighbor extends Somebody {
  readonly data: string;
  readonly signHere: string;
  disk: MemoryDisk;
  life: Life;
  /** Their Ringi while it runs, and what their page can ask it. */
  groups: Groups | null;
  calls: SetupCalls | null;
}

/** What no page writes. */
const SILENT = new Set(["outcome", "group", "tone", "draft", "key"]);
/** What a page would say, as one line for each thing. */
export function linesIn(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null) return "";
  if ("theirs" in value) return value.theirs as string;
  if (Array.isArray(value)) return value.every((each) => typeof each === "string" || "theirs" in each) ? plain(value as Words) : value.map(linesIn).join("\n");
  return Object.entries(value).filter(([name]) => !SILENT.has(name)).map(([, each]) => linesIn(each)).filter((each) => each !== "").join("\n");
}

/** The address of the key with this number: it's among those of `groupOf`, or it's nobody's in the group. */
export const addressOfKey = (key: number): string => encodeAddress(singleKey(key), "testnet");

/** Lin's form: Lin and Kai sign, and Rui has no key. */
export const formFor = (relays: Relays, changes: Partial<GroupForm> = {}): GroupForm => ({
  ...EMPTY,
  name: "Treasury",
  people: [
    { name: "Lin", address: addressOfKey(11), chat: "" },
    { name: "Kai", address: addressOfKey(12), chat: "" },
    { name: "Rui", address: "", chat: "" },
  ],
  threshold: "2",
  me: 0,
  relays: relays.keepers.map(({ address }) => address).join(" "),
  ...changes,
});

export async function townOf<Name extends string>(
  t: TestContext,
  names: readonly Name[],
  { settings = groupOf("multisig-v2", 0, 2, [11, 12]), amounts = [1000], seed = 1 }: { readonly settings?: GroupSettings; readonly amounts?: readonly number[]; readonly seed?: number } = {},
) {
  const chain = new Chain();
  // The chain is some weeks old: whatever is written here is newer than its first block.
  chain.late = AT + 30 * DAY - Number(chain.blocks[0]!.header.timestamp);
  chain.land(money(amounts, settings.lock)).mine(30);
  const { nodes, one, other } = await two(chain);
  const relays = new Relays(chain, seed);
  const faults: string[] = [];
  const people = Object.fromEntries(
    names.map((name, i): [Name, Neighbor] => [name, { name, data: join("/", name, "data"), signHere: join("/", name, "Sign here"), disk: new MemoryDisk(new Random(seed * 10 + i)), life: new Life(), groups: null, calls: null }]),
  ) as Record<Name, Neighbor>;
  const all = Object.values<Neighbor>(people);

  /** Starts somebody's Ringi. It ends in the middle of this call to its disk or the nodes, if one is named. */
  async function start(person: Neighbor, last = Infinity, change = (outside: Outside) => outside): Promise<void> {
    assert.equal(person.groups, null);
    const life = new Life(last);
    person.life = life;
    const disk = life.disk(person.disk);
    const clocks = relays.clocks(person);
    const log = (line: string): void => void (life.isOver || faults.push(`${person.name}: ${line}`));
    const outside = (others: Outside["others"]): Outside =>
      change({
        nodes: life.nodes(relays.nodes(person, nodesWith({ nodes, limits: ROOMY })), async () => ({}) as Awaited<ReturnType<Nodes["send"]>>),
        others,
        clocks,
        signHere: person.signHere,
        usual: async () => [],
        filePause: 20,
        disk,
        log,
      });
    const opening = openGroups({
      data: person.data,
      disk,
      run: (where) => runWithOthers(where, outside, relays.own(person)),
      keep: async ({ look }, signal) => {
        const over = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
        while (!signal.aborted) {
          await look();
          await Promise.race([relays.wait(MINUTE), over]);
        }
      },
      desk: ({ program }): Calls => deskOf(program, { check: quickCheck, zone: "UTC", now: clocks.now, patience: 60_000 }),
      passed: clocks.passed,
      log,
    });
    const opened = await relays.during(Promise.race([opening, life.end]));
    if (opened === undefined) return;
    person.groups = opened;
    person.calls = setupOf(opened, { now: clocks.now, zone: "UTC" });
  }
  /** What their page asks, while time passes. If their program is killed meanwhile, there's no answer. */
  const ask = async <Call extends keyof SetupCalls>(person: Neighbor, name: Call, question: Parameters<SetupCalls[Call]>[0], file?: Uint8Array): Promise<Awaited<ReturnType<SetupCalls[Call]>>> => {
    assert.ok(person.calls !== null, `${person.name}'s Ringi runs`);
    const asked = (person.calls[name] as (question: unknown, file?: Uint8Array) => Promise<Awaited<ReturnType<SetupCalls[Call]>>>)(question, file);
    return relays.during(Promise.race([asked, person.life.end.then(() => Promise.reject(new Error("killed")))]));
  };
  const close = async (person: Neighbor): Promise<void> => {
    const { groups } = person;
    person.groups = person.calls = null;
    if (groups !== null) await relays.during(groups.close());
  };
  /** Their program is killed right now, or their computer loses its power. */
  function kill(person: Neighbor, isPower = false): void {
    const { groups, life, disk } = person;
    life.endIn(0);
    relays.kill(person);
    person.groups = person.calls = null;
    person.disk = isPower ? disk.afterPowerCut() : disk.afterKill();
    life.bury();
    void groups?.close().catch(() => {});
  }
  /** Lets time pass, with new blocks, until this is so. */
  async function until(what: string, isSo: () => boolean | Promise<boolean>, most = 20 * MINUTE): Promise<void> {
    for (let passed = 0; !(await isSo()); passed += 5 * SECOND) {
      assert.ok(passed < most, `${what}\n${all.map((each) => `${each.name}: ${linesIn(each.groups?.cards())}`).join("\n")}`);
      if (passed % MINUTE === 0) chain.mine(7);
      await relays.pass(5 * SECOND);
    }
  }
  const later = async (milliseconds: number): Promise<void> => {
    chain.late += milliseconds;
    chain.mine();
    await relays.pass(MINUTE);
  };
  t.after(async () => {
    for (const person of all) await close(person);
    assert.deepEqual(faults, []);
  });
  return { ...people, all, chain, close, faults, kill, later, nodes: [one, other] as const, ask, relays, settings, start, until };
}
export type Town = Omit<Awaited<ReturnType<typeof townOf<"Lin">>>, "Lin">;

/** What somebody's Ringi knows of its one group. */
export function groupAt({ name, groups }: Neighbor, group: string): Here {
  const here = groups?.here(group) ?? null;
  assert.ok(here !== null && !("outcome" in here), `${name} has the group`);
  return here;
}

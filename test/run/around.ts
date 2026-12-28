// Everything around Ringi, on this one computer: nodes, relays and a chat for tests, and a group whose members each have
// a folder. Rui has no key and can ask, Lin and Kai sign, and Sam has the third key and isn't there.

import type { TestContext } from "node:test";

import { senderTo } from "../../src/chat/send.ts";
import { SOCKET } from "../../src/post/limits.ts";
import { dialWith } from "../../src/post/socket.ts";
import { createChecker } from "../../src/program/checker.ts";
import { CLOCKS, nodesWith } from "../../src/program/outside.ts";
import type { World } from "../../src/program/ringi.ts";
import { groupOf } from "../chain.ts";
import { Chain } from "../chain/node.ts";
import { ROOMY } from "../chain/servers.ts";
import { money, two } from "../chain/story.ts";
import { mockChat, type MockChat } from "../chat/mock.ts";
import { groupContent } from "../group/items.ts";
import { openFront } from "../post/front.ts";
import type { Keeper } from "../post/keeper.ts";
import { peopleOf, type Person } from "./people.ts";

/** What a process of its own has to be told. */
export interface Around {
  readonly data: string;
  readonly signHere: string;
  readonly nodes: readonly [string, string];
  /** Where the group's relays really are. */
  readonly ways: Readonly<Record<string, string>>;
  /** In place of Discord. */
  readonly chat: string;
}

/**
 * So many times faster than others does the chat's own clock go: its turns take a minute, and its pauses more. Here a turn
 * takes three seconds, ten times as long as the pause between two looks. In life it's six times as long.
 */
const HASTE = 20;

export function worldOf({ data, signHere, nodes, ways, chat }: Around, open: World["open"], log: World["log"]): World {
  const dial = dialWith(SOCKET, true);
  return {
    ...{ data, signHere, open, log },
    usual: async () => [],
    nodes: nodesWith({ nodes, limits: ROOMY }),
    send: senderTo({ at: chat }),
    clocks: CLOCKS,
    check: createChecker({ seconds: 300 }),
    own: {
      dial: (address, ears) => dial(ways[address] ?? "ws://127.0.0.1:1/", ears),
      filePause: 100,
      port: 0,
      pauses: { soon: 300, later: 300, seldom: 300 },
      chatClocks: { now: CLOCKS.now, passed: () => CLOCKS.passed() * HASTE },
    },
  };
}

/** New blocks. The programs go by this computer's clock, so these do too. */
export function mine(chain: Chain, blocks: number): void {
  for (let i = 0; i < blocks; i += 1) {
    chain.late += Date.now() - Number(chain.blocks.at(-1)!.header.timestamp) - 8_000;
    chain.mine();
  }
}

/** A webhook that doesn't exist, in the form of a real one. Its token is the group's secret. */
export const [WEBHOOK, TOKEN] = ["100000000000000001", "not-a-real-token-Zq9"];

export interface Village {
  readonly chain: Chain;
  readonly chat: MockChat;
  /** The chat's webhooks, with their tokens. */
  readonly webhooks: Map<string, string>;
  readonly relays: readonly Keeper[];
  readonly settings: ReturnType<typeof groupOf>;
  readonly group: string;
  readonly people: { readonly lin: Person; readonly kai: Person; readonly rui: Person };
  readonly aroundOf: (person: Person) => Around;
}

export async function together(t: TestContext): Promise<Village> {
  const settings = groupOf();
  const chain = new Chain();
  chain.late = Date.now() - 3_600_000 - Number(chain.blocks[0]!.header.timestamp);
  chain.land(money(Array.from({ length: 12 }, () => 1000), settings.lock));
  mine(chain, 30);
  const { nodes } = await two(chain);
  const fronts = [await openFront(), await openFront(), await openFront()];
  t.after(() => fronts.forEach(({ close }) => close()));
  const ways = Object.fromEntries(fronts.map(({ keeper }, i) => [`wss://${i + 1}.relay.example/`, keeper.address]));
  const webhooks = new Map([[WEBHOOK, TOKEN]]);
  const chat = await mockChat(webhooks, () => performance.now());
  const [lin, kai, sam] = settings.config.public_key_hashes;
  const seats = ([["Lin", lin], ["Kai", kai], ["Sam", sam], ["Rui", undefined]] as const).map(([name, signer], i) => ({
    ...{ name, chat: `20000000000000000${i}` },
    ...(signer === undefined ? {} : { signer }),
  }));
  const content = groupContent(settings, { name: "Orchard", seats, relays: Object.keys(ways), chat: `https://discord.com/api/webhooks/${WEBHOOK}/${TOKEN}` });
  const { people, group } = await peopleOf(t, chain, nodes, settings, undefined, content);
  const [first, second, , last] = people as [Person, Person, Person, Person];
  return {
    ...{ chain, chat, webhooks, settings, group },
    relays: fronts.map(({ keeper }) => keeper),
    people: { lin: first, kai: second, rui: last },
    aroundOf: ({ data, signHere }) => ({ data, signHere, nodes, ways, chat: chat.at }),
  };
}

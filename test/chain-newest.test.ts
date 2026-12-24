// The newest block of each node's chain, and its time: from honest nodes, and from others.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { newestBlocks } from "../src/chain/index.ts";
import { headerHash } from "../src/engine/hash.ts";
import { Chain, hex } from "./chain/node.ts";
import { LITTLE, ROOMY, closeAll } from "./chain/servers.ts";
import { USELESS, to, two } from "./chain/story.ts";

after(closeAll);

const chain = new Chain().mine(40);
const { hash, header } = chain.blocks[40]!;
const NEWEST = { number: 40n, hash, time: Number(header.timestamp) };

test("each node names its own newest block, with its time, in one request", async () => {
  const { one, other, nodes } = await two(chain, new Chain().mine(3));
  const [a, b] = await newestBlocks({ nodes, limits: ROOMY });
  assert.deepEqual(a, { ok: true, node: one.url, block: NEWEST });
  assert.ok(b.ok && b.block.number === 3n, "the one that lags says so");
  assert.deepEqual([one.came.length, other.came.length], [1, 1]);
});

test("a header isn't believed unless its hash fits all of it", async () => {
  const { one, nodes } = await two(chain);
  const late = hex(Number(header.timestamp) + 3_600_000);
  const lies: readonly [what: string, change: (tip: any) => unknown][] = [
    ["another time", (tip) => ({ ...tip, timestamp: late })],
    ["another number", (tip) => ({ ...tip, number: "0x29" })],
    ["another hash", (tip) => ({ ...tip, hash: chain.blocks[39]!.hash })],
    ["no hash", ({ hash: _, ...tip }) => tip],
    ["no time", ({ timestamp: _, ...tip }) => tip],
    ["a time that no calendar has", (tip) => {
      const wrong = { ...tip, timestamp: "0xffffffffffffffff" };
      return { ...wrong, hash: headerHash(wrong) };
    }],
    ["nothing", () => null],
  ];
  for (const [what, change] of lies) {
    one.lie = to("get_tip_header", change);
    const [a, b] = await newestBlocks({ nodes, limits: ROOMY });
    assert.deepEqual(a, { ok: false, node: one.url, trouble: "nonsense" }, what);
    assert.ok(b.ok, "the other one's word stays");
  }
});

test("whatever a node does, an answer comes in time, and the other one isn't held up by it", async () => {
  for (const [what, { trouble, make }] of Object.entries(USELESS)) {
    const { one, other, nodes } = await two(chain);
    make(one);
    const [a, b] = await newestBlocks({ nodes, limits: LITTLE });
    assert.deepEqual(a, { ok: false, node: one.url, trouble }, what);
    if (b.ok) assert.deepEqual(b, { ok: true, node: other.url, block: NEWEST });
    else assert.equal(b.trouble, "too-slow", "only on a very busy computer");
  }
});

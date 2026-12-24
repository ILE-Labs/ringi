// The group's plain cells, as two nodes list them: the whole list, from one moment, and nothing in it that can't be.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { plainCellsAt } from "../src/chain/cells.ts";
import type { Said, Trouble } from "../src/chain/nodes.ts";
import type { LiveCell, NodeCells } from "../src/engine/cells.ts";
import { UNKNOWN_LOCK, repeat } from "./build.ts";
import { Chain, type MockNode } from "./chain/node.ts";
import { CALM, closeAll, inTime, say } from "./chain/servers.ts";
import { GROUP, USELESS, coin, money, pay, to, two } from "./chain/story.ts";

afterEach(closeAll);

type Json = any;
const limits = CALM;

const listIn = (said: Said<{ list: NodeCells }>): NodeCells => {
  assert.ok(said.ok, `trouble: ${said.ok ? "" : said.trouble}`);
  return said.list;
};
const amounts = (cells: readonly LiveCell[]) => cells.map(({ output }) => Number(BigInt(output.capacity) / 100_000_000n));

/** Something happens each time as soon as a node's answer is out. */
function whenever(node: MockNode, happens: (nth: number) => unknown): void {
  let nth = 0;
  node.how = (socket, right) => {
    socket.end(`HTTP/1.1 200 OK\r\nContent-Length: ${right.length}\r\n\r\n${right}`);
    happens(++nth);
  };
}

/** What Ringi says of the first node when that node does this. The second one is honest, and has to be heard. */
async function said(chain: Chain, make: (node: MockNode) => void, its = limits): Promise<Trouble | NodeCells> {
  const { one, nodes } = await two(chain);
  make(one);
  const [first, second] = await plainCellsAt(GROUP, { nodes, limits: its });
  assert.equal(listIn(second).tip, BigInt(chain.height));
  return first.ok ? first.list : first.trouble;
}

test("both nodes' lists come whole, oldest cell first", async () => {
  const chain = new Chain().land(money([200, 210]), money([220]));
  chain.mine(2).land(money([230, 240, 250]), money([260]), money([270, 280, 290, 300]));
  chain.land(pay([coin(chain.blocks[1]!.txs[0]!, 1)], 100));
  const { one, nodes } = await two(chain);
  const [first, second] = await plainCellsAt(GROUP, { nodes, limits });
  const { tip, cells } = listIn(first);
  assert.deepEqual(listIn(second), { tip, cells });
  assert.equal(tip, 5n);
  assert.deepEqual(amounts(cells), [200, 220, 230, 240, 250, 260, 270, 280, 290, 300, 109]);
  assert.deepEqual(cells.map(({ block, place }) => [block, place]).slice(0, 7), [[1n, 1], [1n, 2], [4n, 1], [4n, 1], [4n, 1], [4n, 2], [4n, 3]]);
  assert.deepEqual(cells[5], {
    out_point: { tx_hash: coin(chain.blocks[4]!.txs[1]!, 0).out_point.tx_hash, index: "0x0" },
    output: { capacity: "0x60db88400", lock: GROUP, type: null },
    data: "0x",
    block: 4n,
    place: 2,
  });
  assert.equal(one.came.length, 1 + 3, "11 cells are 3 pages of 4 or fewer");

  chain.land(money([310]));
  const again = await plainCellsAt(GROUP, { nodes, limits });
  assert.equal(listIn(again[0]).cells.length, 12, "3 full pages, and then one with nothing on it");
  assert.equal(one.came.length, 1 + 3 + 1 + 4);
  assert.equal((await plainCellsAt(GROUP, { nodes })).every((each) => each.ok && each.list.cells.length === 12), true);
});

test("only this very lock counts, not one that starts the same", async () => {
  const chain = new Chain().land(money([200]), money([500], { ...GROUP, args: `${GROUP.args}0011223344556677` }), money([600], UNKNOWN_LOCK));
  const { nodes } = await two(chain);
  assert.deepEqual((await plainCellsAt(GROUP, { nodes, limits })).map((each) => amounts(listIn(each).cells)), [[200], [200]]);
  assert.deepEqual((await plainCellsAt({ ...GROUP, args: "0x" }, { nodes, limits })).map((each) => listIn(each)), [{ tip: 1n, cells: [] }, { tip: 1n, cells: [] }]);
  // A node that doesn't know the word "exact".
  const loose = await said(chain, (node) => {
    node.lie = (call, answer) => {
      if (call.method !== "get_cells") return answer;
      const { script_search_mode, ...search } = call.params[0] as Json;
      return node.eyes.answer({ ...call, params: [search, ...call.params.slice(1)] });
    };
  });
  assert.equal(loose, "nonsense");
});

/** A type that nobody has a program for: the mock doesn't mind. */
const TOKEN = { type: { code_hash: repeat("33", 32), hash_type: "data2", args: "0x07" } } as const;

test("cells with a token or with data aren't asked for: strangers could send any number of large ones", async () => {
  const chain = new Chain().land(money([200, 210]), money([500], GROUP, TOKEN), money([210]));
  chain.land(money([60_000, 60_000, 60_000], GROUP, {}, repeat("ab", 60_000)), money([220, 230, 240]));
  const { one, nodes } = await two(chain);
  const [first] = await plainCellsAt(GROUP, { nodes, limits });
  assert.deepEqual(amounts(listIn(first).cells), [200, 210, 210, 220, 230, 240]);
  assert.equal(one.came.length, 1 + 2, "6 cells on 2 pages: the others never came");
  // A node that doesn't know this filter.
  for (const [more, data] of [[TOKEN, "0x"], [{}, "0x00"]] as const) {
    const loose = await said(new Chain().land(money([200]), money([500], GROUP, more, data)), (node) => {
      node.lie = (call, answer) => {
        if (call.method !== "get_cells") return answer;
        const { filter, ...search } = call.params[0] as Json;
        return node.eyes.answer({ ...call, params: [search, ...call.params.slice(1)] });
      };
    });
    assert.equal(loose, "nonsense");
  }
});

test("a cell spent between two pages doesn't hide its neighbour", async () => {
  const start = money([200, 210, 220, 230, 240, 250, 260]);
  const chain = new Chain().land(start);
  const { one, nodes } = await two(chain, chain.copy());
  whenever(one, (nth) => nth === 2 && chain.land(pay([coin(start, 3)], 100))); // the last cell of the first page
  const [first, second] = await plainCellsAt(GROUP, { nodes, limits });
  assert.deepEqual(amounts(listIn(first).cells), [200, 210, 220, 240, 250, 260, 129]);
  assert.equal(listIn(first).tip, 2n);
  assert.deepEqual(amounts(listIn(second).cells), [200, 210, 220, 230, 240, 250, 260]);
  assert.equal(one.came.length, 3 + 3, "the change shows with the second page, and then it's all over again");
});

test("new blocks don't disturb a long list, as long as nothing in them is about these cells", async () => {
  const chain = new Chain().land(money(Array.from({ length: 38 }, (_, i) => 100 + i)));
  const { one, nodes } = await two(chain, chain.copy());
  whenever(one, () => chain.land(money([500], UNKNOWN_LOCK)).mine());
  const [first, second] = await plainCellsAt(GROUP, { nodes, limits });
  assert.deepEqual(listIn(first), listIn(second));
  assert.deepEqual([listIn(first).tip, listIn(first).cells.length], [1n, 38]);
  assert.deepEqual([chain.height, one.came.length], [23, 11], "11 requests, and 2 blocks after each");
});

test("a list during which something happens is started again, and given up when it never ends", async () => {
  // 6 cells, so 2 pages. The first question is for the newest block.
  const start = () => new Chain().land(money([200, 210, 220, 230, 240, 250])).mine(3);
  const happens: Record<string, (chain: Chain, one: MockNode) => void> = {
    "money comes in": (chain) => chain.land(money([300])),
    "money comes in, and a block after it": (chain) => chain.land(money([300])).mine(),
    "the last block is undone": (chain) => chain.undo(chain.height - 1, [[], []]),
    "blocks are undone, and the chain is shorter than before": (chain) => chain.undo(chain.height - 2, [[]]),
    "another machine answers, and its list is behind": (_, one) => void (one.eyes.listBehind += 1),
  };
  for (const [what, happen] of Object.entries(happens)) {
    for (const nth of [1, 2]) {
      const chain = start();
      const { one, nodes } = await two(chain, chain.copy());
      whenever(one, (request) => request === nth && happen(chain, one));
      const [first, second] = await plainCellsAt(GROUP, { nodes, limits });
      const isMore = what.startsWith("money");
      assert.equal(listIn(first).cells.length, isMore ? 7 : 6, `${what}, after request ${nth}`);
      assert.equal(listIn(first).tip, BigInt(chain.height - one.eyes.listBehind));
      assert.equal(listIn(second).cells.length, 6);
      assert.equal(one.came.length, nth + 1 + 3, "at the next page it shows, and then it's all over again");
    }
    const chain = start().mine(20);
    const { one, nodes } = await two(chain, chain.copy());
    whenever(one, () => happen(chain, one));
    const [first, second] = await plainCellsAt(GROUP, { nodes, limits });
    assert.equal(first.ok ? "" : first.trouble, "unsettled", `${what}, again and again`);
    assert.equal(listIn(second).cells.length, 6);
    assert.equal(one.came.length, 2 * limits.starts);
  }
});

test("a list that can't be is refused, and the other node's list is there all the same", async () => {
  // 6 cells, so 2 pages: 4 cells and 2. The newest block is the 6th.
  const chain = new Chain().land(money([200, 210]), money([220, 230]), money([240, 250])).mine(5);
  const invented = (block: number) => ({
    ...{ block_number: `0x${block}`, tx_index: "0x1", output_data: "0x" },
    ...{ out_point: { tx_hash: repeat(`0${block}`, 32), index: "0x0" }, output: { capacity: "0x1", lock: GROUP, type: null } },
  });
  const change = (edit: (objects: Json[], page: number) => Json[] | void) => (node: MockNode) => {
    let page = 0;
    node.lie = to("get_cells", (result) => ({ ...result, objects: edit(structuredClone(result.objects), page++) ?? result.objects }));
  };
  const cell = (edit: (cell: Json) => Json) => change((objects, page) => (page === 0 ? [objects[0], edit(objects[1]), ...objects.slice(2)] : objects));
  const impossible: Record<string, (node: MockNode) => void> = {
    "a cell twice in a row": change((objects) => [objects[0], ...objects].slice(0, limits.page)),
    "a cell twice, the second time in a later block": change((objects, page) =>
      page === 1 ? [...objects, { ...objects[0], block_number: "0x4" }] : objects),
    "a cell twice, on two pages": (node) => {
      let first: Json = null;
      change((objects) => ((first ??= objects[0]) === objects[0] ? objects : [first, ...objects]))(node);
    },
    "the same page for ever": (node) => {
      node.lie = (call, answer) =>
        call.method === "get_cells" ? node.eyes.answer({ ...call, params: call.params.slice(0, 3) }) : answer;
    },
    "newest first": (node) => {
      node.lie = (call, answer) =>
        call.method === "get_cells" ? node.eyes.answer({ ...call, params: [call.params[0], "desc", ...call.params.slice(2)] }) : answer;
    },
    "more on a page than Ringi asked for": change((objects, page) =>
      page === 1 ? [...objects, ...[3, 4, 5].map(invented)] : objects),
    "a cell from a block that isn't there yet": change((objects, page) => (page === 1 ? [...objects, invented(7)] : objects)),
    "somebody else's cell": cell((each) => ({ ...each, output: { ...each.output, lock: UNKNOWN_LOCK } })),
    "the same lock's program under another name": cell((each) => ({ ...each, output: { ...each.output, lock: { ...GROUP, hash_type: "data2" } } })),
    "an amount that's a number": cell((each) => ({ ...each, output: { ...each.output, capacity: 200 } })),
    "an amount without 0x": cell((each) => ({ ...each, output: { ...each.output, capacity: "200" } })),
    "an amount with a zero in front": cell((each) => ({ ...each, output: { ...each.output, capacity: "0x04a817c800" } })),
    "an amount in capital letters": cell((each) => ({ ...each, output: { ...each.output, capacity: "0x4A817C800" } })),
    "an amount beyond 64 bits": cell((each) => ({ ...each, output: { ...each.output, capacity: `0x1${"0".repeat(16)}` } })),
    "a negative amount": cell((each) => ({ ...each, output: { ...each.output, capacity: "-0x1" } })),
    "no amount": cell((each) => ({ ...each, output: { lock: GROUP, type: null } })),
    "no word on the type": cell((each) => ({ ...each, output: { ...each.output, type: undefined } })),
    "a type of a kind that the network doesn't have": cell((each) => ({
      ...each,
      output: { ...each.output, type: { code_hash: repeat("33", 32), hash_type: "data3", args: "0x" } },
    })),
    "a type that's text": cell((each) => ({ ...each, output: { ...each.output, type: "0x" } })),
    "no cell at all": cell((each) => ({ ...each, output: null })),
    "a list for a cell": cell(() => []),
    "data without 0x": cell((each) => ({ ...each, output_data: "1234" })),
    "half a byte of data": cell((each) => ({ ...each, output_data: "0x123" })),
    "data that isn't hexadecimal": cell((each) => ({ ...each, output_data: "0xzz" })),
    "no data": cell((each) => ({ ...each, output_data: null })),
    "a hash that's too short": cell((each) => ({ ...each, out_point: { ...each.out_point, tx_hash: "0x12" } })),
    "a position beyond 32 bits": cell((each) => ({ ...each, out_point: { ...each.out_point, index: "0x100000000" } })),
    "no place in its block": cell((each) => ({ ...each, tx_index: null })),
    "no list": (node) => void (node.lie = to("get_cells", () => ({ last_cursor: "0x" }))),
    "a list that's an object": (node) => void (node.lie = to("get_cells", () => ({ last_cursor: "0x", objects: {} }))),
    "no cursor": (node) => void (node.lie = to("get_cells", ({ objects }) => ({ objects }))),
    "a cursor that isn't one": (node) => void (node.lie = to("get_cells", (page) => ({ ...page, last_cursor: "next" }))),
    "a newest block without a number": (node) => void (node.lie = to("get_indexer_tip", ({ block_hash }) => ({ block_hash }))),
  };
  for (const [what, make] of Object.entries(impossible)) assert.equal(await said(chain, make), "nonsense", what);
  const right = await said(chain, change((objects, page) => (page === 1 ? [...objects, invented(6)] : objects)));
  assert.ok(typeof right === "object" && right.cells.length === 7, "the invented cell itself is in order");
});

test("a list that grows without end stops at the limit", async () => {
  const chain = new Chain().land(money([200])).mine(200);
  let sent = 0;
  const trouble = await said(chain, (node) => {
    node.lie = to("get_cells", ({ objects, last_cursor }) => ({
      last_cursor,
      objects: Array.from({ length: limits.page }, () => ({
        ...objects[0],
        output: { capacity: "0x1", lock: GROUP, type: null },
        output_data: "0x",
        tx_index: "0x1",
        block_number: `0x${(++sent).toString(16)}`,
        out_point: { tx_hash: `0x${sent.toString(16).padStart(64, "0")}`, index: "0x0" },
      })),
    }));
  });
  assert.equal(trouble, "too-large");
  assert.equal(sent, limits.entries);
});

test("a hidden cell or a changed amount shows, because the two lists differ", async () => {
  const chain = new Chain().land(money([200, 210])).mine(30);
  const hidden = await said(chain, (node) => void (node.lie = to("get_cells", (page) => ({ ...page, objects: page.objects.slice(1) }))));
  assert.ok(typeof hidden === "object");
  assert.deepEqual(amounts(hidden.cells), [210], "the honest node still names the oldest one, of 200");
  const richer = await said(chain, (node) => {
    node.lie = to("get_cells", (page) => ({
      ...page,
      objects: page.objects.map((each: Json) => ({ ...each, output: { ...each.output, capacity: "0x174876e8000" } })),
    }));
  });
  assert.ok(typeof richer === "object");
  assert.deepEqual(amounts(richer.cells), [16000, 16000]);
});

test("a node that's behind says so with its list", async () => {
  const chain = new Chain().land(money([200])).mine(4).land(money([210]));
  const { one, other, nodes } = await two(chain);
  [one.eyes.behind, other.eyes.listBehind] = [3, 1];
  const [first, second] = await plainCellsAt(GROUP, { nodes, limits });
  assert.deepEqual([listIn(first).tip, amounts(listIn(first).cells)], [3n, [200]]);
  assert.deepEqual([listIn(second).tip, amounts(listIn(second).cells)], [5n, [200]]);
});

for (const [what, { trouble, make }] of Object.entries(USELESS)) {
  test(`cells, while one node ${what}: ${trouble}, in time, and the other node's list is there`, async () => {
    await inTime(async (limits) => {
      const start = performance.now();
      assert.equal(await said(new Chain().land(money([200, 210, 220, 230, 240])), make, limits), trouble);
      const seconds = (performance.now() - start) / 1000;
      assert.ok(seconds < 2 * limits.seconds, `it took ${seconds} seconds`);
    });
  });
}

test("a node that's slow with every page is stopped by the limit for all of them", async () => {
  const chain = new Chain().land(money(Array.from({ length: 39 }, () => 100)));
  await inTime(async (limits, times) => {
    const start = performance.now();
    const trouble = await said(
      chain,
      (node) => void (node.how = (socket, right) => void setTimeout(() => say(socket, right), times * 300)),
      limits,
    );
    const seconds = (performance.now() - start) / 1000;
    assert.equal(trouble, "too-slow", "10 pages of 0.3 seconds each");
    const all = limits.secondsInAll;
    assert.ok(seconds > 0.7 * all && seconds < 1.3 * all, `it took ${seconds} seconds`);
  });
});

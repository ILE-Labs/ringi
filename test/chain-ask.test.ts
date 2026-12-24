// Asking a node, whatever it does: a server on this computer plays each trick, and Ringi has to come to an end.

import assert from "node:assert/strict";
import { after, afterEach, test } from "node:test";

import { ask, resultOf, type Question, type Reply } from "../src/chain/ask.ts";
import { NodeTrouble, type Trouble } from "../src/chain/nodes.ts";
import { both } from "../src/chain/talk.ts";
import { CALM, HOSTILE, LITTLE, MAINNET, answered, closeAll, inTime, say, stand, type Call } from "./chain/servers.ts";

after(closeAll);
afterEach(closeAll);

const QUESTIONS: readonly Question[] = [
  { method: "get_tip_header", params: [] },
  { method: "get_transaction", params: ["0x12", "0x1"] },
];
const honest = (call: Call) => ({ method: call.method, params: call.params });

const troubleOf = async (asked: Promise<unknown>): Promise<Trouble | "none"> =>
  asked.then(
    () => "none",
    (error: unknown) => {
      assert.ok(error instanceof NodeTrouble, String(error));
      return error.trouble;
    },
  );

/** The trouble with a node that answers this, in an HTTP answer that's in order. */
async function troubleWith(answer: (calls: readonly Call[]) => unknown): Promise<Trouble | "none"> {
  const node = await stand((socket, { calls }) => say(socket, JSON.stringify(answer(calls))));
  return troubleOf(ask(node.url, QUESTIONS, CALM));
}

test("a node's answers come back in the order of the questions, whatever order it sends them in", async () => {
  const node = await stand((socket, { calls }) =>
    say(socket, JSON.stringify(answered(calls, honest).reverse())),
  );
  const replies = await ask(node.url, QUESTIONS, CALM);
  assert.deepEqual(replies.map(resultOf), QUESTIONS);
});

test("one request asks for the first block too, says nothing of whoever asks, and is over HTTPS or on this computer", async () => {
  const node = await stand((socket, { calls }) => say(socket, JSON.stringify(answered(calls, honest)), undefined, "Set-Cookie: who=you\r\n"));
  await ask(node.url, QUESTIONS, CALM);
  await ask(node.url, QUESTIONS, CALM);
  const [first, second] = node.came;
  assert.ok(first !== undefined && second !== undefined);
  assert.deepEqual(first.calls.map(({ method }) => method), ["get_block_hash", "get_tip_header", "get_transaction"]);
  const names = first.head.split("\r\n").slice(1).map((line) => line.split(":")[0]!.toLowerCase());
  assert.deepEqual(names.sort(), ["connection", "content-length", "content-type", "host", "user-agent"]);
  assert.match(first.head, /^POST \/ HTTP\/1\.1\r\n/);
  assert.match(first.head, /\r\nuser-agent: Mozilla\/5\.0(?:\r\n|$)/i);
  assert.doesNotMatch(second.head, /cookie/i);
  const ids = [...first.calls, ...second.calls].map(({ id }) => id);
  assert.equal(new Set(ids).size, 6, "no id is used twice");

  for (const wrong of ["http://node.example/", "http://localhost/", "http://127.0.0.1.example/", "ftp://127.0.0.1/"]) {
    await assert.rejects(ask(wrong, QUESTIONS, CALM), TypeError, wrong);
    await assert.rejects(both({ nodes: [node.url, wrong] }, async () => ({})), TypeError, wrong);
  }
});

for (const [what, { trouble, how }] of Object.entries(HOSTILE)) {
  test(`a node that ${what}: ${trouble}, in time, and the other node still answers`, async () => {
    const right = (calls: readonly Call[]) => JSON.stringify(answered(calls, honest));
    const hostile = await stand((socket, { calls }) => how(socket, right(calls)));
    const good = await stand((socket, { calls }) => say(socket, right(calls)));
    await inTime(async (limits) => {
      const start = performance.now();
      const [one, other] = await both({ nodes: [hostile.url, good.url], limits }, async (talk) => ({
        replies: await talk.ask(QUESTIONS),
      }));
      const seconds = (performance.now() - start) / 1000;
      assert.deepEqual(one, { ok: false, node: hostile.url, trouble });
      assert.ok(other.ok && other.replies.length === 2, "the other node's answer is there");
      assert.ok(seconds < 2 * limits.seconds, `it took ${seconds} seconds`);
    });
  });
}

test("a node that isn't there, or that takes the call and never reads it, stops nothing", async () => {
  const gone = await stand(() => {});
  await gone.close();
  // Windows takes about two seconds to say that nobody is there.
  assert.equal(await troubleOf(ask(gone.url, QUESTIONS, CALM)), "unreachable");
  const deaf = await stand(() => {}, { greet: (socket) => void socket.pause() });
  assert.equal(await troubleOf(ask(deaf.url, QUESTIONS, LITTLE)), "too-slow");
});

test("a node has to prove its name, and the environment can't switch that off", async () => {
  const node = await stand((socket, { calls }) => say(socket, JSON.stringify(answered(calls, honest))), { secure: true });
  const before = process.env["NODE_TLS_REJECT_UNAUTHORIZED"];
  for (const setting of ["1", "0"]) {
    process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = setting;
    try {
      assert.equal(await troubleOf(ask(node.url, QUESTIONS, CALM)), "unreachable");
    } finally {
      if (before === undefined) delete process.env["NODE_TLS_REJECT_UNAUTHORIZED"];
      else process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = before;
    }
  }
  assert.equal(node.came.length, 0, "it was told nothing");
});

test("nobody follows a redirect", async () => {
  const other = await stand((socket, { calls }) => say(socket, JSON.stringify(answered(calls, honest))));
  for (const status of ["301 Moved Permanently", "302 Found", "307 Temporary Redirect", "308 Permanent Redirect"]) {
    const node = await stand((socket) => say(socket, "", status, `Location: ${other.url}\r\n`));
    assert.equal(await troubleOf(ask(node.url, QUESTIONS, CALM)), "http-status");
  }
  assert.equal(other.came.length, 0);
});

test("a node with another first block is refused, so the main network never answers", async () => {
  const first = (block: unknown) => (calls: readonly Call[]) =>
    answered(calls, honest).map((each, i) => (i === 0 ? { ...each, result: block } : each));
  assert.equal(await troubleWith(first(MAINNET)), "other-network");
  assert.equal(await troubleWith(first(null)), "nonsense");
});

test("what isn't an answer to these very questions is no answer", async () => {
  const change = (at: number, more: Readonly<Record<string, unknown>>) => (calls: readonly Call[]) =>
    answered(calls, honest).map((each, i) => (i === at ? { ...each, ...more } : each));
  const right = (calls: readonly Call[]) => answered(calls, honest);
  const wrong: Record<string, (calls: readonly Call[]) => unknown> = {
    "one answer instead of a list": (calls) => right(calls)[0],
    "no list at all": () => null,
    "an empty list": () => [],
    "one too few": (calls) => right(calls).slice(0, 2),
    "one too many": (calls) => [...right(calls), { jsonrpc: "2.0", id: 1, result: null }],
    "one twice": (calls) => [...right(calls), right(calls)[2]],
    "another id": change(1, { id: 7 }),
    "an id that's text": (calls) => right(calls).map((each) => ({ ...each, id: String(each.id) })),
    "no id": change(1, { id: null }),
    "another version": change(1, { jsonrpc: "1.0" }),
    "neither a result nor an error": change(1, { result: undefined }),
    "a result and an error": change(1, { error: { code: -1, message: "no" } }),
    "an error that's text": change(1, { result: undefined, error: "no" }),
    "an error without a code": change(1, { result: undefined, error: { message: "no" } }),
    "an error without words": change(1, { result: undefined, error: { code: -1 } }),
    "a number for an answer": (calls) => [...right(calls).slice(0, 2), 7],
  };
  assert.equal(await troubleWith(right), "none");
  for (const [what, answer] of Object.entries(wrong)) assert.equal(await troubleWith(answer), "nonsense", what);
});

test("an answer from before is no answer to a later question", async () => {
  let kept: string | null = null;
  const node = await stand((socket, { calls }) => say(socket, (kept ??= JSON.stringify(answered(calls, honest)))));
  assert.equal(await troubleOf(ask(node.url, QUESTIONS, CALM)), "none");
  assert.equal(await troubleOf(ask(node.url, QUESTIONS, CALM)), "nonsense");
});

test("a node's reason for not answering is kept, and is trouble where any node could answer", async () => {
  const node = await stand((socket, { calls }) =>
    say(
      socket,
      JSON.stringify([
        ...answered(calls.slice(0, 2), honest),
        { jsonrpc: "2.0", id: calls[2]!.id, error: { code: -32601, message: "Method not found" } },
      ]),
    ),
  );
  const [, reply] = await ask(node.url, QUESTIONS, CALM);
  assert.deepEqual(reply, { error: { code: -32601, text: "Method not found" } } satisfies Reply);
  assert.equal(await troubleOf((async () => resultOf(reply))()), "error");
});

test("a large question gets the time that a slow line takes for it", async () => {
  await inTime(async (limits, times) => {
    const slow = await stand((socket, { calls }) =>
      setTimeout(() => say(socket, JSON.stringify(answered(calls, honest))), limits.seconds * 1000 + times * 200),
    );
    const large: Question = { method: "send_transaction", params: ["0x".padEnd(times * 50_000, "ab")] };
    assert.equal(await troubleOf(ask(slow.url, QUESTIONS, limits)), "too-slow");
    assert.equal(await troubleOf(ask(slow.url, [large], limits)), "none", "a second more for each 50,000 bytes");
  });
});

test("both nodes are asked at the same time, and whoever asks can stop", async () => {
  let wait = 0;
  const slow = await stand((socket, { calls }) =>
    setTimeout(() => say(socket, JSON.stringify(answered(calls, honest))), wait),
  );
  await inTime(async (_, times) => {
    wait = times * 300;
    const start = performance.now();
    const answers = await both({ nodes: [slow.url, slow.url], limits: CALM }, async (talk) => ({
      replies: await talk.ask(QUESTIONS),
    }));
    assert.ok(answers.every(({ ok }) => ok));
    assert.ok(performance.now() - start < 2 * wait, "one after the other would take that long");
  });

  const stop = new AbortController();
  const asked = troubleOf(ask(slow.url, QUESTIONS, CALM, stop.signal));
  stop.abort();
  assert.equal(await asked, "unreachable");
  assert.equal(await troubleOf(ask(slow.url, QUESTIONS, CALM, stop.signal)), "unreachable");
});

// Asks one node. Whatever it does (hang, break off, send without end, answer something else), this comes to an end
// within the time limit, holds no more than the limit for one answer, and gives back an answer in the right form or the
// trouble that it had.

import { randomInt } from "node:crypto";
import { request as plainRequest, type IncomingMessage } from "node:http";
import { request as secureRequest } from "node:https";

import { hash, listOf, nonsense } from "./form.ts";
import { FIRST_BLOCK, NodeTrouble, type Both, type Limits, type Nodes, type Said, type Trouble } from "./nodes.ts";

/** One question: a method of CKB's JSON-RPC interface (`rpc/README.md` in CKB's source), and what goes with it. */
export interface Question {
  readonly method: string;
  readonly params: readonly unknown[];
}

/** The node's answer to one question, or its reason for not answering it. */
export type Reply = { readonly result: unknown } | { readonly error: { readonly code: number; readonly text: string } };

/** Only a node on this same computer may be asked without HTTPS. No node of Ringi's own is one: the tests' are. */
function addressOf(node: string): URL {
  const url = new URL(node);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) {
    throw new TypeError("a node is asked over HTTPS only");
  }
  return url;
}

/**
 * Sends one request, and gives back the bytes of the answer. Node's own client follows no redirect and keeps no cookie.
 * Each request has a connection of its own: nothing is remembered from one to the next.
 */
function post(url: URL, body: Buffer, seconds: number, limit: number, signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let held = Buffer.allocUnsafe(Math.min(limit, 64 * 1024));
    let size = 0;
    const end = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      asked.destroy();
      settle();
    };
    const fail = (trouble: Trouble) => end(() => reject(new NodeTrouble(trouble)));
    const stop = () => fail("unreachable");
    const broken = ({ code = "" }: NodeJS.ErrnoException) =>
      fail(code.startsWith("HPE_") ? "nonsense" : "unreachable"); // HPE_: what came isn't HTTP

    const read = (answer: IncomingMessage) => {
      answer.on("error", broken);
      if (answer.statusCode !== 200) return fail("http-status");
      answer.on("data", (part: Buffer) => {
        const next = size + part.length;
        if (next > limit) return fail("too-large");
        if (next > held.length) {
          // The parts are copied together. A list of them could grow far beyond the limit: each can be one byte.
          const larger = Buffer.allocUnsafe(Math.min(limit, Math.max(next, 2 * held.length)));
          held.copy(larger, 0, 0, size);
          held = larger;
        }
        part.copy(held, size);
        size = next;
      });
      answer.on("end", () => end(() => resolve(held.subarray(0, size))));
    };

    const options = {
      method: "POST",
      agent: false,
      headers: {
        "User-Agent": "Mozilla/5.0",
        "Content-Type": "application/json",
        "Content-Length": body.length,
      },
      // Said out loud, so that no setting in the environment can switch the check of the certificate off.
      rejectUnauthorized: true,
    };
    const asked = (url.protocol === "https:" ? secureRequest : plainRequest)(url, options, read);
    // The limit is for all of it, from the look at the name to the last byte. A limit for silence alone would let a node
    // that sends a byte now and then keep Ringi waiting for ever.
    const timer = setTimeout(() => fail("too-slow"), seconds * 1000);
    asked.on("error", broken);
    signal?.addEventListener("abort", stop);
    if (signal?.aborted === true) return stop();
    asked.end(body);
  });
}

function parse(answer: Buffer): unknown {
  try {
    return JSON.parse(answer.toString("utf8"));
  } catch {
    throw nonsense();
  }
}

/** One answer of JSON-RPC 2.0 (https://www.jsonrpc.org/specification, section 5), with the id it's for. */
function replyOf(value: unknown): { readonly id: unknown; readonly reply: Reply } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw nonsense();
  const { jsonrpc, id, result, error } = value as Readonly<Record<string, unknown>>;
  if (jsonrpc !== "2.0" || (result === undefined) === (error === undefined)) throw nonsense();
  if (error === undefined) return { id, reply: { result } };
  if (typeof error !== "object" || error === null) throw nonsense();
  const { code, message } = error as Readonly<Record<string, unknown>>;
  if (typeof code !== "number" || !Number.isInteger(code) || typeof message !== "string") throw nonsense();
  return { id, reply: { error: { code, text: message } } };
}

/** The ids start anywhere, so that an old answer that something on the way kept isn't taken for a new one. */
let lastId = randomInt(2 ** 40);

const FIRST: Question = { method: "get_block_hash", params: ["0x0"] };

/**
 * Asks a node several questions in one request. CKB answers them one after the other on one machine
 * (`rpc/src/server.rs`), so what belongs together is asked together: two requests to one name can reach two machines.
 * The first is always for the first block: no answer counts, unless it comes from the test network.
 */
export async function ask(
  node: string,
  questions: readonly Question[],
  { seconds, bytes }: Pick<Limits, "seconds" | "bytes">,
  signal?: AbortSignal,
): Promise<readonly Reply[]> {
  const url = addressOf(node);
  const calls = [FIRST, ...questions].map((question) => ({ id: ++lastId, jsonrpc: "2.0", ...question }));
  const answer = parse(await post(url, Buffer.from(JSON.stringify(calls)), seconds, bytes, signal));
  const replies = new Map<unknown, Reply>();
  for (const { id, reply } of listOf(replyOf)(answer)) {
    if (replies.has(id)) throw nonsense();
    replies.set(id, reply);
  }
  const [first, ...others] = calls.map(({ id }) => {
    const reply = replies.get(id);
    if (reply === undefined) throw nonsense();
    return reply;
  });
  if (replies.size !== calls.length) throw nonsense();
  if (first === undefined || hash(resultOf(first)) !== FIRST_BLOCK) throw new NodeTrouble("other-network");
  return others;
}

/** For a question that any node can answer: a reason not to is the node's trouble. */
export function resultOf(reply: Reply | undefined): unknown {
  if (reply === undefined) throw nonsense();
  if ("error" in reply) throw new NodeTrouble("error");
  return reply.result;
}

/** Does the same with both nodes, at the same time. Trouble with one never stops the other. */
export async function both<T extends object>(nodes: Nodes, work: (node: string) => Promise<T>): Promise<Both<T>> {
  for (const node of nodes) addressOf(node);
  const say = async (node: string): Promise<Said<T>> => {
    try {
      return { ok: true, node, ...(await work(node)) };
    } catch (error) {
      // Anything else that an answer sets off in here is the answer's fault too.
      return { ok: false, node, trouble: error instanceof NodeTrouble ? error.trouble : "nonsense" };
    }
  };
  return Promise.all([say(nodes[0]), say(nodes[1])]);
}

// Compares the engine's answers for many files with those that Sigsheet's own reader gives, written by answers.py.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { finish, read, show, type Payment } from "../../src/engine/index.ts";
import type { Chain } from "../../src/engine/locks.ts";
import { textFrom, type Loose } from "../vectors.ts";

/** What the engine finds in a file it accepts, in the same form as answers.py writes it. */
function found(payment: Payment) {
  const finished = finish(payment);
  assert.equal(payment.ready, finished.outcome === "finished");
  return {
    "unsigned id": payment.unsignedId,
    "transaction hash": payment.transactionHash,
    groups: payment.groups.map((group) =>
      group.kind === null
        ? [group.lockHash, null, group.inputs]
        : [
            ...[group.lockHash, group.kind, group.inputs],
            ...[group.message, group.signed, group.ready],
          ],
    ),
    dropped: payment.dropped.map((drop) => [
      ...[drop.group, drop.signer, drop.reason],
    ]),
    normalized: payment.normalized.map((place) => [place.group, place.signer]),
    final:
      finished.outcome === "finished"
        ? [finished.transaction, finished.partial]
        : null,
    shown: show(payment) as Loose,
  };
}

const sha256 = (data: string | Uint8Array) =>
  createHash("sha256").update(data);

export interface Made {
  /** What it was made from, and how. */
  readonly story: string;
  readonly bytes: Uint8Array;
  readonly chain: Chain;
}

/** Makes every file that `answers` has an answer for, and gives how often each answer came. */
export function compare(answers: URL, make: (seed: number) => Made): Map<string, number> {
  const written = readFileSync(answers, "utf8");
  const [head = "", ...lines] = written.trimEnd().split("\n");
  const files = createHash("sha256");
  const different: string[] = [];
  const counts = new Map<string, number>();
  for (const line of lines) {
    const [, seed, expected = ""] = /^(\d+) ([^;]+)/.exec(line) ?? [];
    const { story, bytes, chain } = make(Number(seed));
    files.update(sha256(bytes).digest());
    const result = read(bytes, chain);
    const answer =
      result.outcome === "refused"
        ? result.check
        : `accepted ${sha256(textFrom(found(result.payment))).digest("hex").slice(0, 16)}`;
    if (answer !== expected) {
      different.push(`${seed}: ${answer}, not ${expected} (${story})`);
    }
    const kind = answer.split(" ")[0] ?? "";
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  // First of all: are these the files that the answers were written for?
  assert.equal(`files ${files.digest("hex")}`, head, "write the answers again");
  assert.deepEqual(different, []);
  return counts;
}

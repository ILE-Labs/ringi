// Thousands of damaged files, each with the answer that Sigsheet's own reader gives (damage/answers.txt, written by
// damage/answers.py, which says where that reader differs from the specification).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { finish, read, type Payment } from "../src/engine/index.ts";
import { damaged } from "./damage/files.ts";
import { textFrom } from "./vectors.ts";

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
  };
}

const sha256 = (data: string | Uint8Array) =>
  createHash("sha256").update(data);

test("damaged files get the answers of Sigsheet's own reader", (t) => {
  const written = readFileSync(
    new URL("./damage/answers.txt", import.meta.url),
    "utf8",
  );
  const [head = "", ...lines] = written.trimEnd().split("\n");
  const files = createHash("sha256");
  const different: string[] = [];
  const answers = new Set<string>();
  for (const line of lines) {
    const [, seed, expected = ""] = /^(\d+) ([^;]+)/.exec(line) ?? [];
    const { story, bytes, chain } = damaged(Number(seed));
    files.update(sha256(bytes).digest());
    const result = read(bytes, chain);
    const answer =
      result.outcome === "refused"
        ? result.check
        : `accepted ${sha256(textFrom(found(result.payment))).digest("hex").slice(0, 16)}`;
    if (answer !== expected) {
      different.push(`${seed}: ${answer}, not ${expected} (${story})`);
    }
    answers.add(answer.split(" ")[0] ?? "");
  }
  // First of all: are these the files that the answers were written for?
  assert.equal(`files ${files.digest("hex")}`, head, "write the answers again");
  assert.deepEqual(different, []);
  t.diagnostic(`${lines.length} files, ${answers.size} different answers`);
  assert.ok(lines.length >= 3000 && answers.size > 30);
});

// Two payments that real wallets signed on mainnet. Sigsheet doesn't hold their files, since other people made them:
// its `fetch-mainnet` downloads them into vectors/mainnet/.fetched. Put that folder's path in SIGSHEET_MAINNET to run
// this test.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join as pathOf } from "node:path";
import { test } from "node:test";

import { finish, join, read, show } from "../src/engine/index.ts";
import { Random } from "./random.ts";
import { INDEX, textFrom, valueOf } from "./vectors.ts";

const folder = process.env.SIGSHEET_MAINNET;

for (const { id, kind } of INDEX) {
  if (kind !== "mainnet") continue;
  const skip = folder === undefined && "SIGSHEET_MAINNET isn't set";
  test(`${id} joins and finishes as it did on mainnet`, { skip }, () => {
    const expected = valueOf(id, "expected.json");
    const files = new Map<string, Uint8Array>();
    for (const [name, sha256] of Object.entries(expected.files)) {
      const bytes = new Uint8Array(readFileSync(pathOf(folder ?? "", id, name)));
      assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256);
      files.set(name, bytes);
    }
    const partials = [...files.keys()]
      .filter((name) => name.startsWith("partial/"))
      .map((name) => files.get(name) as Uint8Array);
    assert.ok(partials.length > 1);

    const created = read(files.get("file.json") as Uint8Array);
    assert.ok(created.outcome === "accepted");
    assert.equal(created.payment.unsignedId, expected.unsigned_id);
    assert.equal(created.payment.ready, false);

    const random = new Random(1);
    for (let i = 0; i < 5; i++) {
      const joined = join(random.shuffled(partials) as [Uint8Array]);
      assert.ok(joined.outcome === "joined");
      assert.deepEqual(joined.file, files.get("merged.json"));
      const { payment } = joined;
      const { shown } = JSON.parse(
        new TextDecoder().decode(files.get("expected.json")),
      );
      assert.deepEqual(show(payment), shown);
      assert.equal(payment.unsignedId, expected.unsigned_id);
      assert.equal(payment.ready, expected.ready);
      assert.deepEqual(payment.dropped, []);
      assert.deepEqual(
        Object.fromEntries(
          payment.groups.map((group) => [
            group.lockHash,
            group.kind === null ? null : group.message,
          ]),
        ),
        expected.messages,
      );
      const finished = finish(payment);
      assert.ok(finished.outcome === "finished");
      assert.equal(finished.partial, false);
      assert.equal(finished.transactionHash, expected.final_transaction_hash);
      assert.equal(
        textFrom(finished.transaction),
        new TextDecoder().decode(files.get("final-tx.json")),
      );
    }
  });
}

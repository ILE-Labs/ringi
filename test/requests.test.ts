// Fixed requests, each with the file that has to come of it: the same bytes on every machine and with every version of
// this program, or two members would sign different payments.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { build, choose, read, rebuild } from "../src/engine/index.ts";

const FOLDER = new URL("./requests/", import.meta.url);

const valueOf = (name: string) =>
  JSON.parse(readFileSync(new URL(name, FOLDER), "utf8"), (_, value: unknown) =>
    typeof value === "string" && /^\d+n$/.test(value) ? BigInt(value.slice(0, -1)) : value,
  );

test("fixed requests give exactly their files, or their answers", () => {
  const counts = { built: 0, wait: 0, "can't": 0 };
  for (const name of readdirSync(FOLDER).filter((each) => each.endsWith(".request.json"))) {
    const { request, nodes, earlier, answer } = valueOf(name);
    const chosen = choose(request, nodes);
    if (chosen.outcome !== "chosen") {
      assert.deepEqual({ ...chosen }, answer, name);
      counts[chosen.outcome] += 1;
      continue;
    }
    assert.deepEqual(chosen.cells.map(({ out_point }) => ({ ...out_point })), answer.cells, name);
    const transactions = new Map(Object.entries(earlier)) as Parameters<typeof build>[2];
    const built = build(request, chosen.cells, transactions);
    assert.ok(built.outcome === "built", name);
    const wanted = readFileSync(new URL(name.replace(".request.", ".payment."), FOLDER));
    assert.equal(new TextDecoder().decode(built.file), wanted.toString("utf8"), name);
    assert.equal(Buffer.compare(built.file, wanted), 0, name);
    assert.equal(read(wanted).outcome, "accepted", name);
    // And once more from the cells' names, for the request with its first cell in it.
    const again = rebuild({ ...request, first: request.first ?? answer.cells[0] }, answer.cells, transactions);
    assert.deepEqual(again, built, name);
    counts.built += 1;
  }
  assert.deepEqual(counts, { built: 10, wait: 2, "can't": 2 });
});

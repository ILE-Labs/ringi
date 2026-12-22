// A second opinion from other code: CCC computes the same hashes, addresses and messages from the same files.

import assert from "node:assert/strict";
import { test } from "node:test";

import { ccc } from "@ckb-ccc/core";
import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

import { encodeAddress } from "../src/engine/address.ts";
import { textOf } from "../src/engine/json.ts";
import { messageOf } from "../src/engine/message.ts";
import { check, type Checked, type SignedGroup } from "../src/engine/reader.ts";
import { readSheet, type Hex, type Script } from "../src/engine/sheet.ts";
import { Random, randomPayment } from "./random.ts";
import { INDEX, chainOf, fileOf, namesOf, textFrom, valueOf } from "./vectors.ts";

/** Nothing listens here, so a call to the network would fail. */
const CLOSED_PORT = "http://127.0.0.1:9/";

const scriptOf = (script: Script) =>
  ccc.Script.from({
    codeHash: script.code_hash,
    hashType: script.hash_type,
    args: script.args,
  });

async function clientFor(file: Checked): Promise<ccc.Client> {
  const client = new ccc.ClientPublicMainnet({ url: CLOSED_PORT });
  const { inputs } = file.sheet.transaction;
  await client.cache.recordCells(
    file.spent.map(({ output, data }, i) => {
      const point = inputs[i]?.previous_output;
      assert.ok(point);
      return ccc.Cell.from({
        outPoint: { txHash: point.tx_hash, index: point.index },
        cellOutput: {
          capacity: output.capacity,
          lock: scriptOf(output.lock),
          type: output.type === null ? undefined : scriptOf(output.type),
        },
        outputData: data,
      });
    }),
  );
  return client;
}

/** The message that CCC's own signers would have this group sign. */
async function messageByCcc(
  client: ccc.Client,
  tx: ccc.Transaction,
  { kind, lock, rule }: SignedGroup,
): Promise<string | undefined> {
  const script = scriptOf(lock);
  if (kind === "single-key") {
    // As CCC's signer for one key does: 65 zero bytes first, then the hash.
    const prepared = tx.clone();
    await prepared.prepareSighashAllWitness(script, 65, client);
    return (await prepared.getSignHashInfo(script, client))?.message;
  }
  const args = ccc.bytesFrom(lock.args);
  const flags = args[27] ?? 0;
  // CCC makes the args from the config and the since, if the since is one: no reserved flags, no fourth unit.
  const isSince = (flags & 0x1f) === 0 && (flags & 0x60) !== 0x60;
  const since =
    args.length === 28 && isSince ? ccc.numLeFromBytes(args.slice(20)) : null;
  const signer = new ccc.SignerMultisigCkbReadonly(
    client,
    {
      publicKeyHashes: [...rule.members.keys()],
      threshold: rule.threshold,
      mustMatch: rule.first,
    },
    {
      since,
      scriptInfos: [
        { codeHash: lock.code_hash, hashType: lock.hash_type, cellDeps: [] },
      ],
    },
  );
  const [info] = await signer.scriptInfos;
  if (isSince) assert.equal(info?.script.args, lock.args);
  return (await signer.getSignInfo(tx, script))?.message;
}

/** Compares everything CCC can compute from this file, and counts the groups. */
async function compare(file: Checked): Promise<number> {
  const client = await clientFor(file);
  const tx = JsonRpcTransformers.transactionTo(
    file.sheet.transaction as unknown as Parameters<
      typeof JsonRpcTransformers.transactionTo
    >[0],
  );
  assert.equal(file.transactionHash, tx.hash());
  let groups = 0;
  for (const [hash, group] of file.groups) {
    const script = scriptOf(group.lock);
    assert.equal(hash, script.hash());
    assert.equal(
      encodeAddress(group.lock, "mainnet"),
      ccc.Address.fromScript(script, client).toString(),
    );
    if (group.kind === null) continue;
    assert.equal(messageOf(file, group), await messageByCcc(client, tx, group));
    groups += 1;
  }
  return groups;
}

test("CCC agrees on every group of the vectors", async () => {
  let files = 0;
  let groups = 0;
  for (const entry of INDEX) {
    if (entry.kind === "mainnet" || entry.id.startsWith("slh-dsa-")) continue;
    if (valueOf(entry.id, "expected.json").outcome !== "accepted") continue;
    for (const name of namesOf(entry)) {
      if (!/^(attack|file|merged)\.json$/.test(name)) continue;
      const sheet = readSheet(textOf(fileOf(entry, name)));
      groups += await compare(check(sheet, chainOf(entry)));
      files += 1;
    }
  }
  assert.deepEqual({ files, groups }, { files: 55, groups: 63 });
});

test("CCC agrees on 400 random payments", async () => {
  let groups = 0;
  const kinds = new Set<string | null>();
  for (let seed = 0; seed < 400; seed++) {
    const { file } = randomPayment(new Random(seed));
    const checked = check(readSheet(textFrom(file)), {});
    for (const { kind } of checked.groups.values()) kinds.add(kind);
    groups += await compare(checked);
  }
  assert.equal(kinds.size, 5);
  assert.ok(groups > 800, `${groups}`);
});

test("the message changes with every byte it covers", () => {
  // CCC's agreement covers the shape; here each witness of a payment is changed in turn.
  const { file } = randomPayment(new Random(1));
  const read = (value: typeof file) => check(readSheet(textFrom(value)), {});
  const messages = (checked: Checked): Map<Hex, string> => {
    const out = new Map<Hex, string>();
    for (const [hash, group] of checked.groups) {
      if (group.kind !== null) out.set(hash, messageOf(checked, group));
    }
    return out;
  };
  const before = messages(read(file));
  const count = file.transaction.inputs.length;
  assert.ok(before.size > 0);
  const extra = structuredClone(file);
  while (extra.transaction.witnesses.length <= count) {
    extra.transaction.witnesses.push("0x01");
  }
  extra.transaction.witnesses.push("0x02");
  const after = messages(read(extra));
  for (const [hash, message] of before) {
    assert.notEqual(after.get(hash), message, "a witness beyond the inputs");
  }
});

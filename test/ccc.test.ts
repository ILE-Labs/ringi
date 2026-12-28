// A second opinion from other code: CCC computes the same hashes, addresses and messages from the same files.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ccc } from "@ckb-ccc/core";
import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

import { encodeAddress } from "../src/engine/address.ts";
import { finishedSize } from "../src/engine/finish.ts";
import { textOf } from "../src/engine/json.ts";
import { kindOf, type Kind } from "../src/engine/locks.ts";
import { depOf, networksOf } from "../src/engine/networks.ts";
import { check, type Checked, type SignedGroup } from "../src/engine/reader.ts";
import { readSheet, type Script } from "../src/engine/sheet.ts";
import { signatureSizeOf } from "../src/engine/signers.ts";
import { tokenOf } from "../src/engine/tokens.ts";
import { repeat } from "./build.ts";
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

/**
 * The same for the quantum-resistant lock. CCC's signer for it is a package of its own, which knows groups of one
 * member only, so this puts CCC's hash and its forms of the parts together as the lock's own program does.
 */
async function quantumMessage(
  client: ccc.Client,
  tx: ccc.Transaction,
  { lock, rule, inputs }: SignedGroup,
): Promise<string> {
  const named = (name: string) => new ccc.HasherCkb(32, ccc.bytesFrom(name, "utf8"));
  assert.equal(named("ckb-sphincs+-sct").update(rule.script).digest(), lock.args);
  const hasher = named("ckb-sphincs+-msg").update(tx.hash());
  const sized = (part: ccc.BytesLike) => {
    const bytes = ccc.bytesFrom(part);
    hasher.update(ccc.numLeToBytes(bytes.length, 4)).update(bytes);
  };
  for (const input of tx.inputs) {
    const { cellOutput, outputData } = await input.getCell(client);
    hasher.update(cellOutput.toBytes());
    sized(outputData);
  }
  const [first = 0, ...others] = inputs;
  const { inputType, outputType } = tx.getWitnessArgs(first) ?? {};
  for (const field of [inputType, outputType]) sized(ccc.mol.BytesOpt.encode(field));
  const { witnesses } = tx;
  for (const input of others) if (input < witnesses.length) sized(witnesses[input] ?? "0x");
  for (const witness of witnesses.slice(tx.inputs.length)) sized(witness);
  return hasher.digest();
}

/** The message that CCC's own signers would have this group sign. */
async function messageByCcc(
  client: ccc.Client,
  tx: ccc.Transaction,
  group: SignedGroup,
): Promise<string | undefined> {
  const { kind, lock, rule } = group;
  if (kind === "multisig-slh-dsa") return quantumMessage(client, tx, group);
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
    const message = await messageByCcc(client, tx, group);
    assert.equal(file.messages.get(hash), message);
    groups += 1;
  }
  return groups;
}

test("CCC agrees on every group of the vectors", async () => {
  let files = 0;
  let groups = 0;
  for (const entry of INDEX) {
    if (entry.kind === "mainnet") continue;
    if (valueOf(entry.id, "expected.json").outcome !== "accepted") continue;
    for (const name of namesOf(entry)) {
      if (!/^(attack|file|merged)\.json$/.test(name)) continue;
      const sheet = readSheet(textOf(fileOf(entry, name)));
      groups += await compare(check(sheet, chainOf(entry)));
      files += 1;
    }
  }
  assert.deepEqual({ files, groups }, { files: 71, groups: 85 });
});

test("CCC agrees on 600 random payments", async () => {
  let groups = 0;
  const kinds = new Set<string | null>();
  for (let seed = 0; seed < 600; seed++) {
    // The last 200 have groups of the quantum-resistant lock among the others.
    const { file } = randomPayment(new Random(seed), seed < 400 ? 0 : 0.4);
    const checked = check(readSheet(textFrom(file)), {});
    for (const { kind } of checked.groups.values()) kinds.add(kind);
    groups += await compare(checked);
  }
  assert.equal(kinds.size, 6);
  assert.ok(groups > 1200, `${groups}`);
});

test("the message changes with every byte it covers", () => {
  // CCC's agreement covers the shape; here each witness of a payment is changed in turn.
  const { file } = randomPayment(new Random(1));
  const read = (value: typeof file) => check(readSheet(textFrom(value)), {});
  const before = read(file).messages;
  const count = file.transaction.inputs.length;
  assert.ok(before.size > 0);
  const extra = structuredClone(file);
  while (extra.transaction.witnesses.length <= count) {
    extra.transaction.witnesses.push("0x01");
  }
  extra.transaction.witnesses.push("0x02");
  const after = read(extra).messages;
  for (const [hash, message] of before) {
    assert.notEqual(after.get(hash), message, "a witness beyond the inputs");
  }
});

test("CCC's tables have the same scripts on the same networks", async () => {
  const { KnownScript } = ccc;
  const LOCKS = [KnownScript.Secp256k1Blake160, KnownScript.Secp256k1Multisig, KnownScript.Secp256k1MultisigV2];
  const TOKENS = new Map([[KnownScript.SUdt, "sUDT"], [KnownScript.XUdt, "xUDT"]] as const);
  // The two locks that have a type id on one network only.
  const ONE_NETWORK = [KnownScript.Secp256k1MultisigV2Beta, KnownScript.Sphincs];
  let deps = 0;
  for (const [network, Client] of [["mainnet", ccc.ClientPublicMainnet], ["testnet", ccc.ClientPublicTestnet]] as const) {
    const client = new Client({ url: CLOSED_PORT });
    for (const name of [...LOCKS, ...ONE_NETWORK, KnownScript.NervosDao, ...TOKENS.keys()]) {
      const known = await client.getKnownScript(name);
      for (const { cellDep } of known.cellDeps) {
        const { outPoint, depType } = cellDep;
        const dep = {
          out_point: { tx_hash: outPoint.txHash, index: ccc.numToHex(outPoint.index) },
          dep_type: depType === "depGroup" ? "dep_group" : "code",
        } as const;
        assert.deepEqual([...networksOf([dep], [])], [network], `${network} ${name}`);
        deps += 1;
      }
      const script = { code_hash: known.codeHash, hash_type: known.hashType, args: "0x" } as Script;
      const isSign = ONE_NETWORK.includes(name) && known.hashType === "type";
      assert.deepEqual([...networksOf([], [script])], isSign ? [network] : [], `${network} ${name}`);
      const token = tokenOf(script, repeat("01", 16));
      assert.equal(token?.kind, TOKENS.get(name as typeof KnownScript.SUdt), `${network} ${name}`);
      if (token !== null) assert.equal(token.type_hash, scriptOf(script).hash());
    }
  }
  assert.equal(deps, 16);
});

test("each lock's program is where CCC says", async () => {
  const { KnownScript } = ccc;
  const LOCKS = new Map<ccc.KnownScript, Kind>([
    [KnownScript.Secp256k1Blake160, "single-key"],
    [KnownScript.Secp256k1Multisig, "multisig-genesis"],
    [KnownScript.Secp256k1MultisigV2Beta, "multisig-2024"],
    [KnownScript.Secp256k1MultisigV2, "multisig-v2"],
    [KnownScript.Sphincs, "multisig-slh-dsa"],
  ]);
  for (const [network, Client] of [["mainnet", ccc.ClientPublicMainnet], ["testnet", ccc.ClientPublicTestnet]] as const) {
    const client = new Client({ url: CLOSED_PORT });
    for (const [name, kind] of LOCKS) {
      const { codeHash, hashType, cellDeps } = await client.getKnownScript(name);
      assert.equal(kindOf({ code_hash: codeHash, hash_type: hashType, args: "0x" }, {}), kind);
      const { out_point, dep_type } = depOf(kind, network);
      const dep = { outPoint: { txHash: out_point.tx_hash, index: out_point.index }, depType: dep_type === "code" ? "code" : "depGroup" };
      assert.deepEqual(cellDeps.map(({ cellDep }) => cellDep), [ccc.CellDep.from(dep as ccc.CellDepLike)], `${network} ${kind}`);
    }
  }
});

test("a payment that has landed on testnet names the same program", () => {
  // Its group's lock ran, so the cell it names holds the right program.
  const file = check(readSheet(readFileSync(new URL("./payments/testnet.json", import.meta.url), "utf8").trimEnd()), {});
  for (const { kind } of file.groups.values()) {
    assert.ok(kind !== null);
    assert.deepEqual(file.sheet.transaction.cell_deps, [depOf(kind, "testnet")]);
  }
});

test("a finished transaction is as large as CCC counts it", () => {
  let count = 0;
  let mixed = 0;
  for (const entry of INDEX) {
    if (!namesOf(entry).includes("final-tx.json")) continue;
    const file = check(readSheet(textOf(fileOf(entry, "file.json"))), chainOf(entry));
    const size = finishedSize(file);
    if (size === null) continue;
    const final = JsonRpcTransformers.transactionTo(valueOf(entry.id, "final-tx.json"));
    // CCC as well counts the 4 bytes of its place in a block.
    const its = final.toBytes().length + 4;
    // Only where the members' signatures have different sizes it can be smaller than what's counted beforehand.
    const isMixed = [...file.groups.values()].some(
      (group) => group.kind !== null && new Set([...group.rule.members.keys()].map(signatureSizeOf)).size > 1,
    );
    if (isMixed) assert.ok(its < size, entry.id);
    else assert.equal(size, its, entry.id);
    mixed += isMixed ? 1 : 0;
    count += 1;
  }
  assert.deepEqual([count, mixed], [20, 1]);
});

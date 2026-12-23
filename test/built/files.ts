// Random requests, each with the file that the engine builds for it, signed by some of the members. Each number makes
// one request, always the same.

import { build, choose, type Chain, type PaymentRequest } from "../../src/engine/index.ts";
import { sign } from "../build.ts";
import { CKB, Ledger, addRandomMoney, addressOf, keyOf, randomGroup, randomPayee } from "../chain.ts";
import { Random } from "../random.ts";
import { encoded } from "../vectors.ts";

export function builtFile(seed: number) {
  const random = new Random(seed);
  const group = randomGroup(random);
  const { lock, config } = group;
  const ledger = new Ledger();
  ledger.add(random.int(0, 10_000), 10, { lock, shannons: 1000n * CKB });
  addRandomMoney(random, ledger, lock, 0, 10_000, random.int(0, 20));
  const node = ledger.at(18_000);

  let payee = randomPayee(random);
  while (payee === addressOf(lock)) payee = randomPayee(random);
  // Any amount that can be paid, also the one that leaves nothing over.
  const asked: PaymentRequest = { group, payee, amount: 10n ** 30n, first: null };
  const none = choose(asked, [node, node]);
  if (none.outcome !== "can't" || none.amounts?.most == null || none.amounts.exactly == null) throw new Error(`no amounts for ${seed}`);
  const { least, most, exactly } = none.amounts;
  const share = ((most - least) * BigInt(random.int(0, 1000))) / 1000n;
  const request = { ...asked, amount: random.chance(0.15) ? exactly : least + share };
  const chosen = choose(request, [node, node]);
  if (chosen.outcome !== "chosen") throw new Error(`nothing chosen for ${seed}: ${chosen.reason}`);
  const built = build(request, chosen.cells, ledger.transactions);
  if (built.outcome !== "built") throw new Error(`nothing built for ${seed}: ${built.reason}`);

  const file = JSON.parse(new TextDecoder().decode(built.file));
  const [signed] = built.payment.groups;
  if (signed === undefined || signed.kind === null) throw new Error("the group is a known one");
  const all = config.public_key_hashes;
  const signers = random.shuffled(all).slice(0, random.pick([0, random.int(0, all.length), all.length]));
  if (signers.length > 0) {
    file.signatures[signed.lockHash] = Object.fromEntries(signers.map((member) => [member, sign(signed.message, keyOf(member))]));
  }
  const chain: Chain = {};
  return { story: `${signers.length} of ${all.length} signed`, bytes: encoded(file), chain, request, built };
}

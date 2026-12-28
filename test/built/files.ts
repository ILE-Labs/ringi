// Random requests, each with the file that the engine builds for it, signed by some of the members. Each number makes
// one request, always the same.

import { build, choose, type Chain, type GroupConfig, type GroupSettings, type Hex, type PaymentRequest } from "../../src/engine/index.ts";
import { membersOf } from "../../src/engine/sheet.ts";
import { sign } from "../build.ts";
import { CKB, Ledger, addRandomMoney, addressOf, keyOf, randomGroup, randomPayee } from "../chain.ts";
import { FAST, nameOf, nobodyIn, quantumConfig, quantumLock, signAs, type Signer } from "../quantum.ts";
import { Random } from "../random.ts";
import { encoded } from "../vectors.ts";

/** From this one on, the money is in groups with the quantum-resistant lock. */
export const QUANTUM_FROM = 501;

/** Such a group, and those of its members who can sign. Others have sets that take many seconds for one signature. */
function randomQuantum(random: Random): [group: GroupSettings<GroupConfig>, signers: ReadonlyMap<Hex, Signer>] {
  const signers = new Map<Hex, Signer>();
  const members = Array.from({ length: random.int(1, 7) }, (_, i) => {
    if (random.chance(0.3)) return nobodyIn(random);
    const parameter = random.pick(random.chance(0.7) ? (["0x60", "0x6c"] as const) : FAST);
    const signer = { parameter, key: random.int(1, 30) + 30 * i };
    signers.set(nameOf(signer), signer);
    return nameOf(signer);
  });
  const m = random.int(1, Math.min(members.length, 3));
  const config = quantumConfig(random.int(0, m), m, members);
  return [{ lock: quantumLock(config), config }, signers];
}

export function builtFile(seed: number) {
  const random = new Random(seed);
  const [group, able]: [GroupSettings<GroupConfig>, ReadonlyMap<Hex, Signer>] =
    seed < QUANTUM_FROM ? [randomGroup(random), new Map()] : randomQuantum(random);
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
  const all = membersOf(config);
  const { threshold: m } = config;
  const signers =
    seed < QUANTUM_FROM
      ? random.shuffled(all).slice(0, random.pick([0, random.int(0, all.length), all.length]))
      : random.shuffled([...able.keys()]).slice(0, random.pick([0, m, m, m, m + 1]));
  const entries = signers.map((member): [Hex, Hex] => {
    const signer = able.get(member);
    return [member, signer === undefined ? sign(signed.message, keyOf(member)) : signAs(signer.parameter, signer.key, signed.message)];
  });
  const withThese = (some: typeof entries): Uint8Array =>
    encoded({ ...file, signatures: some.length === 0 ? {} : { [signed.lockHash]: Object.fromEntries(some) } });
  const chain: Chain = {};
  return {
    story: `${signers.length} of ${all.length} signed`,
    bytes: withThese(entries),
    /** The file as each of the signers sends it back: with no signature in it but their own. */
    copies: entries.map((entry) => withThese([entry])),
    chain,
    request,
    built,
  };
}

// What a group is asked to pay, and everything about it that can be checked without looking at any money.

import { decodeAddress, isOldAddress } from "./address.ts";
import { lockSize } from "./finish.ts";
import { LIMITS } from "./limits.ts";
import { kindOf, wrongFormOf, type Kind } from "./locks.ts";
import { sizeOf } from "./molecule.ts";
import { readConfigs, type Rule } from "./reader.ts";
import { Stopped } from "./reasons.ts";
import { LOCK_BYTES, leastFor } from "./rules.ts";
import {
  readConfig,
  type GroupConfig,
  type Hex,
  type MultisigConfig,
  type OutPoint,
  type Script,
} from "./sheet.ts";

/** This program has no way to pay on mainnet. It isn't a setting. */
export const NETWORK = "testnet";

/**
 * The lock that holds the group's money, and the settings that its args are made from. Whoever doesn't say which
 * settings can only mean those of the three older locks: the rest of Ringi knows no other groups yet.
 */
export interface GroupSettings<Config extends GroupConfig = MultisigConfig> {
  readonly lock: Script;
  readonly config: Config;
}

export interface PaymentRequest {
  readonly group: GroupSettings<GroupConfig>;
  /** The payee's address, as it was written. */
  readonly payee: string;
  /** In shannons: 100,000,000 of them are 1 CKB. */
  readonly amount: bigint;
  /**
   * The cell that every payment for this request spends: the first of those that `choose` gave to whoever asked. A cell
   * can be spent once only, so one request can't be paid twice, whoever builds a payment for it and whatever they have
   * or haven't heard. Null for that first look, before anybody else knows of the request.
   */
  readonly first: OutPoint | null;
}

/** A request that can be paid, if the money is there. */
export interface Terms {
  readonly kind: Kind;
  /** The group's lock: where the money comes from, and where the change goes. */
  readonly lock: Script;
  readonly configKey: Hex;
  readonly config: GroupConfig;
  readonly rule: Rule;
  readonly payee: Script;
  readonly amount: bigint;
  readonly first: OutPoint | null;
}

const hasWaitingTime = (lock: Script): boolean => {
  const kind = kindOf(lock, {});
  return kind !== null && kind !== "single-key" && sizeOf(lock.args) === 28;
};

export const isSameScript = (a: Script, b: Script): boolean =>
  a.code_hash === b.code_hash &&
  a.hash_type === b.hash_type &&
  a.args === b.args;

/** The group's lock and settings, once they've passed every check that a payment for it would need. */
export function groupOf({
  lock: { code_hash, hash_type, args },
  config: given,
}: GroupSettings<GroupConfig>): Pick<Terms, "kind" | "lock" | "configKey" | "config" | "rule"> {
  const lock = Object.freeze({ code_hash, hash_type, args });
  const wrong = wrongFormOf(lock, NETWORK);
  if (wrong !== null) {
    throw new Stopped(wrong === "network" ? "group.network" : "group.form");
  }
  const kind = kindOf(lock, {});
  if (kind === null || kind === "single-key") throw new Stopped("group.lock");
  if (hasWaitingTime(lock)) throw new Stopped("group.waiting-time");
  // Held to the same checks as in a file: 9, and 22 to 25.
  const config = readConfig(args, given);
  const [found] = readConfigs(new Map([[args, config]]), [{ lock }]);
  if (found === undefined) throw new Stopped("group.form");
  const [configKey, rule] = found;
  if (rule.threshold > LIMITS.signatures) throw new Stopped("group.signatures");
  if (lockSize(rule) > LOCK_BYTES) throw new Stopped("group.too-large");
  return { kind, lock, configKey, config, rule };
}

function payeeOf(address: string, group: Script): Script {
  const decoded = decodeAddress(address);
  if (decoded === null) {
    throw new Stopped(isOldAddress(address) ? "payee.old-address" : "payee.not-address");
  }
  const { network, script } = decoded;
  if (network !== NETWORK) throw new Stopped("payee.mainnet");
  const wrong = wrongFormOf(script, NETWORK);
  if (wrong !== null) throw new Stopped(`payee.${wrong}`);
  if (hasWaitingTime(script)) throw new Stopped("payee.waiting-time");
  if (isSameScript(script, group)) throw new Stopped("payee.own");
  return script;
}

export function termsOf({ group, payee: address, amount, first }: PaymentRequest): Terms {
  const settings = groupOf(group);
  const payee = payeeOf(address, settings.lock);
  if (amount < 0n) throw new Stopped("amount.negative");
  if (amount === 0n) throw new Stopped("amount.zero");
  const least = leastFor(payee);
  if (amount < least) throw new Stopped("amount.too-small", { least });
  return { ...settings, payee, amount, first };
}

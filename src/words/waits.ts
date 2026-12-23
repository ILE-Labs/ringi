// When a payment can be sent at the earliest, in words.

import type { Hex, Script, Since } from "../engine/index.ts";
import type { Kind } from "../engine/locks.ts";
import { isSinceAccepted, requiredSince, sinceOf } from "../engine/since.ts";
import { NEVER, NEW, careful, note, stop, type Line } from "./line.ts";
import { dateOf, duration, grouped } from "./numbers.ts";
import type { Parts, Source } from "./parts.ts";

const EPOCH = "(an epoch is about 4 hours)";

/** What has to happen first: "before …". Null for a since that no node accepts. */
export function beforeWhat({ unit, relative, value }: Since): string | null {
  if (unit === "invalid" || value === null) return null;
  // An epoch can have a fraction: a payment can't be sent before its start either.
  const whole = value.split(" ")[0] ?? value;
  if (relative) {
    const time = {
      block: () => `${grouped(value)} ${value === "1" ? "block" : "blocks"}`,
      epoch: () => `${grouped(whole)} ${whole === "1" ? "epoch" : "epochs"} ${EPOCH}`,
      time: () => duration(BigInt(value)),
    }[unit]();
    return `before its money has been where it is now for ${time}`;
  }
  return {
    block: () => `before block ${grouped(value)} of the network`,
    epoch: () => `before epoch ${grouped(whole)} of the network ${EPOCH}`,
    time: () => `before ${dateOf(BigInt(value))}`,
  }[unit]();
}

/** The since that an address asks of every payment from it, or null. */
function askedBy(kind: Kind | null, lock: Script): Hex | null {
  // The quantum-resistant lock looks at no since.
  if (kind === "multisig-slh-dsa") return null;
  const required = requiredSince({ kind, lock });
  return required === null || required === 0n ? null : `0x${required.toString(16)}`;
}

const isSame = (a: Hex, b: Hex): boolean =>
  isSinceAccepted(BigInt(a), b) && isSinceAccepted(BigInt(b), a);

/** One line for each different moment that the payment waits for. `now` is in seconds since 1970. */
export function waitsOf({ shown, sources }: Parts, now: bigint): Line[] {
  const refused = new Set<number>();
  const groups = new Set<Hex>();
  const written = new Map<number, Hex>();
  for (const each of shown.warnings) {
    if (each.id === "time-lock") written.set(each.input, each.since);
    if (each.id !== "since-rejected") continue;
    refused.add(each.input);
    groups.add(each.group);
  }
  const lines = sources
    .filter(({ group }) => groups.has(group.lock_hash))
    .map(({ name }) =>
      stop("since-rejected", `${NEVER} ${name}'s own address doesn't accept its waiting time: ${NEW}.`),
    );

  const deposits = new Map(shown.fee.dao_inputs.map((each) => [each.input, each.minimal_since]));
  const early = [...deposits].filter(([input, least]) => {
    const raw = written.get(input) ?? "0x0";
    // Without the proofs nobody can tell how long, but the Nervos DAO takes nothing except an epoch of the network.
    if (least === null) return BigInt(raw) >> 56n !== 0x20n;
    return !isSinceAccepted(BigInt(least), raw);
  });
  if (early.length > 0) {
    lines.push(stop("dao-too-early", `${NEVER} it doesn't wait as long as the Nervos DAO asks for: ${NEW}.`));
  }
  for (const [input] of early) refused.add(input);

  const owner = new Map<number, Source>();
  for (const source of sources) for (const input of source.group.inputs) owner.set(input, source);
  const waits = new Map<string, Line>();
  for (const [input, raw] of written) {
    const since = sinceOf(raw);
    const source = owner.get(input);
    if (refused.has(input) || since === null || source === undefined) continue;
    const { lock, name } = source;
    const kind = source.group.kind === "carried" ? null : source.group.kind;
    const least = deposits.get(input);
    const asked = askedBy(kind, lock);
    const before = beforeWhat(since);
    const wait = `Nobody can send this payment ${before}`;
    const isPast = since.unit === "time" && !since.relative && BigInt(since.value ?? 0) <= now;
    let line: Line;
    if (before === null) {
      line = stop("time-lock", `${NEVER} its waiting time isn't one that the network knows: ${NEW}.`);
    } else if (least !== undefined && least !== null && isSame(least, raw)) {
      line = note("time-lock", `${wait}: the Nervos DAO pays out only then.`);
    } else if (least === null) {
      line = note("time-lock", `${wait}: the Nervos DAO always asks for such a wait, but this file doesn't show for how long.`);
    } else if (asked !== null && isSame(asked, raw)) {
      line = note("time-lock", `${wait}: ${name}'s own address asks for that in every payment.`);
    } else if (isPast) {
      line = note("time-lock", `Nobody could send this payment ${before}, and that has passed.`);
    } else if (!since.relative && since.unit !== "time") {
      line = careful("time-lock", `${wait}, and Ringi can't tell when that is: ask whoever made it before you sign.`);
    } else {
      line = careful("time-lock", `${wait}, but then anyone who has the signed file can: sign only if the group wants to wait that long.`);
    }
    waits.set(line.text, line);
  }
  return [...lines, ...waits.values()];
}

/** For an address that makes whatever it gets wait: "before …". */
export function waitOfAddress(kind: Kind | null, lock: Script): string | null {
  const asked = askedBy(kind, lock);
  const since = asked === null ? null : sinceOf(asked);
  return since === null ? null : beforeWhat(since);
}

// An input's since: the earliest moment a transaction can be sent (RFC 0017), and the one that a multisig lock asks for
// (specification, section 9.1).

import { sizeOf } from "./molecule.ts";
import type { Group } from "./reader.ts";
import type { Hex } from "./sheet.ts";

export interface Since {
  /** A node refuses an `invalid` one. */
  readonly unit: "block" | "epoch" | "time" | "invalid";
  /** Counted from the block that holds the input's cell, not from the first block. */
  readonly relative: boolean;
  /** A block number, `<epoch> <index>/<length>`, or seconds. Null for an invalid one. */
  readonly value: string | null;
}

const UNITS = new Map<bigint, Since["unit"]>([
  [0x00n, "block"],
  [0x20n, "epoch"],
  [0x40n, "time"],
]);
const EPOCH = 0x20n;

const split = (since: bigint) =>
  ({ flags: since >> 56n, value: since & ((1n << 56n) - 1n) }) as const;

const epochOf = (value: bigint) => ({
  number: value & 0xff_ffffn,
  index: (value >> 24n) & 0xffffn,
  length: value >> 40n,
});

/** Null when there's nothing to wait for. */
export function sinceOf(written: Hex): Since | null {
  const { flags, value } = split(BigInt(written));
  if (BigInt(written) === 0n) return null;
  const relative = flags >= 0x80n;
  const unit = UNITS.get(flags & 0x7fn);
  const invalid = { unit: "invalid", relative, value: null } as const;
  if (unit === undefined) return invalid;
  if (unit !== "epoch") return { unit, relative, value: value.toString() };
  const { number, index, length } = epochOf(value);
  if (index >= length && (index !== 0n || length !== 0n)) return invalid;
  return { unit, relative, value: `${number} ${index}/${length}` };
}

/** The since that a group's lock asks of every input, or null when it doesn't look at it. Only multisig locks do. */
export function requiredSince({
  kind,
  lock,
}: Pick<Group, "kind" | "lock">): bigint | null {
  // The quantum-resistant lock never does.
  if (kind === null || kind === "single-key" || kind === "multisig-slh-dsa") {
    return null;
  }
  if (sizeOf(lock.args) === 28) {
    const bytes = lock.args.slice(-16).match(/../g) ?? [];
    return BigInt(`0x${bytes.reverse().join("")}`);
  }
  // Without one in its args, the v2 multisig doesn't look. The two older deployments ask for 0.
  return kind === "multisig-v2" ? null : 0n;
}

/** Whether a lock that asks for `required` takes this since: the same kind of since, and at least as late. */
export function isSinceAccepted(required: bigint, written: Hex): boolean {
  const [least, since] = [split(required), split(BigInt(written))];
  if (since.flags !== least.flags) return false;
  if (least.flags !== EPOCH) return since.value >= least.value;
  const [from, to] = [epochOf(least.value), epochOf(since.value)];
  return (
    to.number > from.number ||
    (to.number === from.number &&
      to.index * from.length >= from.index * to.length)
  );
}

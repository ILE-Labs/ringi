// What a group's members sign: the locks' own rules, computed from the file alone. The single-key lock and the three
// older multisig deployments share one (specification, section 6.2). The quantum-resistant lock has its own (6.3).

import { Refused } from "./checks.ts";
import { ckbHash, quantumMessageFrom } from "./hash.ts";
import { LIMITS } from "./limits.ts";
import {
  Writer,
  encodeWitnessArgs,
  sizeOf,
  writeCellOutput,
  writeWitnesses,
} from "./molecule.ts";
import type { SignedGroup, Spent } from "./reader.ts";
import type { Hex, Transaction } from "./sheet.ts";
import { SIGNATURE_SIZE } from "./signers.ts";

/** The group's first witness with this lock in it; the template's other two parts stay. */
export const withLock = (
  { template }: Pick<SignedGroup, "template">,
  lock: Hex,
): Hex => encodeWitnessArgs({ ...template, lock });

/** The group's first witness as large as it will be, with zeros for the signatures: so the older locks hash it. */
export function withZeros(group: Pick<SignedGroup, "rule" | "template">): Hex {
  const { script, threshold } = group.rule;
  const zeros = "00".repeat(SIGNATURE_SIZE * threshold);
  return withLock(group, `${script}${zeros}`);
}

/**
 * The witnesses of the group's other inputs. The locks stop at the group's first input without a witness. No later
 * input has one either: only the last witnesses of a transaction can be missing.
 */
const othersOf = ({ inputs }: SignedGroup, witnesses: readonly Hex[]): Hex[] =>
  inputs.slice(1).flatMap((input) => witnesses[input] ?? []);

function written(write: (to: Writer) => void): Uint8Array {
  const to = new Writer();
  write(to);
  return to.written;
}

/** What the messages are made from, besides the groups themselves. */
interface Source {
  readonly hash: Hex;
  readonly witnesses: readonly Hex[];
  /** The witnesses beyond the inputs. Every message ends with them. */
  readonly beyond: readonly Hex[];
  /** Has to be told of all bytes before they're hashed. */
  readonly count: (bytes: number) => void;
}

type Messages = (readonly [lockHash: Hex, message: Hex])[];

function olderMessages(groups: readonly SignedGroup[], { hash, witnesses, beyond, count }: Source): Messages {
  const end = written((to) => writeWitnesses(to, beyond));
  return groups.map((group) => {
    const own = written((to) => {
      to.bytes(hash);
      writeWitnesses(to, [withZeros(group), ...othersOf(group, witnesses)]);
    });
    count(own.length + end.length);
    const message = ckbHash((to) => {
      to.copy(own);
      to.copy(end);
    });
    return [group.lockHash, message];
  });
}

/** These cover the cell of every input. Nothing in them says which group they're for, or stands in for the signatures. */
function quantumMessages(
  groups: readonly SignedGroup[],
  { hash, witnesses, beyond, count }: Source,
  spent: readonly Pick<Spent, "output" | "data">[],
): Messages {
  const start = written((to) => {
    to.bytes(hash);
    for (const { output, data } of spent) {
      writeCellOutput(to, output);
      to.sized(data);
    }
  });
  count(start.length);
  const messageFrom = quantumMessageFrom(start);
  const end = written((to) => beyond.forEach((witness) => to.sized(witness)));
  return groups.map((group) => {
    const own = written((to) => {
      for (const part of [group.template.input_type, group.template.output_type]) {
        // A part that's there has its size before it, and that belongs to what's counted here.
        to.count(part === null ? 0 : 4 + sizeOf(part), 4);
        if (part !== null) to.sized(part);
      }
      othersOf(group, witnesses).forEach((witness) => to.sized(witness));
    });
    count(own.length + end.length);
    return [group.lockHash, messageFrom(own, end)];
  });
}

/** Each group's message, by its lock hash. Only the quantum-resistant lock's need the cell of every input, in `spent`. */
export function messagesOf(
  hash: Hex,
  { inputs, witnesses }: Transaction,
  groups: Iterable<SignedGroup>,
  spent: readonly Pick<Spent, "output" | "data">[] = [],
): Map<Hex, Hex> {
  let bytes = 0;
  const count = (more: number): void => {
    bytes += more;
    if (bytes > LIMITS.messageBytes) throw new Refused("limit.messages");
  };
  const source = { hash, witnesses, beyond: witnesses.slice(inputs.length), count };
  const all = [...groups];
  const quantum = all.filter(({ kind }) => kind === "multisig-slh-dsa");
  const messages = olderMessages(all.filter(({ kind }) => kind !== "multisig-slh-dsa"), source);
  if (quantum.length > 0) {
    if (spent.length !== inputs.length) throw new RangeError("a message lacks the cells that are spent");
    messages.push(...quantumMessages(quantum, source, spent));
  }
  return new Map(messages);
}

// The file that Neuron opens under "Approve", for one member of the group. Everything in it comes from a payment that
// the engine has checked. Only signatures that the engine has verified go in, each with the name of its member.

import type { Hex, Payment, Script } from "../engine/index.ts";
import { isUsable } from "../engine/finish.ts";
import { bytesOf } from "../engine/json.ts";
import { MOST_BYTES } from "./limits.ts";
import { Stop, cannot, type Cannot } from "./reasons.ts";
import { signableIn, type Signable } from "./signable.ts";

export interface Written {
  readonly outcome: "written";
  readonly file: Uint8Array;
  /**
   * Whether this member's signature is the last one that the payment needs. Then Neuron offers to send the payment
   * itself, and if it does, it saves no file: the signature is only on the chain.
   */
  readonly last: boolean;
}

const camel = ({ code_hash, hash_type, args }: Script) => ({ codeHash: code_hash, hashType: hash_type, args });

/** Neuron keeps capacities as decimal numbers. */
const decimal = (number: Hex): string => BigInt(number).toString();

interface Signed {
  readonly signer: Hex;
  readonly signature: Hex;
}

/**
 * The signatures that go into the file, in the order of the group's members. Neuron adds the member's own after them,
 * and the lock takes exactly M, those of the first R members among them. So of the other members' there are never more
 * than M - R. Throws `Stop` if the member's own has no place among them.
 */
function signaturesBefore({ group, signed }: Signable, member: Hex): readonly Signed[] {
  const { members, first, threshold } = group.rule;
  const position = members.get(member);
  if (position === undefined) throw new Stop("member.unknown");
  if (signed.has(member)) throw new Stop("member.signed");
  if (!isUsable(group, position)) throw new Stop("member.unusable");
  const required: Signed[] = [];
  const others: Signed[] = [];
  for (const [signer, at] of members) {
    const signature = signed.get(signer);
    if (signature === undefined || !isUsable(group, at)) continue;
    if (at < first) required.push({ signer, signature });
    else if (others.length < threshold - first) others.push({ signer, signature });
  }
  if (position >= first && others.length === threshold - first) throw new Stop("member.not-needed");
  return [...required, ...others];
}

/** The file as text, with the names that Neuron's own files have (models/chain/transaction.ts). */
function textFor({ file, group }: Signable, signed: readonly Signed[]): string {
  const { transaction: tx, context } = file.sheet;
  const lock = `${group.rule.script}${signed.map(({ signature }) => signature.slice(2)).join("")}`;
  return JSON.stringify({
    transaction: {
      version: tx.version,
      cellDeps: tx.cell_deps.map(({ out_point: { tx_hash, index }, dep_type }) => ({
        outPoint: { txHash: tx_hash, index },
        depType: dep_type === "dep_group" ? "depGroup" : dep_type,
      })),
      headerDeps: tx.header_deps,
      // Neuron shows the cells that are spent, and finds the group by them, only because they're written in here.
      inputs: tx.inputs.map(({ previous_output: { tx_hash, index }, since }, i) => {
        const capacity = file.spent[i]?.output.capacity ?? "0x0";
        return {
          previousOutput: { txHash: tx_hash, index },
          since,
          capacity: decimal(capacity),
          lock: camel(group.lock),
          lockHash: group.lockHash,
        };
      }),
      outputs: tx.outputs.map(({ capacity, lock, type }) => ({
        capacity: decimal(capacity),
        lock: camel(lock),
        type: type === null ? null : camel(type),
      })),
      outputsData: tx.outputs_data,
      witnesses: [signed.length === 0 ? "0x" : { lock }, ...tx.witnesses.slice(1)],
      signatures: signed.length === 0 ? {} : { [group.lockHash]: signed.map(({ signer }) => signer) },
      hash: file.transactionHash,
    },
    status: signed.length === 0 ? "Unsigned" : "PartiallySigned",
    type: "Regular",
    context: [...context].map(([hash, earlier]) => ({ ...earlier, hash })),
  });
}

/**
 * How long Neuron's own file will be at least. It fetches the earlier transactions itself, one for every cell that's
 * spent, and writes each of them as often (controllers/offline-sign.ts).
 */
function leastAnswer({ file }: Signable, text: string): number {
  const { transaction, context } = file.sheet;
  const sizes = new Map([...context].map(([hash, earlier]) => [hash, JSON.stringify(earlier).length]));
  const sum = (hashes: Iterable<Hex>) => [...hashes].reduce((all, hash) => all + (sizes.get(hash) ?? 0), 0);
  return text.length - sum(sizes.keys()) + sum(transaction.inputs.map((input) => input.previous_output.tx_hash));
}

/** The file with which this member, named by the hash of their key, signs the payment in Neuron. */
export function writeForNeuron(payment: Payment, member: Hex): Written | Cannot {
  try {
    const signable = signableIn(payment);
    const before = signaturesBefore(signable, member);
    const text = textFor(signable, before);
    if (leastAnswer(signable, text) >= MOST_BYTES) throw new Stop("payment.large");
    return Object.freeze({
      outcome: "written",
      file: bytesOf(text),
      last: before.length + 1 === signable.group.rule.threshold,
    });
  } catch (error) {
    return cannot(error);
  }
}

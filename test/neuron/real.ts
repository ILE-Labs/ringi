// Files that the real Neuron v0.210.0 read and wrote on testnet on 23 December 2026. Every payment in them has landed.
//
//   payment.json      the payment in Sigsheet's format, as it was before Neuron signed
//   for-neuron.json   the file that Neuron opened
//   from-neuron.json  the file that Neuron saved
//   unsigned.json     the file that it saved after "Export Tx" instead of "Sign & export"
//   sent.json         the transaction that Neuron sent by itself, where it saved no file

import { readFileSync } from "node:fs";

import { read, type Hex, type Payment } from "../../src/engine/index.ts";
import type { Loose } from "../vectors.ts";

const ROOT = new URL("./real/", import.meta.url);

/** The group's first member, whose key is in Neuron, and the other two. Any two of them have to sign. */
export const NEURON: Hex = "0x678234d67a3d6f21a2d9c126fc8fa4bb5bf49cf4";
export const OTHERS: readonly Hex[] = [
  "0x0e90385218af0394f374f2da9803a08c471a6e08",
  "0x2321cc9f52916ce70c982b738e087420425cf326",
];

/** By lock, number of cells, and what Neuron did. */
export const SAVED = [
  "v2-1-first",
  "v2-2-first",
  "genesis-2-first",
  // The file for Neuron had fields of our own in it. Neuron left them out of its file.
  "v2-1-extra-fields",
  // Neuron was closed after signing, started again, and exported the signed file once more: the same bytes.
  "v2-1-restarted",
  // The other member had signed before, and the file holds both signatures.
  "v2-1-last",
  "v2-3-first",
] as const;
export const SENT = ["v2-5-last-sent", "genesis-5-last-sent", "genesis-2-last-sent"] as const;
/** Neuron opened these as this program wrote them. The files of the others came from an earlier test. */
export const OURS = ["v2-3-first", "genesis-2-last-sent"] as const;

export const bytesIn = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, ROOT)));
export const valueIn = (name: string): Loose => JSON.parse(readFileSync(new URL(name, ROOT), "utf8"));

export function paymentIn(name: string): Payment {
  const answer = read(bytesIn(`${name}/payment.json`));
  if (answer.outcome !== "accepted") throw new Error(`${name}: ${answer.sentence}`);
  return answer.payment;
}

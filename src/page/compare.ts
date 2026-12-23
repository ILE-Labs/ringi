// "Compare an address": whether a pasted address is the payee's, character for character.

import type { PaymentWords } from "../words/index.ts";

export interface Comparison {
  readonly isSame: boolean;
  readonly text: string;
}

type Compared = Pick<PaymentWords, "payees" | "own">;

const WHY = "Don't sign before you know why.";

/** What a CKB address looks like. Of the old forms only the start tells: they write the same lock in other characters. */
const ADDRESS = /^ck[bt]1[02-9ac-hj-np-z]+$/;
const OLD = /^ck[bt]1q[^qpzr]/;

/** Null while nothing is pasted. */
export function compare(pasted: string, { payees, own }: Compared): Comparison | null {
  // An address holds no space or line break, and a chat adds some. All in capitals, as in a QR code, it's the same one.
  let given = pasted.replace(/\s/g, "");
  if (given === "") return null;
  if (given === given.toUpperCase()) given = given.toLowerCase();

  const isAmong = ({ addresses }: Compared["own"][number]) => addresses.some(({ text }) => text === given);
  const payee = payees.find(isAmong);
  const length = given.length;
  if (payee !== undefined) {
    const whose = payees.length === 1 ? "The same" : `The same as the address of ${payee.name.toLowerCase()}`;
    return { isSame: true, text: `${whose}, all ${length} characters.` };
  }
  const different = (why: string): Comparison => ({ isSame: false, text: `Not the same. ${why}` });
  const source = own.find(isAmong);
  if (source !== undefined) {
    return different(`This is where the money comes from: the address of ${source.name.replace(/^./, (first) => first.toLowerCase())}. Paste the payee's.`);
  }
  if (!ADDRESS.test(given)) return different("This isn't a whole CKB address: one begins with ckt1 or ckb1.");
  const all = payees.flatMap(({ addresses }) => addresses.map(({ text }) => text));
  if (!all.some((text) => text.startsWith(given.slice(0, 4)))) {
    return different(`This one is for ${given.startsWith("ckb1") ? "mainnet" : "testnet"}, and the payment isn't. ${WHY}`);
  }
  if (OLD.test(given)) return different("This address has an old form that Ringi can't compare: ask for the new one.");
  const [only] = all;
  if (all.length !== 1 || only === undefined) return different(`It isn't the address of any payee here. ${WHY}`);
  if (length !== only.length) return different(`This one has ${length} characters, and the payee's has ${only.length}. ${WHY}`);
  const at = [...given].findIndex((character, i) => character !== only[i]);
  return different(`The first difference is character ${at + 1} of ${length}. ${WHY}`);
}

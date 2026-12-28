// The group's code: 16 letters and digits that nobody takes for each other. A second group can have the same address and
// the same names, but not the same id, and so it has another code. People read it out to each other.

import { scryptSync } from "node:crypto";

const LETTERS = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/**
 * Whoever wants another group with the code of one that's there needs 2 ** 80 tries. But whoever sets up both only needs
 * two that match, and finds them after about 2 ** 40. A quick hash makes that easy, so this one is slow on purpose.
 */
const SLOW = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 2 ** 20 };
const known = new Map<string, string>();

/** 16 characters, five bits each. The first time it takes a moment. */
export function codeOf(id: string): string {
  const before = known.get(id);
  if (before !== undefined) return before;
  const bytes = scryptSync(Buffer.from(id, "hex"), "The code of a group in Ringi", 10, SLOW);
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  const code = Array.from({ length: 16 }, (_, i) => LETTERS[Number.parseInt(bits.slice(5 * i, 5 * i + 5), 2)]).join("");
  known.set(id, code);
  return code;
}

/** A code as somebody has typed it while another one read it out. Null if it isn't a whole one. */
export function typedCode(typed: string): string | null {
  // There's no o, i or 1 in it: whoever types one means the character that looks like it.
  const code = typed.toLowerCase().replace(/[^a-z0-9]/g, "").replaceAll("o", "0").replace(/[i1]/g, "l");
  return code.length === 16 && [...code].every((each) => LETTERS.includes(each)) ? code : null;
}

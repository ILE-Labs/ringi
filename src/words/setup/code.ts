// The group's code: the start of its id, in letters and digits that nobody takes for each other. A second group can have the
// same address and the same names, but not the same id. Nobody finds one with the same code by trying: that's 80 bits.

const LETTERS = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/** 16 characters, each of them five bits of the id. */
export function codeOf(id: string): string {
  const bits = Array.from({ length: 10 }, (_, i) => Number.parseInt(id.slice(2 * i, 2 * i + 2), 16).toString(2).padStart(8, "0")).join("");
  return Array.from({ length: 16 }, (_, i) => LETTERS[Number.parseInt(bits.slice(5 * i, 5 * i + 5), 2)]).join("");
}

/** A code as somebody has typed it while another one read it out. Null if it isn't a whole one. */
export function typedCode(typed: string): string | null {
  // There's no o, i or 1 in it: whoever types one means the character that looks like it.
  const code = typed.toLowerCase().replace(/[^a-z0-9]/g, "").replaceAll("o", "0").replace(/[i1]/g, "l");
  return code.length === 16 && [...code].every((each) => LETTERS.includes(each)) ? code : null;
}

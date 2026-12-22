// Nervos DAO cells (specification, section 9.2, which follows the DAO's own script).

import { sizeOf, toBytes } from "./molecule.ts";
import type { CellOutput, Hex, Script } from "./sheet.ts";

const DAO: Script = {
  code_hash:
    "0x82d76d1b75fe2fd9a27dfbaa65a039221a380d76c926f378d3f81cf3e7e13f2e",
  hash_type: "type",
  args: "0x",
};

/** The little-endian u64 at a byte of these bytes. */
const u64 = (bytes: Uint8Array, at: number): bigint =>
  new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(at, true);

/** The deposit block number that a withdrawing cell holds, or null for any other cell. */
export function withdrawingDepositNumber(cell: {
  readonly output: CellOutput;
  readonly data: Hex;
}): bigint | null {
  const { type } = cell.output;
  const isDao =
    type !== null &&
    type.code_hash === DAO.code_hash &&
    type.hash_type === DAO.hash_type &&
    type.args === DAO.args;
  if (!isDao || sizeOf(cell.data) !== 8) return null;
  const number = u64(toBytes(cell.data), 0);
  return number > 0n ? number : null;
}

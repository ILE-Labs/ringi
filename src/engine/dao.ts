// The Nervos DAO's own rules, for the cells that withdraw from it (specification, section 9.2). Its script decides:
// https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/dao.c

import { decodeWitnessArgs, sizeOf, toBytes } from "./molecule.ts";
import type { CellOutput, Header, Hex, Script } from "./sheet.ts";

const DAO: Script = {
  code_hash:
    "0x82d76d1b75fe2fd9a27dfbaa65a039221a380d76c926f378d3f81cf3e7e13f2e",
  hash_type: "type",
  args: "0x",
};
const LOCK_PERIOD = 180n; // epochs
const SHANNONS_PER_BYTE = 100_000_000n;

interface Cell {
  readonly output: CellOutput;
  readonly data: Hex;
}

/** The little-endian u64 at a byte of these bytes. */
const u64 = (bytes: Uint8Array, at: number): bigint =>
  new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(at, true);

export const isDao = (type: Script | null): boolean =>
  type !== null &&
  type.code_hash === DAO.code_hash &&
  type.hash_type === DAO.hash_type &&
  type.args === DAO.args;

/** The deposit block number that a withdrawing cell holds, or null for any other cell. */
export function withdrawingDepositNumber({
  output: { type },
  data,
}: Cell): bigint | null {
  if (!isDao(type) || sizeOf(data) !== 8) return null;
  const number = u64(toBytes(data), 0);
  return number > 0n ? number : null;
}

/** Which header dep is the deposit's: the first byte of the 8 in the input's own witness, as the script reads it. */
export function depositHeaderIndex(witness: Hex | undefined): number | null {
  const args = witness === undefined ? null : decodeWitnessArgs(witness);
  const index = args?.input_type ?? null;
  if (index === null || sizeOf(index) !== 8) return null;
  return toBytes(index)[0] ?? null;
}

/** An epoch's number, and how far into it a block is: index / length. Null for one that the script rejects. */
function epochOf(header: Header) {
  const epoch = BigInt(header.epoch);
  const number = epoch & 0xff_ffffn;
  const index = (epoch >> 24n) & 0xffffn;
  const length = (epoch >> 40n) & 0xffffn;
  return index < length ? { number, index, length } : null;
}

/** The earliest since that the script accepts, or null if the withdrawing block isn't after the deposit's. */
export function minimalSince(deposit: Header, withdraw: Header): bigint | null {
  const [from, to] = [epochOf(deposit), epochOf(withdraw)];
  if (from === null || to === null) return null;
  const later = to.index * from.length - from.index * to.length;
  if (to.number < from.number || (to.number === from.number && later <= 0n)) {
    return null;
  }
  const epochs = to.number - from.number + (later > 0n ? 1n : 0n);
  const periods = (epochs + LOCK_PERIOD - 1n) / LOCK_PERIOD;
  const absoluteEpoch = 0x20n << 56n;
  return (
    absoluteEpoch |
    (from.length << 40n) |
    (from.index << 24n) |
    (from.number + periods * LOCK_PERIOD)
  );
}

export const accumulatedRate = (header: Header): bigint =>
  u64(toBytes(header.dao), 8);

const scriptBytes = (script: Script | null): number =>
  script === null ? 0 : 32 + 1 + sizeOf(script.args);

/** The most that a withdrawing cell pays out, in shannons, or null where the script would stop. */
export function maximumWithdraw(
  { output, data }: Cell,
  deposit: Header,
  withdraw: Header,
): bigint | null {
  const bytes =
    8 + scriptBytes(output.lock) + scriptBytes(output.type) + sizeOf(data);
  const occupied = BigInt(bytes) * SHANNONS_PER_BYTE;
  const counted = BigInt(output.capacity) - occupied;
  const rate = accumulatedRate(deposit);
  if (counted < 0n || rate === 0n) return null;
  const amount = occupied + (counted * accumulatedRate(withdraw)) / rate;
  return amount < 2n ** 64n ? amount : null;
}

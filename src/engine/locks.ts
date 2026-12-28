// The lock kinds that version 1 signs (specification, section 6.1). A lock's kind comes from its code hash and hash
// type only, never from a field of the file.

import type { Network } from "./address.ts";
import { sizeOf } from "./molecule.ts";
import type { Hex, Script } from "./sheet.ts";

export type SignedKind =
  | "single-key"
  | "multisig-genesis"
  | "multisig-2024"
  | "multisig-v2";

/**
 * The quantum-resistant lock is recognized and never signed: this reader leaves it out, as section 6.3 allows. Its
 * files are refused, and an input under it is never carried like an unknown lock.
 */
export type Kind = SignedKind | "multisig-slh-dsa";

/** The lock of an ordinary address: one key, whose hash is its args. */
export const SINGLE_KEY = {
  code_hash:
    "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8",
  hash_type: "type",
} as const;

type Known = readonly [Hex, Script["hash_type"], Kind, only: Network | null];

/** Code hash, hash type, kind, and the network that alone has this program under this code hash. */
const KINDS: readonly Known[] = [
  [SINGLE_KEY.code_hash, SINGLE_KEY.hash_type, "single-key", null],
  [
    "0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8",
    "type",
    "multisig-genesis",
    null,
  ],
  [
    "0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821",
    "type",
    "multisig-2024",
    "mainnet",
  ],
  [
    "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09",
    "type",
    "multisig-2024",
    "testnet",
  ],
  [
    "0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29",
    "data1",
    "multisig-v2",
    null,
  ],
  [
    "0x302d35982f865ebcbedb9a9360e40530ed32adb8e10b42fbbe70d8312ff7cedf",
    "type",
    "multisig-slh-dsa",
    "mainnet",
  ],
  // The same program, named by its own hash.
  [
    "0x49417a0ed39196e8d90d0088ca98bf6b881966ba1c2ea12160ca42141787565e",
    "data2",
    "multisig-slh-dsa",
    "mainnet",
  ],
  [
    "0x147ecbb5c5127d982ee1362d2c2bb4267803da2eb006d150e88af6caaa0a7eaf",
    "data2",
    "multisig-slh-dsa",
    "testnet",
  ],
];

/** The sizes that each kind's args can have, in bytes: 28 ends with the since that the lock asks for. */
export const ARGS_SIZES: Readonly<Record<Kind, readonly number[]>> = {
  "single-key": [20],
  "multisig-genesis": [20, 28],
  "multisig-2024": [20, 28],
  "multisig-v2": [20, 28],
  "multisig-slh-dsa": [32],
};

/**
 * What a reader may be told besides the file. On a development chain the 2024 multisig sits under that chain's own code
 * hash, with hash type `type`; the file can't say so, only whoever sets the reader up.
 */
export interface Chain {
  readonly multisig2024?: Hex;
}

/** The kind of a lock, or null for a lock that version 1 carries. */
export function kindOf(lock: Script, chain: Chain): Kind | null {
  const known = KINDS.find(
    ([codeHash, hashType]) =>
      codeHash === lock.code_hash && hashType === lock.hash_type,
  );
  if (known !== undefined) return known[2];
  return lock.hash_type === "type" && lock.code_hash === chain.multisig2024
    ? "multisig-2024"
    : null;
}

/** The code of the locks that a group can have on every network. */
export function codeOf(kind: "multisig-v2" | "multisig-genesis"): Pick<Script, "code_hash" | "hash_type"> {
  const [code_hash, hash_type] = KINDS.find(([, , each]) => each === kind) as Known;
  return { code_hash, hash_type };
}

/** Whether this is the quantum-resistant lock's code under a hash type that doesn't run it (section 6.1). */
export const isMisnamed = (lock: Script, chain: Chain): boolean =>
  kindOf(lock, chain) === null &&
  KINDS.some(
    ([codeHash, , kind]) =>
      kind === "multisig-slh-dsa" && codeHash === lock.code_hash,
  );

/** The network that a lock is a sign of: only a `type` code hash is one, made from an out point of that network. */
export const networkOfLock = (lock: Script): Network | null =>
  KINDS.find(
    ([codeHash, hashType]) =>
      codeHash === lock.code_hash &&
      hashType === "type" &&
      lock.hash_type === "type",
  )?.[3] ?? null;

export type WrongForm = "hash-type" | "args-length" | "network";

/**
 * What keeps a lock with a code hash above from being one of these kinds on this network (null for an unknown one).
 * Null when nothing does, and for any other code hash.
 */
export function wrongFormOf(
  lock: Script,
  network: Network | null,
): WrongForm | null {
  const forms = KINDS.filter(([codeHash]) => codeHash === lock.code_hash);
  if (forms.length === 0) return null;
  const form = forms.find(([, hashType]) => hashType === lock.hash_type);
  if (form === undefined) return "hash-type";
  const [, , kind, only] = form;
  if (!ARGS_SIZES[kind].includes(sizeOf(lock.args))) return "args-length";
  return network !== null && only !== null && only !== network
    ? "network"
    : null;
}

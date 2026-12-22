// The networks that a transaction shows signs of (specification, section 9.1). They share no out point, so the cell of
// a known script is on one of them only, and so is a program named by its type id.

import type { Network } from "./address.ts";
import { networkOfLock } from "./locks.ts";
import type { CellDep, Script } from "./sheet.ts";

type Known = readonly [
  tx_hash: string,
  index: number,
  dep_type: CellDep["dep_type"],
];

/**
 * The cells of the known scripts, as CCC's tables and the quantum-resistant lock's README have them: the single-key,
 * genesis, 2024 and v2 multisig locks' groups, then the code of the Nervos DAO, sUDT, xUDT and the quantum-resistant
 * lock.
 */
const DEPS: Readonly<Record<Network, readonly Known[]>> = {
  mainnet: [
    ["0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46c", 0, "dep_group"],
    ["0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46c", 1, "dep_group"],
    ["0x6888aa39ab30c570c2c30d9d5684d3769bf77265a7973211a3c087fe8efbf738", 0, "dep_group"],
    ["0x44be4f4feda80c0e41783ab10e191df3b2bb5c3731b0970c916dbec385dcdc60", 0, "dep_group"],
    ["0xe2fb199810d49a4d8beec56718ba2593b665db9d52299a0f9e6e75416d73ff5c", 2, "code"],
    ["0xc7813f6a415144643970c2e88e0bb6ca6a8edc5dd7c1022746f628284a9936d5", 0, "code"],
    ["0xc07844ce21b38e4b071dd0e1ee3b0e27afd8d7532491327f39b786343f558ab7", 0, "code"],
    ["0x4598d00df2f3dc8bc40eee38689a539c94f6cc3720b7a2a6746736daa60f500a", 0, "code"],
  ],
  testnet: [
    ["0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37", 0, "dep_group"],
    ["0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37", 1, "dep_group"],
    ["0x2eefdeb21f3a3edf697c28a52601b4419806ed60bb427420455cc29a090b26d5", 0, "dep_group"],
    ["0xf2013f123b2cb745e3fdf5c935a3925647496f88090503eef58332a9245b4172", 0, "dep_group"],
    ["0x8f8c79eb6671709633fe6a46de93c0fedc9c1b8a6527a18d3983879542635c9f", 2, "code"],
    ["0xe12877ebd2c3c364dc46c5c992bcfaf4fee33fa13eebdf82c591fc9825aab769", 0, "code"],
    ["0xbf6fb538763efec2a70a6a3dcb7242787087e1030c4e7d86585bc63a9d337f5f", 0, "code"],
    ["0x631d9a6049fb1fc3790e89d9daf35abe535b5e754cd8c3404319319710f0b106", 0, "code"],
  ],
};

const isOf = (network: Network, { out_point, dep_type }: CellDep): boolean =>
  DEPS[network].some(
    ([hash, index, type]) =>
      hash === out_point.tx_hash &&
      index === Number(out_point.index) &&
      type === dep_type,
  );

export function networksOf(
  deps: readonly CellDep[],
  inputLocks: Iterable<Script>,
): ReadonlySet<Network> {
  const found = new Set<Network>();
  for (const network of ["mainnet", "testnet"] as const) {
    if (deps.some((dep) => isOf(network, dep))) found.add(network);
  }
  for (const lock of inputLocks) {
    const network = networkOfLock(lock);
    if (network !== null) found.add(network);
  }
  return found;
}

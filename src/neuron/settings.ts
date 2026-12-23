// The file with a group's settings that Neuron imports under "Multisig Addresses", for a group that isn't in it yet:
// byte for byte as Neuron itself exports it (controllers/multisig.ts, exportConfig).

import type { GroupSettings } from "../engine/index.ts";
import { encodeAddress } from "../engine/address.ts";
import { Refused } from "../engine/checks.ts";
import { SINGLE_KEY } from "../engine/locks.ts";
import { readConfigs } from "../engine/reader.ts";
import { Stop, cannot, type Cannot } from "./reasons.ts";
import { checkLock } from "./signable.ts";

export interface NamedGroup {
  readonly group: GroupSettings;
  /** What Neuron calls the group in its list. It can be changed there, and it can be empty. */
  readonly name: string;
}

export interface WrittenSettings {
  readonly outcome: "written";
  readonly file: Uint8Array;
}

/** The group's address is made from its settings. Neuron works it out again, so other settings give another group. */
function checkSettings({ lock, config }: GroupSettings): void {
  try {
    readConfigs(new Map([[lock.args, config]]), [{ lock }]);
  } catch (error) {
    throw error instanceof Refused ? new Stop("group.settings") : error;
  }
}

/** Several groups can stand in one file. Neuron says how many of them it didn't have yet. */
export function settingsForNeuron(
  groups: readonly [NamedGroup, ...NamedGroup[]],
): WrittenSettings | Cannot {
  try {
    const multisig_configs = Object.fromEntries(
      groups.map(({ group, name }) => {
        const { lock, config } = group;
        checkLock(lock);
        checkSettings(group);
        return [
          `${lock.args}_${lock.code_hash.slice(2, 10)}`,
          {
            sighash_addresses: config.public_key_hashes.map((args) =>
              encodeAddress({ ...SINGLE_KEY, args }, "testnet"),
            ),
            require_first_n: config.require_first_n,
            threshold: config.threshold,
            alias: name,
            lockCodeHash: lock.code_hash,
          },
        ];
      }),
    );
    // A name can be written in any script, so these bytes aren't always ASCII.
    const file = new TextEncoder().encode(JSON.stringify({ multisig_configs }, undefined, 2));
    return Object.freeze({ outcome: "written", file });
  } catch (error) {
    return cannot(error);
  }
}

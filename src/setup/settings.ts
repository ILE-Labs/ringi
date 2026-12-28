// Reads the file with groups' settings that Neuron exports under "Multisig Addresses", and the files of ckb-cli that have
// the same list in them. For each group it gives a form with all that the file knows, or says why Ringi can't have it.

import { codeOf } from "../engine/locks.ts";
import type { Hex } from "../engine/sheet.ts";
import type { FoundGroup, GroupLock } from "../program/setup-calls.ts";
import { PLACES, cantHave, foundWords, type CantHave, type SettingsReason } from "../words/setup/index.ts";
import { groupWith, keyOf, lockIn } from "./keys.ts";

/** A file with a hundred of the largest groups takes less, in bytes. */
const LARGEST = 1_000_000;
const MOST = 100;
const LOCKS = ["multisig-v2", "multisig-genesis"] as const;

/**
 * Which lock an entry means, by its own word or by the end of its name, as Neuron finds it. A file from before there were two
 * says nothing, and Neuron takes the new one.
 */
function lockOf(name: string, { lockCodeHash, lock_code_hash }: Record<string, unknown>): GroupLock | null {
  const said = lockCodeHash ?? lock_code_hash ?? /_([0-9a-f]{8})$/.exec(name)?.[1] ?? null;
  if (said === null) return "multisig-v2";
  return LOCKS.find((lock) => said === codeOf(lock).code_hash || said === codeOf(lock).code_hash.slice(2, 10)) ?? null;
}

const isWhole = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

function groupIn(name: string, entry: unknown, relays: string): FoundGroup {
  const { alias, sighash_addresses: addresses, require_first_n: first, threshold, ...rest } = (entry ?? {}) as Record<string, unknown>;
  const called = typeof alias === "string" ? alias : "";
  const not = (why: CantHave): FoundGroup => cantHave(called, why);
  const lock = lockOf(name, rest);
  if (lock === null) return not("settings.lock");
  if (!Array.isArray(addresses) || !addresses.every((each) => typeof each === "string")) return not("settings.member");
  const locks = addresses.map(lockIn);
  if (locks.some((each) => each?.network === "mainnet")) return not("settings.mainnet");
  const keys = locks.flatMap((each): Hex[] => (each === null ? [] : [keyOf(each.script)].filter((key) => key !== null)));
  if (keys.length < addresses.length) return not("settings.member");
  if (new Set(keys).size < keys.length) return not("settings.same-key");
  if (isWhole(threshold) && threshold > keys.length) return not("settings.threshold");
  if (!isWhole(first) || !isWhole(threshold) || threshold < 1 || first > threshold) return not("settings.numbers");
  if (keys.length > PLACES) return not("settings.many");
  const settings = groupWith(lock, keys, first, threshold);
  // Its name in the file is the hash of its settings.
  if (name.split("_")[0] !== settings.lock.args) return not("settings.changed");
  const people = addresses.map((address: string) => ({ name: "", address, chat: "" }));
  return foundWords(called, settings, { name: called.trim(), people, threshold: `${threshold}`, first, lock, me: null, chat: "", relays });
}

/** `relays`: those that stand in every new form. */
export function readSettings(file: Uint8Array, relays: string): readonly FoundGroup[] | SettingsReason {
  if (file.length > LARGEST) return "settings.large";
  let configs: unknown;
  try {
    configs = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(file))?.multisig_configs;
  } catch {
    return "settings.form";
  }
  if (typeof configs !== "object" || configs === null || Array.isArray(configs)) return "settings.form";
  const entries = Object.entries(configs);
  if (entries.length === 0) return "settings.none";
  return entries.length > MOST ? "settings.too-many" : entries.map(([name, entry]) => groupIn(name, entry, relays));
}

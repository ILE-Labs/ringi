// Keys for the two sessions a person runs (T11 Neuron, T12 UTXO Global extension). Throwaway, testnet only, scratch only.
//   N: a fresh BIP39 mnemonic (12 words) for Neuron's "Import Wallet Seed"; the member key is m/44'/309'/0'/0/0, the
//      path of Neuron's first receiving address. N.mnemonic and N.key are written to the scratch keys folder.
//   U: a fresh 32-byte key for the extension's "Restore from private key" (hex). U.key in the scratch keys folder.
import fs from "node:fs";
import path from "node:path";
import { generateMnemonic, mnemonicToSeedSync } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { HDKey } from "@scure/bip32";
import { KEYS, newKey, keyInfo, keyExists, writeRaw, nowIso } from "./lib.mjs";

const out = {};
if (!fs.existsSync(path.join(KEYS, "N.mnemonic"))) {
  const mnemonic = generateMnemonic(wordlist, 128);
  const seed = mnemonicToSeedSync(mnemonic);
  const node = HDKey.fromMasterSeed(seed).derive("m/44'/309'/0'/0/0");
  fs.writeFileSync(path.join(KEYS, "N.mnemonic"), mnemonic + "\n", { mode: 0o600 });
  fs.writeFileSync(path.join(KEYS, "N.key"), Buffer.from(node.privateKey).toString("hex") + "\n", { mode: 0o600 });
}
if (!keyExists("U")) newKey("U");
for (const n of ["N", "U"]) {
  const k = keyInfo(n);
  out[n] = { pubkey: k.pubkey, blake160: k.blake160, testnetAddress: k.address };
}
out.N.derivationPath = "m/44'/309'/0'/0/0";
writeRaw("T11-T12-keys-public.json", { utc: nowIso(), note: "Public data only. N's mnemonic and U's key stay in the scratch keys folder for the person who runs T11 and T12.", keys: out });
console.log(JSON.stringify(out, null, 2));

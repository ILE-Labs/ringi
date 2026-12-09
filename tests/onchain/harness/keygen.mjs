// T2: make throwaway keys in the scratch folder and record only their public data.
// Usage: node keygen.mjs A B C D L F
import { newKey, keyExists, keyInfo, writeRaw, nowIso } from "./lib.mjs";
const names = process.argv.slice(2);
const out = {};
for (const n of names) {
  const info = keyExists(n) ? keyInfo(n) : newKey(n);
  out[n] = { pubkey: info.pubkey, blake160: info.blake160, testnetAddress: info.address };
}
const file = writeRaw("T2-keys-public.json", { utc: nowIso(), note: "Public data only; the private keys stay in the scratch folder.", keys: out });
console.log(JSON.stringify(out, null, 2));
console.log("written", file);

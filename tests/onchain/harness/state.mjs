// The test state: groups (configs) and the cells each test uses. Stored in raw/state.json (public data only).
import fs from "node:fs";
import path from "node:path";
import { RAW, keyInfo } from "./lib.mjs";

const FILE = path.join(RAW, "state.json");

export function loadState() {
  if (!fs.existsSync(FILE)) return { groups: {}, cells: {}, txs: {} };
  return JSON.parse(fs.readFileSync(FILE, "utf8"));
}

export function saveState(s) {
  fs.mkdirSync(RAW, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
}

// A 2-of-3 config of the named keys, R = 0.
export function config2of3(names) {
  return { names, members: names.map((n) => keyInfo(n).blake160), threshold: 2, requireFirstN: 0 };
}

// An M-of-N config of the named keys, R = 0.
export function configMofN(names, m) {
  return { names, members: names.map((n) => keyInfo(n).blake160), threshold: m, requireFirstN: 0 };
}

// Prints the first of the damaged files, of those with groups of the quantum-resistant lock, of the random valid ones,
// or of those that the engine builds, one JSON line each, for answers.py: `node test/damage/print.ts damaged 4000`.

import { builtFile } from "../built/files.ts";
import { shownFile } from "../shown/files.ts";
import { damaged } from "./files.ts";
import { damagedGroup } from "./quantum.ts";

const make = { damaged, quantum: damagedGroup, shown: shownFile, built: builtFile }[process.argv[2] ?? ""];
if (make === undefined) throw new Error("which files: damaged, quantum, shown or built?");
for (let seed = 1; seed <= Number(process.argv[3]); seed++) {
  const { bytes, chain } = make(seed);
  const file = Buffer.from(bytes).toString("base64");
  const development = chain.multisig2024 !== undefined;
  console.log(JSON.stringify({ seed, development, file }));
}

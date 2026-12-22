// Prints the first of the damaged files, or of the random valid ones, one JSON line each, for answers.py:
// `node test/damage/print.ts damaged 4000`.

import { shownFile } from "../shown/files.ts";
import { damaged } from "./files.ts";

const make = { damaged, shown: shownFile }[process.argv[2] ?? ""];
if (make === undefined) throw new Error("which files: damaged or shown?");
for (let seed = 1; seed <= Number(process.argv[3]); seed++) {
  const { bytes, chain } = make(seed);
  const file = Buffer.from(bytes).toString("base64");
  const development = chain.multisig2024 !== undefined;
  console.log(JSON.stringify({ seed, development, file }));
}

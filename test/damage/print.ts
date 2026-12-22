// Prints the first damaged files, one JSON line each, for answers.py: `node test/damage/print.ts 4000`.

import { damaged } from "./files.ts";

for (let seed = 1; seed <= Number(process.argv[2]); seed++) {
  const { bytes, chain } = damaged(seed);
  const file = Buffer.from(bytes).toString("base64");
  const development = chain.multisig2024 !== undefined;
  console.log(JSON.stringify({ seed, development, file }));
}

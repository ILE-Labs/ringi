// Run by neuron-folder.test.ts as a process of its own that may not write files as large as the one for Neuron, as if
// the disk were full. Its argument is the folder. It says what came of it.

import { placeFile } from "../../src/neuron/folder.ts";
import { paymentIn } from "./real.ts";

const placed = await placeFile(process.argv[2] ?? "", paymentIn("v2-1-first"), new Uint8Array(100_000).fill(0x20));
console.log(placed.outcome);

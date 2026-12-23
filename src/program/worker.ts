// One payment file in, what Ringi says about it out. This runs in a process of its own, which can read Ringi's own code
// and nothing else, and which `checker.ts` stops when it takes too long.

import { wordsFor } from "../words/index.ts";

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
const words = wordsFor(new Uint8Array(Buffer.concat(chunks)), Date.now() / 1000);
process.stdout.write(JSON.stringify(words));

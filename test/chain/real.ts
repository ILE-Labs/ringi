// Reads the plain cells at one address from the two real nodes, and compares the two lists. It's started by hand, never by
// `npm test`, and it only reads:
//
//   node test/chain/real.ts [address]
//
// Without an address it takes a well-known one: the key to it is printed in CKB's settings for private chains
// (`resource/specs/dev.toml`), so anybody can spend what's there.

import { setTimeout as sleep } from "node:timers/promises";

import { plainCellsAt } from "../../src/chain/index.ts";
import { decodeAddress } from "../../src/engine/address.ts";

const PUBLISHED = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqwgx292hnvmn68xf779vmzrshpmm6epn4c0cgwga";

const decoded = decodeAddress(process.argv[2] ?? PUBLISHED);
if (decoded?.network !== "testnet") throw new TypeError("this isn't a testnet address");

/** Everything in a list, as one text. */
const textOf = (value: unknown) => JSON.stringify(value, (_, each) => (typeof each === "bigint" ? `${each}` : each));

process.exitCode = 1;
// Two lists can only be the same if they're from the same block: a new one comes about every ten seconds.
for (let attempt = 0; attempt < 5; attempt++) {
  if (attempt > 0) await sleep(15_000);
  const start = performance.now();
  const [one, two] = await plainCellsAt(decoded.script);
  console.log(`${Math.round(performance.now() - start)} ms`);
  for (const said of [one, two]) {
    if (!said.ok) {
      console.log(`${said.node}: ${said.trouble}`);
      continue;
    }
    const { tip, cells } = said.list;
    const shannons = cells.reduce((sum, { output }) => sum + BigInt(output.capacity), 0n);
    console.log(`${said.node}: block ${tip}, ${cells.length} plain cells, ${shannons / 100_000_000n} CKB`);
  }
  if (!one.ok || !two.ok || one.list.tip !== two.list.tip) continue;
  const isSame = textOf(one.list) === textOf(two.list);
  console.log(isSame ? "The same list from both." : "The lists differ, though they're from the same block.");
  if (isSame) process.exitCode = 0;
  break;
}

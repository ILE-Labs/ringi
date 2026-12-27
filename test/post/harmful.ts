// Harmful relays as a program of their own, named by its arguments. In the test's own program they'd keep the good relay
// next to them from answering, and nobody could say whose fault it is when something comes late.

import { openHarmful } from "./harm.ts";

/** What one of them has done so far. */
export interface Done {
  readonly kind: string;
  readonly address: string;
  /** How often somebody asked it something, what it sent, and how often the other side had enough. */
  readonly visits: number;
  readonly sent: number;
  readonly gone: number;
}

const relays = await Promise.all(process.argv.slice(2).map(async (kind) => ({ kind, relay: await openHarmful(kind) })));
const tell = (): void => {
  const done = relays.map(({ kind, relay }): Done => {
    const { address, visits, sent, gone } = relay;
    return { kind, address, visits, sent, gone };
  });
  process.send!(done);
};
tell();
setInterval(tell, 200);
process.on("disconnect", () => process.exit());

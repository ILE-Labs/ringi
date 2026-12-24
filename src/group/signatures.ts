// Whether a signature that somebody sent is one: made by a member's key, for exactly the payment that its request and
// its cells make here. Nobody's word counts for any of it.

import type { choose, rebuild } from "../engine/index.ts";
import type { GroupSettings } from "../engine/request.ts";
import type { Hex } from "../engine/sheet.ts";

/** What the engine does for the rules. Only tests that play thousands of groups hand in something else. */
export interface Engine {
  readonly choose: typeof choose;
  readonly rebuild: typeof rebuild;
  /** What every member signs for the payment with this hash, if it spends so many of the group's cells. */
  readonly messageOf: (group: GroupSettings, hash: Hex, cells: number) => Hex;
  /** The hash of the key that made a signature over a message. */
  readonly signerOf: (message: Hex, signature: Hex) => Hex | null;
}

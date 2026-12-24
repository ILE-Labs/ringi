// The newest block of each node's chain, and the time that it names. With both of them, a computer finds out that its own
// clock is far off.
//
// What a block's time is worth: a node takes no block that names a time more than 15 seconds ahead of its own clock
// (`ALLOWED_FUTURE_BLOCKTIME` in CKB's `verification/src/lib.rs`, used in `header_verifier.rs`), and miners name the time
// at which they made it. So the newest one lies a little in the past, by as long as the next block takes. The proof of
// work isn't checked here: a node can make up a block with any time, so one node's word alone says nothing.

import { resultOf } from "./ask.ts";
import { hash, nonsense, record } from "./form.ts";
import type { Both } from "./nodes.ts";
import { datedBlockIn, type DatedBlock } from "./past.ts";
import { both, type Options } from "./talk.ts";

const named = record({ hash });

/** What each node calls the newest block of its chain. It's one small question for each. */
export const newestBlocks = (options: Options = {}): Promise<Both<{ readonly block: DatedBlock }>> =>
  both(options, async (talk) => {
    const [reply] = await talk.ask([{ method: "get_tip_header", params: [] }]);
    const header = resultOf(reply);
    const block = datedBlockIn(header);
    if (named(header).hash !== block.hash) throw nonsense();
    return { block };
  });

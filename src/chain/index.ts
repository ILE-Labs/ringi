// The part of Ringi that speaks with the chain, by asking two public nodes and believing neither alone. Whatever a node
// does, each of these comes back within its limit of time, with plain data, and says what each node said.
//
// What a look at a payment means (`test/chain/world.ts` plays these rules in random worlds):
//
//   It has landed       `state` is "landed". Its block can still be undone until it's `settled` too: look again.
//   It can never land   `state` is "spent", and it's `settled`: another transaction, `by`, has spent one of its cells
//                       and lies deep in the chain. No refusal, no silence and no other word means that.
//   Send it (again)     A node's own word, in `nodes`, is "free": it doesn't know the payment, and the money is there.
//                       It's the very same payment each time, so it lands once at most.
//
// What has happened at an address (`historyAt`), each node says on its own. It says which payment came after which, and
// which cells are there. It doesn't say what follows from that: whoever uses it compares the two answers.
//
// A payment with its witnesses (`signedCopies`) is what a node sent, and nothing more: check each signature in it.

export { plainCellsAt } from "./cells.ts";
export { newestBlocks } from "./newest.ts";
export { historyAt, type DatedBlock, type History, type Past } from "./past.ts";
export { signedCopies, transactionsOf, type Found } from "./transactions.ts";
export { look, lookAtCells, watch, type Look, type Now, type Place, type View, type Watching } from "./look.ts";
export { send, type Refusal, type Sent, type SentTo } from "./send.ts";
export type { Block } from "./form.ts";
export { NODES, SETTLED, type Both, type Limits, type Nodes, type Said, type Silent, type Trouble } from "./nodes.ts";
export type { Options } from "./talk.ts";

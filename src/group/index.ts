// The group's rules: from the same items and the same chain, every member's Ringi works out the same. Nothing in here
// uses a network, a disk or a clock, and whatever comes from outside, it comes to an answer.
//
//   readItem      checks an item that anybody may have sent
//   writeItem     makes one
//   workOut       says where everything stands, and what's to be signed, sent, fetched and explained
//   beforeAsking  says what a new request, or a correction, has to name, and what else is the same
//   paidBefore    says what the group has paid an address
//   finished      makes the transaction of a payment that has enough signatures
//
// To show who'll be asked before anything is sent: write the item, and run `workOut` with it among the others.

export type * from "./answer.ts";
export { beforeAsking, paidBefore } from "./asking.ts";
export { finished, type FinishedPayment } from "./finished.ts";
export { readItem, writeItem } from "./items.ts";
export type { Draft, Item, Newer, Read, Written } from "./items.ts";
export { LIMITS } from "./limits.ts";
export type { Block, NodeSays, Past } from "./path.ts";
export type { Reason, Why } from "./reasons.ts";
export type { Checked, Engine } from "./signatures.ts";
export type { Contents, ItemType, Seat } from "./types.ts";
export { workOut } from "./work.ts";

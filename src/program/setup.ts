// Answers what the pages ask about the groups on this computer (`setup-calls.ts`). Every sentence comes from
// `src/words/setup`.

import { no } from "../words/group/noes.ts";
import type { SetupCalls } from "./setup-calls.ts";

/** Nothing is behind the calls yet. */
const NOT_YET = no(["This Ringi can't do that yet."]);
const notYet = async () => NOT_YET;

export const setupOf = (): SetupCalls => ({
  groups: notYet,
  settings: notYet,
  plan: notYet,
  setUp: notYet,
  forNeuron: notYet,
  people: notYet,
  compare: notYet,
  invite: notYet,
  takeOut: notYet,
  change: notYet,
  join: notYet,
});

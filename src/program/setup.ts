// Answers what the pages ask about the groups on this computer (`setup-calls.ts`). Every sentence comes from
// `src/words/setup`.

import { USUAL_RELAYS } from "../post/limits.ts";
import { asWritten } from "../words/group/asking.ts";
import { no } from "../words/group/noes.ts";
import type { Groups } from "./groups.ts";
import type { GroupForm, SetupCalls } from "./setup-calls.ts";

/** Nothing is behind these calls yet. */
const NOT_YET = no(["This Ringi can't do that yet."]);
const notYet = async () => NOT_YET;

/** Before anybody has typed. */
const EMPTY: GroupForm = {
  name: "",
  people: [{ name: "", address: "", chat: "" }],
  threshold: "",
  first: 0,
  lock: "multisig-v2",
  me: null,
  chat: "",
  relays: USUAL_RELAYS.map(asWritten).join("\n"),
};

export const setupOf = (groups: Pick<Groups, "cards">): SetupCalls => ({
  groups: async () => {
    const cards = groups.cards();
    return "outcome" in cards ? cards : { outcome: "groups", groups: cards, form: EMPTY };
  },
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

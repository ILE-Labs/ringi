// The ten ways in which a first draft of the rules broke (`group-stories.test.ts`), as people read them: the real rules
// work out each answer from real items, transactions and signatures, and the page's words come from that.

import { CKB, addressOf, groupOf } from "../chain.ts";
import { singleKey } from "../build.ts";
import type { Item } from "../../src/group/items.ts";
import { LIMITS } from "../../src/group/limits.ts";
import { AT, MINUTE, idOf, itemAs, messageKey } from "../group/items.ts";
import { Ringi, Stage, people, type Staging } from "../group/stage.ts";
import { FACTS, NAMES } from "./answers.ts";
import type { SceneOf } from "./scenes.ts";

const ckb = (amount: number): bigint => BigInt(amount) * CKB;
const NOA = addressOf(singleKey(201));

/** What somebody has in front of them at this moment. `open`: a request that they've opened. */
function seen(ringi: Ringi, open: Item | null = null): SceneOf {
  const { stage, key } = ringi;
  const { group, ...rest } = ringi.look();
  // The stage numbers its people.
  const members = group.members.map((member, seat) => ({ ...member, name: NAMES[seat] ?? member.name }));
  const answer = { ...rest, group: { ...group, name: "Treasury", members } };
  // Its blocks come every ten seconds.
  const now = Math.max(stage.now, AT + 10_000 * Number(stage.chain.tip)) + MINUTE;
  const own = new Set([...stage.items.values()].filter((item) => item.type === "request" && item.key === key).map(({ id }) => id));
  return { answer, facts: { ...FACTS, answer, looked: now, heard: now, own }, open: open?.id ?? null, now };
}

/** 2 of 3 with this money, unless it says otherwise. */
function group(money: readonly number[], staging?: Staging) {
  const stage = new Stage(staging);
  if (money.length > 0) stage.fund(...money);
  const [kai, lin, sam, ...others] = people(stage);
  return { stage, kai, lin, sam, others };
}

export function rows(): Readonly<Record<string, SceneOf>> {
  const all: Record<string, SceneOf> = {};

  {
    // One has to sign. Lin does and sends it, and Kai's Ringi never hears of the signature.
    const { stage, kai, lin } = group([500], { settings: groupOf("multisig-v2", 0, 1, [11, 12, 13]) });
    const hall = kai.asks();
    lin.signs(hall, []);
    lin.sends();
    stage.land(0);
    all["1. Kai, who hasn't heard of Lin's signature, sees the payment in a block"] = seen(kai);
    stage.chain.mine(24);
    all["1. Kai, who hasn't heard of Lin's signature, sees that it has landed"] = seen(kai);
    all["1. Kai opens it"] = seen(kai, hall);
  }
  {
    // Three pay somebody else in Neuron, with the money that a request stands at.
    const { stage, kai, lin, sam } = group([500, 500], { settings: groupOf("multisig-v2", 0, 3, [11, 12, 13, 14]) });
    const hall = kai.asks();
    for (const ringi of [lin, sam]) ringi.signs(hall);
    const payment = stage.paysByHand([hall.content.first], { lock: singleKey(201), shannons: ckb(200) }, { lock: stage.settings.lock, shannons: ckb(299) });
    stage.land();
    all["1b. Kai, after a payment by hand"] = seen(kai);
    kai.byHand.push(payment);
    all["1b. Kai has said that it was by hand"] = seen(kai);
    all["1b. Kai opens the request that waited"] = seen(kai, hall);
  }
  {
    // Two ask for the same, and one payment ends both.
    const { stage, kai, lin, sam } = group([500]);
    const [hall, lamps] = [kai.asks({ purpose: "Hall" }, []), lin.asks({ purpose: "Lamps" }, [])];
    stage.tellAll();
    all["2. Sam, before one payment ends two requests"] = seen(sam);
    for (const ringi of [kai, sam]) ringi.signs(lamps);
    sam.sends();
    stage.land();
    all["2. Sam, after it"] = seen(sam);
    all["2. Kai opens the one that wasn't signed"] = seen(kai, hall);
  }
  {
    // Kai signs, Lin says no, and Sam is away. Another payment lands meanwhile.
    const { stage, kai, lin, sam } = group([500]);
    const [hall, lamps] = [kai.asks({ purpose: "Hall" }), kai.asks({ payee: NOA, amount: ckb(70), purpose: "Lamps" })];
    kai.signs(hall);
    lin.refuses(hall, "Too much.");
    all["3. Sam, after a signature and a no"] = seen(sam);
    for (const ringi of [kai, lin]) ringi.signs(lamps);
    lin.sends();
    stage.land();
    all["3. Kai, who has to sign once more"] = seen(kai);
    all["3. Kai opens it"] = seen(kai, hall);
  }
  {
    // Four requests at once, and one before there's any money for it.
    const { kai, lin } = group([500]);
    for (const [purpose, amount] of [["Hall", 100], ["Chairs", 90], ["Lamps", 80], ["Doors", 70]] as const) kai.asks({ purpose, amount: ckb(amount) });
    all["4. Lin, four requests at once"] = seen(lin);
    const poor = new Stage();
    poor.chain.pay({ lock: poor.settings.lock, shannons: ckb(200) });
    const [here, there] = people(poor);
    const early = here.asks({ amount: ckb(900) });
    all["4. Lin, more than there is"] = seen(there);
    all["4. Lin opens it"] = seen(there, early);
  }
  {
    // Lin tries to take out Kai, who let Lin in.
    const { kai, lin } = group([500]);
    kai.asks();
    lin.writes("removed", { key: kai.key, items: [] });
    lin.writes("joined", { seat: 0, key: lin.key });
    all["5. Lin, after trying to take Kai out"] = seen(lin);
    all["5. Kai, whom Lin tried to take out"] = seen(kai);
  }
  {
    // Taken back when enough had signed. Then its money goes elsewhere.
    const { stage, kai, lin, sam } = group([500]);
    const [hall, lamps] = [kai.asks({ purpose: "Hall" }), lin.asks({ payee: NOA, amount: ckb(70), purpose: "Lamps" })];
    for (const ringi of [lin, sam]) ringi.signs(hall);
    kai.refuses(hall, "They paid it themselves");
    all["6. Sam, taken back when enough had signed"] = seen(sam);
    all["6. Sam opens it"] = seen(sam, hall);
    for (const ringi of [kai, sam]) ringi.signs(lamps);
    sam.sends();
    stage.land();
    all["6. Sam, when its money has gone elsewhere"] = seen(sam);
    all["6. Sam opens it once more"] = seen(sam, hall);
  }
  {
    // Kai's program has written as much as one can.
    const { stage, kai, lin } = group([500]);
    for (const [purpose, amount] of [["Hall", 100], ["Chairs", 90]] as const) kai.asks({ purpose, amount: ckb(amount) });
    lin.hears(...Array.from({ length: LIMITS.itemsOfKey }, (_, i) => itemAs(0x2000 + i, kai.person, "refused", { request: idOf(i) }, { group: stage.id })));
    all["7. Lin, when Kai's Ringi has written too much"] = seen(lin);
  }
  {
    // Everything comes to Sam's new Ringi before the news that it's in.
    const { stage, lin, sam } = group([500]);
    lin.signs(lin.asks());
    const late = new Ringi(stage, sam.person, sam.seat);
    const isJoined = (item: Item) => item.type === "joined";
    late.hears(...[...stage.items.values()].filter((item) => !isJoined(item)));
    all["8. Sam, before the news that Sam is in"] = seen(late);
    late.hears(...[...stage.items.values()].filter(isJoined));
    all["8. Sam, after it"] = seen(late);
  }
  {
    // A payment out of a hundred cells.
    const { stage, kai, lin, sam } = group([]);
    stage.fund(...Array.from({ length: 100 }, () => 62));
    const hall = kai.asks({ amount: ckb(6_100) });
    lin.signs(hall);
    all["9. Sam, a payment out of a hundred cells"] = seen(sam);
    sam.signs(hall);
    kai.sends();
    stage.land();
    all["9. Kai opens it when it has landed"] = seen(kai, hall);
  }
  {
    // What belongs to another group of the same people.
    const { lin } = group([500]);
    const other = new Stage({ settings: groupOf("multisig-v2", 0, 1, [11, 12]) });
    other.fund(500);
    const [here] = other.ringis as [Ringi];
    lin.hears(here.asks({ amount: ckb(90) }, []), here.writes("joined", { seat: 1, key: messageKey(7) }, []));
    all["10. Lin, when something of another group comes"] = seen(lin);
  }
  return all;
}

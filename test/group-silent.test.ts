// The group's page when Ringi doesn't answer, answers late, or answers something that can't be right. What's old says
// so, nothing on it can be pressed, and after a press the page claims only what Ringi has answered.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import type { Calls } from "../src/program/calls.ts";
import { LABELS } from "../src/words/labels.ts";
import { PAYEE, addressOf } from "./chain.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { KAI, LIN, RUI, at } from "./screens/answers.ts";
import { play, type Player } from "./screens/player.ts";
import { ALL, strange as unexplained } from "./screens/scenes.ts";
import type { Stage } from "./screens/stage.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const { silent, late, closed, strange, unsure } = LABELS;
/** What comes instead of an answer, and what the page says then. None of these questions reaches Ringi. */
const WAYS = {
  "nobody listens": ['throw new TypeError("Failed to fetch")', silent],
  "no answer ever": ['return new Promise((_, fail) => options.signal.addEventListener("abort", () => fail(options.signal.reason)))', late],
  "an error": ['return new Response("Error", { status: 500 })', strange],
  "another program": ['return new Response("<!doctype html><p>Hello</p>")', strange],
  nothing: ['return new Response("")', strange],
  "null": ['return new Response("null")', strange],
  "an empty one": ['return new Response("{}")', strange],
  "another call's": ['return new Response(JSON.stringify({ outcome: "asked" }))', strange],
} as const;
/** Ringi gets the question and does what it says, but its answer comes back broken. */
const BROKEN = {
  "a field too few": ["return changed((body) => delete body[Object.keys(body).at(-1)])", strange],
  "a wrong type": ["return changed((body) => (body[Object.keys(body).at(-1)] = 7))", strange],
  "a field too many": ["return changed((body) => (body.more = 1))", strange],
  "an error's number": ["return new Response((await mended(where, { ...options, signal: undefined })).body, { status: 500 })", strange],
} as const;
const CLOSED = ['return new Response("", { status: 401 })', closed] as const;

/** From now on this call gets something else than Ringi's answer. Its patience passes five hundred times as fast. */
const BREAK = (name: string, way: string) => `{
  globalThis.mended ??= fetch;
  globalThis.patient ??= AbortSignal.timeout.bind(AbortSignal);
  AbortSignal.timeout = (time) => patient(time / 500);
  fetch = async (where, options) => {
    if (!where.startsWith("/api/${name}")) return mended(where, { ...options, signal: undefined });
    const changed = async (change) => {
      const body = await (await mended(where, { ...options, signal: undefined })).json();
      change(body);
      return new Response(JSON.stringify(body));
    };
    ${way};
  };
}`;
const MEND = "fetch = mended; AbortSignal.timeout = patient;";
const OFF = '[...document.querySelectorAll("main button")].filter((each) => each.checkVisibility()).map((each) => each.textContent + ": " + each.ariaDisabled)';
const isMended = 'document.querySelector("#band").hidden';

test("what's old says since when, whatever comes instead of an answer, and nothing on it can be pressed", CHROME, async () => {
  const { stage, tab, sees, text, renew, press, type, button } = await play(chrome, LIN, (its) => void its.ask(1));
  await sees("Hall for the meeting");
  const home = await text();
  assert.equal(await tab.run("document.title"), "(1) Treasury: Ringi");
  for (const [name, [way, what]] of Object.entries({ ...WAYS, ...BROKEN })) {
    await tab.run(BREAK("view", way));
    // It has gone on meanwhile, and the page can't know.
    stage.now += 60_000;
    await renew();
    await tab.until(`!${isMended}`);
    assert.match(await text("#band"), /^Not up to date since 14:\d\d\. /, name);
    assert.ok((await text("#band")).endsWith(what), name);
    assert.equal(await text(), home, name);
    assert.deepEqual(await tab.run(OFF), ["Ask for a payment: true", "Check and sign: true"], name);
    assert.equal(await tab.run("document.title"), "Treasury: Ringi", name);
    assert.equal(await text("#me"), "You are Lin", "nothing says that it's up to date");
    await tab.run(MEND);
    await renew();
    await tab.until(isMended);
    assert.equal(await tab.run("document.title"), "(1) Treasury: Ringi", name);
    assert.deepEqual(await tab.run(OFF), ["Ask for a payment: null", "Check and sign: null"], name);
  }

  // The same on an opened payment, in the middle of a reason. A press only says why it does nothing.
  await press("Check and sign");
  await sees(LABELS.sign);
  await type(LABELS.compare, addressOf(PAYEE));
  await press(LABELS.refuse);
  await type(LABELS.why, "Too much.");
  await tab.run(BREAK("view", WAYS["nobody listens"][0]));
  await renew();
  await tab.until(`!${isMended}`);
  for (const what of [LABELS.sign, LABELS.sayNo]) {
    assert.equal(await button(what), "off");
    await press(what);
    await sees(`${what === LABELS.sign ? "" : LABELS.cancel}${silent}`);
  }
  assert.equal(await button(LABELS.back), "there", "the way back is always open");
  assert.deepEqual(stage.done.filter((each) => each !== "make" && each !== "paidBefore"), []);
  await tab.run(MEND);
  await renew();
  await tab.until(isMended);
  await press(LABELS.sayNo);
  await sees("You said no");

  // Started anew, Ringi doesn't know this page any more. It asks nothing after that.
  await tab.run(BREAK("view", CLOSED[0]));
  await renew();
  await sees(closed);
  await tab.run(`${MEND} globalThis.count = 0; { const its = fetch; fetch = (...all) => { count += 1; return its(...all); }; }`);
  await renew();
  await new Promise((resolve) => setTimeout(resolve, 3_600));
  assert.equal(await tab.run("count"), 0);
  assert.match(await text("#band"), /^Not up to date since /);
});

test("an answer that comes too late changes nothing on the page any more", CHROME, async () => {
  const { stage, tab, sees, text, renew, press } = await play(chrome, LIN, (its) => {
    its.ask(1);
    its.ask(2, { content: { purpose: "Paint" } });
  });
  await sees("Paint");
  const HOLD = `{
    globalThis.mended ??= fetch;
    let isFirst = true;
    fetch = async (...all) => {
      const answer = await mended(...all);
      if (!isFirst) return answer;
      isFirst = false;
      await new Promise((resolve) => (globalThis.release = resolve));
      return answer;
    };
  }`;
  const RELEASED = "release(); new Promise((resolve) => setTimeout(resolve, 300))";
  await tab.run(HOLD);
  await renew();
  await tab.until('typeof release === "function"');
  const [first, second] = stage.requests;
  assert.ok(first !== undefined && second !== undefined);
  stage.ask(1, { by: [[KAI, at(12)]] });
  await renew();
  await sees("Kai signed, 12 Dec");
  await tab.run(RELEASED);
  assert.match(await text(), /Kai signed, 12 Dec/);

  // Somebody has opened another payment while the answer about the first one was on its way.
  await tab.run(`delete globalThis.release; ${HOLD}`);
  await tab.run(`{ const state = ${JSON.stringify({ page: "payment", request: first.id })}; dispatchEvent(new PopStateEvent("popstate", { state })); }`);
  await tab.until('typeof release === "function"');
  await tab.run(`{ const state = ${JSON.stringify({ page: "payment", request: second.id })}; dispatchEvent(new PopStateEvent("popstate", { state })); }`);
  await tab.run(RELEASED);
  assert.doesNotMatch(await text(), /Hall for the meeting/);
  await sees("Paint");

  // The computer was asleep: what's on the screen is old before anybody has asked again.
  await press(LABELS.back);
  await sees("Your turn");
  await tab.run(BREAK("view", WAYS["no answer ever"][0]));
  // This question never ends, so only the page's own clock can say so.
  await tab.run("AbortSignal.timeout = () => new AbortController().signal; { const now = Date.now; Date.now = () => now() + 13_000; }");
  await sees(`Not up to date since 14:05. ${late}`);
});

test("a Ringi that needs longer for an answer than the page waits between two questions is heard all the same", CHROME, async () => {
  const { stage, tab, sees } = await play(chrome, LIN, (its) => void its.ask(1));
  await sees("Hall for the meeting");
  await tab.run(`{
    const others = fetch;
    fetch = async (...all) => {
      const answer = await others(...all);
      await new Promise((resolve) => setTimeout(resolve, 4_000));
      return answer;
    };
  }`);
  stage.ask(1, { by: [[KAI, at(12)]] });
  await sees("Kai signed, 12 Dec");
});

interface Press {
  readonly seat: number;
  readonly set: (stage: Stage) => void;
  /** Goes to where it's pressed, and presses it. After a failure it can be pressed again at once. */
  readonly come: (player: Player) => Promise<void>;
  readonly press: (player: Player) => Promise<void>;
  /** What's on the page once it's done, and never before. */
  readonly done: string;
}
const reason = (label: string) => async ({ press, type }: Player) => {
  await press(label);
  await type(label === LABELS.refuse ? LABELS.why : LABELS.whyBack, "Too much.");
};
const PRESSES: Record<Exclude<keyof Calls, "view">, Press> = {
  look: {
    seat: RUI,
    set: () => {},
    come: async ({ press, type }) => {
      await press(LABELS.ask);
      await type(LABELS.purpose, "Hall");
      await type(LABELS.payee, addressOf(PAYEE));
      await type(LABELS.amount, "100");
    },
    press: ({ press }) => press(LABELS.goOn),
    done: LABELS.look,
  },
  ask: {
    seat: RUI,
    set: () => {},
    come: async (player) => {
      await PRESSES.look.come(player);
      await player.press(LABELS.goOn);
      await player.sees(LABELS.look);
    },
    press: ({ press }) => press(LABELS.send),
    done: "Waiting for Kai and Lin",
  },
  refuse: {
    seat: LIN,
    set: (stage) => void stage.ask(1),
    come: async (player) => {
      await player.press("Check and sign");
      await reason(LABELS.refuse)(player);
    },
    press: ({ press }) => press(LABELS.sayNo),
    done: "You said no",
  },
  takeBack: {
    seat: RUI,
    set: (stage) => void stage.ask(1),
    come: async (player) => {
      await player.press("Open");
      await reason(LABELS.takeBack)(player);
    },
    // The first button with these words opens the reason, the second one sends it.
    press: async ({ tab }) => {
      await tab.run(`[...document.querySelectorAll("button.main")].find((each) => each.textContent === ${JSON.stringify(LABELS.takeBack)}).click()`);
    },
    done: "You took it back",
  },
  byHand: {
    seat: LIN,
    set: (stage) => void (stage.more = { unexplained: [unexplained({ stops: [] })] }),
    come: ({ press }) => press(LABELS.byHand),
    press: ({ press }) => press(LABELS.byHandYes),
    done: "Nobody has asked for a payment yet",
  },
  sign: {
    seat: LIN,
    set: (stage) => void stage.ask(1),
    come: async ({ press, sees, type }) => {
      await press("Check and sign");
      await sees(LABELS.sign);
      await type(LABELS.compare, addressOf(PAYEE));
    },
    press: ({ press }) => press(LABELS.sign),
    done: "Now sign it in Neuron",
  },
  load: {
    seat: LIN,
    set: (stage) => {
      stage.ask(1);
      stage.meanwhile = (action) => {
        if (action === "load") stage.ask(1, { by: [[LIN, stage.now]] });
      };
    },
    come: async (player) => {
      await PRESSES.sign.come(player);
      await player.press(LABELS.sign);
      await player.sees(LABELS.load);
    },
    press: ({ choose }) => choose(new TextEncoder().encode("{}")),
    done: "You signed",
  },
};

for (const [name, { seat, set, come, press, done }] of Object.entries(PRESSES)) {
  test(`${name}: the page claims nothing that Ringi hasn't answered, and stays of use`, CHROME, async () => {
    const player = await play(chrome, seat, set);
    const { stage, tab, sees, text } = player;
    await come(player);
    const before = await text();
    const count = () => stage.added.length + stage.loaded.length + stage.done.filter((each) => each === "place" || each === "byHand").length;
    const start = count();
    assert.ok(!before.includes(done));
    for (const [kind, [way, what]] of Object.entries({ ...WAYS, "started anew": CLOSED })) {
      await tab.run(BREAK(name, way));
      await press(player);
      await sees(`${what} ${unsure}`);
      assert.equal((await text()).replace(`${what} ${unsure}`, ""), before, kind);
    }
    assert.equal(count(), start, "nothing has reached Ringi");

    // Ringi does it, but the page can't tell: it says so, and shows what Ringi says about everything after that.
    for (const [way, what] of name === "look" ? Object.values(BROKEN) : [BROKEN["a wrong type"]]) {
      await tab.run(BREAK(name, way));
      await press(player);
      // An alarm that Ringi has put away takes this with it.
      if (name !== "byHand") await sees(`${what} ${unsure}`);
    }
    if (name === "byHand") await sees(done);
    await tab.run(MEND);
    // What was asked or looked at isn't on this page: the same press gets the same answer once more.
    if (name === "look" || name === "ask") await press(player);
    await sees(done);
    if (["refuse", "takeBack", "sign", "load"].includes(name)) assert.ok((await text()).includes(unsure), "it still says what came of the press");
    assert.equal(count(), start + (name === "look" ? 0 : 1), "it was done once");
    assert.deepEqual(tab.problems, []);
  });
}

// The page asks how everything stands before the press, Ringi answers that at once, and the answer comes after the
// press's own. Then it's about a payment as it was before, and nothing on the page may follow from it.
for (const name of ["refuse", "takeBack", "sign", "load"] as const) {
  test(`${name}: what came of it stays there, also when an answer from before the press comes after it`, CHROME, async () => {
    const { seat, set, come, press, done } = PRESSES[name];
    const player = await play(chrome, seat, set);
    const { tab, sees, text, renew } = player;
    await come(player);
    await tab.run(BREAK(name, BROKEN["a wrong type"][0]));
    // The page's clock stands still, so it asks nothing by itself. Each of its answers waits until it's let through.
    await tab.run(`{
      const [now, others] = [Date.now(), fetch];
      Date.now = () => now;
      globalThis.held = [];
      fetch = async (where, options) => {
        const answer = await others(where, options);
        if (where.startsWith("/api/view?")) await new Promise((resolve) => held.push(resolve));
        return answer;
      };
    }`);
    const letThrough = () => tab.run("held.shift()(); new Promise((resolve) => setTimeout(resolve, 300))");
    await renew();
    await tab.until("held.length === 1");
    await press(player);
    await sees(`${strange} ${unsure}`);
    await tab.until("held.length === 2");
    await letThrough();
    assert.ok(!(await text()).includes(done), "nothing says yet that it's done");
    await letThrough();
    await sees(done);
    assert.ok((await text()).includes(`${strange} ${unsure}`), "it still says what came of the press");
    assert.deepEqual(tab.problems, []);
  });
}

test("what has landed stays where it is while one node is silent, or both, and nothing looks as if it were somebody's turn again", CHROME, async () => {
  const { stage, tab, sees, text, renew } = await play(chrome, LIN, (its) => {
    its.ask(1, { by: [[KAI, at(10)]] });
    its.requests.push(...ALL.filter(({ paid }) => paid !== null));
  });
  await sees("Landed 3 Dec, 09:12");
  const headings = '[...document.querySelectorAll("main h2, main h3")].map((each) => each.textContent)';
  const before = await tab.run(headings);
  await tab.run('globalThis.rows = [...document.querySelectorAll(".landed .card")];');
  assert.equal(await tab.run("rows.length"), 3);
  const landed = await text(".landed");
  for (const [nodes, first] of [[1, "Only one of the two public nodes answers."], [0, "Neither of the two public nodes answers."], [2, "Up to date"], [1, "Only one"], [2, "Up to date"]] as const) {
    stage.nodes = nodes;
    await renew();
    await sees(first);
    assert.deepEqual(await tab.run(headings), before);
    assert.equal(await text(".landed"), landed);
    // They aren't even drawn again.
    assert.ok(await tab.run('[...document.querySelectorAll(".landed .card")].every((each, i) => each === rows[i])'));
    assert.ok(await tab.run('document.querySelector(".alarm, [role=alert]") === null'));
    await sees(nodes === 0 ? "Next: you" : "Check and sign");
  }
});

test("a Ringi that was started without a network says so, shows what was asked for, and of nothing how it stands", CHROME, async () => {
  const sentence = "Neither of the two public nodes answers. Look whether this computer is online.";
  const { stage, tab, sees, text, renew } = await play(chrome, LIN, (its) => {
    its.requests.push(...ALL);
    its.nodes = 0;
    its.so = { troubles: [{ about: "nodes", reason: "nodes.silent", sentence }] };
  });
  await sees("Ringi can't say yet where these stand");
  await sees("Neither of the two public nodes answers.");
  assert.match(await text("body"), /Lantern wallet, milestone 2/);
  assert.doesNotMatch(await text("body"), /Check and sign|Next: you|Landed/);
  assert.deepEqual(await tab.run('[".unknown .card", ".yours .card", ".others", ".landed", ".seals li"].map((each) => document.querySelectorAll(each).length > 0)'), [true, false, false, false, false]);
  stage.nodes = 2;
  stage.so = {};
  await renew();
  await sees("Landed 3 Dec, 09:12");
});

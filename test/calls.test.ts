// What goes between the group's page and the program: each side takes only what has the right form, and the program
// answers its own page alone.

import assert from "node:assert/strict";
import { connect } from "node:net";
import { afterEach, test } from "node:test";

import type { Form, Look, Same } from "../src/program/calls.ts";
import type { AllCalls, SetupCalls } from "../src/program/setup-calls.ts";
import { ANSWERS, QUESTIONS } from "../src/program/shapes.ts";
import { FILE, GROUP, ask, closeAll, launch, type Launched } from "./program/browser.ts";
import { Random } from "./random.ts";
import { SCENES, type SceneOf } from "./screens/scenes.ts";
import { viewFor } from "./screens/text.ts";
import { FORM as GROUP_FORM, SCENES as SETUP } from "./setup/scenes.ts";
import type { Loose } from "./vectors.ts";

afterEach(closeAll);

const FORM: Form = { purpose: "Hall", recipient: "", link: "", payee: "ckt1", amount: "100", due: "", note: "" };
const address = { label: "", text: "ckt1", common: 4 };
const look: Look = { outcome: "look", draft: "a", title: "Pay", address, rows: [{ name: "a", text: ["b", { theirs: "c" }] }], says: [{ tone: "note", text: ["a"] }], told: ["a"] };
const same: Same = { outcome: "same", text: ["a"], others: [{ request: "a", text: ["b"] }], oneMore: "a" };
const no = { outcome: "no", text: ["a"] } as const;
const done = { outcome: "done" } as const;

/** One question for each call. */
const ASKED: { readonly [Name in keyof AllCalls]: Parameters<AllCalls[Name]>[0] } = {
  view: { open: "a" },
  look: { form: FORM, corrects: "a", isOneMore: false },
  ask: { draft: "a" },
  refuse: { request: "a", why: "b" },
  takeBack: { request: "a", why: "" },
  byHand: { payment: "a" },
  sign: { request: "a", shown: "b" },
  load: { request: "a" },
  groups: {},
  settings: {},
  plan: { ...GROUP_FORM, name: "a" },
  setUp: { draft: "a" },
  forNeuron: { group: "a" },
  people: { group: "a" },
  compare: { group: "a", what: "own", address: "b" },
  invite: { group: "a", seat: 1 },
  takeOut: { group: "a", key: "b" },
  change: { group: "a", form: { name: "b", people: [{ name: "c", chat: "" }], chat: "d" } },
  join: { line: "a" },
};
const NAMES = Object.keys(ASKED) as (keyof AllCalls)[];
const views = Object.values(SCENES).map((scene) => viewFor(scene as SceneOf));

/** Everything that the program can answer. */
const ANSWERED: { readonly [Name in keyof AllCalls]: readonly Awaited<ReturnType<AllCalls[Name]>>[] } = {
  view: [...views, no],
  look: [look, same, no, { outcome: "mistakes", fields: { amount: "a", payee: "b" } }],
  ask: [{ outcome: "asked", request: "a" }, { outcome: "changed", now: look }, { outcome: "changed", now: same }, no],
  refuse: [done, no, { outcome: "mistakes", fields: { why: "a" } }],
  takeBack: [done, no, { outcome: "mistakes", fields: { why: "a" } }],
  byHand: [done, no],
  sign: [done, no, { outcome: "changed", now: null }],
  load: [done, no],
  ...(Object.fromEntries(Object.entries(SETUP).map(([name, scenes]) => [name, Object.values(scenes)])) as unknown as { readonly [Name in keyof SetupCalls]: readonly Awaited<ReturnType<SetupCalls[Name]>>[] }),
};

/** Each value with one thing in it changed: a field that's missing, one too many, or one of another type. */
function* broken(value: Loose, change: (its: Loose) => Loose = (its) => its, where = ""): Generator<[string, Loose]> {
  if (Array.isArray(value)) {
    yield [`${where} is no list`, change("a")];
    // One of each kind is enough: all of a list have the same form.
    for (const [i, each] of value.slice(0, 2).entries()) yield* broken(each, (its) => change(value.with(i, its)), `${where}[${i}]`);
  } else if (typeof value === "object" && value !== null) {
    yield [`${where} has one more`, change({ ...value, more: 1 })];
    for (const name of Object.keys(value)) {
      const { [name]: its, ...rest } = value;
      yield [`${where}.${name} is missing`, change(rest)];
      yield* broken(its, (other) => change({ ...value, [name]: other }), `${where}.${name}`);
    }
  } else yield [`${where} has another type`, change(value === null ? true : typeof value === "number" ? "1" : 1)];
}
/** What may be missing: a warning's list, a remark, and the short way to say what a plain payment does. */
const OPTIONAL = /\.(more|remark|plain|fields\.\w+) is missing$/;
/** Of each person in a form, a mistake says only what's wrong. */
const isOptional = (what: string, answer: { readonly outcome: string }): boolean =>
  OPTIONAL.test(what) || (answer.outcome === "mistakes" && /^\.people\[\d\]\.\w+ is missing$/.test(what));

test("every answer has the form that the page expects, and none that's broken gets through", () => {
  let count = 0;
  for (const name of NAMES) {
    for (const answer of ANSWERED[name]) assert.ok(ANSWERS[name](JSON.parse(JSON.stringify(answer))), `${name}: ${JSON.stringify(answer).slice(0, 200)}`);
    // Of the many views, those that hold everything there is.
    const some = name === "view" ? views.filter(({ alarms, opened }) => alarms.length > 0 || opened?.neuron != null || opened?.instead != null || opened?.paid != null).slice(0, 12) : ANSWERED[name];
    for (const answer of some) {
      for (const [what, value] of broken(answer as Loose)) {
        if (isOptional(what, answer)) continue;
        assert.ok(!ANSWERS[name](value), `${name}: ${what}`);
        count += 1;
      }
    }
    for (const other of [null, undefined, 1, "a", [], {}, { outcome: "else" }, { ...done, outcome: "view" }]) assert.ok(!ANSWERS[name](other), name);
  }
  assert.ok(count > 2_500, `${count}`);
});

test("a question has its form too, to the last field", () => {
  for (const name of NAMES) {
    assert.ok(QUESTIONS[name](ASKED[name]), name);
    for (const [what, value] of broken(ASKED[name] as Loose)) assert.ok(!QUESTIONS[name](value), `${name}: ${what}`);
    for (const other of [null, 1, "a", [], [ASKED[name]], JSON.parse('{"__proto__":{"open":null}}')]) assert.ok(!QUESTIONS[name](other), name);
  }
  for (const wrong of [-1, 0.5, 2 ** 53, Number.NaN]) assert.ok(!QUESTIONS.invite({ ...ASKED.invite, seat: wrong }) && !QUESTIONS.plan({ ...GROUP_FORM, first: wrong }) && !QUESTIONS.plan({ ...GROUP_FORM, me: wrong }));
  assert.ok(QUESTIONS.view({ open: null }) && QUESTIONS.look({ ...ASKED.look, corrects: null }) && QUESTIONS.plan({ ...GROUP_FORM, me: null }));
});

/** A program that remembers what it was asked. */
function remembering() {
  const asked: [string, unknown, Uint8Array | undefined][] = [];
  const calls = Object.fromEntries(
    NAMES.map((name) => [name, async (question: unknown, file?: Uint8Array) => (asked.push([name, question, file]), ANSWERED[name][0])]),
  ) as unknown as AllCalls;
  return { asked, calls };
}

/** One group on this computer, which answers with these. */
const desksOf = (calls: AllCalls) => ({ desks: { setup: calls, of: (group: string) => (group === GROUP ? calls : null) } });

/** These two get a file, and the question stands in the address. */
const FILES: ReadonlySet<string> = new Set(["load", "settings"]);
/** Which group it's about stands there too, for all but the calls of the setup. */
const pathOf = (name: keyof AllCalls, group = `group=${GROUP}`): string => {
  const search = [...(name in SETUP ? [] : [group]), ...(name === "load" ? ["request=a"] : [])].join("&");
  return `/api/${name}${search === "" ? "" : `?${search}`}`;
};
const post = ({ ringi, headers }: Launched, path: string, body: string | Uint8Array, more: Record<string, string> = {}) =>
  ask(ringi.port, { method: "POST", path, headers: headers({ ...FILE, Origin: ringi.origin, ...more }), body });

test("the program is asked what the page asked, and the page gets its answer", async () => {
  const { asked, calls } = remembering();
  const its = await launch(desksOf(calls));
  for (const name of NAMES) {
    const { status, body } = await post(its, pathOf(name), FILES.has(name) ? new Uint8Array([1, 2]) : JSON.stringify(ASKED[name]));
    assert.deepEqual([status, JSON.parse(body)], [200, JSON.parse(JSON.stringify(ANSWERED[name][0]))], name);
  }
  assert.deepEqual(asked.map(([name, question]) => [name, question]), NAMES.map((name) => [name, ASKED[name]]));
  assert.deepEqual(asked.filter(([name]) => FILES.has(name)).map(([, , file]) => [...(file ?? [])]), [[1, 2], [1, 2]]);
  assert.deepEqual(its.checked, []);
});

test("whatever isn't one of the page's own questions is refused, and never reaches the program", async () => {
  const { asked, calls } = remembering();
  const its = await launch(desksOf(calls));
  const { ringi, headers, cookie, token } = its;
  const right = (name: keyof AllCalls) => (FILES.has(name) ? "x" : JSON.stringify(ASKED[name]));
  for (const name of NAMES) {
    const path = pathOf(name);
    const without = (field: string) => Object.fromEntries(Object.entries(headers({ ...FILE, Origin: ringi.origin })).filter(([each]) => each !== field));
    const wrong: [number, Record<string, string>][] = [
      [403, headers({ ...FILE, Origin: "https://elsewhere.example" })],
      [403, headers({ ...FILE, Origin: ringi.origin, "Sec-Fetch-Site": "cross-site" })],
      [403, without("Origin")],
      [401, without("Cookie")],
      [401, without("X-Ringi-Token")],
      [401, headers({ ...FILE, Origin: ringi.origin, "X-Ringi-Token": token.replace(/^./, (one) => (one === "0" ? "1" : "0")) })],
      [401, headers({ ...FILE, Origin: ringi.origin, Cookie: cookie.replace(/.$/, "") })],
      [415, headers({ "Content-Type": "application/json", Origin: ringi.origin })],
      [415, headers({ "Content-Type": "text/plain", Origin: ringi.origin })],
      [421, headers({ ...FILE, Origin: ringi.origin, Host: `localhost:${ringi.port}` })],
    ];
    for (const [status, each] of wrong) assert.equal((await ask(ringi.port, { method: "POST", path, headers: each, body: right(name) })).status, status, `${name}: ${status}`);
    // It isn't there to be read either.
    assert.equal((await ask(ringi.port, { path, headers: headers() })).status, 404, name);
  }
  for (const name of NAMES.filter((each) => !FILES.has(each))) {
    for (const body of ["", "{", "null", "[]", '"a"', `${right(name)}x`, `[${right(name)}]`, "[".repeat(60_000), JSON.stringify({ ...(ASKED[name] as object), more: 1 })]) {
      assert.equal((await post(its, pathOf(name), body)).status, 400, `${name}: ${body.slice(0, 40)}`);
    }
    // Bytes that aren't text, in the middle of a question that would be right with any letter there.
    const bytes = Buffer.from(right(name));
    const letter = bytes.lastIndexOf('a"');
    bytes[letter] = 0xff;
    // One of the questions holds no text.
    assert.equal((await post(its, pathOf(name), letter < 0 ? bytes.subarray(1) : bytes)).status, 400, name);
    const large = await post(its, pathOf(name), right(name).padEnd(64 * 1024 + 1)).catch((error: NodeJS.ErrnoException) => ({ status: error.code }));
    // The connection may close before all of it is sent.
    assert.ok([413, "ECONNRESET", "EPIPE"].includes(large.status ?? ""), `${name}: ${large.status}`);
  }
  const about = `group=${GROUP}`;
  for (const path of [`/api/load?${about}`, `/api/load?request=a&more=1&${about}`, `/api/load?open=a&${about}`, `/api/settings?${about}`]) assert.equal((await post(its, path, "x")).status, 400, path);
  for (const path of ["/api/", "/api/close", "/api/toString", "/api/__proto__", "/api/constructor", "/api/view/", "/api/View"]) assert.equal((await post(its, path, "{}")).status, 404, path);
  assert.deepEqual(asked, []);
});

test("whoever wants to send too much hears so at once, and nothing of it is read", { timeout: 300_000 }, async () => {
  const { asked, calls } = remembering();
  const { ringi, headers } = await launch(desksOf(calls));
  for (const [path, most] of [[pathOf("view"), 64 * 1024], [pathOf("load"), 5 * 1024 * 1024]] as const) {
    const lines = Object.entries(headers({ ...FILE, Origin: ringi.origin, "Content-Length": `${most + 1}` })).map(([name, value]) => `${name}: ${value}\r\n`);
    const answer = await new Promise<string>((resolve, reject) => {
      // Only the head: what it says is enough.
      const socket = connect(ringi.port, "127.0.0.1", () => socket.write(`POST ${path} HTTP/1.1\r\n${lines.join("")}\r\n`));
      let text = "";
      socket.on("error", reject).on("data", (part) => {
        text += part;
        if (!text.includes("\r\n\r\n")) return;
        socket.destroy();
        resolve(text);
      });
    });
    assert.match(answer, /^HTTP\/1\.1 413 /, path);
    assert.match(answer, /^connection: close\r$/im, path);
  }
  assert.deepEqual(asked, []);
});

test("a question that names no group, two of them, or one that isn't here is answered with that, and reaches nobody", async () => {
  const { asked, calls } = remembering();
  const its = await launch(desksOf(calls));
  const wrong = ["", "group=", `group=${GROUP}&group=${GROUP}`, `group=${GROUP}&group=`, `group=${GROUP.toUpperCase()}`, `group=${GROUP.slice(1)}`, `group=${"b1".repeat(32)}`, "group=..%2F..", "group=__proto__", `Group=${GROUP}`];
  for (const name of NAMES.filter((each) => !(each in SETUP))) {
    for (const group of wrong) {
      const { status, body } = await post(its, pathOf(name, group), name === "load" ? "x" : JSON.stringify(ASKED[name]));
      // Whatever else is wrong with the address of a file is refused as it is.
      if (name === "load" && group.startsWith("Group")) assert.equal(status, 400);
      else assert.deepEqual([status, JSON.parse(body)], [200, { outcome: "no", text: ["This group isn't on this computer."] }], `${name} ${group}`);
    }
  }
  assert.deepEqual(asked, []);
});

test("pages for two groups never get each other's answers, whichever was opened last", async () => {
  const [one, other] = ["1a", "2b"].map((each) => each.repeat(32)) as [string, string];
  const random = new Random(5);
  /** Each group answers with its own name, after a while that's different each time. */
  const callsOf = (group: string) => ({ ...remembering().calls, view: async ({ open }: { readonly open: string | null }) => {
    await new Promise((resolve) => setTimeout(resolve, random.int(0, 20)));
    return { outcome: "no", text: [`${group} ${open}`] } as const;
  } });
  const [first, second] = [callsOf(one), callsOf(other)];
  const its = await launch({ desks: { setup: remembering().calls, of: (group) => (group === one ? first : group === other ? second : null) } });
  await Promise.all(Array.from({ length: 100 }, async (_, i) => {
    const group = random.pick([one, other]);
    const { body } = await post(its, pathOf("view", `group=${group}`), JSON.stringify({ open: `${i}` }));
    assert.deepEqual(JSON.parse(body), { outcome: "no", text: [`${group} ${i}`] });
  }));
});

test("the list of the groups comes first, and each has its page; without groups there's only the page for files, and no call", async () => {
  const { calls } = remembering();
  const its = await launch(desksOf(calls));
  const read = async ({ ringi, headers }: Launched, path: string) => {
    const { status, body } = await ask(ringi.port, { path, headers: headers() });
    return [status, /src="([^"]*)"><\/script>/.exec(body)?.[1]];
  };
  assert.deepEqual(await read(its, "/"), [200, "/page/groups.ts"]);
  assert.deepEqual(await read(its, `/group?group=${GROUP}`), [200, "/page/group.ts"]);
  assert.deepEqual(await read(its, `/people?group=${GROUP}`), [200, "/page/people.ts"]);
  assert.deepEqual(await read(its, "/check"), [200, "/page/page.ts"]);
  assert.equal((await post(its, "/api/check", new Uint8Array(3))).status, 200);
  await closeAll();
  const alone = await launch();
  assert.deepEqual(await read(alone, "/"), [200, "/page/page.ts"]);
  for (const path of ["/check", "/group", "/people"]) assert.deepEqual(await read(alone, path), [404, undefined]);
  for (const name of NAMES) assert.equal((await post(alone, pathOf(name), JSON.stringify(ASKED[name]))).status, 404, name);
});

test("a failure of the program stays inside, and says nothing of what it was", async () => {
  const { calls } = remembering();
  const its = await launch(desksOf({ ...calls, view: async () => Promise.reject(new Error("the reason")) }));
  const { status, body } = await post(its, pathOf("view"), JSON.stringify(ASKED.view));
  assert.deepEqual([status, JSON.parse(body)], [500, { error: "something went wrong" }]);
  assert.equal((await post(its, pathOf("sign"), JSON.stringify(ASKED.sign))).status, 200);
});

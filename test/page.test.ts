// The page itself: first what can be read in its files, then what a real browser shows for each payment file. The
// second part needs Chrome, Chromium or Edge on this computer, and is left out where there's none.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";

import { compare } from "../src/page/compare.ts";
import { createChecker, type Check } from "../src/program/checker.ts";
import { pageFiles } from "../src/program/page.ts";
import { wordsFor, type PaymentWords, type RefusalWords } from "../src/words/index.ts";
import { LABELS } from "../src/words/labels.ts";
import { FAILED, GONE, TOO_LARGE } from "../src/words/refusals.ts";
import { closeAll, start } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome, type Tab } from "./program/chrome.ts";
import { REAL, files } from "./words/files.ts";
import { NOW } from "./words/text.ts";

const shownFor = (file: Uint8Array): PaymentWords => {
  const words = wordsFor(file, NOW);
  assert.ok(words.outcome === "shown");
  return words;
};
const real = shownFor(REAL);
const PAYEE = real.payees[0]?.addresses[0]?.text ?? "";
const OWN = real.own[0]?.addresses[0]?.text ?? "";
const read = (name: string) => readFileSync(new URL(`../src/page/${name}`, import.meta.url), "utf8");

test("an address is the same only when every character is", () => {
  const answer = (pasted: string, words: PaymentWords = real) => compare(pasted, words);
  assert.equal(PAYEE.length, 97);
  const same = { isSame: true, text: "The same, all 97 characters." };
  assert.deepEqual(answer(PAYEE), same);
  assert.deepEqual(answer(PAYEE.toUpperCase()), same, "as in a QR code");
  assert.deepEqual(answer(` ${PAYEE.replace(/.{30}/g, "$&\r\n\t")}\u00a0`), same, "as a chat may break it");
  for (const nothing of ["", " \n\u00a0"]) assert.equal(answer(nothing), null);

  for (let i = 0; i < PAYEE.length; i++) {
    const other = `${PAYEE.slice(0, i)}${PAYEE[i] === "x" ? "z" : "x"}${PAYEE.slice(i + 1)}`;
    const { isSame, text } = answer(other) ?? same;
    assert.ok(!isSame && text.startsWith("Not the same. "), `character ${i + 1}`);
    if (i > 5) assert.match(text, new RegExp(`The first difference is character ${i + 1} of 97\\. Don't sign`));
  }
  const why = (pasted: string, words?: PaymentWords) => {
    const { isSame, text } = answer(pasted, words) ?? same;
    assert.equal(isSame, false, pasted);
    return text.replace("Not the same. ", "");
  };
  const NONE = "This isn't a whole CKB address: one begins with ckt1 or ckb1.";
  assert.equal(why(PAYEE.replace("c", "C")), NONE, "half in capitals");
  for (const other of ["a", "ckt1", `${PAYEE} for rent`, `see ${PAYEE}`, `\u200b${PAYEE}`, PAYEE.replace("c", "с"), "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"]) {
    assert.equal(why(other), NONE, other);
  }
  assert.equal(why(PAYEE.slice(0, -1)), "This one has 96 characters, and the payee's has 97. Don't sign before you know why.");
  assert.equal(why(`${PAYEE}q`), "This one has 98 characters, and the payee's has 97. Don't sign before you know why.");
  assert.equal(why(PAYEE.replace("ckt", "ckb")), "This one is for mainnet, and the payment isn't. Don't sign before you know why.");
  const own = real.own[0]?.addresses[0]?.text ?? "";
  assert.equal(why(own), "This is where the money comes from: the address of the group. Paste the payee's.");
  assert.equal(why("ckt1qyqd5eyygtdmwdr7ge736zw6z0ju6wsw7rssu8fcve"), "This address has an old form that Ringi can't compare: ask for the new one.");

  const several = shownFor(new Map(files()).get("three payees") ?? REAL);
  const second = several.payees[1]?.addresses[0]?.text ?? "";
  assert.equal(answer(second, several)?.text, `The same as the address of payee 2, all ${second.length} characters.`);
  assert.equal(why(PAYEE, several), "It isn't the address of any payee here. Don't sign before you know why.");
});

test("the page's own files hold no code in HTML, no way to make HTML, no outside address and no place for a key", () => {
  const names = readdirSync(new URL("../src/page/", import.meta.url));
  assert.deepEqual(names.sort(), [
    ...["add.ts", "ask.ts", "compare.ts", "dom.ts", "door.ts", "follow.ts", "group.html", "group.ts", "groups.html", "groups.ts", "home.ts", "icon.svg"],
    ...["index.html", "join.ts", "page.ts", "payment.ts", "people.html", "people.ts", "press.ts", "renew.ts", "style.css", "talk.ts", "tsconfig.json"],
  ]);
  // The only links in Ringi's own files go from the groups' pages to the one for files.
  const files = '<a href="/check">Open a payment file</a>';
  const links: Readonly<Record<string, string>> = { "groups.html": files, "group.html": files, "people.html": files };
  for (const [name, link] of Object.entries(links)) assert.equal(read(name).split(link).length, 2, name);
  for (const name of names.filter((each) => /\.(html|svg)$/.test(each))) {
    const text = read(name).replace('xmlns="http://www.w3.org/2000/svg"', "").replace(links[name] ?? "none", "");
    assert.doesNotMatch(text, /\son\w+\s*=|\sstyle\s*=|<style|javascript:|\/\/|<(form|iframe|object|embed|base|a)\b/i, name);
    for (const [, inside] of text.matchAll(/<script[^>]*>(.*?)<\/script>/gs)) assert.equal(inside, "", name);
  }
  assert.doesNotMatch(read("style.css"), /url\(|@import|@font-face/);
  const entries = (text: string) => [...text.matchAll(/<(?:input|textarea|select)[^>]*>|contenteditable/g)].map(([entry]) => entry);
  assert.deepEqual(entries(read("index.html")), ['<input id="file" type="file" accept=".json,application/json" aria-describedby="about" />']);
  assert.deepEqual(entries(read("group.html")), []);

  const scripts = names.filter((name) => name.endsWith(".ts"));
  const codeOf = (name: string) => read(name).replace(/^\s*(\/\/|\/?\*).*$/gm, "");
  const code = scripts.map(codeOf).join("\n");
  const ways =
    /innerHTML|outerHTML|insertAdjacent|setHTML|\bwrite\b|DOMParser|parseFrom|Fragment|srcdoc|\beval\b|Function|\bimport\(|\.(src|action)\b|setAttribute\("(?!aria-|role)|(local|session)Storage|indexedDB|cookie|Beacon|Socket|EventSource|XMLHttp|window|(?<!new URLSearchParams\()location|location(?!\.search\))|console|contentEditable/;
  // A page leaves itself in one case alone, for who's in the group that was just set up or joined.
  const goes = "location.replace(`/people?${new URLSearchParams({ group })}`)";
  // One page looks at the end of its own address, for whether somebody has come to compare something.
  const comes = 'location.hash === "#compare"';
  // All else there is the door's, and only there anything is kept: the token with its seal, and whether it can be.
  const atDoor = [
    ...['/^#([0-9a-f]{48})$/.exec(location.hash)?.[1] ?? ""', "location.reload()", 'history.replaceState(history.state, "", `${location.pathname}${location.search}`);'],
    ...['localStorage.setItem("kept", "yes");', 'localStorage.getItem("kept") !== "yes"', 'localStorage.getItem("token") ?? ""', 'localStorage.setItem("token", `${its} ${fresh}`);'],
  ];
  const known = [goes, comes, ...atDoor];
  for (const each of known) assert.equal(code.split(each).length, 2, each);
  assert.doesNotMatch(known.reduce<string>((text, each) => text.replace(each, ""), code), ways);
  assert.doesNotMatch(code, /\bWorker|postMessage|Notification|readText|\bnavigator\.(?!clipboard\.writeText\()|\bhistory\.(?!state|pushState\(|replaceState\(history\.state, "", `\$\{location\.pathname)/);
  const all = (pattern: RegExp) => scripts.flatMap((name) => [...codeOf(name).matchAll(pattern)].map(([, what]) => `${name}: ${what}`));
  // One place asks, and believes an answer only with its proof. These are all the questions that go there.
  assert.deepEqual(all(/\bfetch\b(.*?),/g), ["door.ts: (path"]);
  assert.deepEqual(all(/(?<!function )\bhear\((.*?),/g), ['door.ts: "/api/enter"', 'door.ts: "/api/enter"', 'page.ts: "/api/check"', "talk.ts: `/api/${name}${search}`"]);
  // The only links made by code lead to Ringi's own pages, whatever the id behind them is. One more isn't on the page: with
  // it the browser saves the file for Neuron, and that's no page, whatever stands in it.
  assert.deepEqual(all(/(\w+\.href\b.*)/g), [
    ...["dom.ts: link.href = `/${page}?${new URLSearchParams({ group })}`;", 'dom.ts: link.href = "/";'],
    ...['people.ts: file.href = URL.createObjectURL(new Blob([answer.text], { type: "application/json" }));', "people.ts: file.href), 60_000);"],
  ]);
  assert.equal(code.split("file.download = answer.name;\n    file.click();").length, 2);
  // Nothing opens but the link that whoever asked has written, and it learns nothing about where it was.
  assert.deepEqual(all(/(?<![.\w])open\((.*?)\)/g), ['payment.ts: link, "_blank", "noopener,noreferrer"']);
  // Every place where something can be typed or chosen. None of them is for a password.
  assert.deepEqual(all(/make\("(input|textarea|select|form|a|img|script|iframe|style|link)"/g), [
    ...["add.ts: input", "ask.ts: textarea", "ask.ts: input", "dom.ts: a", "dom.ts: a", "page.ts: textarea", "payment.ts: textarea", "people.ts: a", "people.ts: input", "press.ts: input"],
  ]);
  assert.deepEqual(all(/(?<!event)\.type = (.*?);/g), [
    ...['add.ts: "radio"', 'ask.ts: kind === "day" ? "date" : "text"', 'dom.ts: "button"', 'people.ts: "checkbox"', 'press.ts: "button"', 'press.ts: "file"'],
  ]);
  assert.doesNotMatch(code, /createElement(?!\(name\))|password|passphrase|mnemonic|private/i);
});

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const json = (words: unknown) => new TextEncoder().encode(JSON.stringify(words));
/** The same words as from a process of its own, sooner. */
const quick: Check = async (file) => json(wordsFor(file, NOW));

async function enter(check: Check = quick, port = 0): Promise<Tab> {
  const ringi = await start({ check, open: () => {}, port: [port] });
  return chrome.open(ringi.launchLink());
}

/** What a person does who chooses a file, or drops it on the page. */
const FILES = (file: Uint8Array) =>
  `(() => { const all = new DataTransfer(); all.items.add(new File([Uint8Array.from(atob("${Buffer.from(file).toString("base64")}"), (c) => c.charCodeAt(0))], "payment.json")); return all; })()`;
const choose = (tab: Tab, file: Uint8Array) =>
  tab.run(`{ const input = document.getElementById("file"); input.files = ${FILES(file)}.files; input.dispatchEvent(new Event("change")); }`);
const SHOWN = 'document.querySelector("#result h2") !== null';
const text = (tab: Tab, where = "#result") => tab.run(`document.querySelector(${JSON.stringify(where)})?.textContent ?? null`);
const key = async (tab: Tab, name: string, more = {}) => {
  for (const type of ["keyDown", "keyUp"]) await tab.send("Input.dispatchKeyEvent", { type, key: name, code: name, ...more });
};
const TAB = { windowsVirtualKeyCode: 9 };
const ENTER = { windowsVirtualKeyCode: 13, text: "\r" };
const FOCUSED = '(({ id, textContent }) => ["file", "pasted"].includes(id) ? id : textContent)(document.activeElement)';

test("each page says which Ringi it belongs to", () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const pages = [
    [false, "/", "works on testnet only."],
    [true, "/", "works on testnet only."],
    [true, "/group", "works on testnet only."],
    [true, "/people", "works on testnet only."],
    [true, "/check", "works on testnet only."],
  ] as const;
  for (const [hasGroup, path, words] of pages) {
    const { body = "" } = pageFiles(hasGroup).open(path) ?? {};
    assert.ok(body.includes(`<p>Ringi ${version} ${words}`), path);
    assert.doesNotMatch(body, /VERSION/, "nothing is left that Ringi fills in");
  }
});

test("a real payment: one sentence, the whole address, the amount, the fee and who signed", CHROME, async () => {
  // As people get it, but with time enough on a crowded computer.
  const tab = await enter(createChecker({ seconds: 600 }));
  await choose(tab, REAL);
  await tab.until(SHOWN);
  const seen: string = await tab.run('document.getElementById("result").innerText');
  const parts = [
    "This pays 100 CKB to one address, from the group's money.",
    ...["This payment is on testnet", "The group: 2 of 3 members have to sign", OWN, "The money comes from this address."],
    ...["100 CKB to this address", PAYEE, "Compare an address"],
    ...["The group had\t500 CKB", "The payee gets\t100 CKB", "The fee, for a miner\t0.00000593 CKB", "The group has left\t399.99999407 CKB"],
    ...["The group", "2 have signed. That's enough."],
    ...["Member 1: Signed", "Member 2: Signed", "Member 3: Not signed yet", "Every detail"],
  ];
  let at = -1;
  for (const part of parts) {
    const next = seen.replaceAll("\u00a0", " ").indexOf(part, at + 1);
    assert.ok(next > at, `${part}\n${seen}`);
    at = next;
  }
  assert.deepEqual([seen.split(OWN).length, seen.split("2 of 3").length], [2, 2], "whose money it is stands there once");
  // The bold part is what differs, and nothing in small print hides a warning.
  for (const [i, its] of [[0, real.own[0]?.addresses[0]], [1, real.payees[0]?.addresses[0]]] as const) {
    assert.equal(await tab.run(`[...document.querySelectorAll(".address")[${i}].querySelectorAll("b")].map((b) => b.textContent).join("")`), its?.text.slice(its.common));
  }

  const paste = (address: string) =>
    tab.run(`{ const field = document.getElementById("pasted"); field.value = ${JSON.stringify(address)}; field.dispatchEvent(new Event("input")); }`);
  await paste(PAYEE);
  assert.equal(await text(tab, ".answer"), "✓ The same, all 97 characters.");
  await paste(`${PAYEE.slice(0, -1)}q`);
  assert.equal(await text(tab, ".answer"), "✗ Not the same. The first difference is character 97 of 97. Don't sign before you know why.");
  await paste("");
  assert.equal(await text(tab, ".answer"), "");

  // It asked nobody but Ringi, and the browser had nothing to refuse.
  const origin = await tab.run("location.origin");
  for (const each of tab.requests) assert.ok(each.startsWith(`${origin}/`), each);
  assert.deepEqual([...tab.problems], []);
});

/** Everything the page has to say about a file, in this order and with nothing else. */
function expected(words: PaymentWords | RefusalWords): string {
  if (words.outcome === "refused") return [words.title, words.text, words.advice, words.id].join("");
  const steps = (all: readonly unknown[]) => (all.length > 50 ? [`Show more: ${(all.length - 50).toLocaleString("en-US")} are left`] : []);
  const TAGS = { stop: "Stop ", careful: "Careful ", note: "" };
  const addresses = (all: PaymentWords["own"][number]["addresses"]) => all.flatMap(({ label, text }) => [label, text]);
  const ownOf = (i: number) => words.own[i]?.addresses ?? [];
  return [
    words.title,
    ...words.lines.flatMap(({ tone, text, id, more }) => [TAGS[tone], text, " ", id, more === undefined ? "" : "Show them"]),
    words.network,
    ...words.signers.slice(0, 50).flatMap(({ title }, i) => [title, ...addresses(ownOf(i)), "The money comes from this address."]),
    ...steps(words.signers),
    ...words.payees.slice(0, 50).flatMap((payee) => [payee.title, ...addresses(payee.addresses), payee.hint]),
    ...steps(words.payees),
    ...(words.payees.length === 0
      ? []
      : ["Compare an address", "Copy the address from the payee's own page or message, and paste it here. Ringi compares every character.", "The address that you have"]),
    ...[words.money.title, words.money.title, ...words.money.rows.slice(0, 50).flat(), ...steps(words.money.rows), words.money.remark ?? ""],
    ...words.signers.slice(0, 50).flatMap(({ state, members }, i) => [
      ...[words.own[i]?.name ?? "", state],
      ...members.slice(0, 50).flatMap((member) => [
        ...[member.signed ? "✓" : "–", ` ${member.name}: ${member.state}`],
        // One key's own address is there already, as where the money comes from.
        ...addresses(member.addresses.filter(({ text }) => !ownOf(i).some((its) => its.text === text))),
      ]),
      ...steps(members),
    ]),
    ...steps(words.signers),
    "Every detail",
  ].join("");
}

test("each file shows its warnings and all the rest, or its refusal and nothing else", CHROME, async (t) => {
  const tab = await enter();
  const counts = { shown: 0, refused: 0 };
  for (const [name, file] of files()) {
    const words = wordsFor(file, NOW);
    await choose(tab, file);
    await tab.until(SHOWN);
    assert.equal(await text(tab), expected(words), name);
    assert.equal(await tab.run("document.title"), `${words.title} Ringi`, name);
    // The frame tells the same as the first line's word.
    const frame = words.outcome === "refused" ? "stop" : (words.lines[0]?.tone ?? "note");
    assert.equal(await tab.run('document.querySelector("#result section").className'), `card first ${frame}`, name);
    counts[words.outcome] += 1;
  }
  assert.deepEqual([...tab.problems], []);
  t.diagnostic(`${counts.shown} files shown, ${counts.refused} refused`);
});

test("nothing from a file becomes HTML, and the browser wouldn't let it", CHROME, async () => {
  const bad = '<img src="/x" onerror="document.title=1"><script>document.title=1</script>"\'&amp;';
  const change = (value: unknown, name = ""): unknown => {
    if (typeof value === "string") return ["outcome", "tone"].includes(name) ? value : `${value}${bad}`;
    if (Array.isArray(value)) return value.map((each) => change(each));
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([each, its]) => [each, change(its, each)]));
  };
  const words = [real, wordsFor(json("no payment"), NOW)].map((each) => change(each) as PaymentWords | RefusalWords);
  const tab = await enter(async (file) => json(words[Number(Buffer.from(file).toString())]));
  for (const [i, each] of words.entries()) {
    await choose(tab, new TextEncoder().encode(String(i)));
    await tab.until(SHOWN);
    assert.equal(await text(tab), expected(each));
    await tab.run('document.querySelectorAll("summary").forEach((each) => each.click())');
    if (i === 0) await tab.until('document.querySelector(".details table") !== null');
    assert.equal(await tab.run('document.querySelectorAll("#result :is(img, script, a, iframe, style, link)").length'), 0);
  }
  assert.ok(!tab.requests.some((each) => each.endsWith("/x")));
  assert.deepEqual([...tab.problems], []);

  // Were there a fault in the page, this is what the browser would still refuse.
  const refused = (code: string) => tab.run(`(async () => { try { ${code}; return "done"; } catch (error) { return error.name; } })()`);
  assert.equal(await refused('document.body.innerHTML = "<b>x</b>"'), "TypeError");
  assert.equal(await refused('await fetch("http://127.0.0.1:1/")'), "TypeError");
  assert.ok(tab.problems.some((each) => each.includes("connect-src")), tab.problems.join("\n"));
  assert.equal(await refused('document.body.setAttribute("onclick", "document.title = 1")'), "TypeError");
});

test("only the file opened last is on the screen", CHROME, async () => {
  const waiting = new Map<string, { answer: () => void; signal: AbortSignal }>();
  const words = (title: string) => ({ ...FAILED, title });
  const tab = await enter((file, signal) => {
    const name = Buffer.from(file).toString();
    if (name === "broken") throw new Error(name);
    return new Promise((resolve) => waiting.set(name, { answer: () => resolve(json(words(name))), signal }));
  });
  const arrives = async (name: string) => {
    for (let i = 0; i < 6000 && !waiting.has(name); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    const its = waiting.get(name);
    assert.ok(its !== undefined, name);
    return its;
  };
  const open = (name: string) => choose(tab, new TextEncoder().encode(name));

  await open("first");
  assert.deepEqual([await text(tab), await text(tab, "#status")], ["", "Ringi is checking the file…"]);
  (await arrives("first")).answer();
  await tab.until(SHOWN);
  assert.deepEqual([await text(tab, "#result h2"), await text(tab, "#status")], ["first", ""]);

  await open("second");
  assert.deepEqual([await text(tab), await tab.run("document.title")], ["", "Ringi"], "nothing of the first is left");
  const second = await arrives("second");
  // Dropped on the page this time, anywhere.
  const drop = `new DragEvent("drop", { dataTransfer: ${FILES(new TextEncoder().encode("third"))}, bubbles: true, cancelable: true })`;
  assert.equal(await tab.run(`document.querySelector("footer").dispatchEvent(${drop})`), false, "the browser doesn't open it itself");
  const third = await arrives("third");
  assert.deepEqual([await text(tab), await text(tab, "#status")], ["", "Ringi is checking the file…"], "nor anything of the second");
  third.answer();
  await tab.until(SHOWN);
  second.answer();
  for (let i = 0; i < 6000 && !second.signal.aborted; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(second.signal.aborted, "nobody waits for the second");
  assert.equal(await text(tab, "#result h2"), "third");

  const asked = tab.requests.length;
  await choose(tab, new Uint8Array(5 * 1024 * 1024 + 1));
  await tab.until(SHOWN);
  assert.equal(await text(tab), expected(TOO_LARGE));
  assert.equal(tab.requests.length, asked, "it isn't even sent");
  assert.equal(await tab.run('document.getElementById("file").files.length'), 0, "the same file can be opened again");

  await open("broken");
  await tab.until(SHOWN);
  assert.equal(await text(tab), expected(FAILED));

  const port = Number(await tab.run("location.port"));
  await closeAll();
  await open("fourth");
  await tab.until(SHOWN);
  assert.equal(await text(tab), expected(GONE), "Ringi was stopped");
  await start({ check: quick, open: () => {}, port: [port] });
  await open("fifth");
  await tab.until(`document.querySelector("#status").textContent === ${JSON.stringify(LABELS.closed)}`);
  assert.equal(await text(tab), "", "and started again: that one has a page of its own");
});

test("the keyboard alone reaches everything, and each thing has a name to be read aloud", CHROME, async () => {
  const tab = await enter();
  await key(tab, "Tab", TAB);
  assert.equal(await tab.run(FOCUSED), "file");
  assert.match(await tab.run('getComputedStyle(document.querySelector("label")).outlineStyle'), /solid/, "and one sees it");
  await choose(tab, REAL);
  await tab.until(SHOWN);
  assert.equal(await tab.run(FOCUSED), await text(tab, "#result h2"));
  await key(tab, "Tab", TAB);
  assert.equal(await tab.run(FOCUSED), "pasted");
  await key(tab, "Tab", TAB);
  assert.equal(await tab.run(FOCUSED), "Every detail");
  await key(tab, "Enter", ENTER);
  await tab.until('document.querySelector(".details table") !== null');

  const { nodes } = await tab.send("Accessibility.getFullAXTree");
  const named = (role: string): string[] =>
    nodes.filter((node: { role?: { value: string } }) => node.role?.value === role).map((node: { name?: { value: string } }) => node.name?.value ?? "");
  assert.deepEqual(named("textbox"), ["The address that you have"]);
  assert.ok(named("button").some((name) => name.startsWith("Open a payment file")), named("button").join());
  assert.equal(named("heading")[0], "Check before you sign");
  assert.equal(named("heading")[1], real.title);
  assert.deepEqual(named("region"), named("heading").slice(1));
  assert.ok(named("rowheader").includes("The fee, for a miner"));
  assert.equal(named("status").length, 2, "what Ringi is doing, and what it found when it compared");
  for (const role of ["button", "table", "region", "heading", "rowheader", "DisclosureTriangle"]) {
    for (const name of named(role)) assert.notEqual(name, "", role);
  }
});

test("it fits a narrow screen, as at 400% zoom, whatever a file holds", CHROME, async () => {
  const tab = await enter();
  const all = new Map(files());
  for (const [width, name] of [[320, "a real payment"], [320, "payment-that-looks-like-change, on testnet"], [320, "seven payees"], [320, "signatures that fit in one payment if the right members sign"], [500, "a real payment"], [500, "swapped-config"], [320, "swapped-config"]] as const) {
    await tab.send("Emulation.setDeviceMetricsOverride", { width, height: 600, deviceScaleFactor: 1, mobile: false });
    await choose(tab, all.get(name) ?? REAL);
    await tab.until(SHOWN);
    await tab.run('document.querySelectorAll("summary").forEach((each) => each.click())');
    await tab.run("new Promise((resolve) => setTimeout(resolve, 50))");
    assert.ok((await tab.run("document.documentElement.scrollWidth")) <= width, `${name} at ${width}`);
    const broken = await tab.run(`[...document.querySelectorAll("#result > section td")].filter((each) => {
      const all = document.createRange();
      all.selectNodeContents(each);
      return new Set([...all.getClientRects()].map(({ top }) => top)).size > 1;
    }).map((each) => each.textContent)`);
    assert.deepEqual(broken, [], "no amount is broken in two");
  }
});

test("thousands of payees come fifty at a time, and the keyboard goes on where it was", CHROME, async () => {
  const [payee] = real.payees;
  assert.ok(payee !== undefined);
  const payees = Array.from({ length: 1120 }, (_, i) => ({ ...payee, title: `Payee ${i + 1}` }));
  const rows = Array.from({ length: 60 }, (_, i) => [`Row ${i + 1}`, "1 CKB"] as const);
  const words: PaymentWords = { ...real, payees, money: { ...real.money, rows } };
  const tab = await enter(async () => json(words));
  await choose(tab, REAL);
  await tab.until(SHOWN);
  assert.equal(await text(tab), expected(words));
  const next = (name: string) => tab.run(`[...document.querySelectorAll("button")].find((each) => each.textContent === "${name}").click()`);
  await next("Show more: 1,070 are left");
  assert.match(await tab.run("document.activeElement.textContent"), /^Payee 51ckt1/);
  assert.equal(await tab.run('[...document.querySelectorAll("#result h2")].filter((each) => each.textContent.startsWith("Payee")).length'), 100);
  await next("Show more: 10 are left");
  assert.equal(await tab.run("document.activeElement.textContent"), "Row 511 CKB");
  assert.equal(await tab.run('document.querySelectorAll("#result table tr").length'), 60);
});

// The items that the members' Ringis tell each other: what's written, what's taken, and what isn't.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { schnorr } from "@noble/curves/secp256k1.js";

import { canonicalText, readCanonical } from "../src/engine/json.ts";
import { ITEM_KIND, readItem, writeItem, type Draft } from "../src/group/items.ts";
import { LIMITS } from "../src/group/limits.ts";
import { REASONS } from "../src/group/reasons.ts";
import { TYPES } from "../src/group/types.ts";
import { sign } from "../src/nostr/event.ts";
import { PAYEE, addressOf, groupOf } from "./chain.ts";
import { keyHash, repeat } from "./build.ts";
import {
  AT,
  DRAFTS,
  ITEM_TYPES,
  cellAt,
  groupContent,
  idOf,
  itemIn,
  messageKey,
  requestContent,
  secretOf,
  written,
} from "./group/items.ts";
import type { Loose } from "./vectors.ts";

/** Signs any content as an item, whatever is in it. */
const signed = (content: string, changes: Loose = {}, by = 1): string =>
  canonicalText({
    ...sign({ created_at: AT / 1000, kind: ITEM_KIND, tags: [], content, ...changes }, secretOf(by)),
  });
/** An item's content as a value that a test can change. */
const contentOf = (draft: Draft): Loose => JSON.parse(JSON.parse(written(draft, 1).text).content);
const outcomeOf = (text: string): string => {
  const read = readItem(text);
  return read.outcome === "refused" ? [read.reason, ...(read.field === undefined ? [] : [read.field])].join(" ") : read.outcome;
};
/** What becomes of a content that somebody signed. */
const readOf = (content: Loose): string => outcomeOf(signed(canonicalText(content)));

test("every type of item comes back as it was written, in one form", () => {
  for (const type of ITEM_TYPES) {
    const draft = DRAFTS[type];
    const { text, item } = written(draft, 3);
    assert.deepEqual(item.content, draft.content, type);
    assert.equal(item.type, type);
    assert.equal(item.key, messageKey(3));
    assert.equal(item.time, AT);
    assert.equal(item.group, draft.group ?? item.id);
    assert.deepEqual(itemIn(text), item);

    // Read by the rules of Nostr alone, with nothing of Ringi's own.
    const event = JSON.parse(text);
    const { id, pubkey, created_at, kind, tags, content, sig, ...rest } = event;
    const covered = JSON.stringify([0, pubkey, created_at, kind, tags, content]);
    assert.equal(id, createHash("sha256").update(covered).digest("hex"));
    assert(schnorr.verify(Buffer.from(sig, "hex"), Buffer.from(id, "hex"), Buffer.from(pubkey, "hex")));
    assert.deepEqual([kind, tags, rest], [ITEM_KIND, [], {}]);
    // RFC 8785: the names in order, no spaces.
    assert.deepEqual(Object.keys(event), Object.keys(event).sort());
    assert.equal(text, JSON.stringify(event));
    assert.equal(content, JSON.stringify(JSON.parse(content)));
    assert.deepEqual(Object.keys(JSON.parse(content)), Object.keys(JSON.parse(content)).sort());
  }
});

test("nobody can change what comes out", () => {
  const isFrozen = (value: unknown): boolean =>
    typeof value !== "object" || value === null || (Object.isFrozen(value) && Object.values(value).every(isFrozen));
  for (const type of ITEM_TYPES) assert(isFrozen(written(DRAFTS[type], 1).item), type);
});

test("an item's id says nothing of its signature, so two signatures make one item", () => {
  const { text, item } = written(DRAFTS.request, 1);
  const other = JSON.parse(text);
  const id = Buffer.from(other.id, "hex");
  other.sig = Buffer.from(schnorr.sign(id, secretOf(1), new Uint8Array(32).fill(9))).toString("hex");
  assert.notEqual(canonicalText(other), text);
  assert.deepEqual(itemIn(canonicalText(other)), item);
});

test("an item that was changed, or that names somebody else, isn't taken", () => {
  const { text } = written(DRAFTS.request, 1);
  const event = JSON.parse(text);
  const changes: readonly [string, Loose][] = [
    ["content", event.content.replace("Hall", "Ball")],
    ["created_at", event.created_at + 1],
    ["id", idOf(1)],
    ["pubkey", messageKey(2)],
    ["sig", "00".repeat(64)],
    ["sig", "ff".repeat(64)],
    ["sig", event.sig.replace(/^../, event.sig.startsWith("00") ? "01" : "00")],
    // 32 bytes that are no key at all.
    ["pubkey", "ff".repeat(32)],
  ];
  for (const [name, value] of changes) {
    assert.equal(outcomeOf(canonicalText({ ...event, [name]: value })), "item.signature", name);
  }
  // With an id that fits, but signed by nobody: the id alone proves nothing.
  const forged = { ...event, pubkey: messageKey(2) };
  const covered = [0, forged.pubkey, forged.created_at, forged.kind, forged.tags, forged.content];
  forged.id = createHash("sha256").update(JSON.stringify(covered)).digest("hex");
  assert.equal(outcomeOf(canonicalText(forged)), "item.signature");
});

test("only the one form of an event is taken", () => {
  const { text } = written(DRAFTS.refused, 1);
  const event = JSON.parse(text);
  const wrong: Record<string, string> = {
    nothing: "",
    "not JSON": "item",
    "a list": "[]",
    null: "null",
    "a space more": `${text} `,
    "a line break": `${text}\n`,
    "names in another order": JSON.stringify(event, ["id", "pubkey", "created_at", "kind", "tags", "content", "sig"]),
    "a name twice": text.replace("{", `{"content":"",`),
    "one field more": canonicalText({ ...event, relay: "wss://relay.example/" }),
    "another field": canonicalText({ ...event, sig: undefined, zig: event.sig }).replace(/"sig":undefined,/, ""),
    "a field less": canonicalText(Object.fromEntries(Object.entries(event).filter(([name]) => name !== "tags")) as Loose),
    "capital letters": text.replace(event.id, event.id.toUpperCase()),
    "a short id": text.replace(event.id, event.id.slice(1)),
    "a time that no calendar has": canonicalText({ ...event, created_at: 8_640_000_000_001 }),
    "a time before 1970": canonicalText({ ...event, created_at: -1 }),
    "tags that are no lists": canonicalText({ ...event, tags: ["p"] }),
    "half a character": text.replace("May", "\ud83c"),
  };
  for (const [name, each] of Object.entries(wrong)) assert.equal(outcomeOf(each), "item.form", name);
  assert.equal(outcomeOf(signed("{}", { kind: 1 })), "item.kind");
  assert.equal(outcomeOf(signed("{}", { created_at: 8_640_000_000_001 })), "item.form");
  assert.equal(outcomeOf(signed(event.content, { created_at: 8_640_000_000_000 })), "item");
});

test("only the one form of a content is taken", () => {
  const content = JSON.stringify(contentOf(DRAFTS.refused));
  assert.equal(outcomeOf(signed(content)), "item");
  const wrong = {
    nothing: "",
    text: "We paid this in May.",
    "a list": "[]",
    "a space more": `${content} `,
    "a name twice": content.replace("{", `{"group":"${idOf(7)}",`),
    "a letter written as a number": content.replace("May", "\\u004day"),
    "no type": content.replace(',"type":"refused"', ""),
    "a type that's no text": content.replace('"refused"', "1"),
  };
  for (const [name, each] of Object.entries(wrong)) assert.equal(outcomeOf(signed(each)), "item.form", name);
});

test("an item has to name its group, and only the first version of a group can't", () => {
  for (const type of ITEM_TYPES) {
    if (type === "group") continue;
    const content = contentOf(DRAFTS[type]);
    for (const group of [undefined, "", 7, null, `0x${idOf(7)}`, idOf(7).slice(1), "F".repeat(64)]) {
      const text = JSON.stringify({ ...content, group });
      assert.equal(outcomeOf(signed(text)), "item.group", `${type} ${group}`);
    }
  }
  const first = contentOf(DRAFTS.group);
  assert.equal(readOf(first), "item");
  assert.equal(readOf({ ...first, group: idOf(7) }), "group.version version");
  assert.equal(readOf({ ...first, version: 2 }), "group.version version");
  assert.equal(readOf({ ...first, version: 2, group: idOf(7) }), "item");
  assert.equal(readOf({ ...first, version: 2, group: "" }), "item.group");
});

test("what this program doesn't know is made by a newer Ringi, wherever it stands", () => {
  const { group, joined, request } = DRAFTS;
  const read = readItem(signed(canonicalText({ type: "voted", group: idOf(7), anything: 1 }), {}, 4));
  assert.deepEqual(read, {
    outcome: "newer",
    item: { id: (read as Loose).item.id, key: messageKey(4), time: AT, group: idOf(7), type: "newer" },
  });
  const content = contentOf(request);
  const newer: Record<string, Loose> = {
    "another type": { ...content, type: "vote" },
    "a type with a name that every object has": { ...content, type: "toString" },
    "one field more": { ...content, currency: "CKB" },
    "a field more in the cell": { ...content, first: { ...content.first, block: "0x1" } },
    "a field more in a seat": { ...contentOf(group), seats: [...contentOf(group).seats, { name: "Eve", colour: 3 }] },
    "other rules for the payment": { ...content, rules: 2 },
    "one field more, and a text that's longer than ours": { ...content, purpose: "x".repeat(81), currency: "CKB" },
    "a seat with one more, behind one with a longer name": {
      ...contentOf(group),
      seats: [{ name: "x".repeat(41) }, { name: "Eve", colour: 3 }],
    },
  };
  for (const [name, each] of Object.entries(newer)) assert.equal(readOf(each), "newer", name);
  assert.equal(outcomeOf(signed(canonicalText(content), { tags: [["p", messageKey(2)]] })), "newer");
  const proto = canonicalText(contentOf(joined)).replace('"group"', '"__proto__":{"seat":0},"group"');
  assert.equal(outcomeOf(signed(proto)), "newer");
  // It has to belong to a group all the same, or nobody would know whose it is.
  assert.equal(readOf({ type: "vote" }), "item.group");
  // The first version of a group that a newer Ringi set up is named by its own id.
  const first = readItem(signed(canonicalText({ ...contentOf(group), motto: "On time" })));
  assert(first.outcome === "newer");
  assert.equal(first.item.group, first.item.id);
});

test("whatever is wrong with a draft, the answer names the field and the reason", () => {
  const { request, group, joined, removed, signature, refused, told } = DRAFTS;
  const seats = group.content.seats;
  const wrong: readonly [string, Draft["type"], Loose][] = [
    // Texts.
    ["text.empty purpose", "request", { purpose: "" }],
    ["text.empty purpose", "request", { purpose: "   " }],
    ["text.empty purpose", "request", { purpose: "\u200b\u3000\ufeff" }],
    ["field.missing purpose", "request", { purpose: undefined }],
    ["field.form purpose", "request", { purpose: 7 }],
    ["field.form purpose", "request", { purpose: null }],
    ["text.long purpose", "request", { purpose: "x".repeat(81) }],
    ["text.long recipient", "request", { recipient: "x".repeat(61) }],
    ["text.empty recipient", "request", { recipient: "" }],
    ["text.long note", "request", { note: "x".repeat(201) }],
    ["text.empty note", "request", { note: "" }],
    ["text.long why", "refused", { why: "x".repeat(201) }],
    ["text.empty why", "refused", { why: "" }],
    ["text.long name", "group", { name: "x".repeat(41) }],
    ["text.empty name", "group", { name: " " }],
    ["text.long seats.0.name", "group", { seats: [{ ...seats[0], name: "x".repeat(41) }, ...seats.slice(1)] }],
    ["text.empty seats.3.name", "group", { seats: [...seats.slice(0, 3), { name: "" }] }],
    // Links, relays, days.
    ["text.long link", "request", { link: `https://shop.example/${"x".repeat(281)}` }],
    ["link.form link", "request", { link: "http://shop.example/" }],
    ["link.form link", "request", { link: "shop.example" }],
    ["link.form link", "request", { link: "https://shop.example" }],
    ["link.form link", "request", { link: "https://SHOP.example/" }],
    ["link.form link", "request", { link: "https://shop.example/a b" }],
    ["link.form link", "request", { link: "https://bank.example@shop.example/" }],
    ["link.form link", "request", { link: "https://:word@shop.example/" }],
    ["link.form link", "request", { link: "https://shöp.example/" }],
    ["link.form link", "request", { link: "javascript:alert(1)" }],
    ["text.characters link", "request", { link: "https://shop.example/\u202egro" }],
    ["link.form chat", "group", { chat: "wss://chat.example/" }],
    ["relay.form relays.1", "group", { relays: ["wss://a.example/", "https://b.example/"] }],
    ["relay.form relays.0", "group", { relays: ["wss://a.example"] }],
    ["list.long relays", "group", { relays: [1, 2, 3, 4, 5, 6].map((n) => `wss://${n}.example/`) }],
    ["day.form due", "request", { due: "2027-02-29" }],
    ["day.form due", "request", { due: "14.1.2027" }],
    ["day.form due", "request", { due: "" }],
    // Money and CKB's own things.
    ["amount.zero amount", "request", { amount: 0n }],
    ["amount.negative amount", "request", { amount: -1n }],
    ["amount.too-large amount", "request", { amount: 2n ** 64n }],
    ["amount.too-large amount", "request", { amount: 10n ** 30_000n }],
    ["field.form amount", "request", { amount: 5 }],
    ["field.form amount", "request", { amount: "007" }],
    ["field.form amount", "request", { amount: "1e9" }],
    ["field.form payee", "request", { payee: "" }],
    ["field.form payee", "request", { payee: "ckt1 q" }],
    ["field.form first.index", "request", { first: { ...cellAt(1), index: "0x00" } }],
    ["field.form first.index", "request", { first: { ...cellAt(1), index: "0x100000000" } }],
    ["field.form first.tx_hash", "request", { first: { ...cellAt(1), tx_hash: "0x12" } }],
    ["field.missing first.index", "request", { first: { tx_hash: cellAt(1).tx_hash } }],
    ["field.form first", "request", { first: null }],
    ["field.missing first", "request", { first: undefined }],
    ["field.form rules", "request", { rules: 0 }],
    ["field.form rules", "request", { rules: 1.5 }],
    ["field.form payment", "signature", { payment: `0x${"CD".repeat(32)}` }],
    ["field.form signer", "signature", { signer: repeat("ab", 32) }],
    ["field.form signature", "signature", { signature: repeat("5a", 64) }],
    ["list.long cells", "signature", { cells: Array.from({ length: 101 }, (_, i) => cellAt(i)) }],
    ["field.form cells.1", "signature", { cells: [cellAt(1), "0x"] }],
    ["field.form cells", "signature", { cells: 2 }],
    ["field.form cells", "signature", { cells: { 0: cellAt(1) } }],
    ["field.form earlier", "request", { earlier: idOf(1) }],
    ["field.form seats", "group", { seats: null }],
    // Ids and seats.
    ["list.order earlier", "request", { earlier: [idOf(2), idOf(1)] }],
    ["list.order earlier", "request", { earlier: [idOf(2), idOf(2)] }],
    ["field.form earlier.0", "request", { earlier: ["0x"] }],
    ["list.order items", "removed", { items: [idOf(2), idOf(1)] }],
    ["field.form key", "removed", { key: `02${messageKey(2)}` }],
    // Half of all 32 bytes are no point on the curve, so no key either: nobody could write to them.
    ...["00".repeat(32), idOf(5), "ff".repeat(32)].flatMap((key): typeof wrong => [
      ["field.form key", "joined", { key }],
      ["field.form key", "removed", { key }],
    ]),
    ["field.form request", "refused", { request: "" }],
    ["field.form request", "told", { request: "" }],
    ["field.form state", "told", { state: "0x7e" }],
    ["field.form reminder", "told", { reminder: -1 }],
    ["field.form seat", "joined", { seat: -1 }],
    ["field.form seat", "joined", { seat: 0.5 }],
    ["field.form seat", "joined", { seat: Number.NaN }],
    // The group: every key of its settings has one seat.
    ["group.seats seats", "group", { seats: seats.slice(1) }],
    ["group.seats seats", "group", { seats: [...seats, { name: "Eve", signer: keyHash(14) }] }],
    ["group.seats seats", "group", { seats: [...seats, { name: "Ada again", signer: keyHash(11) }] }],
    ["group.seats seats", "group", { seats: [...seats.slice(1), { name: "Eve", signer: keyHash(14) }] }],
    ["group.seats seats", "group", { seats: [...seats.slice(1), { name: "Ben again", signer: keyHash(12) }] }],
    ["group.form config", "group", { lock: { ...groupOf().lock, args: "0x" } }],
    ["group.lock config", "group", { lock: PAYEE }],
    ["multisig-configs.hash config", "group", { config: { ...groupOf().config, threshold: 1 } }],
    ["group.waiting-time config", "group", { lock: { ...groupOf().lock, args: `${groupOf().lock.args}${"01".repeat(8)}` } }],
    ["field.form config.threshold", "group", { config: { ...groupOf().config, threshold: 256 } }],
    ["field.form lock.hash_type", "group", { lock: { ...groupOf().lock, hash_type: "data3" } }],
    // How the chat knows them.
    ["field.form seats.0.chat", "group", { seats: [{ ...seats[0], chat: "" }, ...seats.slice(1)] }],
    ["field.form seats.0.chat", "group", { seats: [{ ...seats[0], chat: "ada lovelace" }, ...seats.slice(1)] }],
    ["field.form seats.0.chat", "group", { seats: [{ ...seats[0], chat: "zoë" }, ...seats.slice(1)] }],
    ["field.form seats.0.chat", "group", { seats: [{ ...seats[0], chat: "ada\n" }, ...seats.slice(1)] }],
    ["text.long seats.0.chat", "group", { seats: [{ ...seats[0], chat: "a".repeat(65) }, ...seats.slice(1)] }],
    ["group.chat seats", "group", { seats: seats.map((seat, i) => (i < 2 ? { ...seat, chat: "ada" } : seat)) }],
    // What isn't known here.
    ["field.unknown", "joined", { until: 5 }],
    ["field.unknown rules", "request", { rules: 2 }],
    ["field.unknown first", "request", { first: { ...cellAt(1), block: "0x1" } }],
  ];
  const drafts = { request, group, joined, removed, signature, refused, told };
  for (const [expected, type, changes] of wrong) {
    const draft = { ...drafts[type], content: { ...drafts[type].content, ...changes } } as Draft;
    const made = writeItem(draft, secretOf(1), AT);
    assert(made.outcome === "refused", `${expected}: ${JSON.stringify(changes, (_, v) => (typeof v === "bigint" ? `${v}` : v)).slice(0, 80)}`);
    assert.equal([made.reason, ...(made.field === undefined ? [] : [made.field])].join(" "), expected);
    assert(made.sentence.length > 10 && !made.sentence.includes("undefined"));
    // The same from somebody else is refused as well, unless it's something new.
    const value = JSON.parse(JSON.stringify({ ...draft.content, type }, (_, v) => (typeof v === "bigint" ? `${v}` : v)));
    if (draft.group !== null) value.group = draft.group;
    const isNumber = (each: Loose) => typeof each !== "number" || Number.isInteger(each);
    if (!Object.values(value).every(isNumber) || /NaN|e\+/.test(JSON.stringify(value))) continue;
    if (JSON.stringify(value).length > 30_000) continue;
    const read = readOf(value);
    assert.equal(read, expected.startsWith("field.unknown") ? "newer" : expected);
  }
});

test("a limit says how much there may be", () => {
  const made = (content: Loose, type: "request" | "group" = "request") =>
    writeItem({ ...DRAFTS[type], content: { ...DRAFTS[type].content, ...content } } as Draft, secretOf(1), AT) as Loose;
  assert.equal(made({ purpose: "x".repeat(81) }).most, LIMITS.purpose);
  assert.equal(made({ relays: Array(6).fill("wss://a.example/") }, "group").most, LIMITS.relays);
  assert.equal(made({ name: "x".repeat(41) }, "group").most, LIMITS.name);
});

test("texts are counted in characters, and may be as long as their limit", () => {
  // Each of these is two units of JavaScript's own strings, and four bytes.
  const text = (length: number) => "🌍".repeat(length);
  const link = `https://shop.example/${"x".repeat(279)}`;
  assert.equal(link.length, 300);
  const longest = { purpose: text(80), recipient: text(60), note: text(200), link };
  assert.deepEqual(written({ ...DRAFTS.request, content: requestContent(longest) }, 1).item.content, requestContent(longest));
  written({ ...DRAFTS.refused, content: { request: idOf(5), why: text(200) } }, 1);
  const name = text(40);
  const seats = DRAFTS.group.content.seats.map((seat, i) => ({ ...seat, name, chat: `${i}${"a".repeat(63)}` }));
  written({ ...DRAFTS.group, content: { ...DRAFTS.group.content, name, seats } }, 1);
  assert.equal(outcomeOf(signed(canonicalText({ ...contentOf(DRAFTS.request), purpose: text(81) }))), "text.long purpose");
});

test("no text can hide something, or turn the writing around", () => {
  const { request } = DRAFTS;
  const purposeWith = (code: number) =>
    writeItem(
      { ...request, content: requestContent({ purpose: `Hall${String.fromCodePoint(code)}B` }) },
      secretOf(1),
      AT,
    ) as Loose;
  const refused = [];
  for (let code = 0; code <= 0xffff; code++) {
    // Everything below 0x3000, where all of these are, and a part of what's above.
    if (code >= 0x3000 && code % 97 !== 0 && code !== 0xfeff) continue;
    const text = String.fromCharCode(code);
    const isRefused = /\p{Cc}|\p{Zl}|\p{Zp}|\p{Bidi_Control}|\p{Cs}/u.test(text);
    if (!isRefused && code % 50 !== 0) continue;
    const made = purposeWith(code);
    assert.equal(made.outcome, isRefused ? "refused" : "written", code.toString(16));
    if (isRefused) {
      assert.equal(made.reason, "text.characters", code.toString(16));
      refused.push(code);
    }
  }
  // 65 control characters, two line breaks, 12 that turn the direction, and some halves of characters.
  assert.equal(refused.filter((code) => code < 0x3000).length, 65 + 2 + 12);
  assert(refused.some((code) => code >= 0xd800));
});

test("an item may have 40,960 bytes and not one more", () => {
  const { removed } = DRAFTS;
  const make = (count: number, note: number) =>
    signed(
      canonicalText({
        ...contentOf({ ...removed, content: { ...removed.content, items: Array.from({ length: count }, (_, i) => idOf(i)) } }),
        // Something that a newer Ringi may have written, to get to the byte.
        note: "x".repeat(note),
      }),
    );
  const bytes = Buffer.byteLength(make(580, 0));
  const room = LIMITS.itemBytes - bytes;
  assert(room > 0 && room < 1_000);
  assert.equal(Buffer.byteLength(make(580, room)), LIMITS.itemBytes);
  assert.equal(outcomeOf(make(580, room)), "newer");
  assert.equal(outcomeOf(make(580, room + 1)), "item.large");
  // Bytes, not characters.
  const wide = make(580, room).replace("xx", "\u00e9x");
  assert.equal(outcomeOf(wide), "item.large");
  const many = writeItem(
    { ...removed, content: { ...removed.content, items: Array.from({ length: 700 }, (_, i) => idOf(i)) } },
    secretOf(1),
    AT,
  );
  assert(many.outcome === "refused");
  assert.deepEqual([many.reason, many.most], ["item.large", LIMITS.itemBytes]);
});

test("the largest signature and a large group fit into an item", () => {
  const cells = Array.from({ length: LIMITS.cells }, (_, i) => ({ ...cellAt(i), index: "0xffffffff" as const }));
  const { text } = written({ ...DRAFTS.signature, content: { ...DRAFTS.signature.content, cells } }, 1);
  assert(Buffer.byteLength(text) < 12_000, `${Buffer.byteLength(text)}`);
  const keys = Array.from({ length: 128 }, (_, i) => i + 1);
  const large = groupContent(groupOf("multisig-v2", 2, 128, keys));
  const seats = large.seats.map((seat) => ({ ...seat, name: "x".repeat(40), chat: `${seat.signer}` }));
  written({ type: "group", group: null, content: { ...large, seats } }, 1);
});

test("a text of any size, or with anything in it, costs next to nothing", () => {
  const start = process.cpuUsage();
  const long = "x".repeat(20_000_000);
  assert.equal(outcomeOf(long), "item.large");
  assert.equal(outcomeOf("[".repeat(40_000)), "item.form");
  assert.equal(outcomeOf(signed("[".repeat(20_000))), "item.form");
  assert.equal(outcomeOf(signed(`{"a":${"9".repeat(30_000)}}`)), "item.form");
  const { user, system } = process.cpuUsage(start);
  assert((user + system) / 1000 < 1_500, `${(user + system) / 1000} ms`);
});

test("every sentence is one, and every type says who may write it", () => {
  for (const [reason, sentence] of Object.entries(REASONS)) {
    assert.match(sentence, /^[A-Z].*\.$/, reason);
    assert(!/["“”]/.test(sentence), reason);
  }
  assert.deepEqual(
    Object.fromEntries(Object.entries(TYPES).map(([type, { by }]) => [type, by])),
    { group: "creator", joined: "creator", removed: "creator", request: "seat", signature: "anybody", refused: "seat", told: "seat" },
  );
});

test("an item for this program's own reader is read the same by the engine's", () => {
  for (const type of ITEM_TYPES) {
    const { text } = written(DRAFTS[type], 1);
    assert.equal(canonicalText(readCanonical(text)), text);
  }
  assert.equal(addressOf(PAYEE), requestContent().payee);
});

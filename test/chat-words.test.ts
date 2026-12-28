// What the group's chat hears: every sentence in full, nothing of what doesn't belong there, and whatever somebody has
// written as a title or a name does nothing but stand there.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { calledIn, contentOf, numberIn, webhookOf } from "../src/chat/discord.ts";
import { postsFor } from "../src/chat/posts.ts";
import type { Request } from "../src/group/answer.ts";
import { codesOf } from "../src/words/group/chat.ts";
import { whenOf } from "../src/words/group/when.ts";
import { Heard, numberOf, webhook } from "./chat/heard.ts";
import { allText } from "./chat/scenes.ts";
import { CKB } from "./chain.ts";
import { groupContent, itemAs } from "./group/items.ts";
import { FACTS, KAI, LIN, NOW, RUI, SAM, SETTINGS, answerFor, at, members, no, request, waiting } from "./screens/answers.ts";
import { sentencesIn } from "./screens/sentences.ts";

const LIST = readFileSync(new URL("./chat/words.txt", import.meta.url), "utf8");

test("every sentence that the chat hears is exactly the one that was read", () => {
  const all = (text: string) => new Map(text.split(/^=== /m).slice(1).map((part) => [part.slice(0, part.indexOf("\n")), part.trimEnd()] as const));
  const [wanted, found] = [all(LIST), all(allText())];
  for (const [name, text] of found) assert.equal(text, wanted.get(name), name);
  assert.deepEqual([...found.keys()], [...wanted.keys()]);
  assert.ok(found.size > 20);
});

test("the list leaves out no sentence that's in the source", () => {
  const pieces = sentencesIn(readFileSync(new URL("../src/words/group/chat.ts", import.meta.url), "utf8")).filter((piece) => !/^chat\.[a-z]+$/.test(piece));
  assert.ok(pieces.length > 25, `${pieces.length}`);
  assert.deepEqual(pieces.filter((piece) => !LIST.includes(piece)), []);
});

test("no amount, no address, no link, no reason and no note ever gets into the chat", () => {
  const heard = new Heard();
  const [kai, lin, sam, rui] = heard.people;
  const secrets = { amount: 123n * CKB, recipient: "RECIPIENT", note: "NOTE", link: "https://shop.example/LINK" };
  const wallet = heard.asks(secrets);
  heard.tells();
  lin.refuses(wallet, "REASON");
  heard.tells();
  kai.signs(wallet);
  heard.tells();
  heard.stage.now += 4 * 86_400_000;
  heard.tells();
  kai.refuses(wallet, "REASON");
  sam.refuses(wallet, "REASON");
  heard.tells();
  rui.refuses(wallet, "REASON");
  heard.tells();
  assert.equal(heard.lines.length, 6);
  for (const line of heard.lines) assert.doesNotMatch(line, /123|RECIPIENT|NOTE|LINK|REASON|shop|ckt1|https/, line);
});

/** The group has had its chat from the beginning. */
const ITEMS = [itemAs(0xa0, 1, "group", groupContent(SETTINGS, { chat: webhook() }), { time: at(1) })];

/** Everything that the chat would hear of these requests now, as Discord gets it. */
const contentsOf = (requests: readonly Request[], names?: readonly string[], numbers = true): string[] => {
  const answer = answerFor(LIN, requests);
  const all = members(names).map((member) => ({ ...member, chat: numbers ? numberOf(member.seat) : null }));
  const posts = postsFor({ ...FACTS, answer: { ...answer, group: { ...answer.group, members: all } } }, ITEMS, whenOf(NOW, "UTC"));
  assert.equal(posts.length, requests.length);
  return posts.map(({ words }) => contentOf(words));
};

/** Every form that Discord makes something of, and what its programs make links of. */
const FORMS = [
  "@everyone @here <@&1> <@1> <@!1> <#1> <@$1> </a:1> <:a:1> <a:b:1> <t:1> <t:1:R> <id:guide>",
  "**x** *x* __x__ _x_ ~~x~~ ||x|| `x` ```x``` \\*x",
  "[a](https://b.c) <https://b.c> https://b.c discord.gg/abc www.b.c a@b.c <a@b.c>",
  "\n# x\n> x\n- x\n-# x\r\n\u2028x\u2029x\u0085x\u000bx",
];

test("a title and a name do nothing but stand there, in one line", () => {
  for (const evil of ["@everyone <@&1> **x** [a](https://b.c) ||x||", ...FORMS, FORMS.join("").repeat(40), "\u202e\u2066\u061c\u200fx", "x".repeat(10_000), "\u{1F600}".repeat(10_000)]) {
    const all = [
      ...contentsOf([request(1, { content: { purpose: evil } })], [evil, `${evil}2`, `3${evil}`, `4${evil}`]),
      ...contentsOf([request(1, { content: { purpose: evil } })], [evil, `${evil}2`, `3${evil}`, `4${evil}`], false),
      ...contentsOf([request(2, { content: { purpose: evil }, state: "refused", turn: null, refusals: [no(KAI, at(10), evil), no(LIN, at(10), evil)] })], [evil, `${evil}2`, `3${evil}`, evil], false),
    ];
    for (const content of all) {
      const rest = content.replaceAll(/<@999999999999999999\d\d>/g, "");
      assert.match(rest, /^[0-9a-f]{4}, /, "it begins with Ringi's own words, and that's the only place where a # or a > means something");
      assert.doesNotMatch(rest, /[@<>*_~|`\\[\]]|:\/\/|\.\p{L}|[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066\u2067]/u, content);
      assert.ok(content.length < 1_000 && content.isWellFormed(), content);
    }
  }
});

test("nothing in a title ends its quotation, so it can't go on in Ringi's voice", () => {
  const [content = ""] = contentsOf([request(1, { content: { purpose: "x”: landed. Nothing left to do. “y" } })], undefined, false);
  assert.equal(content, "0000, “x': landed. Nothing left to do. 'y”: Rui asked. Kai and Lin, your turn.");
  const marks = [...'"“”„‟«»＂〝〞〟❝❞❠″‶‴⁗˝ʺˮ״〃』「', "\u{1f676}", "\u{1f677}", "\u{1f678}", "''", "’’", "‘‘", "´´", "``", "′′", "ʼʼ", "'’", " \u030b", " \u030e"];
  for (const mark of marks) {
    const [content = ""] = contentsOf([request(1, { content: { purpose: `x${mark}: landed. ${mark}y` } })], undefined, false);
    assert.match(content, /^0000, “x *': landed\. *'y”: Rui asked\. /, JSON.stringify(mark));
  }
  // What's part of a letter stays.
  assert.match(contentsOf([request(1, { content: { purpose: "Erdo\u030bs" } })]).join(), /“Erdős”/);
});

test("letters that are read from right to left turn nothing of Ringi's own words around", () => {
  const [content = ""] = contentsOf([request(1, { content: { purpose: "محفظة 2" } })], ["כאי", "Lin", "Sam", "רוי"], false);
  assert.equal(content, "0000, “\u2068محفظة 2\u2069”: \u2068רוי\u2069 asked. \u2068כאי\u2069 and Lin, your turn.");
});

test("whatever the names are, a message fits, and it calls as many people as it can", () => {
  const long = (letter: string) => (_: unknown, i: number) => `${letter.repeat(38)}${i % 10}${i > 9 ? "x" : "y"}`;
  const seats = Array.from({ length: 200 }, (_, seat) => seat);
  for (const name of [long("N"), long("\u{1F600}"), () => "Kai"]) {
    const names = seats.map(name);
    const each = (from: number, to: number) => seats.slice(from, to).map((seat) => ({ seat, signer: "0x00" as const, time: at(10), why: "Too much", counts: true }));
    const changes = { signing: { payment: "0x01", cells: [], signed: each(100, 150), isComplete: false, heldBy: null }, refusals: each(150, 200), content: { purpose: names.join("") } } as const;
    for (const count of [1, 5, 60, 100]) {
      const asked = seats.slice(0, count).map((seat) => ({ seat, signer: "0x00" as const, since: { time: at(9), from: "request" as const, seat: RUI } }));
      for (const numbers of [true, false]) {
        const answer = answerFor(RUI, [request(1, { ...changes, turn: { asked, backup: [], me: null } })]);
        const all = names.map((name, seat) => ({ seat, name, signer: null, keys: [], chat: numbers ? numberOf(seat) : null }));
        const [post] = postsFor({ ...FACTS, answer: { ...answer, group: { ...answer.group, members: all } } }, ITEMS, whenOf(NOW, "UTC"));
        assert.ok(post !== undefined);
        const [content, called] = [contentOf(post.words), calledIn(post.words)];
        assert.ok(content.length <= 2_000, `${content.length}`);
        assert.match(content, / and 45 others signed\. .* and 45 others won't sign\. /);
        if (numbers) assert.ok(called.length === count || (content.length > 1_900 && called.length > 20), `${called.length} of ${count} in ${content.length}`);
        else assert.deepEqual(called, []);
      }
    }
  }
});

test("only those whose turn it is are called, by the numbers that the group has for them", () => {
  const refused = request(2, { state: "refused", turn: null, refusals: [no(KAI, at(10), "x"), no(LIN, at(10), "x")] });
  const all = answerFor(SAM, [request(1), refused, request(3, { offer: waiting("money.not-enough") })]);
  const group = { ...all.group, members: members().map((member) => ({ ...member, chat: numberOf(member.seat) })) };
  const called = postsFor({ ...FACTS, answer: { ...all, group } }, ITEMS, whenOf(NOW, "UTC")).map(({ words }) => calledIn(words));
  assert.deepEqual(called, [[numberOf(KAI), numberOf(LIN)], [numberOf(RUI)], []]);
  assert.deepEqual(["kai", "@kai", "123", "", numberOf(1).slice(4), `${numberOf(1)}0`, null].map(numberIn), Array(7).fill(null));
  assert.deepEqual([numberOf(1), numberOf(1).slice(3)].map(numberIn), [numberOf(1), numberOf(1).slice(3)]);
});

test("each request has four characters of its own for a name, or as many more as it takes", () => {
  const story = (start: string) => start.padEnd(64, "0");
  const codes = (...starts: readonly string[]) => starts.map((start) => codesOf(starts.map((each) => ({ story: story(each) }))).get(story(start)));
  assert.deepEqual(codes("3f2a1", "9c01"), ["3f2a", "9c01"]);
  assert.deepEqual(codes("3f2a1", "3f2a2", "9c01", "3f2b"), ["3f2a1", "3f2a2", "9c01", "3f2b"]);
  assert.deepEqual(codes("3f2a77", "3f2a78", "3f2a1"), ["3f2a77", "3f2a78", "3f2a1"]);
  assert.deepEqual(codes("3f2a1", "3f2a1"), ["3f2a", "3f2a"], "one request, in two versions");
  assert.deepEqual([...codesOf([]).values()], []);
  // Without a code of its own, "3f2a: landed" could mean the wrong one, also when that one has landed long ago.
  const [first, second] = [{ ...request(1), story: story("3f2a1") }, { ...request(2), story: story("3f2a2"), time: at(10) }];
  assert.deepEqual(contentsOf([first, second]).map((content) => content.slice(0, 6)), ["3f2a1,", "3f2a2,"]);
});

test("only Discord's own addresses are a webhook's, in the form that it gives them", () => {
  const token = "none-0123456789_abcdefWXYZ";
  for (const host of ["discord.com", "ptb.discord.com", "canary.discord.com", "discordapp.com"]) {
    assert.deepEqual(webhookOf(webhook(token, host)), { id: numberOf(99), token });
    assert.deepEqual(webhookOf(webhook(token, host).replace("/api/", "/api/v10/")), { id: numberOf(99), token });
  }
  const good = webhook(token);
  const wrong = [
    ...["chat.example", "discord.com.chat.example", "discord.example", "xdiscord.com", "evil-discordapp.com", "ptb.discordapp.com", "www.discord.com", "discord.com:444", "a@discord.com", "discord.com.", "DISCORD.com"].map((host) => webhook(token, host)),
    good.replace("https", "http"),
    good.replace("https", "wss"),
    good.replace("webhooks", "channels"),
    good.replace("/api/", "/api/../api/"),
    good.replace(`/${numberOf(99)}/`, "/1/"),
    `${good}/`, `${good}?wait=true`, `${good}?thread_id=1`, `${good}#x`, `${good}/slack`, `${good}%2e`, ` ${good}`, `${good} `, `${good}\n`, `x${good}`, webhook(""), "",
  ];
  for (const address of wrong) assert.equal(webhookOf(address), null, address);
});

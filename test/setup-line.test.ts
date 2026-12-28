// The line that lets somebody in: that it survives every chat, that a mistake in it is noticed, and that nobody can put
// anything into it that does harm.

import assert from "node:assert/strict";
import { test } from "node:test";

import { bech32m } from "@scure/base";

import { isBlank } from "../src/group/text.ts";
import { USUAL_RELAYS } from "../src/post/limits.ts";
import { USUAL, readLine, writeLine, type Line } from "../src/setup/line.ts";
import { asWritten } from "../src/words/group/asking.ts";
import { messageKey } from "./group/items.ts";
import { Random } from "./random.ts";

const LETTERS = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const LINE: Line = { group: "1f".repeat(32), creator: messageKey(2), secret: "0123456789abcdef".repeat(2), seat: 3, relays: USUAL, from: "Lin" };
const LONG: Line = { ...LINE, seat: 255, relays: Array.from({ length: 5 }, (_, i) => `wss://relay.example/${"x".repeat(200)}${i}`), from: "\u51ef".repeat(40) };

test("a line gives back what was put into it, in small letters and digits only", () => {
  assert.deepEqual(USUAL, USUAL_RELAYS.map(asWritten), "a new group's relays are the ones that a line doesn't name");
  const random = new Random(3);
  const names = ["Lin", "O'Neil", "\u51ef", "\u{1f600}\u{1f600}", "\u0418\u0432\u0430\u043d", "ringi1", "a b"];
  const hex = (size: number) => random.bytes(size).slice(2);
  const all = Array.from({ length: 200 }, (): Line => ({
    group: hex(32),
    creator: messageKey(random.int(1, 9)),
    secret: hex(16),
    seat: random.int(0, 255),
    relays: random.chance(0.5) ? USUAL : random.shuffled([...USUAL, "wss://relay.example/", "wss://relay.example:7777/x?y"]).slice(0, random.int(1, 5)),
    from: random.pick(names),
  }));
  for (const line of [LINE, LONG, ...all]) {
    const text = writeLine(line);
    assert.match(text, /^ringi1[a-z0-9]+$/);
    assert.deepEqual(readLine(text), line);
  }
  assert.ok(writeLine(LINE).length < 160, `${writeLine(LINE).length}`);
});

test("whatever a chat does to it, and whatever stands around it, it's still the same line", () => {
  for (const line of [LINE, LONG]) {
    const text = writeLine(line);
    const pieces = (size: number, between: string) => text.replace(new RegExp(`.{${size}}(?=.)`, "g"), `$&${between}`);
    const all = [
      ` ${text}\n`,
      text.toUpperCase(),
      text.replace("r", "R"),
      pieces(76, "\n"),
      pieces(76, " \r\n  "),
      pieces(76, "\u00a0"),
      pieces(1, "\u200b"),
      pieces(7, "\u00ad"),
      `\ufeff${text}\u200e`,
      `Hi Kai, paste this into your Ringi: ${text} and tell me when you're in.`,
      `Hi Kai,\n\n${pieces(76, "\n")}\n\nSee you. Lin`,
      `\u201c${text}\u201d.`,
      `<${text}>`,
      `**${text}**`,
      `\`${text}\``,
      `The line begins with ringi1: ${text}`,
      `${text}\n${text}`,
    ];
    for (const each of all) assert.deepEqual(readLine(each), line, JSON.stringify(each.slice(0, 200)));
  }
});

test("a line with a mistake in it is never taken for another one", () => {
  const text = writeLine(LINE);
  const body = [...text].slice(6);
  const broken = (changed: readonly string[], what: string) => assert.equal(readLine(`ringi1${changed.join("")}`), "line.broken", what);
  for (const [at, right] of body.entries()) {
    for (const letter of [...LETTERS, "b", "i", "o", "1", "-"]) if (letter !== right) broken(body.with(at, letter), `${letter} at ${at}`);
    broken(body.toSpliced(at, 1), `without the one at ${at}`);
    broken(body.toSpliced(at, 0, right), `twice the one at ${at}`);
    if (at > 0 && body[at - 1] !== right) broken(body.with(at, body[at - 1] ?? "").with(at - 1, right), `turned around at ${at}`);
    broken(body.slice(0, at), `only ${at} characters`);
  }
  // Of the longest one, a part of all changes.
  const random = new Random(11);
  const long = [...writeLine(LONG)].slice(6);
  for (let i = 0; i < 500; i += 1) {
    const at = random.int(0, long.length - 1);
    broken(long.with(at, random.pick([...LETTERS].filter((letter) => letter !== long[at]))), `${at}`);
  }
});

test("what isn't a line, or holds what no Ringi writes, is refused with the reason", () => {
  const made = (bytes: Uint8Array) => readLine(bech32m.encode("ringi", bech32m.toWords(bytes), false));
  const [bytes] = [Buffer.from(bech32m.fromWords(bech32m.decode(writeLine(LINE) as `ringi1${string}`, false).words))];
  assert.deepEqual(made(bytes), LINE);
  const withTexts = (...texts: readonly string[]) => made(Buffer.concat([bytes.subarray(0, 82), Buffer.from(texts.join("\n"))]));
  assert.deepEqual(withTexts("Lin", "wss://relay.example/"), { ...LINE, relays: ["wss://relay.example/"] });
  const wrong: Readonly<Record<string, unknown>> = {
    "no name": withTexts(""),
    "a name that nobody sees": withTexts("\u200b\u3164"),
    "a name that turns around": withTexts("L\u202ein"),
    "a long name": withTexts("x".repeat(41)),
    "half a character": made(Buffer.concat([bytes.subarray(0, 82), Buffer.of(0xe5, 0x87)])),
    "a relay that isn't one": withTexts("Lin", "https://relay.example/"),
    "a relay without a lock": withTexts("Lin", "ws://relay.example/"),
    "a relay in another form": withTexts("Lin", "wss://relay.example"),
    "a relay with somebody's name": withTexts("Lin", "wss://nos.lol@relay.example/"),
    "an empty relay": withTexts("Lin", ""),
    "a relay twice": withTexts("Lin", "wss://relay.example/", "wss://relay.example/"),
    "six relays": withTexts("Lin", ...Array.from({ length: 6 }, (_, i) => `wss://${i}.relay.example/`)),
    "a long relay": withTexts("Lin", `wss://relay.example/${"x".repeat(300)}`),
    "a creator whom nobody can write to": made(Buffer.concat([bytes.subarray(0, 33), Buffer.alloc(32, 0xff), bytes.subarray(65)])),
    "only a part": made(bytes.subarray(0, 40)),
    nothing: made(Buffer.of(1)),
  };
  for (const [name, answer] of Object.entries(wrong)) assert.equal(answer, "line.broken", name);
  for (const version of [0, 2, 255]) assert.equal(made(Buffer.concat([Buffer.of(version), bytes.subarray(1)])), "line.newer");
  assert.equal(made(Buffer.alloc(0)), "line.newer");
  for (const empty of ["", "  \n", "\u200b\u00a0"]) assert.equal(readLine(empty), "line.empty");
  for (const other of ["Kai", "ringi", "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2zqg2dzx7760fjq9wdwj7mnnq6kxfwzpcfzwhqy", writeLine(LINE).slice(1), "\u{1f600}", "\ud800"]) {
    assert.equal(readLine(other), "line.form", other);
  }
  assert.equal(readLine("ringi1 ".repeat(9_000)), "line.broken");
});

test("nothing that anybody pastes brings it to a stop", () => {
  const random = new Random(17);
  const parts = ["ringi1", writeLine(LINE), "\n", " ", "\u200b", "\ud800", "x".repeat(5_000), "q", "\u0000", "RINGI1", writeLine(LONG).slice(0, 700)];
  for (let i = 0; i < 2_000; i += 1) {
    const answer = readLine(Array.from({ length: random.int(0, 12) }, () => random.pick(parts)).join(""));
    if (typeof answer !== "string") assert.deepEqual(answer, LINE);
  }
  assert.ok(isBlank(""));
});

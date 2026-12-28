// Everything that Ringi says in its answers about the groups on this computer, as text: `words.txt`. What somebody else
// wrote stands in ‹ ›. What a page shows as it is (an address, a line, a form) isn't in it.

import type { Say, Words } from "../../src/program/calls.ts";
import { NOT_HERE, OPENING, cantOpen } from "../../src/words/setup/index.ts";
import { SETUP_LABELS } from "../../src/words/setup/labels.ts";
import { DISK, SCENES } from "./scenes.ts";

const TONES = { stop: "STOP ", careful: "CAREFUL ", note: "" } as const;
const flat = (all: Words): string => all.map((part) => (typeof part === "string" ? part : `‹${part.theirs}›`)).join("");
const isWords = (value: unknown): value is Words =>
  Array.isArray(value) && value.every((each) => typeof each === "string" || (typeof each === "object" && each !== null && "theirs" in each));
const isSay = (value: unknown): value is Say => typeof value === "object" && value !== null && "tone" in value;
const SHOWN_ONLY = new Set(["address", "addresses", "change", "chat", "code", "draft", "form", "group", "key", "line", "outcome", "relays"]);

function linesOf(value: unknown, isAsked: boolean): string[] {
  if (typeof value === "string") return value === "" ? [] : [value];
  if (isSay(value)) return [`${TONES[value.tone]}${flat(value.text)}`];
  if (typeof value !== "object" || value === null) return [];
  if (Array.isArray(value)) {
    if (isWords(value) && value.length > 0) return [flat(value)];
    return value.flatMap((each) => linesOf(each, isAsked).map((line, i) => (i === 0 ? `- ${line}` : `  ${line}`)));
  }
  return Object.entries(value).flatMap(([name, each]) => {
    // In a list of mistakes every field is a sentence.
    if (SHOWN_ONLY.has(name) && !isAsked) return [];
    const lines = linesOf(each, isAsked || name === "fields");
    return lines.length === 1 && !lines[0]?.startsWith("- ") ? [`${name}: ${lines[0]}`] : lines.length === 0 ? [] : [`${name}:`, ...lines.map((line) => `  ${line}`)];
  });
}

export const setupText = (): string =>
  [
    ...Object.entries(SCENES).flatMap(([call, scenes]) => Object.entries(scenes).map(([name, answer]) => [`${call}: ${name}`, linesOf(answer, answer.outcome === "mistakes")] as const)),
    ["Instead of a group's page", [OPENING, cantOpen({ ...DISK, repair: "chmod" }), NOT_HERE].map(({ text }) => flat(text))] as const,
    ["Always the same on the pages", Object.values(SETUP_LABELS)] as const,
  ]
    .map(([name, lines]) => `=== ${name}\n${lines.join("\n")}\n`)
    .join("\n");

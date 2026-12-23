// All that Ringi says about each file of `files.ts`, as one text. `node test/words/print.ts > test/words/answers.txt`
// writes it.

import { wordsFor, type PaymentWords, type RefusalWords } from "../../src/words/index.ts";
import { files } from "./files.ts";

/** 1 January 2027. */
export const NOW = 1_798_761_600;

function textOf(words: PaymentWords | RefusalWords): string {
  if (words.outcome === "refused") {
    return [words.title, `  ${words.text}`, `  ${words.advice}`, `  (${words.id})`].join("\n");
  }
  const lines = words.lines.flatMap(({ tone, text, id, more }) => [
    `  ${tone}: ${text} (${id})`,
    ...(more ?? []).map((other) => `    more: ${other}`),
  ]);
  const payees = words.payees.flatMap(({ title, addresses, hint }) => [
    `  * ${title}: ${addresses.map(({ label, text, common }) => `${label} ${text.slice(0, common)}|${text.slice(common)}`.trim()).join(", ")}`,
    `    ${hint}`,
  ]);
  const signers = words.signers.flatMap(({ title, state, members }) => [
    `  # ${title}. ${state}`,
    ...members.map((member) => `    ${member.name}: ${member.state}`),
  ]);
  const money = [...words.money.rows.map(([label, value]) => `  $ ${label}: ${value}`), `    ${words.money.remark}`];
  return [words.title, ...lines, ...payees, ...money, ...signers].join("\n");
}

export const allText = (): string =>
  files()
    .map(([name, file]) => `== ${name}\n${textOf(wordsFor(file, NOW))}\n`)
    .join("\n");

// The page: opens a file, shows what Ringi says about it, and compares an address. Everything it shows is plain data
// from Ringi's own check, and becomes text on the screen, never HTML.

import type { PaymentWords, RefusalWords } from "../words/index.ts";
import { LABELS } from "../words/labels.ts";
import { FAILED, GONE, TOO_LARGE } from "../words/refusals.ts";
import { compare } from "./compare.ts";
import { addressOf, fill, find, folded, lineOf, make, section, tableOf } from "./dom.ts";
import { enter, hear, isStillRingi } from "./door.ts";

const FILE_BYTES = 5 * 1024 * 1024;

const input = find<HTMLInputElement>("file");
const drop = find("drop");
const status = find("status");
const result = find("result");

function comparing(words: PaymentWords): HTMLElement {
  const pasted = make("textarea", "");
  pasted.id = "pasted";
  pasted.rows = 3;
  pasted.spellcheck = false;
  pasted.autocomplete = "off";
  const label = make("label", "", "The address that you have");
  label.htmlFor = pasted.id;
  const answer = make("p", "answer");
  answer.setAttribute("role", "status");
  pasted.addEventListener("input", () => {
    const compared = compare(pasted.value, words);
    answer.className = compared === null ? "answer" : compared.isSame ? "answer same" : "answer different";
    answer.textContent = compared === null ? "" : `${compared.isSame ? "✓" : "✗"} ${compared.text}`;
  });
  return section(
    "Compare an address",
    make("p", "", "Copy the address from the payee's own page or message, and paste it here. Ringi compares every character."),
    label,
    pasted,
    answer,
  );
}

function paymentOf(words: PaymentWords): Node[] {
  const { title, lines, network, payees, own, money, signers, details } = words;
  const first = section(title, ...(lines.length === 0 ? [] : [make("ul", "lines", ...lines.map(lineOf))]), make("p", "small", network));
  first.classList.add("first", lines[0]?.tone ?? "note");
  const all: Node[] = [first];
  // Whose money it is stands before who gets it. Ringi names those it comes from in the same order in both lists.
  const sources = signers.map((its, i) => ({ ...its, name: own[i]?.name ?? its.title, addresses: own[i]?.addresses ?? [] }));
  all.push(
    fill(make("div", ""), sources, ({ title: rule, addresses }) =>
      section(rule, ...addresses.map(addressOf), make("p", "small", "The money comes from this address.")),
    ),
  );
  if (payees.length > 0) {
    all.push(
      fill(make("div", ""), payees, ({ title: what, addresses, hint }) =>
        section(what, ...addresses.map(addressOf), make("p", "small", hint)),
      ),
      comparing(words),
    );
  }
  all.push(section(money.title, tableOf(money), make("p", "small", money.remark ?? "")));
  all.push(
    fill(make("div", ""), sources, ({ name: who, addresses: theirs, state, members }) => {
      const list = fill(make("ul", "members"), members, ({ name, signed, state: its, addresses: all }) => {
        // A single signer's own address is where the money comes from: it's there already.
        const addresses = all.filter(({ text }) => theirs.every((each) => each.text !== text));
        const seal = make("span", "seal", signed ? "✓" : "–");
        seal.ariaHidden = "true";
        return make("li", signed ? "signed" : "", make("p", "", seal, ` ${name}: ${its}`), ...addresses.map(addressOf));
      });
      return section(who, make("p", "", state), ...(members.length === 0 ? [] : [list]));
    }),
  );
  const everything = folded("Every detail", () => fill(make("div", "details"), details, tableOf));
  all.push(make("div", "card", everything));
  return all;
}

const refusalOf = ({ title, text, advice, id }: RefusalWords): Node => {
  const all = section(title, make("p", "", text), ...(advice === "" ? [] : [make("p", "", advice)]), make("small", "", id));
  all.classList.add("first", "stop");
  return all;
};

function show(words: PaymentWords | RefusalWords) {
  result.replaceChildren(...(words.outcome === "refused" ? [refusalOf(words)] : paymentOf(words)));
  document.title = `${words.title} Ringi`;
  status.textContent = "";
  const heading = result.querySelector("h2");
  if (heading === null) return;
  heading.tabIndex = -1;
  heading.focus();
}

let latest = new AbortController();

async function look(file: File) {
  // Nothing of the file before stays on the screen, and its answer isn't shown if it comes late.
  latest.abort();
  latest = new AbortController();
  const { signal } = latest;
  result.replaceChildren();
  document.title = "Ringi";
  status.textContent = "Ringi is checking the file…";
  const words = file.size > FILE_BYTES ? TOO_LARGE : await ask(file, signal);
  if (signal.aborted) return;
  if (words === null) status.textContent = LABELS.closed;
  else show(words);
}

/** Null if this page is closed. */
async function ask(file: File, signal: AbortSignal): Promise<PaymentWords | RefusalWords | null> {
  const entry = await enter();
  if (entry.why !== null) return entry.why === "closed" ? null : GONE;
  try {
    if (!(await isStillRingi(entry, signal))) return null;
    const answer = await hear("/api/check", file, entry, signal);
    if (answer === null || answer.status === 401) return null;
    const words = JSON.parse(answer.text);
    return words.outcome === "shown" || words.outcome === "refused" ? words : FAILED;
  } catch {
    return GONE;
  }
}

input.addEventListener("change", () => {
  const [file] = input.files ?? [];
  if (file !== undefined) void look(file);
  // So that the same file can be opened again.
  input.value = "";
});
for (const name of ["dragenter", "dragover", "dragleave", "drop"] as const) {
  addEventListener(name, (event) => {
    // Otherwise the browser would leave this page and open the file itself.
    event.preventDefault();
    drop.classList.toggle("over", name === "dragenter" || name === "dragover");
    const file = name === "drop" ? event.dataTransfer?.files[0] : undefined;
    if (file !== undefined) void look(file);
  });
}
void enter().then(({ why }) => {
  if (why !== null) status.textContent = LABELS[why];
});

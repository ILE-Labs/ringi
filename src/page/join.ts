// The field for the line that somebody was sent. It's on a page of its own, and on the group's page beside what's wrong
// with the line from before.

import type { Groups } from "../program/setup-calls.ts";
import { SETUP_LABELS } from "../words/setup/labels.ts";
import { entry } from "./ask.ts";
import { make, moveTo, whenLeft } from "./dom.ts";
import { button, onEnter, presses, told, type Asker, type Page } from "./press.ts";
import { ask } from "./talk.ts";

export function joining(host: Asker): HTMLElement {
  const line = entry({ name: "line", label: SETUP_LABELS.line, hint: SETUP_LABELS.lineHint, isOptional: false, kind: "code" }, "");
  // A whole line is on the screen, also on a phone.
  if (line.input instanceof HTMLTextAreaElement) line.input.rows = 5;
  const place = told();
  const press = presses(host);
  const join = button(SETUP_LABELS.join, "main", async () => {
    const typed = line.input.value;
    const answer = await press(place, () => ask("join", { line: typed }), typed);
    if (answer === null) return;
    line.say(answer.outcome === "mistakes" ? (answer.fields.line ?? "") : "");
    if (answer.outcome === "mistakes") line.input.focus();
    // Whoever has gone elsewhere meanwhile isn't called back.
    else if (element.isConnected) moveTo(answer.group);
  });
  line.input.addEventListener("input", () => place.follow(line.input.value));
  // A line has no line break in it.
  onEnter(line.input, (event) => {
    event.preventDefault();
    join.click();
  });
  const element = make("div", "", line.element, make("p", "buttons", join), place.element);
  // Whoever has it gets in.
  whenLeft(() => void (line.input.value = ""));
  return element;
}

export function joinPage(host: Asker, back: () => void): Page<Groups> {
  const heading = make("h1", "", SETUP_LABELS.paste);
  return {
    element: make("div", "", button(SETUP_LABELS.groups, "back", back), heading, joining(host)),
    heading,
    enter: () => {},
    show: () => {},
  };
}

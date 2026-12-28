// What a page can get instead of Ringi's answer.

import { LABELS } from "../../src/words/labels.ts";

const { silent, late, closed, strange } = LABELS;
/** What comes instead of an answer, and what the page says then. None of these questions reaches Ringi. */
export const WAYS = {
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
export const BROKEN = {
  "a field too few": ["return changed((body) => delete body[Object.keys(body).at(-1)])", strange],
  "a wrong type": ["return changed((body) => (body[Object.keys(body).at(-1)] = 7))", strange],
  "a field too many": ["return changed((body) => (body.more = 1))", strange],
  "an error's number": ["return new Response((await mended(where, { ...options, signal: undefined })).body, { status: 500 })", strange],
} as const;
export const CLOSED = ['return new Response("", { status: 401 })', closed] as const;

/** From now on this call gets something else than Ringi's answer. Its patience passes five hundred times as fast. */
export const BREAK = (name: string, way: string) => `{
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
export const MEND = "fetch = mended; AbortSignal.timeout = patient;";

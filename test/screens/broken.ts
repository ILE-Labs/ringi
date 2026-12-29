// What a page can get instead of Ringi's answer. Each of these has Ringi's own proof all the same, for this question: without
// it the page is closed, whatever has come (`../strangers.test.ts`).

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
/** Ringi was started anew, and doesn't know this page: that answer has no proof, and the page is closed for good. */
export const CLOSED = ['return new Response("", { status: 401 })', closed] as const;

/**
 * From now on this call gets something else than Ringi's answer. Where none comes at all, its patience passes five hundred
 * times as fast.
 */
export const BREAK = (name: string, way: string) => `{
  globalThis.mended ??= fetch;
  globalThis.patient ??= AbortSignal.timeout.bind(AbortSignal);
  AbortSignal.timeout = ${way.includes("abort") ? "(time) => patient(time / 500)" : "patient"};
  fetch = async (where, options) => {
    if (!where.startsWith("/api/${name}")) return mended(where, { ...options, signal: undefined });
    const changed = async (change) => {
      const body = await (await mended(where, { ...options, signal: undefined })).json();
      change(body);
      return new Response(JSON.stringify(body));
    };
    const instead = await (async () => {
      ${way};
    })();
    if (${way === CLOSED[0]}) return instead;
    const [bytes, { status }] = [await instead.arrayBuffer(), instead];
    const seal = new TextEncoder().encode(localStorage.getItem("token").split(" ")[1]);
    const key = await crypto.subtle.importKey("raw", seal, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const about = \`Ringi: this is the answer\\n\${options.headers["X-Ringi-Number"]}\\n\${where}\\n\${status}\\n\`;
    const proof = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, await new Blob([about, bytes]).arrayBuffer()))];
    return new Response(bytes, { status, headers: { "X-Ringi-Proof": proof.map((each) => each.toString(16).padStart(2, "0")).join("") } });
  };
}`;
export const MEND = "fetch = mended; AbortSignal.timeout = patient;";

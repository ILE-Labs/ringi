// How a page and Ringi know each other. The link that lets a browser in ends with a code behind `#`, and a browser sends
// nothing of that to any server. The page takes the code out of its own address at once, and shows Ringi that it knows it,
// without saying it. For it, Ringi gives a token and a seal. The token works until Ringi ends, and every question needs it.
// After that, neither of them ever says the seal again.
//
// Once Ringi has ended, any program on this computer can have its port, and gets what a page asks that's still open. So
// each answer comes with a proof, for this one question and this one answer, that only whoever knows the seal can work
// out. What comes without it isn't Ringi's: the page takes nothing from it, and is closed for good.
//
// Whoever loads a page anew when a stranger has the port gets the stranger's page. Nothing of Ringi's is in it that could
// notice.
//
// The browser keeps token and seal for this very address, port and all: no page of another server on this computer gets at
// them, and no request takes them along by itself. So the next page has them, and so does a second tab.

import { answering, entering } from "../program/shapes.ts";

/** Why a page gets no answer. */
export type Why = "silent" | "late" | "closed" | "strange" | "used" | "forgets";

export interface Entry {
  readonly token: string;
  readonly seal: string;
  /** Null if the token works. */
  readonly why: Why | null;
}

/** What Ringi itself has answered. */
export interface Heard {
  readonly status: number;
  readonly text: string;
}

const no = (why: Why): Entry => ({ token: "", seal: "", why });
const PATIENCE = 10_000;

/** The code in this page's address, if one is there. A page can also have the name of one of its parts there. */
const codeIn = (): string => /^#([0-9a-f]{48})$/.exec(location.hash)?.[1] ?? "";
const code = codeIn();
if (code !== "") history.replaceState(history.state, "", `${location.pathname}${location.search}`);
// Whoever pastes a new link into the address of a page that's open changes nothing but this.
addEventListener("hashchange", () => {
  if (codeIn() !== "") location.reload();
});

/**
 * What works out the proofs. A browser that doesn't have it here goes on without them. That's between the browser and this
 * address: nobody else can bring it about.
 */
const subtle = crypto.subtle as SubtleCrypto | undefined;
const hexOf = (bytes: Uint8Array): string => Array.from(bytes, (each) => each.toString(16).padStart(2, "0")).join("");

async function proofOf(its: SubtleCrypto, secret: string, ...what: BlobPart[]): Promise<string> {
  const key = await its.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hexOf(new Uint8Array(await its.sign("HMAC", key, await new Blob(what).arrayBuffer())));
}

let isClosed = false;

/**
 * For this page Ringi has ended. What's on it can still be read, but the next page would come from whoever has the port now.
 * So nothing here can be pressed or followed any more, not even in another tab. Only the place that says why stays as it is.
 */
function close() {
  isClosed = true;
  for (const part of document.querySelectorAll<HTMLElement>("header, #main, main > :not(#status), footer")) part.inert = true;
}

/**
 * Puts a question to Ringi. Null if what came back isn't proved with the link's code or this browser's seal: then nothing
 * of it counts. All that a page of Ringi's ever asks goes through here.
 */
export async function hear(path: string, body: string | File, { token, seal }: Pick<Entry, "token" | "seal">, signal: AbortSignal, code = ""): Promise<Heard | null> {
  // New each time, so no answer from before fits.
  const number = hexOf(crypto.getRandomValues(new Uint8Array(16)));
  const more = subtle === undefined || code === "" ? {} : { "X-Ringi-Proof": await proofOf(subtle, code, entering(number)) };
  const headers = { "Content-Type": "application/octet-stream", "X-Ringi-Token": token, "X-Ringi-Number": number, ...more };
  const answer = await fetch(path, { method: "POST", body, headers, signal });
  const { status } = answer;
  const its = await answer.arrayBuffer();
  if (subtle !== undefined) {
    // Anybody could work out what's proved with nothing.
    const secrets = [code, seal].filter((each) => each !== "");
    const proofs = await Promise.all(secrets.map((each) => proofOf(subtle, each, answering(number, path, status), its)));
    if (!proofs.some((each) => each === answer.headers.get("X-Ringi-Proof"))) close();
  }
  return isClosed ? null : { status, text: new TextDecoder().decode(its) };
}

/** Whether it's still Ringi that has this address. A page asks that before it hands over what somebody has typed or chosen. */
export const isStillRingi = async (entry: Entry, signal: AbortSignal): Promise<boolean> => (await hear("/api/enter", "", entry, signal)) !== null;

/** A browser can be told to keep nothing. Most of them stop a page that tries, and others only forget it. */
function isForgetful(): boolean {
  try {
    localStorage.setItem("kept", "yes");
    return localStorage.getItem("kept") !== "yes";
  } catch {
    return true;
  }
}

async function comeIn(): Promise<Entry> {
  // The code isn't used up then, and still works in another browser.
  if (isForgetful()) return no("forgets");
  const [token = "", seal = ""] = (localStorage.getItem("token") ?? "").split(" ");
  if (code === "" && token === "") return no("closed");
  const signal = AbortSignal.timeout(PATIENCE);
  try {
    // Only a browser that can't work out a proof has to say the code.
    const answer = await hear("/api/enter", subtle === undefined ? code : "", { token, seal }, signal, code);
    if (answer === null) return no("closed");
    // Whatever was wrong with the code, a token that works comes back as it is, and its seal is here already.
    const { token: its, seal: fresh = seal, error } = JSON.parse(answer.text);
    if (answer.status === 401) return no(error === "used" ? "used" : "closed");
    if (answer.status !== 200 || typeof its !== "string" || typeof fresh !== "string") return no("strange");
    // Both in one, so a second tab never finds a token here with another one's seal.
    localStorage.setItem("token", `${its} ${fresh}`);
    return { token: its, seal: fresh, why: null };
  } catch (error) {
    return no(signal.aborted ? "late" : error instanceof SyntaxError ? "strange" : "silent");
  }
}

let coming: Promise<Entry> | null = null;

/** Whether this page is in. When there was no answer, the next question tries it once more. */
export async function enter(): Promise<Entry> {
  coming ??= comeIn();
  const entry = await coming;
  if (entry.why === "silent" || entry.why === "late" || entry.why === "strange") coming = null;
  return isClosed ? no("closed") : entry;
}

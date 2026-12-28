// How a page shows Ringi that it's one that Ringi has opened. The link that lets a browser in ends with a code behind `#`,
// and a browser sends nothing of that to any server. The page takes the code out of its own address at once, and hands it
// in. For it, Ringi gives a token that works until it ends, and every question needs one.
//
// The browser keeps the token for this very address, port and all: no page of another server on this computer gets at it,
// and no request takes it along by itself. So the next page has it, and so does a second tab.

/** Why a page gets no answer. */
export type Why = "silent" | "late" | "closed" | "strange" | "used" | "forgets";

export interface Entry {
  readonly token: string;
  /** Null if the token works. */
  readonly why: Why | null;
}

const no = (why: Why): Entry => ({ token: "", why });
const PATIENCE = 10_000;

/** The code in this page's address, if one is there. A page can also have the name of one of its parts there. */
const codeIn = (): string => /^#([0-9a-f]{48})$/.exec(location.hash)?.[1] ?? "";
const code = codeIn();
if (code !== "") history.replaceState(history.state, "", `${location.pathname}${location.search}`);
// Whoever pastes a new link into the address of a page that's open changes nothing but this.
addEventListener("hashchange", () => {
  if (codeIn() !== "") location.reload();
});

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
  const token = localStorage.getItem("token") ?? "";
  if (code === "" && token === "") return no("closed");
  const signal = AbortSignal.timeout(PATIENCE);
  try {
    const answer = await fetch("/api/enter", {
      method: "POST",
      body: code,
      headers: { "Content-Type": "application/octet-stream", "X-Ringi-Token": token },
      signal,
    });
    const { token: its, error } = await answer.json();
    if (answer.status === 401) return no(error === "used" ? "used" : "closed");
    if (!answer.ok || typeof its !== "string") return no("strange");
    // Whatever was wrong with the code, a token that works comes back as it is.
    localStorage.setItem("token", its);
    return { token: its, why: null };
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
  return entry;
}

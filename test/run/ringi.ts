// One member's whole program, with files on the disk and real connections, for tests that end it at any moment. Whoever
// started it says what this member does, and hears what their screen shows.

import { CLOCKS, nodesWith } from "../../src/program/outside.ts";
import { runWithOthers } from "../../src/program/others.ts";
import { SOCKET } from "../../src/post/limits.ts";
import { dialWith } from "../../src/post/socket.ts";
import { PAYEE, addressOf } from "../chain.ts";
import { ROOMY } from "../chain/servers.ts";
import { requestIn, seen, signedFile, told, type Person } from "./people.ts";

/** The first message to it. */
export interface Orders {
  readonly person: Omit<Person, "key" | "disk" | "running">;
  readonly group: string;
  readonly nodes: readonly [string, string];
  /** Where the group's relays really are: on this computer. */
  readonly ways: Readonly<Record<string, string>>;
}

/** All the others: what somebody presses, a look at the chain, everything that the screen shows, and the end. */
export type Wish =
  | { readonly do: "ask"; readonly purpose: string; readonly amount: number }
  | { readonly do: "sign" | "refuse"; readonly request: string }
  | { readonly do: "look" | "tell" | "close" };

/** A request as the screen shows it. */
export interface Shown {
  readonly state: string;
  readonly signed: number;
  /** What this member could press, or why nothing. */
  readonly offer: string | null;
}

export interface Said {
  /** What this answers, and the request that it was about. "can't": the screen didn't offer it. */
  readonly did?: Wish["do"] | "start" | "can't";
  readonly request?: string;
  /** When it was pressed, and when it was on the disk, by this computer's clock. */
  readonly pressed?: number;
  readonly done?: number;
  /** The screen has changed, and when. */
  readonly shows?: Readonly<Record<string, Shown>>;
  readonly at?: number;
  /** Everything on the screen, and the items on the disk. */
  readonly seen?: string;
  readonly items?: readonly string[];
  readonly troubles?: readonly string[];
  /** Nobody has thought of this. */
  readonly fault?: string;
}

const say = (said: Said): void => void process.send!(said);

async function run({ person: who, group, nodes, ways }: Orders): Promise<void> {
  const pressed = Date.now();
  const dial = dialWith(SOCKET, true);
  const running = await runWithOthers(
    { data: who.data, group },
    (others) => ({
      nodes: nodesWith({ nodes, limits: ROOMY }),
      others,
      clocks: CLOCKS,
      signHere: who.signHere,
      usual: async () => [],
      filePause: 200,
      log: (fault) => say({ fault }),
    }),
    { dial: (address, ears) => dial(ways[address] ?? address, ears) },
  );
  if (running.outcome === "can't") return say({ fault: told(running) });
  const { program } = running;

  const shown = (): Readonly<Record<string, Shown>> => {
    const { answer } = program.facts();
    if (answer?.outcome !== "worked out") return {};
    return Object.fromEntries(answer.requests.map(({ id, state, signing, offer }) => [id, { state, signed: signing?.signed.length ?? 0, offer: offer?.do === "wait" ? offer.reason : (offer?.do ?? null) }]));
  };
  let last = "{}";
  // The page asks its program every three seconds. Here it's seen at once.
  const eye = setInterval(() => {
    const shows = shown();
    if (JSON.stringify(shows) === last) return;
    last = JSON.stringify(shows);
    say({ shows, at: Date.now() });
  }, 10);

  // Undefined or false: the screen didn't offer it, or not any more, because others do things at the same time.
  const asks = async (purpose: string, amount: bigint): Promise<string | undefined> => {
    const payee = addressOf(PAYEE);
    const can = program.before({ payee, amount, link: null, corrects: null });
    if (can.outcome !== "can ask") return undefined;
    const made = program.write("request", { rules: 1, payee, amount, purpose, first: can.first, earlier: can.earlier });
    return made.outcome === "written" && (await program.add(made)).outcome !== "can't" ? made.item.id : undefined;
  };
  const signs = async (id: string): Promise<boolean> => {
    const { offer } = requestIn(program, id);
    if (offer?.do !== "sign" && offer?.do !== "build") return false;
    const made = await program.make(offer);
    return made.outcome === "made" && (await program.load(id, signedFile(made, who.signer))).outcome !== "can't";
  };
  const refuses = async (request: string): Promise<boolean> => {
    if (requestIn(program, request).state !== "open") return false;
    const made = program.write("refused", { request });
    return made.outcome === "written" && (await program.add(made)).outcome !== "can't";
  };
  const press = async (wish: Wish): Promise<Said> => {
    if (wish.do === "ask") {
      const request = await asks(wish.purpose, BigInt(wish.amount) * 100_000_000n);
      return request === undefined ? { did: "can't" } : { request };
    }
    if (wish.do === "sign" || wish.do === "refuse") {
      const { request } = wish;
      const isDone = await (wish.do === "sign" ? signs(request) : refuses(request));
      return isDone ? { request } : { did: "can't", request };
    }
    if (wish.do === "look") await running.look();
    if (wish.do === "tell") {
      return { seen: seen(program), items: [...running.items.keys()].sort(), troubles: program.facts().troubles.map(({ reason }) => reason) };
    }
    return {};
  };
  process.on("message", (wish: Wish) => {
    const pressed = Date.now();
    void (async () => {
      const said = await press(wish).catch((error: unknown): Said => ({ fault: error instanceof Error ? String(error.stack) : told(error) }));
      if (wish.do === "close") {
        await running.close();
        clearInterval(eye);
        // Nothing may be left that keeps it from ending by itself.
        process.off("disconnect", orphaned);
        return process.disconnect();
      }
      say({ did: wish.do, pressed, done: Date.now(), ...said });
    })();
  });
  await running.look();
  say({ did: "start", pressed, done: Date.now(), shows: shown() });
}

/** Whoever started it has ended without a word. */
const orphaned = (): void => process.exit(1);
process.on("disconnect", orphaned);
process.once("message", (orders: Orders) => void run(orders));

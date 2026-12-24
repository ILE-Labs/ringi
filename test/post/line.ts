// A relay that a test plays by hand: it sees what's sent, and says whatever it likes.

import { Desk } from "../../src/post/clock.ts";
import type { Handing, Owner } from "../../src/post/relay.ts";
import { Relay } from "../../src/post/relay.ts";
import type { Dial, Ears } from "../../src/post/socket.ts";
import { Time } from "./time.ts";

/** One connection, from the relay's side. */
export interface Call {
  readonly ears: Ears;
  /** What came in on it, read as JSON. */
  readonly came: (readonly unknown[])[];
  pings: number;
  isHeld: boolean;
  isCut: boolean;
  /** Nobody is there any more, and nobody has said so. */
  isDead: boolean;
  readonly say: (...message: readonly unknown[]) => void;
}

export interface Played {
  readonly time: Time;
  readonly relay: Relay;
  readonly calls: Call[];
  /** The newest connection. */
  readonly call: () => Call;
  /** What's to be handed in next. */
  readonly hopper: Handing[];
  readonly heard: string[];
}

export function dialled(calls: Call[], opens: () => boolean, time: Time): Dial {
  return (_address, ears) => {
    const call: Call = {
      ears,
      came: [],
      pings: 0,
      isHeld: false,
      isCut: false,
      isDead: false,
      say: (...message) => ears.text(JSON.stringify(message)),
    };
    calls.push(call);
    if (opens()) time.after(10, () => !call.isCut && ears.opened());
    return {
      send: (text) => void call.came.push(JSON.parse(text)),
      ping: () => {
        call.pings += 1;
        time.after(10, () => call.isDead || call.isCut || ears.text(""));
      },
      hold: () => void (call.isHeld = true),
      release: () => void (call.isHeld = false),
      cut: () => void (call.isCut = true),
    };
  };
}

/** A relay that's played by hand, connected already. */
export async function played(owner: Partial<Owner> = {}, opens = () => true): Promise<Played> {
  const time = new Time();
  const calls: Call[] = [];
  const hopper: Handing[] = [];
  const heard: string[] = [];
  const relay = new Relay("wss://relay.example/", dialled(calls, opens, time), time, new Desk(time), () => 0.5);
  relay.start({
    opened: () => {
      heard.push("opened");
      owner.opened?.();
    },
    lost: () => {
      heard.push("lost");
      owner.lost?.();
    },
    next: owner.next ?? (() => hopper.shift()),
  });
  await time.pass(20);
  return { time, relay, calls, call: () => calls.at(-1)!, hopper, heard };
}

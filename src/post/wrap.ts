// A text for one reader, in an envelope that says nothing about who sent it: a gift wrap as in
// https://github.com/nostr-protocol/nips/blob/master/59.md. The text, a signed event, goes straight into the wrap. The
// seal that NIP-59 has in between is for unsigned ones.

import { schnorr } from "@noble/curves/secp256k1.js";

import { isGenuine, sign, type NostrEvent } from "../nostr/event.ts";
import { CHANCE } from "./clock.ts";
import { AS_OLD_AS, SMALLEST_TEXT } from "./limits.ts";
import { decrypt, encrypt, sharedKey, type Decrypted } from "./nip44.ts";

/** A wrap that relays keep, and one that they only pass on to whoever is listening. */
export const KEPT = 1059;
export const PASSING = 21059;

/** The text, or why it isn't one for this reader: made for another, or not by whom it names, or see `Decrypted`. */
export type Opened = Decrypted | { readonly trouble: "not-mine" | "forged" };

/**
 * Wraps a text for one key. `time` is what the outside world has as the time now, in seconds. The text is JSON, so
 * spaces behind it mean nothing: they bring small texts to one size. Throws for a text that `encrypt` doesn't take, and
 * for a reader that isn't a key.
 */
export function wrap(
  text: string,
  reader: string,
  time: number,
  kind: typeof KEPT | typeof PASSING,
  random = CHANCE,
): NostrEvent {
  // A new key each time: a relay can't tell which wraps come from the same person.
  const once = schnorr.utils.randomSecretKey();
  const isKept = kind === KEPT;
  const spaces = isKept ? Math.max(0, SMALLEST_TEXT - Buffer.byteLength(text)) : 0;
  return sign(
    {
      kind,
      // Relays throw away a passing one that's older than a minute, so its time is the one given.
      created_at: isKept ? time - Math.floor(random() * AS_OLD_AS) : time,
      tags: [["p", reader]],
      content: encrypt(text + " ".repeat(spaces), sharedKey(once, reader)),
    },
    once,
  );
}

/** Whether anything can be wrapped for a key. About half of all 32 bytes are no point on the curve, so no key either. */
export function canRead(key: string): boolean {
  try {
    schnorr.utils.lift_x(BigInt(`0x${key}`));
    return true;
  } catch {
    return false;
  }
}

/** Without the spaces behind it. Not with a regular expression: those can take very long for the wrong text. */
function withoutSpaces(text: string): string {
  let end = text.length;
  while (text[end - 1] === " ") end -= 1;
  return text.slice(0, end);
}

/** Opens a wrap that a relay handed out for this reader. Whatever is wrong with it, this doesn't throw. */
export function open(event: NostrEvent, secret: Uint8Array, me: string): Opened {
  const isWrap = event.kind === KEPT || event.kind === PASSING;
  if (!isWrap || !event.tags.some(([name, key]) => name === "p" && key === me)) return { trouble: "not-mine" };
  // The signature first, as NIP-44 says. Without it a relay could put rubbish under a real wrap's id.
  if (!isGenuine(event)) return { trouble: "forged" };
  const opened = decrypt(event.content, sharedKey(secret, event.pubkey));
  return "text" in opened ? { text: withoutSpaces(opened.text) } : opened;
}

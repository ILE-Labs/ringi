// A Nostr event: https://github.com/nostr-protocol/nips/blob/master/01.md. Everything that goes over a relay is one.

import { schnorr } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";

export interface NostrEvent {
  /** The hash of all but the signature. */
  readonly id: string;
  /** The key that signed it. */
  readonly pubkey: string;
  /** In seconds. Whoever signs can write any time here. */
  readonly created_at: number;
  readonly kind: number;
  readonly tags: readonly (readonly string[])[];
  readonly content: string;
  readonly sig: string;
}

const isHex = (value: unknown, digits: number): value is string =>
  typeof value === "string" && value.length === digits && !/[^0-9a-f]/.test(value);

/** Whether this can be a public key, or an event's id: 32 bytes, written as Nostr writes them. */
export const isKey = (value: unknown): value is string => isHex(value, 64);

/**
 * Whether anybody can have this key. About half of all 32 bytes are no point on the curve: nobody can sign with one of
 * these, and nothing can be encrypted for it.
 */
export function canRead(key: string): boolean {
  try {
    schnorr.utils.lift_x(BigInt(`0x${key}`));
    return true;
  } catch {
    return false;
  }
}

const isWhole = (value: unknown, most: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most;

const isTags = (value: unknown): value is readonly (readonly string[])[] =>
  Array.isArray(value) &&
  value.every((tag: unknown) => Array.isArray(tag) && tag.every((part: unknown) => typeof part === "string"));

/** An event as anybody may have sent it, or nothing if it doesn't have the form of one. Nothing in it is checked yet. */
export function readEvent(value: unknown): NostrEvent | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { id, pubkey, created_at, kind, tags, content, sig } = value as Partial<Record<keyof NostrEvent, unknown>>;
  if (
    !isKey(id) ||
    !isKey(pubkey) ||
    !isWhole(created_at, Number.MAX_SAFE_INTEGER) ||
    !isWhole(kind, 65_535) ||
    !isTags(tags) ||
    typeof content !== "string" ||
    !isHex(sig, 128)
  ) {
    return undefined;
  }
  return { id, pubkey, created_at, kind, tags, content, sig };
}

function idOf(event: Omit<NostrEvent, "id" | "sig">): Uint8Array {
  const { pubkey, created_at, kind, tags, content } = event;
  return sha256(Buffer.from(JSON.stringify([0, pubkey, created_at, kind, tags, content])));
}

/** Whether the id is the event's own, and the key named in it has signed that. */
export function isGenuine(event: NostrEvent): boolean {
  const id = idOf(event);
  return (
    Buffer.from(id).toString("hex") === event.id &&
    schnorr.verify(Buffer.from(event.sig, "hex"), id, Buffer.from(event.pubkey, "hex"))
  );
}

export const publicKeyOf = (secret: Uint8Array): string => Buffer.from(schnorr.getPublicKey(secret)).toString("hex");

/** Makes an event, and signs it. */
export function sign(
  event: Pick<NostrEvent, "created_at" | "kind" | "tags" | "content">,
  secret: Uint8Array,
): NostrEvent {
  const { created_at, kind, tags, content } = event;
  const unsigned = { pubkey: publicKeyOf(secret), created_at, kind, tags, content };
  const id = idOf(unsigned);
  return {
    id: Buffer.from(id).toString("hex"),
    ...unsigned,
    sig: Buffer.from(schnorr.sign(id, secret)).toString("hex"),
  };
}

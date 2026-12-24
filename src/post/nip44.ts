// One text, encrypted from one key to another: version 2 of https://github.com/nostr-protocol/nips/blob/master/44.md.
// The curve and the hashes come from the libraries that the engine has, the cipher from Node itself.

import { createCipheriv, getCiphers, randomBytes, timingSafeEqual } from "node:crypto";

import { secp256k1 } from "@noble/curves/secp256k1.js";
import { expand, extract } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";

import { MOST_TEXT } from "./limits.ts";

const VERSION = 2;
const NONCE = 32;
const MAC = 32;
/** Both sides of the encrypted part: the version and the nonce before it, the authentication code behind it. */
const FRAME = 1 + NONCE + MAC;
/** The length of the text, in two bytes. There's a longer form for texts of 65,536 bytes and more: none is that long. */
const LENGTH = 2;

/** The text, or why there is none: it was encrypted in another version's way, or it's damaged or rubbish. */
export type Decrypted = { readonly text: string } | { readonly trouble: "unknown-version" | "unreadable" };

const UNKNOWN_VERSION: Decrypted = { trouble: "unknown-version" };
const UNREADABLE: Decrypted = { trouble: "unreadable" };

/** Whether this computer's Node can do it. Some are built without the cipher, and then no message could be read. */
export const canEncrypt = (): boolean => getCiphers().includes("chacha20");

/**
 * The key that two people share: each works it out from their own secret key and the other's public one. Throws if one
 * of them isn't a key.
 */
export function sharedKey(secret: Uint8Array, theirs: string): Uint8Array {
  const point = secp256k1.getSharedSecret(secret, Buffer.from(`02${theirs}`, "hex"));
  return extract(sha256, point.subarray(1), Buffer.from("nip44-v2"));
}

/** How long a text of this many bytes is made, so that its exact length isn't seen: about an eighth longer at most. */
export function paddedLength(size: number): number {
  if (size <= 32) return 32;
  const power = 2 ** (Math.floor(Math.log2(size - 1)) + 1);
  const step = power <= 256 ? 32 : power / 8;
  return step * Math.ceil(size / step);
}

/** The keys for one message: the cipher's, its nonce, and the one for the authentication code. */
export function messageKeys(shared: Uint8Array, nonce: Uint8Array) {
  const keys = expand(sha256, shared, nonce, 76);
  return { cipher: keys.subarray(0, 32), nonce: keys.subarray(32, 44), code: keys.subarray(44, 76) };
}

/** ChaCha20 as in RFC 8439, counted from 0. OpenSSL takes the counter in the four bytes before the nonce. */
function chacha20(key: Uint8Array, nonce: Uint8Array, data: Uint8Array): Buffer {
  const cipher = createCipheriv("chacha20", key, Buffer.concat([Buffer.alloc(4), nonce]));
  return Buffer.concat([cipher.update(data), cipher.final()]);
}

/** Encrypts a text of 1 to `most` bytes that has no halves of characters. `nonce` is for the official test vectors. */
export function encrypt(
  text: string,
  shared: Uint8Array,
  nonce: Uint8Array = randomBytes(NONCE),
  most = MOST_TEXT,
): string {
  const bytes = Buffer.from(text);
  if (bytes.length === 0 || bytes.length > most || !text.isWellFormed()) throw new RangeError("no text to encrypt");
  const padded = Buffer.alloc(LENGTH + paddedLength(bytes.length));
  padded.writeUInt16BE(bytes.length);
  bytes.copy(padded, LENGTH);
  const keys = messageKeys(shared, nonce);
  const sealed = Buffer.concat([nonce, chacha20(keys.cipher, keys.nonce, padded)]);
  return Buffer.concat([Buffer.of(VERSION), sealed, hmac(sha256, keys.code, sealed)]).toString("base64");
}

/** The largest payload for a text of this many bytes, in characters. */
const largest = (most: number): number => 4 * Math.ceil((FRAME + LENGTH + paddedLength(most)) / 3);

/** Decrypts what `encrypt` made, whoever sent it. The caller has checked the signature over it before. */
export function decrypt(payload: string, shared: Uint8Array, most = MOST_TEXT): Decrypted {
  if (payload.startsWith("#")) return UNKNOWN_VERSION;
  // Before anything is copied or worked out: a payload may be as large as a message from a relay.
  if (payload.length > largest(most)) return UNREADABLE;
  const bytes = Buffer.from(payload, "base64");
  // Node skips what isn't base64. Written back, only the right form is the same.
  if (bytes.length < FRAME + LENGTH + 32 || bytes.toString("base64") !== payload) return UNREADABLE;
  if (bytes[0] !== VERSION) return UNKNOWN_VERSION;

  const sealed = bytes.subarray(1, -MAC);
  const keys = messageKeys(shared, sealed.subarray(0, NONCE));
  if (!timingSafeEqual(hmac(sha256, keys.code, sealed), bytes.subarray(-MAC))) return UNREADABLE;
  const padded = chacha20(keys.cipher, keys.nonce, sealed.subarray(NONCE));
  const size = padded.readUInt16BE();
  if (size === 0 || padded.length !== LENGTH + paddedLength(size)) return UNREADABLE;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    return { text: text.decode(padded.subarray(LENGTH, LENGTH + size)) };
  } catch {
    return UNREADABLE;
  }
}

// The encryption between two keys, against the test vectors that NIP-44 names, and against damaged and hostile payloads.

import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";

import { publicKeyOf } from "../src/nostr/event.ts";
import { MOST_TEXT } from "../src/post/limits.ts";
import { canEncrypt, decrypt, encrypt, messageKeys, paddedLength, sharedKey } from "../src/post/nip44.ts";

interface Pair {
  readonly sec1: string;
  readonly sec2: string;
  readonly conversation_key: string;
  readonly nonce: string;
  readonly plaintext: string;
  readonly payload: string;
}
interface Vectors {
  readonly valid: {
    readonly get_conversation_key: readonly { sec1: string; pub2: string; conversation_key: string }[];
    readonly get_message_keys: {
      readonly conversation_key: string;
      readonly keys: readonly { nonce: string; chacha_key: string; chacha_nonce: string; hmac_key: string }[];
    };
    readonly calc_padded_len: readonly (readonly [number, number])[];
    readonly encrypt_decrypt: readonly Pair[];
    readonly encrypt_decrypt_long_msg: readonly {
      readonly conversation_key: string;
      readonly nonce: string;
      readonly pattern: string;
      readonly repeat: number;
      readonly plaintext_sha256: string;
      readonly payload_sha256: string;
    }[];
  };
  readonly invalid: {
    readonly encrypt_msg_lengths: readonly number[];
    readonly get_conversation_key: readonly { sec1: string; pub2: string; note: string }[];
    readonly decrypt: readonly { conversation_key: string; payload: string; note: string }[];
  };
}

const FILE = readFileSync(new URL("post/nip44.vectors.json", import.meta.url));
const { valid, invalid } = (JSON.parse(FILE.toString()) as { v2: Vectors }).v2;

const bytes = (hex: string) => Buffer.from(hex, "hex");
const hex = (of: Uint8Array) => Buffer.from(of).toString("hex");
const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");
const KEY = sharedKey(randomBytes(32), publicKeyOf(randomBytes(32)));

test("the vectors are the ones that NIP-44 names", () => {
  // The hash stands in the specification, and in https://github.com/paulmillr/nip44, where the file is from.
  assert.equal(hashOf(FILE.toString()), "269ed0f69e4c192512cc779e78c555090cebc7c785b609e338a62afc3ce25040");
});

test("the official vectors: keys", () => {
  assert.ok(canEncrypt());
  for (const { sec1, pub2, conversation_key } of valid.get_conversation_key) {
    assert.equal(hex(sharedKey(bytes(sec1), pub2)), conversation_key);
  }
  for (const { sec1, pub2, note } of invalid.get_conversation_key) {
    assert.throws(() => sharedKey(bytes(sec1), pub2), note);
  }
  const { conversation_key, keys } = valid.get_message_keys;
  for (const { nonce, chacha_key, chacha_nonce, hmac_key } of keys) {
    const made = messageKeys(bytes(conversation_key), bytes(nonce));
    assert.deepEqual(
      [hex(made.cipher), hex(made.nonce), hex(made.code)],
      [chacha_key, chacha_nonce, hmac_key],
    );
  }
});

test("the official vectors: texts, there and back", () => {
  for (const [size, padded] of valid.calc_padded_len) assert.equal(paddedLength(size), padded);
  for (const { sec1, sec2, conversation_key, nonce, plaintext, payload } of valid.encrypt_decrypt) {
    const there = sharedKey(bytes(sec1), publicKeyOf(bytes(sec2)));
    const back = sharedKey(bytes(sec2), publicKeyOf(bytes(sec1)));
    assert.deepEqual([hex(there), hex(back)], [conversation_key, conversation_key]);
    assert.equal(encrypt(plaintext, there, bytes(nonce)), payload);
    assert.deepEqual(decrypt(payload, back), { text: plaintext });
  }
  for (const { conversation_key, nonce, pattern, repeat, ...hashes } of valid.encrypt_decrypt_long_msg) {
    const text = pattern.repeat(repeat);
    assert.equal(hashOf(text), hashes.plaintext_sha256);
    const payload = encrypt(text, bytes(conversation_key), bytes(nonce), 65_535);
    assert.equal(hashOf(payload), hashes.payload_sha256);
    assert.deepEqual(decrypt(payload, bytes(conversation_key), 65_535), { text });
  }
});

test("the official vectors: what must be refused", () => {
  for (const size of invalid.encrypt_msg_lengths) {
    assert.throws(() => encrypt("a".repeat(size), KEY), RangeError, String(size));
  }
  for (const { conversation_key, payload, note } of invalid.decrypt) {
    const trouble = note.startsWith("unknown encryption version") ? "unknown-version" : "unreadable";
    assert.deepEqual(decrypt(payload, bytes(conversation_key)), { trouble }, note);
  }
});

test("a text has 40,960 bytes at most, and nothing larger is even decoded", (t) => {
  const most = "ä".repeat(MOST_TEXT / 2);
  const payload = encrypt(most, KEY);
  assert.equal(payload.length, 54_704);
  assert.deepEqual(decrypt(payload, KEY), { text: most });
  assert.throws(() => encrypt(`${most}a`, KEY), RangeError);

  const larger = encrypt(`${most}a`, KEY, randomBytes(32), 65_535);
  const decoded = t.mock.method(Buffer, "from");
  assert.deepEqual(decrypt(larger, KEY), { trouble: "unreadable" });
  assert.equal(decoded.mock.callCount(), 0);
});

test("one changed character, and nothing of the text is given out", () => {
  const payload = encrypt("a refusal, or a signature", KEY);
  for (let at = 0; at < payload.length; at += 1) {
    for (const other of ["A", "f", "=", "-", " ", "\n", "ä", ""]) {
      if (payload[at] === other) continue;
      assert.ok("trouble" in decrypt(payload.slice(0, at) + other + payload.slice(at + 1), KEY), `${at}: ${other}`);
    }
  }
  assert.deepEqual(decrypt(payload, sharedKey(randomBytes(32), publicKeyOf(randomBytes(32)))), {
    trouble: "unreadable",
  });
});

/** Encrypts any bytes as if they were a padded text, with the right authentication code. */
function seal(padded: Buffer): string {
  const nonce = randomBytes(32);
  const keys = messageKeys(KEY, nonce);
  const cipher = createCipheriv("chacha20", keys.cipher, Buffer.concat([Buffer.alloc(4), keys.nonce]));
  const sealed = Buffer.concat([nonce, cipher.update(padded)]);
  return Buffer.concat([Buffer.of(2), sealed, hmac(sha256, keys.code, sealed)]).toString("base64");
}

test("what's inside has to have the right form too: whoever knows my key can encrypt anything", () => {
  const padded = (size: number, text: string | Buffer, length: number) => {
    const all = Buffer.alloc(length);
    all.writeUInt16BE(size);
    all.set(Buffer.from(text), 2);
    return all;
  };
  assert.deepEqual(decrypt(seal(padded(3, "abc", 34)), KEY), { text: "abc" });
  for (const [what, inside] of [
    ["no text", padded(0, "", 34)],
    ["a length that isn't there", padded(500, "abc", 34)],
    ["too much behind it", padded(3, "abc", 66)],
    ["the form for texts of 65,536 bytes and more", padded(0, Buffer.from("00000003616263", "hex"), 38)],
    ["halves of characters", padded(2, Buffer.from("c328", "hex"), 34)],
    ["half a surrogate", padded(3, Buffer.from("eda080", "hex"), 34)],
  ] as const) {
    assert.deepEqual(decrypt(seal(inside), KEY), { trouble: "unreadable" }, what);
  }
  // A mark that decoders like to swallow stays: the text is exactly the one that was signed.
  assert.deepEqual(decrypt(encrypt("\ufeff{}", KEY), KEY), { text: "\ufeff{}" });
  assert.throws(() => encrypt("half a character \ud800", KEY), RangeError);
});

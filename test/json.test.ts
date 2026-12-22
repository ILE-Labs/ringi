import assert from "node:assert/strict";
import { test } from "node:test";

import { Refused } from "../src/engine/checks.ts";
import {
  bytesOf,
  canonicalText,
  readCanonical,
  textOf,
  type JsonValue,
} from "../src/engine/json.ts";
import { INDEX, fileOf } from "./vectors.ts";

const read = (file: Uint8Array): JsonValue => readCanonical(textOf(file));

/** The check that refuses a file, or null when it's canonical. */
function refusal(file: string | Uint8Array): string | null {
  try {
    read(typeof file === "string" ? bytesOf(file) : file);
    return null;
  } catch (error) {
    if (error instanceof Refused) return error.check;
    throw error;
  }
}

const refusedAs = (check: string | null, texts: readonly string[]) => {
  for (const text of texts) {
    assert.equal(refusal(text), check, JSON.stringify(text.slice(0, 80)));
  }
};

test("every file of the vectors is canonical, and is written back byte for byte", () => {
  let count = 0;
  for (const vector of INDEX) {
    for (const name of Object.keys(vector.files)) {
      const file = fileOf(vector, name);
      assert.deepEqual(bytesOf(canonicalText(read(file))), file);
      count += 1;
    }
  }
  assert.equal(count, 309);
});

test("values of the domain are read as they are", () => {
  assert.deepEqual(
    readCanonical('{"a":[1,"0x",null,true,false,{},[]],"b":-9007199254740991}'),
    new Map<string, JsonValue>([
      ["a", [1, "0x", null, true, false, new Map(), []]],
      ["b", -9007199254740991],
    ]),
  );
  refusedAs(null, ["0", '""', "null", "[]", "{}", "[0,-1,9007199254740991]"]);
});

test("text that isn't JSON is refused", () => {
  refusedAs("canonical.json", [
    ..."{[]}\"-,:' ",
    "",
    "\n",
    "nul",
    "nulll",
    "True",
    "undefined",
    "[",
    "[1",
    "[1,",
    "[1,]",
    "[,1]",
    "[1 2]",
    "[1}",
    '{"a"',
    '{"a":',
    '{"a":1',
    '{"a":1,}',
    '{"a":1]',
    '{"a" 1}',
    '{"a",1}',
    "{a:1}",
    "{'a':1}",
    '{xa":1}',
    '{"a":1,xb":2}',
    "{1:1}",
    "{,}",
    "[] []",
    "{}x",
    '"a',
    '"\\"',
    '"\\x41"',
    '"\\u004"',
    '"\\u00 1"',
    '"\\u+041"',
    '"\\u 041"',
    '"a\nb"',
    '"\t"',
    '"\0"',
    "/**/1",
    "\v1",
    "\f1",
  ]);
});

test("numbers with a fraction or an exponent, and what isn't a JSON number, are refused", () => {
  refusedAs("canonical.json", [
    "1.0",
    "1.",
    ".5",
    "1e2",
    "1E2",
    "0e0",
    "-0.0",
    "1e400",
    "01",
    "-01",
    "00",
    "+1",
    "-",
    "--1",
    "0x1",
    "1_0",
    "1n",
    "NaN",
    "Infinity",
    "-Infinity",
  ]);
});

test("integers of 2^53 and more are refused, however many digits they have", () => {
  refusedAs(null, ["9007199254740991", "-9007199254740991"]);
  refusedAs("canonical.json", [
    "9007199254740992",
    "-9007199254740992",
    "9007199254740993",
    "10000000000000000",
    "99999999999999999999",
    "9".repeat(5000),
    `[-${"1".repeat(1_000_000)}]`,
  ]);
});

test("a repeated key is refused, however it's written and wherever it is", () => {
  refusedAs("canonical.json", [
    '{"a":1,"a":1}',
    '{"a":1,"b":2,"a":3}',
    '{"b":1,"a":2,"b":3}',
    '{"a":1,"\\u0061":2}',
    '[{"x":{"":0,"":0}}]',
    '{"__proto__":1,"__proto__":2}',
  ]);
  refusedAs(null, ['{"a":{"a":{"a":1}},"b":[{"a":1},{"a":1}]}']);
});

test("a key that names something in JavaScript is a key like any other", () => {
  for (const key of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    const value = readCanonical(`{"${key}":{"polluted":1}}`);
    assert.deepEqual(value, new Map([[key, new Map([["polluted", 1]])]]));
  }
  assert.equal("polluted" in {}, false);
});

test("anything outside ASCII is refused, as bytes and as an escape", () => {
  const utf8 = new TextEncoder();
  for (const text of ['"\u00e9"', '"\u{1f600}"', "\ufeff{}", '{"\u0430":1}']) {
    assert.equal(refusal(utf8.encode(text)), "canonical.json", text);
  }
  for (const bytes of [[0x22, 0xff, 0x22], [0x80], [0xed, 0xa0, 0x80]]) {
    assert.equal(refusal(Uint8Array.from(bytes)), "canonical.json");
  }
  refusedAs("canonical.json", [
    '"\\u0080"',
    '"\\u00e9"',
    '"\\ud800"',
    '"\\udc00"',
    '"\\ud83d\\ude00"',
    '{"\\ud800":1}',
  ]);
});

test("a value in another form than the canonical one is refused as that", () => {
  refusedAs("canonical.form", [
    '{"a":1}\n',
    ' {"a":1}',
    "\r\n0",
    "[1, 2]",
    "[ ]",
    "{ }",
    '{"a": 1}',
    '{"b":1,"a":2}',
    '{"a":1,"B":2}',
    "-0",
    "[-0]",
    '"\\u0041"',
    '"\\/"',
    '"\\u000A"',
    '"\\u000a"',
    '"\\u001F"',
    '"\\u007f"',
  ]);
  refusedAs(null, ['"\\n"', '"\\u001f"', '"\x7f"', '"\\"\\\\/"', '{"B":1,"a":2}']);
});

test("what isn't JSON comes before what isn't canonical, wherever each is", () => {
  refusedAs("canonical.json", [' {"a":1.5}', '{"b":0,"a":0,"b":0}', "[ 1,"]);
});

test("strings and keys are written as RFC 8785 says", () => {
  assert.equal(
    canonicalText('"\\/\b\t\n\f\r\0\x1f\x7f'),
    '"\\"\\\\/\\b\\t\\n\\f\\r\\u0000\\u001f\x7f"',
  );
  assert.equal(
    canonicalText(new Map([...'_Z0a"'].map((key, i) => [key, i]))),
    '{"\\"":4,"0":2,"Z":1,"_":0,"a":3}',
  );
});

test("arrays and objects are read 64 deep, and no deeper", () => {
  const nested = (depth: number) => [
    "[".repeat(depth) + "]".repeat(depth),
    '{"a":'.repeat(depth) + "0" + "}".repeat(depth),
    '[{"a":'.repeat(depth / 2) + (depth % 2 ? "{}" : "0") + "}]".repeat(depth / 2),
  ];
  for (const text of nested(64)) {
    assert.equal(refusal(text), null);
    assert.equal(refusal(text.slice(0, -1)), "canonical.json");
    assert.equal(refusal(`${text} `), "canonical.form");
  }
  refusedAs("canonical.json", [...nested(65), ...nested(65).map((text) => ` ${text}`)]);
  refusedAs("canonical.json", nested(200_000));
  // Only what's inside one another counts, not how many there are.
  assert.equal(refusal(`[${"[[]],".repeat(100)}[]]`), null);
});

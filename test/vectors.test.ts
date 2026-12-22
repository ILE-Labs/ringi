import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { INDEX, fileOf, namesOf } from "./vectors.ts";

test("the vectors are complete and unchanged", () => {
  assert.equal(INDEX.length, 58);
  for (const vector of INDEX) {
    assert.deepEqual(namesOf(vector), Object.keys(vector.files).sort());
    for (const [name, digest] of Object.entries(vector.files)) {
      const found = createHash("sha256")
        .update(fileOf(vector, name))
        .digest("hex");
      assert.equal(found, digest, `${vector.id}/${name}`);
    }
  }
});

// A test that never gives its turn back. For `limit.test.ts`.
import { test } from "node:test";

test("a loop without an end", () => {
  for (;;);
});

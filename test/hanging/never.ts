// A test that waits for what never comes. For `limit.test.ts`.
import { test } from "node:test";

test("no answer ever comes", async () => {
  setInterval(() => {}, 1000);
  await new Promise(() => {});
});

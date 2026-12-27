// A test that passes and leaves something open. For `limit.test.ts`.
import { test } from "node:test";

test("something stays open", () => void setInterval(() => {}, 1000));

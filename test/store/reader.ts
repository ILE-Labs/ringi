// Run by store-size.test.ts as a program of its own: it opens a group's folder, and says what that has cost.

import { openStore } from "../../src/store/index.ts";
import { read } from "./items.ts";

const [data = "", group = ""] = process.argv.slice(2);
/** The most memory that this program has had so far, in MB. */
const most = (): number => process.resourceUsage().maxRSS / 1024;
const own = most();
const before = process.cpuUsage();
const start = performance.now();
const store = await openStore(data, group, read);
const ms = performance.now() - start;
const { user, system } = process.cpuUsage(before);
if (store.outcome === "can't") throw new Error(store.reason);
const { items, damage } = store;
console.log(JSON.stringify({ items: items.size, damage, ms, cpu: (user + system) / 1000, own, most: most() }));

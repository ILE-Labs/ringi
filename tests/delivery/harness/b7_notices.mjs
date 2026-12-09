// G-08: the same claim/jitter/settle dedupe, applied to the one-off notices "ready" (the M-th signature arrived) and "dead" (an input was spent elsewhere).
// Difference from reminders: every open wallet detects the event at about the same moment, not when it happens to be opened.
//   ready: all open wallets see the M-th signature within the relay delay (spread 2 s).
//   dead : open wallets poll the node every 60 s at random phase (spread 60 s); wallets that open later detect it at open (spread up to 1 h).
// Policies: none (every detecting wallet posts), marker+jitter 1-5 s (prompt), marker+jitter 10-60 s, and each with the 6 s settle window.
import { run } from "./b7_sim.mjs"; import { saveRaw, stamp } from "./lib/util.js";
const TR = +(process.env.TRIALS || 20000), rows = [];
const pol = [["none", "none", 0, 0], ["marker + jitter 1-5 s", "jitter", 1, 5], ["marker + jitter 1-5 s + 6 s settle", "settle", 1, 5], ["marker + jitter 10-60 s + 6 s settle", "settle", 10, 60]];
const events = [["ready (all open wallets detect within 2 s)", 2], ["dead, wallets open and polling (spread 60 s)", 60], ["dead, wallets opening over 1 h", 3600]];
for (const N of [5, 15]) for (const [ev, W] of events) for (const [lname, L] of [["relay delay 0.5 s", 0.5], ["relay delay 3 s", 3]]) for (const [vn, v] of [["connected", 1], ["offline from each other", 0]]) for (const [pn, p, a, b] of pol) {
  if (p === "none" && (v !== 1 || L !== 0.5)) continue; const r = run({ N, W, L, v, jmin: a, jmax: b, policy: p }, TR, 21); rows.push({ N, event: ev, delay: lname, links: vn, policy: pn, trials: TR, pDuplicate: r.pDuplicate, meanPosts: 1 + r.meanExtraPosts, pNoPost: r.pMissed, maxPosts: r.maxPosts }); }
saveRaw("b7-notices-sim.json", { ts: stamp(), node: process.version, trials: TR, rows });
const f = (x) => (x * 100).toFixed(2) + "%"; for (const r of rows) console.log(r.N, "|", r.event, "|", r.delay, "|", r.links, "|", r.policy, "|dup", f(r.pDuplicate), "mean posts", r.meanPosts.toFixed(2), "max", r.maxPosts, "none", f(r.pNoPost));

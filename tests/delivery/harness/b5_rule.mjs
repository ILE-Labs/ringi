// B5: when are funds stuck? Enumerates every set of lost keys for the multisig rule of secp256k1_blake160_multisig_all:
// a spend needs M signatures from distinct members, and the first R members (require_first_n) must all be among them.
import { saveRaw } from "./lib/util.js";
function stuck(N, M, R, lostMask) { const avail = []; for (let i = 0; i < N; i++) if (!(lostMask >> i & 1)) avail.push(i); if (avail.length < M) return true; for (let i = 0; i < R; i++) if (lostMask >> i & 1) return true; return false; }
const rows = [];
for (const [N, M, R] of [[3, 2, 0], [5, 3, 0], [5, 3, 1], [5, 3, 3], [15, 9, 0], [15, 9, 1], [12, 7, 0]]) {
  const byK = {}; for (let m = 0; m < 1 << N; m++) { let k = 0; for (let i = 0; i < N; i++) k += m >> i & 1; byK[k] ??= { sets: 0, stuck: 0 }; byK[k].sets++; if (stuck(N, M, R, m)) byK[k].stuck++; }
  const firstStuck = Object.entries(byK).find(([, v]) => v.stuck > 0)[0], allStuck = Object.entries(byK).find(([, v]) => v.stuck === v.sets)[0];
  rows.push({ N, M, R, safeUpTo: `any ${firstStuck - 1} keys lost`, someSetsStuckFrom: +firstStuck, everySetStuckFrom: +allStuck, byLostCount: Object.fromEntries(Object.entries(byK).map(([k, v]) => [k, `${v.stuck}/${v.sets}`])) });
}
console.table(rows.map(({ byLostCount, ...r }) => r)); saveRaw("b5-stuck-rule.json", rows);

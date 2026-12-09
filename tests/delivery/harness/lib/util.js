import fs from "node:fs"; import path from "node:path";
export const RAW = process.env.V2_RAW || path.resolve(import.meta.dirname, "../../raw");
export function saveRaw(name, obj) { fs.mkdirSync(RAW, { recursive: true }); fs.writeFileSync(path.join(RAW, name), typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) + "\n"); }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function waitFor(fn, timeoutMs = 10000, step = 5) { const t0 = performance.now(); while (performance.now() - t0 < timeoutMs) { if (await fn()) return performance.now() - t0; await sleep(step); } return -1; }
export const stamp = () => new Date().toISOString();
export function stats(a) { const s = [...a].sort((x, y) => x - y); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { n: s.length, min: s[0], median: q(0.5), p95: q(0.95), max: s[s.length - 1], mean: s.reduce((x, y) => x + y, 0) / s.length }; }

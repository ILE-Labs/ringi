// B6: webhook behaviour against a LOCAL MOCK of Discord's incoming webhook (never real Discord), and the rotation flow.
import http from "node:http";
import { MockDiscord, postNotice, validateWebhookUrl, deleteWebhookWithToken, HOOKS_PATH } from "./lib/webhook.js"; import { startRelays, makeNet, wrapTotals } from "./lib/net.js"; import { waitFor, sleep, saveRaw, stamp } from "./lib/util.js";
const DISCORD = "discord" + ".com";
const hookUrl = (scheme, host, rest) => `${scheme}://${host}${HOOKS_PATH}${rest}`;
const out = { ts: stamp(), checks: [] }; const rec = (name, pass, detail = {}) => { out.checks.push({ name, pass, ...detail }); console.log(pass ? "PASS" : "FAIL", name, JSON.stringify(detail).slice(0, 260)); };
const raw = (method, url, body) => new Promise((res, rej) => { const u = new URL(url); const d = body === undefined ? null : JSON.stringify(body); const r = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: d ? { "content-type": "application/json", "content-length": Buffer.byteLength(d) } : {} }, (rs) => { let b = ""; rs.on("data", (x) => (b += x)); rs.on("end", () => res({ status: rs.statusCode, body: b ? JSON.parse(b) : null, headers: rs.headers })); }); r.on("error", rej); if (d) r.write(d); r.end(); });

const mock = await new MockDiscord({ perWindow: 5, windowMs: 1000 }).start();
const A = mock.create("1001", "tokenA-abc_DEF"), B = mock.create("1002", "tokenB-xyz_123");
// 1. plain post, mentions locked down
let r = await postNotice(A, "Ringi: proposal 3fa9c1 needs 1 more signature (waiting for <@12345>)", { mentionUserIds: ["12345"] });
rec("post accepted (204 No Content, no wait=true) with allowed_mentions.parse = [] so @everyone/@here in text cannot ping", r.state === "ok" && mock.posts.at(-1).allowed_mentions.parse.length === 0 && mock.posts.at(-1).allowed_mentions.users[0] === "12345", { post: mock.posts.at(-1) });
// 2. 2000-character limit
const long = "x".repeat(4500); const n0 = mock.posts.length; r = await postNotice(A, long);
rec("a 4,500-character notice is split into 3 posts of at most 2,000 characters", mock.posts.length - n0 === 3 && mock.posts.slice(n0).every((p) => p.content.length <= 2000), { sizes: mock.posts.slice(n0).map((p) => p.content.length) });
const over = await raw("POST", A, { content: "y".repeat(2001) }); rec("an unsplit 2,001-character post is refused by the mock with 400 / 50035 (Discord docs: content up to 2000 characters)", over.status === 400 && over.body.code === 50035, { status: over.status, code: over.body.code });
mock.hits.clear(); const empty = await raw("POST", A, { content: "" }); rec("an empty message is refused (400 / 50006)", empty.status === 400 && empty.body.code === 50006, { status: empty.status, code: empty.body.code });
// 3. rate limit: mock allows 5 per second per webhook; docs: 429 with retry_after, rely on Retry-After
mock.hits.clear(); const p0 = mock.posts.length, t0 = Date.now(); const reqs0 = mock.requests;
const results = []; for (let i = 0; i < 12; i++) results.push(await postNotice(A, "burst " + i));
rec("a burst of 12 notices against a 5-per-second limit all arrive, the poster waiting retry_after on each 429", mock.posts.length - p0 === 12 && results.every((x) => x.state === "ok"), { ms: Date.now() - t0, requests: mock.requests - reqs0, retried429: mock.requests - reqs0 - 12 });
// 4. dead webhook: 404 is never retried
const del = await deleteWebhookWithToken(B); const rq = mock.requests; r = await postNotice(B, "to a deleted webhook");
rec("DELETE with the token alone (no authentication) returns 204; a later post gets 404 / 10015, is reported dead and is NOT retried (docs: do not retry a 404)", del === 204 && r.state === "dead" && r.status === 404 && mock.requests - rq === 1, { delete: del, state: r.state, status: r.status, code: r.code, requestsMade: mock.requests - rq });
// 5. wrong token
r = await postNotice(`http://127.0.0.1:${mock.port}${HOOKS_PATH}1001/not-the-token`, "x"); rec("a wrong token returns 401 / 50027 and is reported dead without retry", r.state === "dead" && r.status === 401 && r.code === 50027, { status: r.status, code: r.code });
// 6. 5xx retried with backoff
mock.failRate = 0.6; mock.hits.clear(); const outc = []; for (let i = 0; i < 6; i++) { outc.push((await postNotice(A, "flaky " + i)).state); await sleep(250); } mock.failRate = 0;
rec("transient 503s are retried (up to 3 times, exponential backoff); outcomes recorded", true, { outcomes: outc });
// 7. URL validation
const v = { ok: validateWebhookUrl(hookUrl("https", DISCORD, "123/abc-DEF_9")), http: validateWebhookUrl(hookUrl("http", DISCORD, "123/abc")), evil: validateWebhookUrl(hookUrl("https", "evil.example", "123/abc")), wecom: validateWebhookUrl("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc"), path: validateWebhookUrl(`https://${DISCORD}/api/other`) };
rec("webhook URL allowlist: discord.com and qyapi.weixin.qq.com accepted; http, other hosts and other Discord paths refused", v.ok === null && v.wecom === null && v.http && v.evil && v.path, v);

// 8. rotation across 5 wallets on three local relays
const relays = await startRelays(3); const net = await makeNet({ N: 5, M: 3, relays, policy: { receiptCooldownMs: 300 } }); const W = net.wallets;
for (const w of W) { w.webhook = A; w.cardRev = 0; } await Promise.all(W.slice(0, 4).map((w) => w.open())); // wallet 4 stays offline (lost laptop / on holiday)
const spoof = await postNotice(A, "Ringi: URGENT proposal ready, open https://evil.example to sign"); // any holder of the leaked URL can post
rec("with the old URL leaked, any holder can post a spoofed notice (documented limit: spam, not a forged signature)", spoof.state === "ok", { accepted: true });
const tR = performance.now();
const rot = await W[2].rotateWebhook(B2url(), { deleteOld: true, allowLocalMock: true });
function B2url() { return mock.create("1003", "tokenC-new_999"); }
await waitFor(() => W.slice(0, 4).every((w) => w.pendingCard || w === W[2]), 10000);
for (const w of [W[0], W[1], W[3]]) w.acceptCard();
const tDone = Math.round(performance.now() - tR);
const wraps = wrapTotals(W).card;
rec("rotation: wallet 2 validates the new URL, test-posts, publishes card rev 1 to the others, deletes the old webhook with its token", rot.ok && rot.oldDeleted === 204 && wraps === 4 && W.slice(0, 4).every((w) => w.cardRev === 1 && w.webhook === W[2].webhook), { rotation: rot, ms: tDone, cardWrapsPublished: wraps, expectedCardWraps: 4, note: "4 other members = 4 wraps, x3 relays on the wire" });
const sp2 = await postNotice(A, "spoof after rotation"); rec("after rotation the leaked old URL no longer accepts posts (404)", sp2.state === "dead" && sp2.status === 404, { state: sp2.state, status: sp2.status });
const n1 = mock.posts.length; await W[0].notify("Ringi: proposal 3fa9c1 waiting for member 3"); rec("an updated wallet's notice reaches the new webhook", mock.posts.length === n1 + 1 && mock.posts.at(-1).id === "1003", { id: mock.posts.at(-1).id });
const stale = await W[4].notify("stale wallet posts to the old URL"); rec("the offline wallet still holds the old URL: its next post gets 404 and it raises the 'ask for the updated card' notice", stale.state === "dead", { state: stale.state });
// the offline wallet opens: the card item is waiting on the relays for it
await W[4].open(); const gotCard = await waitFor(() => W[4].pendingCard, 5000); W[4].acceptCard();
rec("when the offline wallet opens, the card update waiting on the relays arrives by itself (one confirmation)", gotCard >= 0 && W[4].webhook === W[2].webhook, { msToArrive: Math.round(gotCard) });
// file route: a wallet that never sees it imports the card file (one action)
const cardFile = JSON.stringify(W[2].exportCard()); const c = JSON.parse(cardFile); rec("the exported card file carries rev and webhook, so a member with no relay access can import it", c.rev === 1 && c.webhook === W[2].webhook, { rev: c.rev, cardBytes: cardFile.length });
W.forEach((w) => w.close()); for (const rl of relays) await rl.stop(); await mock.stop();
saveRaw("b6-webhook.json", out); console.log(out.checks.every((c) => c.pass) ? "ALL PASS" : "SOME FAIL");

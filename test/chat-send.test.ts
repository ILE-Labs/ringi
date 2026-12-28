// One message on its way to a webhook: a mock chat on this computer takes it, by what Discord's documentation says.

import assert from "node:assert/strict";
import { createServer as createSecureServer } from "node:https";
import { createServer, type AddressInfo } from "node:net";
import { after, test } from "node:test";

import { webhookOf, type Webhook } from "../src/chat/discord.ts";
import { LIMITS } from "../src/chat/limits.ts";
import { senderTo, type Sent } from "../src/chat/send.ts";
import { NOBODYS, inTime } from "./chain/servers.ts";
import { numberOf, webhook } from "./chat/heard.ts";
import { closeAll, mockChat, says, type Behaviour, type MockChat } from "./chat/mock.ts";
import { HOUR, MINUTE, Play, SECOND } from "./chat/play.ts";

after(closeAll);

const HOOK = webhookOf(webhook()) as Webhook;
const [SILENT, UNSURE]: Sent[] = [{ outcome: "silent" }, { outcome: "unsure" }];
const MESSAGE = { content: `3f2a, “Hall”: Rui asked. <@${numberOf(0)}>, your turn.`, calls: [numberOf(0)] };
/** Long enough for any computer: whatever comes back before that isn't about time. */
const CALM = 10 * MINUTE;
const chatWith = (clock = () => 0): Promise<MockChat> => mockChat(new Map([[HOOK.id, HOOK.token]]), clock);
const sendTo = ({ at }: { readonly at: string }, milliseconds = CALM) => senderTo({ at, milliseconds })(HOOK, MESSAGE);

test("a message goes to Discord in the form that its documentation asks for, and calls only those whom it names", async () => {
  const chat = await chatWith();
  assert.deepEqual(await sendTo(chat), { outcome: "posted", rest: 0 });
  const [{ method, path, headers, body } = assert.fail()] = chat.came;
  assert.deepEqual([method, path], ["POST", `/api/v10/webhooks/${HOOK.id}/${HOOK.token}?wait=true`]);
  assert.deepEqual([headers["content-type"], headers["user-agent"], headers["cookie"]], ["application/json", "DiscordBot (https://github.com/ILE-Labs/ringi, 1)", undefined]);
  assert.deepEqual(JSON.parse(body), { content: MESSAGE.content, username: "Ringi", allowed_mentions: { parse: [], users: MESSAGE.calls }, flags: 4 });
  assert.deepEqual(chat.shown, [{ content: MESSAGE.content, username: "Ringi", mentions: MESSAGE.calls }]);
  // Letters beyond ASCII take more bytes than characters, and the text of a hostile member calls nobody.
  const content = `“${"ש".repeat(900)}” @everyone <@${numberOf(1)}> <@&${numberOf(2)}>`;
  assert.equal((await senderTo({ at: chat.at })(HOOK, { content, calls: [] })).outcome, "posted");
  assert.deepEqual(chat.shown[1], { content, username: "Ringi", mentions: [] });
});

test("each answer of the chat means one thing", async () => {
  const chat = await chatWith();
  const elsewhere = await chatWith();
  const posted = (rest: number): Sent => ({ outcome: "posted", rest });
  const wait = (rest: number): Sent => ({ outcome: "wait", rest });
  const each = (statuses: readonly number[], outcome: "gone" | "refused" | "silent" | "unsure", headers = {}) =>
    statuses.map((status): [Behaviour, Sent] => [says(status, headers), { outcome }]);
  const full = { message: "You are being rate limited.", retry_after: 64.57, global: false };
  const last = { "X-RateLimit-Remaining": "0" };
  const answers: [Behaviour, Sent][] = [
    [says(200, { "X-RateLimit-Remaining": "4", "X-RateLimit-Reset-After": "1.5" }), posted(0)],
    [says(200, { ...last, "X-RateLimit-Reset-After": "1.5" }), posted(1_500)],
    [says(200, last), posted(0)],
    [says(200, {}, "no JSON"), posted(0)],
    [says(204), posted(0)],
    [says(429, { "Retry-After": "65" }, full), wait(65_000)],
    [says(429, {}, full), wait(64_570)],
    [says(429, { "Retry-After": "3" }, "error code: 1015"), wait(3_000)],
    [says(429, {}, { ...full, retry_after: "soon" }), wait(LIMITS.rest)],
    [says(429, { "Retry-After": "-1" }, "null"), wait(LIMITS.rest)],
    [says(429, { "Retry-After": "" }, { ...full, retry_after: "" }), wait(LIMITS.rest)],
    [says(429, { "Retry-After": "9".repeat(400) }, full), wait(LIMITS.longest)],
    ...each([401, 404], "gone"),
    ...each([400, 403, 405, 413, 418], "refused"),
    ...each([301, 302, 303, 307, 308], "refused", { Location: `${elsewhere.at}/webhooks/${HOOK.id}/${HOOK.token}` }),
    ...each([500, 502, 503, 504], "silent"),
    ...each([201, 202], "unsure"),
  ];
  const found = [];
  for (const [behaviour] of answers) {
    chat.next.push(behaviour);
    found.push(await sendTo(chat));
  }
  assert.deepEqual(found, answers.map(([, sent]) => sent));
  assert.equal(chat.came.length, answers.length, "each message was sent once");
  assert.equal(elsewhere.came.length, 0, "nobody follows a redirect");
});

test("a webhook that Discord doesn't know is gone, and one message too many has to wait", async () => {
  const chat = await chatWith();
  const send = senderTo({ at: chat.at });
  assert.equal((await send({ ...HOOK, id: numberOf(98) }, MESSAGE)).outcome, "gone");
  assert.equal((await send({ ...HOOK, token: "another-one" }, MESSAGE)).outcome, "gone");
  assert.equal((await send(HOOK, { content: "a".repeat(2001), calls: [] })).outcome, "refused");
  const sent = [];
  for (let i = 0; i < 5; i += 1) sent.push(await send(HOOK, MESSAGE));
  assert.deepEqual(sent.map(({ outcome }) => outcome), ["posted", "posted", "posted", "posted", "wait"], "the one that was too long counts as well");
  assert.deepEqual(sent.slice(3), [{ outcome: "posted", rest: 2_000 }, { outcome: "wait", rest: 2_000 }]);
});

test("whatever a chat does, this comes back: it hangs, it breaks off, or nobody is there", async () => {
  const chat = await chatWith();
  const head = (response: Parameters<Behaviour>[0]) => response.writeHead(429, { "Content-Length": "100", "Retry-After": "5" });
  const back = (sent: Promise<Sent>, most = 30 * SECOND) => Promise.race([sent, new Promise((resolve) => void setTimeout(resolve, most, "it never came back").unref())]);
  // It hangs, before its answer or in the middle of it. Whoever has said "too much" hasn't taken the message.
  await inTime(async (_, times) => {
    const hangs = () => back(sendTo(chat, 300 * times), SECOND * times);
    chat.next.splice(0, Infinity, () => {}, (response) => void head(response).write("{"));
    assert.deepEqual([await hangs(), await hangs()], [UNSURE, SILENT]);
  });
  // It says more and more. How long to wait stands in the head of its answer.
  chat.next.push((response) => void response.writeHead(429, { "Retry-After": "5" }).write("a".repeat(2 * LIMITS.said)));
  assert.deepEqual(await sendTo(chat, 30 * SECOND), { outcome: "wait", rest: 5_000 });
  // It breaks off.
  chat.next.push((response) => void response.destroy(), (response) => void head(response).write("{", () => response.destroy()));
  assert.deepEqual([await back(sendTo(chat, MINUTE)), await back(sendTo(chat, MINUTE))], [UNSURE, SILENT]);
  // With the first line of its answer the message is in the chat, whatever comes after it.
  chat.next.push((response) => void response.writeHead(200, { "Content-Length": "100" }).write("{"));
  assert.deepEqual(await sendTo(chat), { outcome: "posted", rest: 0 });
  await chat.close();
  assert.deepEqual(await sendTo(chat), SILENT);
  // Somebody reads the message, and answers rubbish. Somebody else never shows who they are, so they get nothing to read.
  const rubbish = createServer((socket) => void socket.on("error", () => {}).once("data", () => socket.end("rubbish\r\n\r\n")));
  const deaf = createServer((socket) => void socket.on("error", () => {}).resume());
  for (const [server, protocol, most, sent] of [[rubbish, "http", CALM, UNSURE], [deaf, "https", 300, SILENT]] as const) {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    assert.deepEqual(await sendTo({ at: `${protocol}://127.0.0.1:${(server.address() as AddressInfo).port}` }, most), sent);
    await new Promise((resolve) => server.close(resolve));
  }
});

test("nobody gets a message who can't show that they're Discord, whatever this computer's settings say", async () => {
  let came = 0;
  const server = createSecureServer(NOBODYS, (_, response) => void ((came += 1), response.end()));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const at = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const before = process.env["NODE_TLS_REJECT_UNAUTHORIZED"];
  try {
    for (const setting of ["1", "0"]) {
      process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = setting;
      assert.deepEqual(await sendTo({ at }), SILENT);
    }
  } finally {
    if (before === undefined) delete process.env["NODE_TLS_REJECT_UNAUTHORIZED"];
    else process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = before;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  assert.equal(came, 0);
  for (const at of ["https://chat.example/api/v10", "http://discord.com/api/v10", "http://127.0.0.1.chat.example", "http://localhost"]) assert.throws(() => senderTo({ at }), TypeError, at);
});

test("many messages at once: Discord turns none of them away, and each one is in the chat once", async () => {
  const play = new Play();
  const { four: [, , , rui] } = play;
  const chat = await chatWith(() => play.now);
  rui.sends = senderTo({ at: chat.at });
  for (let i = 0; i < 17; i += 1) rui.ringi.asks({ purpose: `Chairs ${i}` });
  rui.open();
  await play.passes(2 * MINUTE);
  assert.equal(chat.shown.length, 17);
  assert.deepEqual(chat.shown.map(({ content }) => /Chairs \d+/.exec(content)?.[0]), Array.from({ length: 17 }, (_, i) => `Chairs ${i}`));
  assert.equal(chat.came.length, 17, "nothing was sent in vain");
  // Whoever doesn't know how much has been sent already is told to wait, and does.
  const { length } = chat.shown;
  rui.ringi.asks({ purpose: "Tables" });
  for (let i = 0; i < 5; i += 1) await sendTo(chat);
  await play.passes(0);
  assert.equal(chat.came.length, 17 + 5 + 1);
  await play.passes(30 * SECOND);
  assert.equal(chat.came.length, 17 + 5 + 2);
  assert.match(chat.shown.at(-1)?.content ?? "", /“Tables”/);
  assert.equal(chat.shown.length, length + 6);
});

test("a chat that says for an hour that it's broken gets the message soon after that, and once", async () => {
  const play = new Play();
  const chat = await chatWith(() => play.now);
  for (const home of play.homes) home.open().sends = senderTo({ at: chat.at });
  chat.next.push(...Array<Behaviour>(200).fill(says(503)));
  play.four[3].ringi.asks();
  await play.passes(HOUR);
  assert.ok(chat.next.length > 0 && chat.came.length > 40, `${chat.came.length} times in vain`);
  chat.next.length = 0;
  await play.passes(5 * MINUTE);
  assert.equal(chat.shown.length, 1);
  await play.passes(HOUR);
  assert.equal(chat.shown.length, 1);
});

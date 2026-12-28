// A chat on this computer in place of Discord's. It takes what their documentation says that they take, and answers in
// the same form. https://docs.discord.com/developers/resources/webhook#execute-webhook
// https://docs.discord.com/developers/topics/rate-limits

import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface Came {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}
/** What the group sees, and who gets a sound of it. */
export interface Shown {
  readonly content: string;
  readonly username: string;
  readonly mentions: readonly string[];
  /** Whose program said it, if each has an address of its own here: see `toldBy`. */
  readonly by?: string;
}
export type Behaviour = (response: ServerResponse, came: Came) => void;

export interface MockChat {
  /** Where the program sends its messages, instead of Discord. */
  readonly at: string;
  readonly came: Came[];
  readonly shown: Shown[];
  /** What it does with the next requests, instead of what's usual. */
  readonly next: Behaviour[];
  readonly close: () => Promise<void>;
}

/** The same chat at an address that says whose program it is. */
export const toldBy = ({ at }: Pick<MockChat, "at">, name: string): string => at.replace("/api/", `/${name}/api/`);

const standing = new Set<MockChat>();
export async function closeAll(): Promise<void> {
  await Promise.all([...standing].map((chat) => chat.close()));
  standing.clear();
}

export const says =
  (status: number, headers: Record<string, string> = {}, body: unknown = {}): Behaviour =>
  (response) =>
    void response.writeHead(status, { "Content-Type": "application/json", ...headers }).end(typeof body === "string" ? body : JSON.stringify(body));

/** So many messages in so many milliseconds. In December it was measured like this, and Discord may change it at any time. */
const [MANY, WHILE] = [5, 2_000];

/** `clock`: its limits go by this one. */
export async function mockChat(webhooks: ReadonlyMap<string, string>, clock: () => number): Promise<MockChat> {
  const [came, shown, next]: [Came[], Shown[], Behaviour[]] = [[], [], []];
  let window = { from: -Infinity, count: 0 };

  const usual: Behaviour = (response, one) => {
    const { method, path, headers, body } = one;
    const [, by, id = "", token = "", query] = /^(?:\/(\w+))?\/api\/v10\/webhooks\/(\d+)\/([\w-]+)(\?wait=true)?$/.exec(path) ?? [];
    const answer = (...all: Parameters<typeof says>): void => says(...all)(response, one);
    const invalid = (what: string): void => answer(400, {}, { message: "Invalid Form Body", code: 50035, errors: { [what]: {} } });
    // Whoever doesn't say which program they are gets no further than what stands before Discord's own servers.
    if (!/^DiscordBot \(https:\/\/\S+, [\d.]+\)/.test(headers["user-agent"] ?? "")) return void response.writeHead(403, { "Content-Type": "text/html" }).end("error code: 1010");
    if (method !== "POST") return answer(405, {}, { message: "405: Method Not Allowed", code: 0 });
    if (!webhooks.has(id)) return answer(404, {}, { message: "Unknown Webhook", code: 10015 });
    if (webhooks.get(id) !== token) return answer(401, {}, { message: "Invalid Webhook Token", code: 50027 });
    if (clock() - window.from >= WHILE) window = { from: clock(), count: 0 };
    const left = (window.from + WHILE - clock()) / 1000;
    const limits = (remaining: number) => ({ "X-RateLimit-Limit": `${MANY}`, "X-RateLimit-Remaining": `${remaining}`, "X-RateLimit-Reset-After": `${left}` });
    if (window.count === MANY) {
      const text = { message: "You are being rate limited.", retry_after: left, global: false };
      return answer(429, { ...limits(0), "Retry-After": `${Math.ceil(left)}`, "X-RateLimit-Scope": "user" }, text);
    }
    window.count += 1;
    if (headers["content-type"] !== "application/json") return invalid("_errors");
    const { content, username = "Captain Hook", allowed_mentions: { parse, users = [] } = { parse: ["everyone"] } } = JSON.parse(body);
    if (typeof content !== "string" || content === "") return answer(400, {}, { message: "Cannot send an empty message", code: 50006 });
    if (content.length > 2000) return invalid("content");
    if (/discord|clyde/i.test(username)) return invalid("username");
    if (!Array.isArray(parse) || users.length > 100 || (parse.includes("users") && users.length > 0)) return invalid("allowed_mentions");
    const named = [...content.matchAll(/<@!?(\d+)>/g)].map(([, number]) => number as string);
    const mentions = [...new Set(named)].filter((number) => parse.includes("users") || users.includes(number));
    if (parse.includes("everyone") && /@(everyone|here)/.test(content)) mentions.push("everyone");
    shown.push({ content, username, mentions, ...(by === undefined ? {} : { by }) });
    if (query === undefined) return void response.writeHead(204, limits(MANY - window.count)).end();
    answer(200, limits(MANY - window.count), { id: `${shown.length}`, type: 0, content, mentions });
  };

  const server = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on("error", () => {});
    request.on("data", (part: Buffer) => parts.push(part));
    request.on("end", () => {
      const each: Came = { method: request.method ?? "", path: request.url ?? "", headers: request.headers, body: Buffer.concat(parts).toString() };
      came.push(each);
      (next.shift() ?? usual)(response, each);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  const made: MockChat = { at: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v10`, came, shown, next, close };
  standing.add(made);
  return made;
}

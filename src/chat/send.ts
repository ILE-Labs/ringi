// Sends one message to a webhook: one request over HTTPS, to Discord and nobody else. Whatever becomes of it, this comes
// to an end in time, and nothing that it says or gives back holds the webhook's address, which is the group's secret.
// https://docs.discord.com/developers/resources/webhook#execute-webhook

import { request as plainRequest, type IncomingMessage } from "node:http";
import { request as secureRequest } from "node:https";

import type { Webhook } from "./discord.ts";
import { LIMITS } from "./limits.ts";

export interface Message {
  readonly content: string;
  /** The numbers of those whom it calls. Nobody else can be called, whatever the text says. */
  readonly calls: readonly string[];
}

export type Sent =
  /** It's in the chat. For so many milliseconds nothing more is taken. */
  | { readonly outcome: "posted"; readonly rest: number }
  /** It isn't, because it was too much at once: nothing more is taken for so many milliseconds. */
  | { readonly outcome: "wait"; readonly rest: number }
  /** There's no such webhook any more. */
  | { readonly outcome: "gone" }
  /** Discord has read it, and doesn't take it. */
  | { readonly outcome: "refused" }
  /** It can't be in the chat: nobody could be reached, or something is broken over there. */
  | { readonly outcome: "silent" }
  /** It may be in the chat: all of it was sent, and then no answer came, or none that says anything. */
  | { readonly outcome: "unsure" };

/** Without a version it would be the one that Discord calls deprecated. https://docs.discord.com/developers/reference#api-versioning */
const DISCORD = "https://discord.com/api/v10";
/** Discord wants to know which program it is. https://docs.discord.com/developers/reference#user-agent */
const PROGRAM = "DiscordBot (https://github.com/ILE-Labs/ringi, 1)";
/** No preview of a link, should Discord see one: SUPPRESS_EMBEDS. https://docs.discord.com/developers/resources/message#message-object-message-flags */
const NO_PREVIEWS = 1 << 2;

/** A number of seconds as milliseconds. Whatever is no such number says nothing. */
const milliseconds = (seconds: unknown): number => {
  const number = typeof seconds === "string" ? Number(seconds) : seconds;
  return typeof number === "number" && number > 0 ? Math.min(Math.ceil(number * 1000), LIMITS.longest) : 0;
};

/** How long to wait, by what Discord says in the head and in the text of its answer: both stand for the same. */
function restIn({ headers }: IncomingMessage, text: string): number {
  let said: unknown;
  try {
    said = JSON.parse(text)?.retry_after;
  } catch {
    // Something before Discord's own servers can say it as well, and then there's no text of this form.
  }
  return Math.max(milliseconds(said), milliseconds(headers["retry-after"])) || LIMITS.rest;
}

/** Only for tests, which have a chat of their own on this same computer. */
export interface Own {
  readonly at?: string;
  readonly milliseconds?: number;
}

export const senderTo = ({ at = DISCORD, milliseconds: most = LIMITS.answer }: Own = {}) => {
  const { protocol, hostname } = new URL(at);
  if (at !== DISCORD && hostname !== "127.0.0.1") throw new TypeError("messages go to Discord only");
  const ask = protocol === "https:" ? secureRequest : plainRequest;

  return ({ id, token }: Webhook, { content, calls }: Message): Promise<Sent> =>
    new Promise((resolve) => {
      let [isSent, isAnswered] = [false, false];
      const lost = (): void => end({ outcome: isSent && !isAnswered ? "unsure" : "silent" });
      const body = Buffer.from(JSON.stringify({ content, username: "Ringi", allowed_mentions: { parse: [], users: calls }, flags: NO_PREVIEWS }));
      const end = (sent: Sent): void => {
        clearTimeout(timer);
        asked.destroy();
        resolve(sent);
      };
      const read = (answer: IncomingMessage): void => {
        const { statusCode = 0, headers } = answer;
        isAnswered = true;
        answer.on("error", lost);
        // It has been saved by the time that this comes: that's what `wait` is for.
        if (statusCode === 200 || statusCode === 204) {
          return end({ outcome: "posted", rest: headers["x-ratelimit-remaining"] === "0" ? milliseconds(headers["x-ratelimit-reset-after"]) : 0 });
        }
        if (statusCode === 401 || statusCode === 404) return end({ outcome: "gone" });
        if (statusCode !== 429) return end({ outcome: statusCode >= 500 ? "silent" : statusCode >= 300 ? "refused" : "unsure" });
        let text = "";
        answer.setEncoding("utf8").on("data", (part: string) => {
          text += part;
          if (text.length > LIMITS.said) end({ outcome: "wait", rest: restIn(answer, "") });
        });
        answer.on("end", () => end({ outcome: "wait", rest: restIn(answer, text) }));
      };
      // Node's own client follows no redirect and keeps no cookie, and each message has a connection of its own.
      const asked = ask(`${at}/webhooks/${id}/${token}?wait=true`, {
        method: "POST",
        agent: false,
        headers: { "User-Agent": PROGRAM, "Content-Type": "application/json", "Content-Length": body.length },
        // Said out loud, so that no setting in the environment can switch the check of the certificate off.
        rejectUnauthorized: true,
      }, read);
      const timer = setTimeout(lost, most);
      asked.on("error", lost);
      asked.on("finish", () => void (isSent = true));
      asked.end(body);
    });
};

// The part of `ws` that Ringi uses, as its documentation has it (doc/ws.md at 8.23.4). The package brings no types.

declare module "ws" {
  import { EventEmitter } from "node:events";
  import type { IncomingMessage } from "node:http";
  import type { ConnectionOptions } from "node:tls";

  export interface ClientOptions extends Pick<ConnectionOptions, "rejectUnauthorized"> {
    readonly agent?: false;
    readonly closeTimeout?: number;
    readonly followRedirects?: boolean;
    readonly headers?: Readonly<Record<string, string>>;
    readonly maxBufferedChunks?: number;
    readonly maxFragments?: number;
    readonly maxPayload?: number;
    readonly perMessageDeflate?: false;
  }

  interface Events {
    open: [];
    message: [data: Buffer, isBinary: boolean];
    ping: [data: Buffer];
    pong: [data: Buffer];
    close: [code: number, reason: Buffer];
    error: [error: Error];
  }

  export class WebSocket extends EventEmitter<Events> {
    static readonly OPEN: 1;
    constructor(address: string, options: ClientOptions);
    readonly bufferedAmount: number;
    readonly readyState: number;
    pause(): void;
    ping(): void;
    resume(): void;
    send(text: string): void;
    terminate(): void;
  }

  /** For the tests' own relays. */
  export class WebSocketServer extends EventEmitter<{ connection: [socket: WebSocket, request: IncomingMessage] }> {
    constructor(options: { readonly host: string; readonly port: number }, listening?: () => void);
    readonly clients: Set<WebSocket>;
    address(): { readonly port: number };
    close(closed?: () => void): void;
  }
}

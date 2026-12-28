// The connection to a relay, whatever the relay does on the wire: with real sockets on this computer. Time for Ringi
// passes only when a test says so. So it's sure what ended a connection, and a computer that's busy changes nothing.

import assert from "node:assert/strict";
import type { Socket } from "node:net";
import { after, afterEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import tls from "node:tls";

import { Desk } from "../src/post/clock.ts";
import { EVERY, OPENING, PATIENCE, QUIET } from "../src/post/limits.ts";
import { Relay, type Standing } from "../src/post/relay.ts";
import { dial, dialWith, isRelay } from "../src/post/socket.ts";
import type { NostrEvent } from "../src/nostr/event.ts";
import { NOBODYS } from "./chain/servers.ts";
import { LITTLE, closeAll, endlessly, frame, framesIn, stand, upgrade, type Client } from "./post/servers.ts";
import { Time } from "./post/time.ts";

after(closeAll);
afterEach(closeAll);

interface Met {
  readonly relay: Relay;
  readonly time: Time;
  readonly told: string[];
  readonly standing: () => Standing;
}

/** Connects to a relay and asks it one question. */
function meet(address: string, next: () => NostrEvent | undefined = () => undefined, patience = PATIENCE): Met {
  const told: string[] = [];
  const time = new Time();
  const relay = new Relay(address, dialWith(LITTLE, true), time, new Desk(time), () => 0.5, patience);
  relay.start({
    opened: () => {
      told.push("opened");
      relay.ask(
        { limit: 5 },
        {
          event: (value) => (told.push(`event ${JSON.stringify(value)?.slice(0, 20)}`), 0),
          end: () => void told.push("end"),
          refused: (reason) => void told.push(`refused: ${reason}`),
        },
      );
    },
    lost: () => void told.push("lost"),
    next: () => {
      const event = next();
      return event && { event, done: (said) => void told.push(`handed in: ${said}`) };
    },
  });
  const all = { relay, time, told, standing: () => relay.standing };
  met.push(all);
  return all;
}
const met: Met[] = [];
afterEach(() => {
  for (const { relay } of met.splice(0)) relay.stop();
});

/**
 * Waits for something that needs real time: for what's on the wire. So much time passes for Ringi with each look. It gives
 * up after so many looks, not seconds: the relay is in this program too, and both get to work between any two of them. A
 * good run needs a thousand at most.
 */
async function until(what: () => boolean, name: string, step = 0): Promise<void> {
  for (let looks = 0; !what(); looks += 1) {
    assert.ok(looks < 5_000, `never came: ${name}`);
    for (const { time } of met) await time.pass(step);
    await sleep(1);
  }
}

const honest = ({ say }: Client) => {
  say("EVENT", "1", { id: "a" });
  say("EOSE", "1");
};
const some = (bytes: Buffer) => Buffer.concat(Array(1_000).fill(bytes));
/**
 * What this whole program holds, and the test's relay is in it too: it sends as fast as it can. The system takes memory back
 * when it likes: 66 were seen once where it's 14 most times. What counts is that it doesn't grow with all that's sent.
 */
const ROOM = 200;
const megabytes = () => {
  global.gc?.();
  return process.memoryUsage().rss / 1_048_576;
};

test("the request for a connection says nothing of whoever makes it, and offers no compression", async () => {
  const relay = await stand(honest);
  const { told, standing } = meet(relay.address);
  await until(() => told.includes("end"), "the answer");
  assert.deepEqual(told, ["opened", 'event {"id":"a"}', "end"]);
  assert.deepEqual(standing(), { state: "fine" });
  const [first, ...lines] = relay.came[0]!.split("\r\n");
  assert.equal(first, "GET / HTTP/1.1");
  const names = lines.map((line) => line.split(":")[0]!.toLowerCase()).sort();
  assert.deepEqual(names, ["connection", "host", "sec-websocket-key", "sec-websocket-version", "upgrade", "user-agent"]);
  assert.match(relay.came[0]!, /^User-Agent: Mozilla\/5\.0$/im);
});

test("only encrypted connections: whoever made the group chose the relays", async () => {
  for (const address of [
    "wss://relay.example",
    "wss://relay.example:4848/path?a=b",
    "wss://[2001:db8::1]/",
  ]) {
    assert.ok(isRelay(address), address);
  }
  const wrong = [
    "ws://relay.example/",
    "ws://127.0.0.1:8114/",
    "ws://localhost/",
    "https://relay.example/",
    "http://127.0.0.1/",
    "file:///etc/passwd",
    "ws+unix:///run/user/1000/bus:/",
    "wss://",
    "wss://name:word@relay.example/",
    "wss://name@relay.example/",
    "wss://relay.example/#part",
    "relay.example",
    "",
    "\u0000",
  ];
  for (const address of wrong) assert.ok(!isRelay(address), address);

  const relay = await stand(honest);
  let closed = 0;
  const ears = { opened: assert.fail, text: assert.fail, closed: () => void (closed += 1) };
  for (const address of [relay.address, ...wrong]) {
    const line = dial(address, ears);
    line.send("[]");
    line.ping();
    line.hold();
    line.release();
  }
  await until(() => closed === wrong.length + 1, "the end of each");
  dial(relay.address, ears).cut();
  await sleep(50);
  assert.equal(closed, wrong.length + 1, "nothing is heard after `cut`");
  assert.equal(relay.sockets.size, 0, "nobody even called");
  assert.ok(isRelay(relay.address, true) && !isRelay("ws://127.0.0.1.example/", true));
});

test("a relay has to prove its name, and the environment can't switch that off", async () => {
  const relay = await stand(honest, { secure: true });
  const before = process.env["NODE_TLS_REJECT_UNAUTHORIZED"];
  for (const setting of ["1", "0"]) {
    process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = setting;
    try {
      const { told, standing } = meet(relay.address);
      await until(() => told.includes("lost"), "the end");
      assert.deepEqual([told[0], standing()], ["lost", { state: "unreachable" }]);
    } finally {
      if (before === undefined) delete process.env["NODE_TLS_REJECT_UNAUTHORIZED"];
      else process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = before;
    }
  }
  assert.equal(relay.came.length, 0, "it was told nothing");

  // And that's all it was about: where somebody vouches for its certificate, it's a relay like any other.
  const vouching = tls as unknown as Vouching;
  const usual = vouching.getCACertificates("default");
  vouching.setDefaultCACertificates([NOBODYS.cert]);
  try {
    const { told } = meet(relay.address);
    await until(() => told.includes("end"), "an answer over an encrypted connection");
  } finally {
    vouching.setDefaultCACertificates(usual);
  }
});

/** Whom Node believes: https://nodejs.org/api/tls.html#tlssetdefaultcacertificatescerts */
interface Vouching {
  readonly getCACertificates: (which: "default") => readonly string[];
  readonly setDefaultCACertificates: (certificates: readonly string[]) => void;
}

const page = (status: string, more = "") => (socket: Socket) =>
  void socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 5\r\n${more}\r\nhello`);

test("a relay that doesn't open the connection has fifteen seconds, however busy it looks", async () => {
  let step = (): void => {};
  const slowly = (socket: Socket, head: string): void => {
    const text = upgrade(head);
    let at = 0;
    step = () => void socket.write(text[at++]!);
  };
  const ways: Readonly<Record<string, Parameters<typeof stand>[1]>> = {
    "takes the call and says nothing": { greet: () => {} },
    "never reads": { greet: (socket) => void socket.pause() },
    "hears the request and says nothing": { answer: () => {} },
    "opens it one byte at a time": { answer: slowly },
  };
  for (const [what, more] of Object.entries(ways)) {
    const relay = await stand(() => assert.fail(what), more);
    const { time, told, standing } = meet(relay.address);
    await until(() => (more?.greet === undefined ? relay.came.length : relay.sockets.size) > 0, what);
    for (let i = 0; i < 99; i += 1) {
      step();
      await time.pass(OPENING / 100);
      await sleep(0);
    }
    assert.deepEqual([told, standing()], [[], { state: "starting" }], what);
    await time.pass(OPENING / 100);
    assert.deepEqual([told, standing()], [["lost"], { state: "unreachable" }], what);
    step = () => {};
    // The connection ends as well. A relay that doesn't read can't notice.
    if (more?.greet === undefined) await until(() => relay.sockets.size === 0, `the end: ${what}`);
  }
});

test("a relay that doesn't open the connection as it should is given up at once", async () => {
  const elsewhere = await stand(honest);
  const ways: Readonly<Record<string, Parameters<typeof stand>[1]>> = {
    "hangs up at once": { greet: (socket) => void socket.destroy() },
    "is busy": { answer: page("503 Service Unavailable") },
    "wants a password": { answer: page("401 Unauthorized", 'WWW-Authenticate: Basic realm="a"\r\n') },
    "sends me somewhere else": { answer: page("302 Found", `Location: ${elsewhere.address}\r\n`) },
    "is a web page": { answer: page("200 OK") },
    "doesn't speak HTTP": { greet: (socket) => void socket.end("220 mail.example ESMTP\r\n") },
    "sends headers for ever": {
      answer: (socket) => {
        socket.write("HTTP/1.1 101 Switching Protocols\r\n");
        endlessly(socket, () => "X-More: more and more\r\n".repeat(100));
      },
    },
    "gives the wrong proof": {
      answer: (socket, head) => void socket.write(upgrade(head.replace(/^Sec-WebSocket-Key: .*$/im, ""))),
    },
    "uses compression that nobody offered": {
      answer: (socket, head) =>
        void socket.write(upgrade(head, "Sec-WebSocket-Extensions: permessage-deflate\r\n")),
    },
  };
  for (const [what, more] of Object.entries(ways)) {
    const relay = await stand(() => assert.fail(what), more);
    const { told, standing } = meet(relay.address);
    await until(() => told.includes("lost"), what);
    assert.deepEqual([told[0], standing()], ["lost", { state: "unreachable" }], what);
  }
  assert.equal(elsewhere.came.length, 0, "nobody follows");
});

test("what a relay does wrong on an open connection ends it, with little in memory", async () => {
  // It has a second to end the connection after a goodbye. By a clock that a busy computer makes just as late.
  let isLate = false;
  let late: NodeJS.Timeout | undefined;
  const goodbye = (socket: Socket) => {
    socket.write(frame(Buffer.from([0x03, 0xe8]), 8));
    late = setTimeout(() => (isLate = true), 20_000);
  };
  const ways: Readonly<Record<string, (client: Client) => void>> = {
    "a message larger than the limit": ({ socket }) => void socket.write(frame("x".repeat(LITTLE.message + 1))),
    "one that says it has 9 petabytes": ({ socket }) => {
      const head = Buffer.from([0x81, 127, 0, 32, 0, 0, 0, 0, 0, 0]);
      endlessly(socket, () => Buffer.concat([head, Buffer.alloc(10_000)]));
    },
    "a message that never ends": ({ socket }) => {
      socket.write(frame("[", 1, true));
      endlessly(socket, () => some(frame(" ".repeat(100), 0, true)));
    },
    "a message in too many empty pieces": ({ socket }) => {
      socket.write(frame("[", 1, true));
      for (let i = 0; i < LITTLE.pieces; i += 1) socket.write(frame("", 0, true));
    },
    "a message in too many bits and pieces": ({ socket }) => {
      const whole = frame(JSON.stringify(["NOTICE", "x".repeat(30_000)]));
      let at = 0;
      const next = () => {
        if (!socket.destroyed && at < whole.length) socket.write(whole.subarray(at, (at += 1)), () => setImmediate(next));
      };
      socket.setNoDelay(true);
      next();
    },
    "a compressed message": ({ socket }) => {
      const bytes = frame("hello");
      bytes[0]! |= 0x40;
      socket.write(bytes);
    },
    "text that isn't text": ({ socket }) => void socket.write(frame(Buffer.from("[\"\xff\"]", "latin1"))),
    "something else than the protocol": ({ socket }) => void socket.write("hello, hello, hello"),
    "a goodbye, and then nothing": ({ socket }) => goodbye(socket),
    "a goodbye, and then more and more": ({ socket }) => {
      goodbye(socket);
      endlessly(socket, () => some(frame("[]")));
    },
    "an end in the middle of a message": ({ socket }) => void socket.end(frame("x".repeat(1_000)).subarray(0, 100)),
  };
  for (const [what, behave] of Object.entries(ways)) {
    const behaveOnce = (client: Client) => {
      honest(client);
      behave(client);
    };
    const relay = await stand(behaveOnce, { lingers: true });
    const { told } = meet(relay.address);
    const before = megabytes();
    await until(() => told.includes("lost"), what);
    clearTimeout(late);
    assert.ok(!isLate, `${what}: it took more than twenty seconds`);
    assert.deepEqual(told.slice(0, 4), ["opened", 'event {"id":"a"}', "end", "lost"], what);
    assert.ok(megabytes() - before < ROOM, `${what}: ${megabytes() - before} MB`);
  }
});

test("a relay that sends for ever, whatever it is, is hung up on", async () => {
  for (const [what, bytes] of Object.entries({
    "empty messages": some(frame("")),
    "small ones": some(frame("[]")),
    pings: some(frame("", 9)),
    "answers to pings": some(frame("", 10)),
    bytes: some(frame("abc", 2)),
  })) {
    const relay = await stand(({ socket }) => endlessly(socket, () => bytes));
    // With a tenth of the usual patience, so that it's over sooner.
    const { told, standing } = meet(relay.address, undefined, PATIENCE / 10);
    const before = megabytes();
    await until(() => told.includes("lost"), what);
    // Pings are answered, and the relay never reads that: this ends it sooner.
    assert.ok(what === "pings" || standing().state === "refuses", `${what}: ${JSON.stringify(standing())}`);
    assert.ok(megabytes() - before < ROOM, `${what}: ${megabytes() - before} MB`);
  }
});

test("a relay that doesn't read what it's sent is hung up on before that fills the memory", async () => {
  let client: Client | undefined;
  const relay = await stand((each) => {
    client = each;
    each.socket.pause();
  });
  let sent = 0;
  const large = { id: "a", content: "x".repeat(60_000) } as NostrEvent;
  const next = () => {
    // So it isn't taken for dead.
    client?.say("NOTICE", "still here");
    return { ...large, id: String((sent += 1)) };
  };
  const { told, relay: mine } = meet(relay.address, next);
  await until(() => told.includes("lost"), "the end", EVERY);
  mine.stop();
  // The system takes some megabytes for a connection before anything waits here.
  assert.ok(sent > LITTLE.waiting / 60_000 && sent < 200, String(sent));
});

test("it answers a relay's ping, asks for a sign of life itself, and leaves at once", async () => {
  let client: Client | undefined;
  const relay = await stand((each) => {
    client = each;
    each.socket.write(frame("are you there?", 9));
    honest(each);
  });
  const { relay: mine, time, told } = meet(relay.address);
  await until(() => client?.opcodes().includes(10) === true && told.includes("end"), "the answer to the ping");
  assert.deepEqual(client!.texts().slice(0, 2), ['["REQ","1",{"limit":5}]', "are you there?"]);
  assert.ok(!client!.opcodes().includes(9));
  // It looks three times a minute.
  await time.pass(QUIET + QUIET / 3);
  await until(() => client?.opcodes().includes(9) === true, "a ping");
  mine.stop();
  await until(() => relay.sockets.size === 0, "the end");
  assert.deepEqual(told, ["opened", 'event {"id":"a"}', "end"]);
  assert.deepEqual(framesIn(Buffer.alloc(0)).texts, []);
});

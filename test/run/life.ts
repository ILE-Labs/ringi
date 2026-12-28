// A program's life: every single thing that it asks of its disk and of the nodes, in order, up to the moment when it's
// killed. From then on nothing is done any more, and nothing comes back.

import type { Nodes } from "../../src/program/outside.ts";
import type { Disk, File } from "../../src/store/index.ts";

export class Life {
  /** What was asked, in order. */
  readonly calls: string[] = [];
  #last: number;
  #end: () => void = () => {};
  #fail: (error: Error) => void = () => {};
  readonly #forever = new Promise<never>((_, reject) => (this.#fail = reject));
  /** Comes back once it's over, and what's still done of the last call is done. */
  readonly end = new Promise<void>((resolve) => (this.#end = resolve));

  /** It ends in the middle of this call, counted from 1. */
  constructor(last = Infinity) {
    this.#last = last;
    this.#forever.catch(() => {});
  }

  /** All that it still waits for fails, so that what's left of it in this test's memory comes to its end. */
  bury(): void {
    this.#fail(new Error("it was killed"));
  }

  /** It ends in the middle of the call that comes after so many more. */
  endIn(calls: number): void {
    this.#last = this.calls.length + calls;
  }

  get isOver(): boolean {
    return this.calls.length >= this.#last;
  }

  /** `half` is what's still done of the last call. */
  async #through<T>(name: string, work: () => Promise<T>, half: () => Promise<unknown> = async () => {}): Promise<T> {
    if (this.isOver) return this.#forever;
    this.calls.push(name);
    if (this.isOver) {
      await half();
      this.#end();
      return this.#forever;
    }
    const answer = await work();
    return this.isOver ? this.#forever : answer;
  }

  disk(disk: Disk): Disk {
    const file = (name: string, inner: File): File => ({
      read: (into, offset, length, at) => this.#through(`read ${name}`, () => inner.read(into, offset, length, at)),
      write: (from, offset, length, at) =>
        this.#through(`write ${name}`, () => inner.write(from, offset, length, at), () => inner.write(from, offset, Math.floor(length / 2), at)),
      truncate: (size) => this.#through(`cut ${name}`, () => inner.truncate(size)),
      sync: () => this.#through(`flush ${name}`, () => inner.sync()),
      close: () => this.#through(`close ${name}`, () => inner.close()),
    });
    const nameOf = (path: string): string => path.split(/[\\/]/).at(-1)?.replace(/^0x[0-9a-f]+/, "payment") ?? "";
    return {
      mkdir: (path) => this.#through("mkdir", () => disk.mkdir(path)),
      readdir: (path) => this.#through("readdir", () => disk.readdir(path)),
      lstat: (path) => this.#through(`lstat ${nameOf(path)}`, () => disk.lstat(path)),
      open: (path, flags) => this.#through(`open ${nameOf(path)}`, async () => file(nameOf(path), await disk.open(path, flags))),
      rename: (from, to) => this.#through(`rename ${nameOf(from)}`, () => disk.rename(from, to)),
      unlink: (path) => this.#through(`unlink ${nameOf(path)}`, () => disk.unlink(path)),
      lock: (folder, stats) => this.#through("lock", () => disk.lock(folder, stats)),
    };
  }

  /** `first` sends to one node alone: so far a program comes that's killed between the two. */
  nodes(nodes: Nodes, first: Nodes["send"]): Nodes {
    return {
      historyAt: (lock, earlier) => this.#through("historyAt", () => nodes.historyAt(lock, earlier)),
      newestBlocks: () => this.#through("newestBlocks", () => nodes.newestBlocks()),
      transactionsOf: (hashes) => this.#through("transactionsOf", () => nodes.transactionsOf(hashes)),
      signedCopies: (payment) => this.#through("signedCopies", () => nodes.signedCopies(payment)),
      look: (payment) => this.#through("look", () => nodes.look(payment)),
      send: (payment) => this.#through("send", () => nodes.send(payment), () => first(payment)),
    };
  }
}

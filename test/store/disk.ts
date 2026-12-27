// Two disks for the store's tests. `MemoryDisk` knows what was flushed and what wasn't, so the power can go at any
// moment. `between` stands in front of any disk, counts the calls, and makes them fail.

import type { BigIntStats } from "node:fs";
import { constants } from "node:fs";

import type { Disk, File, Unlock } from "../../src/store/index.ts";
import type { Random } from "../random.ts";

export type Call = keyof Disk | keyof File;

/** How a call fails. */
export interface Fault {
  readonly error: Error;
  /** How much of a write or of a flush is done all the same, from 0 to 1. At 1, any other call is done as well. */
  readonly part?: number;
}

export const failure = (code: string): Error => Object.assign(new Error(`${code}, made for a test`), { code });

/** The same disk, but before each call it's asked whether that one fails. If the question throws, nothing is done. */
export function between(disk: Disk, ask: (call: Call, path: string) => Fault | null): Disk {
  const through = async <T>(call: Call, path: string, work: (part: number) => Promise<T>): Promise<T> => {
    const fault = ask(call, path);
    if (fault === null) return work(1);
    const { error, part = 0 } = fault;
    // A file is closed even if that's said to fail. A failed flush writes a part, and gives up the rest.
    if (part === 1 || ["write", "close", "sync"].includes(call)) await work(part);
    throw error;
  };
  const inFront = (path: string, file: File & { giveUp?: (part: number) => void }): File => ({
    read: (into, offset, length, at) => through("read", path, () => file.read(into, offset, length, at)),
    write: (from, offset, length, at) =>
      through("write", path, (part) => file.write(from, offset, Math.floor(part * length), at)),
    truncate: (size) => through("truncate", path, () => file.truncate(size)),
    sync: () => through("sync", path, async (part) => (part === 1 ? file.sync() : file.giveUp?.(part))),
    close: () => through("close", path, () => file.close()),
  });
  return {
    mkdir: (path) => through("mkdir", path, () => disk.mkdir(path)),
    readdir: (path) => through("readdir", path, () => disk.readdir(path)),
    lstat: (path) => through("lstat", path, () => disk.lstat(path)),
    open: (path, flags) => through("open", path, async () => inFront(path, await disk.open(path, flags))),
    rename: (from, to) => through("rename", from, () => disk.rename(from, to)),
    unlink: (path) => through("unlink", path, () => disk.unlink(path)),
    lock: (folder, stats) => through("lock", folder, () => disk.lock(folder, stats)),
  };
}

/** The same disk, but this decides about each flush: it can wait, or not happen at all. */
export const flushing = (disk: Disk, flush: (path: string, sync: () => Promise<void>) => Promise<void>): Disk => ({
  ...disk,
  open: async (path, flags) => {
    const file = await disk.open(path, flags);
    return {
      read: (into, offset, length, at) => file.read(into, offset, length, at),
      write: (from, offset, length, at) => file.write(from, offset, length, at),
      truncate: (size) => file.truncate(size),
      sync: () => flush(path, () => file.sync()),
      close: () => file.close(),
    };
  },
});

type Change = { readonly at: number; readonly bytes: Buffer } | { readonly size: number };

function changed(data: Buffer, change: Change): Buffer {
  const size = "size" in change ? change.size : Math.max(data.length, change.at + change.bytes.length);
  const next = Buffer.alloc(size);
  data.copy(next);
  if ("bytes" in change) change.bytes.copy(next, change.at);
  return next;
}

/** So much of a write gets to the disk or doesn't. Real ones have 512 bytes and more, but the lines here are short. */
const PIECE = 64;

class FileNode {
  /** What every program sees. */
  now: Buffer = Buffer.alloc(0);
  /** What's on the disk itself, and what still has to go there. */
  #safe: Buffer = Buffer.alloc(0);
  #changes: Change[] = [];

  change(change: Change): void {
    this.now = changed(this.now, change);
    this.#changes.push(change);
  }

  sync(): void {
    this.#safe = this.#changes.reduce(changed, this.#safe);
    this.#changes = [];
  }

  /** What's on the disk when each change since the last flush has got there with this chance. */
  #partly(random: Random, chance: number): Buffer {
    let left = this.#safe;
    for (const change of this.#changes) {
      if ("size" in change) {
        if (random.chance(chance)) left = changed(left, change);
        continue;
      }
      // The file has got its new length, or a part of it. What's missing in between is read as zeros.
      const { at, bytes } = change;
      const length = random.chance(chance) ? bytes.length : random.int(0, bytes.length);
      left = changed(left, { size: Math.max(left.length, at + length) });
      for (let from = 0; from < length; from += PIECE) {
        if (random.chance(chance)) bytes.copy(left, at + from, from, Math.min(from + PIECE, length));
      }
    }
    return left;
  }

  /**
   * A flush that failed: a part of it is on the disk. Linux doesn't try the rest again, though its memory still shows
   * it. Only what's written from then on goes to the disk.
   */
  giveUp(random: Random, chance: number): void {
    this.#safe = this.#partly(random, chance);
    this.#changes = [];
  }

  afterPowerCut(random: Random): FileNode {
    const node = new FileNode();
    node.now = node.#safe = this.#partly(random, random.pick([0, 0.5, 0.9, 1]));
    return node;
  }
}

type Names = Map<string, FileNode | FolderNode>;

class FolderNode {
  now: Names = new Map();
  #safe: Names = new Map();
  #changes: ((names: Names) => void)[] = [];

  change(change: (names: Names) => void): void {
    change(this.now);
    this.#changes.push(change);
  }

  sync(): void {
    this.#safe = new Map(this.now);
    this.#changes = [];
  }

  /** The names in this folder, and in all those below. */
  syncAll(): void {
    this.sync();
    for (const each of this.now.values()) if (each instanceof FolderNode) each.syncAll();
  }

  afterPowerCut(random: Random): FolderNode {
    const names = new Map(this.#safe);
    const chance = random.pick([0, 0.5, 1]);
    for (const change of this.#changes) if (random.chance(chance)) change(names);
    const node = new FolderNode();
    node.now = new Map([...names].map(([name, each]) => [name, each.afterPowerCut(random)]));
    node.#safe = new Map(node.now);
    return node;
  }
}

const partsOf = (path: string): string[] => path.split(/[\\/]/).filter((part) => part !== "");

export class MemoryDisk implements Disk {
  readonly #random: Random;
  readonly #root: FolderNode;
  readonly #numbers = new Map<object, bigint>();
  readonly #locks = new Set<object>();

  constructor(random: Random, root = new FolderNode()) {
    this.#random = random;
    this.#root = root;
  }

  /** The disk as the next program finds it, after this one was killed: what was written is still in memory. */
  afterKill(): MemoryDisk {
    return new MemoryDisk(this.#random, this.#root);
  }

  /** What wasn't flushed is lost, or some of it. */
  afterPowerCut(): MemoryDisk {
    return new MemoryDisk(this.#random, this.#root.afterPowerCut(this.#random));
  }

  #find(path: string): FileNode | FolderNode {
    let node: FileNode | FolderNode | undefined = this.#root;
    for (const part of partsOf(path)) {
      if (!(node instanceof FolderNode)) throw failure("ENOTDIR");
      node = node.now.get(part);
      if (node === undefined) throw failure("ENOENT");
    }
    return node;
  }

  #file(path: string): FileNode {
    const node = this.#find(path);
    if (!(node instanceof FileNode)) throw failure("EISDIR");
    return node;
  }

  #folder(path: string): FolderNode {
    const node = this.#find(path);
    if (!(node instanceof FolderNode)) throw failure("ENOTDIR");
    return node;
  }

  #placeOf(path: string): [FolderNode, string] {
    const parts = partsOf(path);
    const name = parts.pop() ?? "";
    return [this.#folder(parts.join("/")), name];
  }

  /** The bytes of a file as programs see them, and another program that changes them. */
  bytesOf(path: string): Buffer {
    return this.#file(path).now;
  }
  put(path: string, bytes: Buffer): void {
    const node = this.#file(path);
    node.change({ size: 0 });
    node.change({ at: 0, bytes });
  }

  async mkdir(path: string): Promise<void> {
    let folder = this.#root;
    for (const part of partsOf(path)) {
      const next = folder.now.get(part) ?? new FolderNode();
      if (!(next instanceof FolderNode)) throw failure("EEXIST");
      if (!folder.now.has(part)) folder.change((names) => names.set(part, next));
      folder = next;
    }
  }

  async readdir(path: string): Promise<string[]> {
    return [...this.#folder(path).now.keys()];
  }

  async lstat(path: string): Promise<BigIntStats> {
    const node = this.#find(path);
    const isFile = node instanceof FileNode;
    const ino = this.#numbers.get(node) ?? BigInt(this.#numbers.size + 1);
    this.#numbers.set(node, ino);
    return {
      dev: 1n,
      ino,
      uid: BigInt(process.getuid?.() ?? 0),
      mode: isFile ? 0o100600n : 0o40700n,
      size: BigInt(isFile ? node.now.length : 0),
      isFile: () => isFile,
      isDirectory: () => !isFile,
    } as BigIntStats;
  }

  async open(path: string, flags: number): Promise<File> {
    if (partsOf(path).length === 0) return this.#open(this.#root);
    const [folder, name] = this.#placeOf(path);
    let node = folder.now.get(name);
    if (node === undefined) {
      if ((flags & constants.O_CREAT) === 0) throw failure("ENOENT");
      const file = new FileNode();
      folder.change((names) => names.set(name, file));
      node = file;
    }
    if (node instanceof FileNode && (flags & constants.O_TRUNC) !== 0) node.change({ size: 0 });
    return this.#open(node);
  }

  #open(node: FileNode | FolderNode): File & { giveUp: (part: number) => void } {
    const file = (): FileNode => {
      if (node instanceof FileNode) return node;
      throw failure("EISDIR");
    };
    return {
      read: async (into, offset, length, at) => ({ bytesRead: file().now.copy(into, offset, at, at + length) }),
      write: async (from, offset, length, at) => {
        if (length > 0) file().change({ at, bytes: Buffer.from(from.subarray(offset, offset + length)) });
        return { bytesWritten: length };
      },
      truncate: async (size) => file().change({ size }),
      sync: async () => {
        if (process.platform === "win32") {
          // Windows flushes no folder. But its file system has one log for everything, so with a file go all the names
          // from before.
          if (node instanceof FolderNode) throw failure("EPERM");
          this.#root.syncAll();
        }
        node.sync();
      },
      close: async () => {},
      // Names are another matter: a file system that can't write them stops altogether.
      giveUp: (part) => {
        if (node instanceof FileNode) node.giveUp(this.#random, part);
      },
    };
  }

  async rename(from: string, to: string): Promise<void> {
    const [folder, name] = this.#placeOf(from);
    const [, target] = this.#placeOf(to);
    const node = this.#find(from);
    folder.change((names) => {
      names.delete(name);
      names.set(target, node);
    });
  }

  async unlink(path: string): Promise<void> {
    const [folder, name] = this.#placeOf(path);
    this.#file(path);
    folder.change((names) => names.delete(name));
  }

  async lock(folder: string): Promise<Unlock | null> {
    const node = this.#folder(folder);
    if (this.#locks.has(node)) return null;
    this.#locks.add(node);
    return async () => {
      this.#locks.delete(node);
    };
  }
}

// All that the store asks of the file system. Tests put a disk of their own in its place, one that fails or loses its
// power when they want it to.

import type { BigIntStats } from "node:fs";
import { lstat, mkdir, open, readdir, rename, unlink } from "node:fs/promises";

import { lock, type Unlock } from "./lock.ts";

/** An open file. Node's own is one. */
export interface File {
  read(into: Buffer, offset: number, length: number, at: number): Promise<{ readonly bytesRead: number }>;
  write(from: Buffer, offset: number, length: number, at: number): Promise<{ readonly bytesWritten: number }>;
  truncate(size: number): Promise<void>;
  /** Comes back when all of it is on the disk itself. */
  sync(): Promise<void>;
  close(): Promise<void>;
}

export interface Disk {
  /** Makes a folder that only this user gets into, and those above it that aren't there. */
  mkdir(path: string): Promise<unknown>;
  /** The names of what's in a folder. */
  readdir(path: string): Promise<string[]>;
  /** Looks at what's there, without following a link. */
  lstat(path: string): Promise<BigIntStats>;
  /** A file that this makes can be read by this user only. */
  open(path: string, flags: number): Promise<File>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  lock(folder: string, stats: BigIntStats): Promise<Unlock | null>;
}

/** After a flush, closing can't lose anything any more, so it can't fail either. */
export const close = (file: File): Promise<void> => file.close().catch(() => {});

export const DISK: Disk = {
  mkdir: (path) => mkdir(path, { recursive: true, mode: 0o700 }),
  readdir: (path) => readdir(path),
  lstat: (path) => lstat(path, { bigint: true }),
  open: (path, flags) => open(path, flags, 0o600),
  rename,
  unlink,
  lock,
};

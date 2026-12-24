// A file with one text on each line. It's read back once, at the start, and from then on only added to. What was added
// is on the disk itself before anybody hears of it, and a writing that failed leaves nothing behind.

import { isUtf8 } from "node:buffer";
import { constants } from "node:fs";

import type { Disk, File } from "./disk.ts";
import { sizeOf } from "./folder.ts";
import { Stop, about } from "./reasons.ts";

/** The longest text that a line holds, in bytes. No item is longer. */
export const LINE_BYTES = 40_960;
/** So much of a file is read at once. */
const PART_BYTES = 1024 * 1024;
const LINE_FEED = 0x0a;
/** So many numbers of bad lines are given. A damaged file can have millions. */
const MOST_NUMBERS = 100;

/** For reading and writing: Windows flushes no file that's open for reading only. It has no flag against links either. */
export const CHANGE = constants.O_RDWR | (constants.O_NOFOLLOW ?? 0);
export const MAKE = CHANGE | constants.O_CREAT;

/** What wasn't in order in a file at the start. All the rest of it was read. */
export interface Damage {
  readonly file: "items" | "notes";
  /** The bytes of a half line at the end, which was cut off. Its writing had never finished, so nobody was told of it. */
  readonly cut: number;
  /** How many lines can't be read, or are there a second time. They stay where they are. */
  readonly bad: number;
  /** The numbers of the first ones, from 1. */
  readonly lines: readonly number[];
}

/** Whether a text can be a line of its own, and comes back as it was. */
export const fits = (text: string): boolean =>
  text !== "" && !text.includes("\n") && text.isWellFormed() && Buffer.byteLength(text) <= LINE_BYTES;

/** Writes all of it. A disk that's nearly full takes only a part at first. */
export async function writeAll(file: File, bytes: Buffer, at: number): Promise<void> {
  for (let done = 0; done < bytes.length; ) {
    const { bytesWritten } = await file.write(bytes, done, bytes.length - done, at + done);
    if (bytesWritten === 0) throw new Stop("disk.failed");
    done += bytesWritten;
  }
}

/** After a flush, closing can't lose anything any more, so it can't fail either. */
export const close = (file: File): Promise<void> => file.close().catch(() => {});

interface End {
  /** Where the last whole line ends, and where the file does. */
  readonly whole: number;
  readonly size: number;
  /** What's in between. Null if that's more than a line holds. */
  readonly rest: Buffer | null;
  /** Where the last byte that isn't zero ends. After a power cut some disks give zeros for what they never got. */
  readonly used: number;
}

/** Hands out each line, null for one that's too long. However large the file is, no more than a part of it is held. */
export async function eachLine(file: File, take: (line: Buffer | null) => void): Promise<End> {
  const room = Buffer.allocUnsafe(LINE_BYTES + PART_BYTES);
  // The beginning of a line lies at the start of the room until its end has come.
  let held = 0;
  let isTooLong = false;
  let whole = 0;
  let size = 0;
  let used = 0;
  for (;;) {
    const { bytesRead } = await file.read(room, held, PART_BYTES, size);
    if (bytesRead === 0) return { whole, size, rest: isTooLong ? null : room.subarray(0, held), used };
    size += bytesRead;
    const part = room.subarray(0, held + bytesRead);
    let last = part.length;
    while (last > held && part[last - 1] === 0) last -= 1;
    if (last > held) used = size - part.length + last;
    let start = 0;
    for (let end = part.indexOf(LINE_FEED); end !== -1; end = part.indexOf(LINE_FEED, start)) {
      take(isTooLong || end - start > LINE_BYTES ? null : part.subarray(start, end));
      isTooLong = false;
      start = end + 1;
    }
    held = part.length - start;
    if (start > 0) whole = size - held;
    isTooLong ||= held > LINE_BYTES;
    if (isTooLong) held = 0;
    else part.copy(room, 0, start);
  }
}

export class LineFile {
  readonly #disk: Disk;
  readonly #path: string;
  readonly #name: Damage["file"];
  /** Where the lines end that are on the disk. */
  #size = 0;
  /** Whether something of a writing that failed may lie behind them. */
  #hasRest = false;

  constructor(disk: Disk, path: string, name: Damage["file"]) {
    this.#disk = disk;
    this.#path = path;
    this.#name = name;
  }

  get size(): number {
    return this.#size;
  }

  /** Reads all of it. `take` gets each line, and says whether it's a good one. */
  readBack(take: (text: string) => boolean): Promise<Damage | null> {
    let count = 0;
    let bad = 0;
    const lines: number[] = [];
    const isGood = (line: Buffer | null): boolean =>
      line !== null && line.length > 0 && isUtf8(line) && take(line.toString());
    const judge = (line: Buffer | null) => {
      count += 1;
      if (isGood(line)) return;
      bad += 1;
      if (lines.length < MOST_NUMBERS) lines.push(count);
    };
    return about(this.#name, async () => {
      const file = await this.#disk.open(this.#path, CHANGE);
      try {
        const { whole, size, rest, used } = await eachLine(file, judge);
        this.#size = whole;
        let cut = 0;
        if (size > whole) {
          const isWhole = isGood(rest);
          if (!isWhole && used - whole <= LINE_BYTES) {
            cut = size - whole;
            await file.truncate(whole);
          } else {
            // Only the line's end is missing, as some editors leave it. Or it's more than a crash can leave of a line:
            // then it's something else, and it stays where it is.
            await writeAll(file, Buffer.of(LINE_FEED), size);
            this.#size = size + 1;
            if (!isWhole) judge(null);
          }
        }
        // A program that was killed may have written lines that aren't on the disk yet. Whoever gets them back here
        // takes them for saved.
        await file.sync();
        return cut + bad === 0 ? null : Object.freeze({ file: this.#name, cut, bad, lines: Object.freeze(lines) });
      } finally {
        await close(file);
      }
    });
  }

  /** Adds these lines, and comes back when they're on the disk. If that fails, everything is as it was. */
  append(texts: readonly string[]): Promise<void> {
    return about(this.#name, async () => {
      const size = await sizeOf(this.#disk, this.#path);
      // Only what a failed writing of ours has left may be there. This also finds a program that the lock doesn't see.
      if (size !== this.#size && !(this.#hasRest && size > this.#size)) throw new Stop("file.changed");
      const file = await this.#disk.open(this.#path, CHANGE);
      try {
        if (this.#hasRest) await this.#cutRest(file);
        const bytes = Buffer.from(texts.map((text) => `${text}\n`).join(""));
        this.#hasRest = true;
        await writeAll(file, bytes, this.#size);
        await file.sync();
        this.#hasRest = false;
        this.#size += bytes.length;
      } catch (error) {
        // If this fails as well, it's done before the next writing.
        if (this.#hasRest) await this.#cutRest(file).catch(() => {});
        throw error;
      } finally {
        await close(file);
      }
    });
  }

  async #cutRest(file: File): Promise<void> {
    await file.truncate(this.#size);
    this.#hasRest = false;
  }

  /** Takes the last lines away again, back to this size. If that fails, it's done before the next writing. */
  async cutBack(size: number): Promise<void> {
    this.#size = size;
    this.#hasRest = true;
    try {
      const file = await this.#disk.open(this.#path, CHANGE);
      await this.#cutRest(file).finally(() => close(file));
    } catch {
      // `#hasRest` stays.
    }
  }

  /**
   * Puts a new file with these lines in place of this one: at every moment one of the two is there, and whole. If it
   * can't be done, the old one stays. The caller flushes the folder before anything is added.
   */
  rewrite(texts: readonly string[]): Promise<void> {
    return about(this.#name, async () => {
      const path = `${this.#path}.new`;
      try {
        const file = await this.#disk.open(path, MAKE | constants.O_TRUNC);
        try {
          await writeAll(file, Buffer.from(texts.map((text) => `${text}\n`).join("")), 0);
          await file.sync();
        } finally {
          await close(file);
        }
        await this.#disk.rename(path, this.#path);
      } catch {
        await this.#disk.unlink(path).catch(() => {});
      }
      // Whichever of the two it is now.
      this.#size = await sizeOf(this.#disk, this.#path);
    });
  }
}

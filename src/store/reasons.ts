// Every reason why a group's folder can't be used, or why something wasn't saved, with the sentence that a caller may
// show.

export const REASONS = {
  // The folder.
  "folder.missing": "There's no group in this folder.",
  "folder.in-use": "Another Ringi on this computer is using this group's folder.",
  "folder.foreign": "In place of this group's folder there's a link or a file, so Ringi doesn't use it.",
  "folder.open": "Others on this computer can get into this group's folder, or it isn't yours, so Ringi doesn't use it.",
  "folder.unsure": "Ringi can't make sure that it's the only one to use this group's folder, so it doesn't use it.",
  "group.unfit": "This isn't a group's id, so there's no folder for it.",
  // One of its files.
  "file.missing": "One of this group's files is gone: put it back, then it goes on.",
  "file.foreign": "In place of one of this group's files there's a link, a folder or something else.",
  "file.open": "Others on this computer can read one of this group's files, or it isn't yours, so Ringi doesn't use it.",
  "file.changed": "Another program has changed one of this group's files: start Ringi again.",
  "key.damaged": "This computer's message key for this group is damaged: put back a copy of its file, or join again.",
  // The disk.
  "disk.full": "The disk is full, so nothing more is saved: make some room, then try again.",
  "disk.closed": "Ringi isn't allowed to read or write this group's files.",
  "disk.failed": "This computer couldn't read or write this group's files.",
  // The caller.
  "line.unfit": "This can't be saved: it's empty, too long, or more than one line.",
  "store.closed": "This group's folder was closed, so nothing more is saved.",
} as const;

export type Reason = keyof typeof REASONS;

/** The files in a group's folder. */
export type FileName = "items" | "notes" | "key";

/** Nothing was saved, or the folder can't be used, and why. */
export interface Cannot {
  readonly outcome: "can't";
  readonly reason: Reason;
  /** The same in one plain sentence. */
  readonly sentence: string;
  /** Which file it's about. Never anything of what's in it. */
  readonly file: FileName | null;
  /** The system's own word for it, such as "ENOSPC", for whoever reports a problem. */
  readonly code: string | null;
  /**
   * The one command that puts it right, for a terminal on this computer, if there's one. It holds the folder's path, and
   * often this person's name with it. So it's for their eyes, and not for a report.
   */
  readonly repair: string | null;
}

/** What this folder's own code throws when there's no way on. It never leaves the folder. */
export class Stop extends Error {
  readonly reason: Reason;
  readonly file: FileName | null;
  readonly code: string | null;
  readonly repair: string | null;

  constructor(reason: Reason, more: Partial<Pick<Cannot, "file" | "code" | "repair">> = {}) {
    super(reason);
    this.reason = reason;
    this.file = more.file ?? null;
    this.code = more.code ?? null;
    this.repair = more.repair ?? null;
  }
}

export function codeOf(error: unknown): string | null {
  const code = (error as { readonly code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
}

/** What the system's words mean here. Any other is a failure of the disk. */
const CODES: Readonly<Record<string, Reason>> = {
  // A file where a folder should be made, or on the way to it.
  EEXIST: "folder.foreign",
  ENOTDIR: "folder.foreign",
  ENOENT: "file.missing",
  // A link: none is followed.
  ELOOP: "file.foreign",
  ENOSPC: "disk.full",
  // This user's share of the disk, or the largest file that this user may have.
  EDQUOT: "disk.full",
  EFBIG: "disk.full",
  EACCES: "disk.closed",
  EPERM: "disk.closed",
  EROFS: "disk.closed",
};

/** Whatever went wrong has a reason. */
function stopFor(error: unknown, file: FileName | null): Stop {
  if (error instanceof Stop) return error.file === null ? new Stop(error.reason, { ...error, file }) : error;
  const code = codeOf(error);
  return new Stop(CODES[code ?? ""] ?? "disk.failed", { file, code });
}

/** Does something with a file, and names that file if it goes wrong. */
export async function about<T>(file: FileName, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw stopFor(error, file);
  }
}

export function cannot(error: unknown): Cannot {
  const { reason, file, code, repair } = stopFor(error, null);
  return Object.freeze({ outcome: "can't", reason, sentence: REASONS[reason], file, code, repair });
}

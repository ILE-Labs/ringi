// What this computer keeps of its groups. Each has a folder of its own, named by the group's id, with plain files that
// a person can copy, look at and delete:
//
//   items    the group's signed items, one on each line, exactly as they came. Only ever added to
//   notes    what only this computer knows, one JSON object on each line. Only ever added to; the newest of a name counts
//   key      this computer's message key for the group. It moves no money, but whoever has it can speak as this member
//   lock     on macOS only, and empty: see `lock.ts`
//
// Beside these folders lies `running`, a file about the Ringi that runs now: see `run.ts`. On macOS the folder that holds
// all of them has a file `lock` as well.
//
// `findGroups` finds them, and `openStore` opens one. Whoever joins a group makes the folder with `openStore` too, and
// whoever sets up a new group does it with `createStore`. What a store has answered with "saved", or given back at a
// start, is still there after a crash, a power cut, a full disk or a second start. So nothing may be sent, or shown as
// done, before that answer.
//
// Whoever moves to another computer closes Ringi, copies the folder, and doesn't use the old one any more. Nothing here
// can see a copy in use: both would speak with the same key, and neither would know the other's notes. For a second
// computer it's better to join once more. Then it has a key of its own.
//
// What this can't promise: against somebody who already runs programs as this user, nothing helps. They can read the key
// and change every file.

export { DISK, type Disk, type File } from "./disk.ts";
export { LINE_BYTES, type Damage } from "./lines.ts";
export type { Unlock } from "./lock.ts";
export type { Json, Note } from "./notes.ts";
export { REASONS, type Cannot, type FileName, type Reason } from "./reasons.ts";
export { forgetRun, readRun, writeRun, type Run } from "./run.ts";
export {
  createStore,
  findGroups,
  openStore,
  putAside,
  type Found,
  type Item,
  type Items,
  type Options,
  type Reader,
  type Saved,
  type Store,
} from "./store.ts";

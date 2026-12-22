// How much work one file may ask for. The specification sets no such limits, but its checks don't bound the work of a
// file that passes them, and a reader must always come to an answer.

export const LIMITS = {
  /** A file's bytes. */
  fileBytes: 4 * 1024 * 1024,
  /** The bytes hashed for all the groups' messages together: every group hashes all witnesses beyond the inputs. */
  messageBytes: 8 * 1024 * 1024,
  /** The signatures filed under members, over all groups: each one costs the recovery of a key. */
  signatures: 255,
} as const;

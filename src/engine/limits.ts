// How much work one file may ask for. The specification sets no limits, and a file that passes all its checks could
// still keep a program busy for minutes, but a reader must always come to an answer. With these limits it does within
// about a second. They leave far more room than a payment needs that a node would take.

export const LIMITS = {
  /**
   * A file's bytes; RFC 8259, section 9, lets a reader of JSON limit them. Two earlier transactions of the largest size
   * that a node's pool takes, 512,000 bytes, fit in here whatever they hold.
   */
  fileBytes: 4 * 1024 * 1024,
  /** The bytes hashed for all the groups' messages together: each covers all the witnesses beyond the inputs. */
  messageBytes: 4 * 1024 * 1024,
  /**
   * The signatures filed under members, over all groups: for each one a key is recovered. By default a node takes no
   * transaction that needs over 70 million cycles, and about 50 signatures need that many.
   */
  signatures: 128,
} as const;

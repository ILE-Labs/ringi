// The numbers of this part, each with its reason.

/** The largest text in a wrap, in bytes: an item. In a wrap it takes 55,131 bytes; strfry refuses more than 65,536. */
export const MOST_TEXT = 40_960;

/**
 * What a relay keeps is never smaller than this, so that a refusal doesn't look different from a signature. A signature
 * for a payment with up to about 30 cells fits, and so does every request.
 */
export const SMALLEST_TEXT = 4_096;

/** A wrap says that it's up to two days older than it is, as NIP-59 wants it, so that its time tells little. */
export const AS_OLD_AS = 2 * 24 * 60 * 60;

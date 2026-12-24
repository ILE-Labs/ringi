// The numbers of this part, each with its reason. Times are in seconds where they're about the world, as in Nostr, and
// in milliseconds where something waits here.

/** The largest text in a wrap, in bytes: an item. In a wrap it takes 55,131 bytes; strfry refuses more than 65,536. */
export const MOST_TEXT = 40_960;

/**
 * What a relay keeps is never smaller than this, so that a refusal doesn't look different from a signature. A signature
 * for a payment with up to about 30 cells fits, and so does every request.
 */
export const SMALLEST_TEXT = 4_096;

/** A wrap says that it's up to two days older than it is, as NIP-59 wants it, so that its time tells little. */
export const AS_OLD_AS = 2 * 24 * 60 * 60;

export interface SocketLimits {
  /**
   * The largest message from a relay, in bytes. A stranger can leave a wrap for me at an honest relay, as large as that
   * relay takes: strfry 65,536, others up to about half a million. If it were too large here, each connection would end
   * at it, and what's behind it would never come.
   */
  readonly message: number;
  /** The most pieces that one message may come in. Each has a cost of its own, however small it is. */
  readonly pieces: number;
  /** The most bytes that wait for a relay to read them. */
  readonly waiting: number;
}
export const SOCKET: SocketLimits = { message: 1_048_576, pieces: 8_192, waiting: 1_048_576 };

/** How long a relay may take to open a connection, to go on with an answer, and to say whether it takes an event. */
export const OPENING = 15_000;
export const ANSWER = 30_000;
export const REPLY = 15_000;
/** After so long without a sign of life I ask for one, and after so long I take the connection for dead. */
export const QUIET = 60_000;
export const DEAD = 100_000;

/** Relays let people hand in only so many events in a second. Two are few enough for all that were tried. */
export const EVERY = 500;

/** The pause before the next connection: doubled each time that one came to nothing, up to the most. */
export const AGAIN = { first: 2_000, most: 10 * 60_000 };
/** The pause for handing in when a relay says that it was too much, and when it refuses for another reason of its own. */
export const TOO_MUCH = { first: 30_000, most: 30 * 60_000 };
export const REFUSED = { first: 5 * 60_000, most: 60 * 60_000 };

/** The most messages from one relay that wait here, and their most characters. Then the relay has to wait. */
export const WAITING = { texts: 64, characters: 2_097_152 };

/**
 * What a relay may send without being asked, before Ringi hangs up: this many points. A message costs one, and one more
 * for each 1,000 characters. If it has a signature to check, it costs 100, so 2,500 of those are too many: ten seconds
 * of work. Whatever is of use sets the count back.
 */
export const PATIENCE = 250_000;
export const CHECKED = 100;

/** Ringi works for this long, then it rests as long as it worked: half of one core at most, whatever relays send. */
export const SLICE = 20;

export const doubled = ({ first, most }: { readonly first: number; readonly most: number }, times: number): number =>
  Math.min(most, first * 2 ** Math.min(times, 30));

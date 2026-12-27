// The numbers of this part, each with its reason. Times are in seconds where they're about the world, as in Nostr, and
// in milliseconds where something waits here.

/** The relays of a new group, as long as nobody names others: all three kept and gave back everything in our tests. */
export const USUAL_RELAYS = ["wss://nos.lol", "wss://nostr.mom", "wss://nostr.bitcoiner.social"];
/** The most relays of a group. */
export const RELAYS = 5;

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

/** A second after a relay took something, Ringi looks whether it's there: for so many at once, and so many times. */
export const LOOK = 1_000;
export const LOOK_FOR = 100;
export const MISSES = 3;
/** The pause before a relay gets the same text again: doubled each time, up to the most. */
export const LATER = { first: 10_000, most: 60 * 60_000 };
/** A wrap is handed in for so long after it was made. Whoever reads goes back only so far: see `SPARE`. */
export const FRESH = 12 * 60 * 60_000;
/** As long as nobody says what time it is outside, that's looked at so often. */
export const TIME_AGAIN = 5_000;
/** The most wraps that are held here at once: of 6 kB each, seldom of 55. */
export const WRAPS = 200;
/** An item that one relay has is still offered to the others for so long, in seconds. */
export const AS_LONG_AS = 3 * 24 * 60 * 60;
/** Somebody who's new gets everything from whoever let them in. After so long the others send theirs too. */
export const NEWCOMER = 2 * 60_000;
/** The pause before an item goes once more to a key that still lacks it: doubled each time, up to the most. */
export const LACKING = { first: 60_000, most: 24 * 60 * 60_000 };
/** Notes are written together, so long after the first of them. If that failed, once more after a minute. */
export const NOTE_SOON = 100;
export const NOTE_AGAIN = 60_000;
/** How far a newcomer's items have come is noted so often: it's a bit for each item and relay. */
export const NOTE_PROGRESS = 10_000;
/** The most items that a newcomer is sent without asking: twenty keys at their limit. The note has to fit in a line. */
export const MOST_AT_ONCE = 40_000;
/** So many wraps are remembered as done, so that none is opened twice: each relay brings each of them. */
export const REMEMBERED = { wraps: 50_000 };
/**
 * Items of keys that haven't joined yet: so many wait here at most, with so many characters, and until their wrap is so
 * old, in seconds. That's a week and the two days that a wrap says it's older than it is.
 */
export const ASIDE = { items: 500, characters: 8_388_608, age: 9 * 24 * 60 * 60 };
/** If an item couldn't be written, it's read again from the relays after a minute, then less and less often. */
export const KEEP_AGAIN = { first: 60_000, most: 10 * 60_000 };
/** Ringi looks after itself so often: until the lists begin, and from then on. */
export const TICK = { first: 1_000, then: 10_000 };
/** The first list goes out once every relay has been read to the end, and so long after the start at the latest. */
export const LISTS_AFTER = 30_000;
/** After so long without any relay it's like a new start. */
export const OUT_OF_TOUCH = 10 * 60_000;
/** From where to read next time is noted so often: whatever is read twice does no harm. */
export const NOTE_READ = 60 * 60_000;
/** Lists: about so many ids in a range, and at most so many ranges. That holds for 65,000 items. */
export const IN_A_RANGE = 64;
export const RANGES = 1_024;
/** What's dated within so many seconds of a list's own time isn't in it: it may still be on its way. */
export const WITHIN = 120;
/** Somebody who lacks something asks for so many items at once, and names at most so many ids of their own. */
export const ASK = { items: 100, ids: 700 };
/**
 * How long an answer may take: until its first item, between two of them, and in all. Once as many have come as were
 * expected, the rest has a moment more. Then somebody else is asked.
 */
export const ASK_FOR = { first: 20_000, next: 5_000, rest: 2_000, all: 2 * 60_000 };
/**
 * The pause before somebody who had nothing for me is asked again: doubled each time, up to the most. What they only named
 * is asked for so many times.
 */
export const ASK_AGAIN = { first: 60_000, most: 60 * 60_000, offered: 3 };
/** A list goes out every ten minutes, while something is open. */
export const LIST_EVERY = 10 * 60_000;
/** Whoever has just started is told within so long, and then again after a pause: doubled each time, up to the most. */
export const TELL_WITHIN = 3_000;
export const TELL_AGAIN = { first: 30_000, most: LIST_EVERY };
/**
 * Of each key, one list and one question are looked at in so long, and a few more at once: whoever starts gets a list that
 * a relay still had, and the answer to their own right after it.
 */
export const HEAR = { every: 2_000, ahead: 8_000 };
/** Lists and questions that are older than this, or as much ahead, count for nothing. In seconds. */
export const RECENT = 15 * 60;
/** What's only for those who listen now is worth nothing after so long. */
export const STALE = 60_000;
/**
 * What relays only pass on is dated a little ahead, in seconds: the newest block can be some minutes old. strfry takes it
 * from one minute behind to fifteen ahead.
 */
export const AHEAD = 5 * 60;

/** How many wraps are asked for at once: what strfry gives at most, whatever is asked for. */
export const PAGE = 500;
/** More wraps with one and the same time nobody honest has: then the older ones are asked for, or it would never end. */
export const AT_ONE_TIME = 5_000;
/** So many wraps of no use in a row, and Ringi waits before it asks for older ones: that's two minutes of work. */
export const USELESS = { wraps: 20_000, rest: 60 * 60_000 };
/** The pause after a question that a relay didn't answer: doubled each time, up to the most. */
export const NO_ANSWER = { first: 60_000, most: 60 * 60_000 };
/** Everything is asked for anew after so long, and not sooner than so long after the last time. */
export const RENEW = 6 * 60 * 60_000;
export const SOONEST = 10 * 60_000;
/**
 * How far back reading begins, in seconds, from the moment up to which everything was read: a wrap says that it's up to
 * two days older than it is, it may have lain here for half a day before it was handed in, and half a day is to spare.
 */
export const SPARE = 3 * 24 * 60 * 60;
/** Every so often Ringi looks at the time outside. If it's gone on by more than so many seconds, the computer slept. */
export const WATCH = 60_000;
export const JUMP = 10 * 60;
/** Lists of the last ten minutes, in seconds: strfry still has those that are dated a few minutes ahead. */
export const JUST_NOW = 10 * 60;

/** Ringi works for this long, then it rests as long as it worked: half of one core at most, whatever relays send. */
export const SLICE = 20;

export const doubled = ({ first, most }: { readonly first: number; readonly most: number }, times: number): number =>
  Math.min(most, first * 2 ** Math.min(times, 30));

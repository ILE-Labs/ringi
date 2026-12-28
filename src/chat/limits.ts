// When the chat hears something, and how much. No study gives the numbers of the reminders: they're ours.

const [SECOND, MINUTE, HOUR, DAY] = [1_000, 60_000, 3_600_000, 86_400_000];

export const LIMITS = {
  /** So long after the last word about a request, those who are asked are reminded. */
  quiet: 3 * DAY,
  /** So long after that, whoever could sign instead is called, once. */
  backup: 3 * DAY,
  /** And from then on they're reminded this often, for as long as the request is open. */
  again: 7 * DAY,
  /** At night nobody is reminded, by the clock of the computer that posts: from this hour on, and until that one. */
  night: { from: 22, until: 8 },
  /** The highest number that a reminder can have. By then it's 19 years. */
  reminders: 999,
  /** What had ended so long before the group got its chat is no news. Two clocks can be a day off. */
  before: 2 * DAY,
  /** If no relay has answered for so long, others may know what isn't here. The page goes by the same time. */
  fresh: 10 * MINUTE,
  /** The most characters of one message, and the most people whom it can call (`allowed_mentions`). */
  characters: 2_000,
  called: 100,
  /** If the one before hasn't told the chat after so long, it's the next one's turn. */
  turn: 1 * MINUTE,
  /** In a group with many programs the turns are shorter, so that the last one's comes after this time at most. */
  turns: 8 * MINUTE,
  /** So long after the chat couldn't be reached it's tried again: the first time, and at most. */
  retry: { first: 15 * SECOND, most: 4 * MINUTE },
  /**
   * When nobody says whether a message is in the chat, it's sent again after each of these pauses, and then no more: each
   * time may call people. A chat that only hangs for some minutes, and has none of them, has to hear it all the same.
   */
  unsure: [2 * MINUTE, 10 * MINUTE],
  /** A message that Discord doesn't take isn't tried again before this. */
  refused: 1 * HOUR,
  /** Discord has so long for its answer, and the text of it can have so many characters. */
  answer: 15 * SECOND,
  said: 10_000,
  /** If it says that it was too much and not for how long. */
  rest: 1 * MINUTE,
  /** Longer than this nobody waits, whatever it says. */
  longest: 1 * DAY,
} as const;

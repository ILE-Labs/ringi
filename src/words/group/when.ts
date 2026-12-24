// Moments as people say them, by the clock on their own wall. A time that somebody else's program wrote is only their
// word: it's never shown as later than now.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface When {
  readonly now: number;
  /** "14:05" */
  readonly clock: (time: number) => string;
  /** "10 Dec", and "10 Dec 2025" when it wasn't this year. */
  readonly day: (time: number) => string;
  /** "9 Dec, 10:02" */
  readonly moment: (time: number) => string;
  /** How many midnights lie between that time and now. */
  readonly days: (time: number) => number;
  /** The same as `day` for a day that's written like 2027-01-14, and whether it's over. */
  readonly date: (day: string) => { readonly text: string; readonly isOver: boolean };
}

const formats = new Map<string | undefined, Intl.DateTimeFormat>();

/** `zone` is for tests. Without one it's this computer's own. */
export function whenOf(now: number, zone?: string): When {
  let format = formats.get(zone);
  if (format === undefined) {
    const parts = { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" } as const;
    format = new Intl.DateTimeFormat("en-US", { ...parts, hourCycle: "h23", calendar: "gregory", numberingSystem: "latn", ...(zone === undefined ? {} : { timeZone: zone }) });
    formats.set(zone, format);
  }
  const read = (time: number) => {
    const parts = new Map(format.formatToParts(Math.max(0, Math.min(time, now))).map(({ type, value }) => [type, Number(value)]));
    const [year = 0, month = 1, day = 1, hour = 0, minute = 0] = (["year", "month", "day", "hour", "minute"] as const).map((type) => parts.get(type));
    return { year, month, day, hour, minute };
  };
  const today = read(now);
  const dayNumber = ({ year, month, day }: { year: number; month: number; day: number }) => Date.UTC(year, month - 1, day) / 86_400_000;
  const dayText = ({ year, month, day }: { year: number; month: number; day: number }) =>
    `${day} ${MONTHS[month - 1]}${year === today.year ? "" : ` ${year}`}`;
  const clock = (time: number) => {
    const { hour, minute } = read(time);
    return [hour, minute].map((part) => `${part}`.padStart(2, "0")).join(":");
  };
  return {
    now,
    clock,
    day: (time) => dayText(read(time)),
    moment: (time) => `${dayText(read(time))}, ${clock(time)}`,
    days: (time) => dayNumber(today) - dayNumber(read(time)),
    date: (text) => {
      const [year = 0, month = 1, day = 1] = text.split("-").map(Number);
      const date = { year, month, day };
      return { text: dayText(date), isOver: dayNumber(date) < dayNumber(today) };
    },
  };
}

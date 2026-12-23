// Amounts, counts and moments as people read them, always in full: nothing is ever rounded.

const SHANNONS = 100_000_000n;

/** 1234567 as 1,234,567. */
export function grouped(value: bigint | number | string): string {
  return BigInt(value).toString().replace(/\B(?=(\d{3})+$)/g, ",");
}

/** An amount in shannons as CKB, to the last shannon: "1,234.00000593 CKB". */
export function ckb(shannons: bigint | string): string {
  const all = BigInt(shannons);
  const size = all < 0n ? -all : all;
  const part = (size % SHANNONS).toString().padStart(8, "0").replace(/0+$/, "");
  const whole = grouped(size / SHANNONS);
  return `${all < 0n ? "-" : ""}${whole}${part === "" ? "" : `.${part}`} CKB`;
}

/** "1 address", "3 addresses". */
export const count = (number: number, one: string, many: string): string =>
  `${grouped(number)} ${number === 1 ? one : many}`;

/** "a", "a and b", "a, b and c". */
export const listed = (items: readonly string[]): string =>
  items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const MONTHS = [
  ...["January", "February", "March", "April", "May", "June", "July"],
  ...["August", "September", "October", "November", "December"],
];

/** A moment in seconds since 1970 as "1 January 2031, 00:00 UTC". Beyond a date's range, "the year 300,000" or so. */
export function dateOf(seconds: bigint): string {
  const date = new Date(Number(seconds) * 1000);
  if (Number.isNaN(date.getTime())) {
    // A year has 31,556,952 seconds on average.
    return `about the year ${grouped(1970n + seconds / 31_556_952n)}`;
  }
  const two = (value: number) => value.toString().padStart(2, "0");
  const day = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  const clock = `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
  const rest = date.getUTCSeconds();
  return `${day}, ${clock}${rest === 0 ? "" : `:${two(rest)}`} UTC`;
}

/** A length of time in seconds, exactly: "30 days", "2 days, 3 hours and 1 second". */
export function duration(seconds: bigint): string {
  const units = [
    [86_400n, "day"],
    [3_600n, "hour"],
    [60n, "minute"],
    [1n, "second"],
  ] as const;
  let rest = seconds;
  const parts: string[] = [];
  for (const [size, name] of units) {
    const number = rest / size;
    rest %= size;
    if (number > 0n) parts.push(`${grouped(number)} ${name}${number === 1n ? "" : "s"}`);
  }
  return parts.length === 0 ? "0 seconds" : listed(parts);
}

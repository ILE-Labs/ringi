// Texts that somebody wrote and others read. They're shown as they are, so nothing in them may hide, or move what stands
// around it.

/**
 * Control characters, the two characters that break a line in Unicode, and those that turn the writing direction around
 * (Unicode's property Bidi_Control). They're listed here and not asked for by their property: everybody's Ringi has to
 * refuse the same ones, whatever version of Unicode its Node knows.
 */
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/;

/** Characters that show nothing. A text of nothing else is empty for whoever reads it. Listed for the same reason. */
const SHOWS_NOTHING =
  /^[\u0020\u00a0\u00ad\u034f\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200d\u202f\u205f-\u2064\u206a-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]*$/;

/** One line of plain text, without halves of characters. */
export const isPlainLine = (text: string): boolean => text.isWellFormed() && !FORBIDDEN.test(text);

export const isBlank = (text: string): boolean => SHOWS_NOTHING.test(text);

/** How many characters a text has, as Unicode counts them. */
export const lengthOf = (text: string): number => [...text].length;

/**
 * Whether this is an address on the web exactly as a browser writes it. In any other form the screen would show another
 * one than the browser opens. A name before an @ is refused too: it can look like the address and isn't it.
 */
export function isAddressOnTheWeb(text: string, protocol: "https:" | "wss:"): boolean {
  if (!URL.canParse(text)) return false;
  const url = new URL(text);
  return url.href === text && url.protocol === protocol && url.username === "" && url.password === "";
}

/** A day that there is, like 2027-01-14. */
export function isDay(text: string): boolean {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)?.map(Number) ?? [];
  if (year === undefined || month === undefined || day === undefined) return false;
  const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return day >= 1 && day <= days;
}

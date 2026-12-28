// What went wrong inside Ringi, for whoever repairs it: what kind of fault it was, and where in the code. Its message
// stays out, because that can hold anything: a key, the address of the group's chat, or what somebody has written.

/** So many places in the code, the innermost first. */
const PLACES = 8;

export function faultOf(error: unknown): string {
  if (!(error instanceof Error)) return "a fault that isn't an error";
  const { name, message, stack = "" } = error;
  const { code } = error as NodeJS.ErrnoException;
  const kind = [name, code].filter((each) => typeof each === "string" && /^\w{1,60}$/.test(each)).join(" ");
  // The message stands before the places, and can look like one.
  const after = message === "" ? 0 : stack.indexOf(message) + message.length;
  const places = Array.from(stack.slice(after).matchAll(/^ {4}at .*?([\w.-]+:\d+):\d+\)?$/gm), ([, place]) => place);
  return [kind === "" ? "Error" : kind, ...places.slice(0, PLACES)].join(", ");
}

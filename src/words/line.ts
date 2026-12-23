/** One thing that a signer has to know before signing. */
export interface Line {
  /**
   * `stop`: money would be lost for good, or the payment can't work. `careful`: something that the signer has to find
   * out or agree to first. `note`: all that an honest payment needs.
   */
  readonly tone: "stop" | "careful" | "note";
  readonly text: string;
  /** For whoever reports a problem: the specification's id of the warning, or one of Ringi's own. */
  readonly id: string;
  /** The other lines of this kind, when there are many. */
  readonly more?: readonly string[];
}

const line = (tone: Line["tone"]) => (id: string, text: string): Line => ({ tone, id, text });
export const stop = line("stop");
export const careful = line("careful");
export const note = line("note");

/** How a sentence about a payment that can't work begins and ends. */
export const NEVER = "This payment can never be sent, because";
export const NEW = "don't sign it, ask for a new one";

// The two public nodes of CKB's test network that Ringi asks, how much it takes from them, and the names for what can
// go wrong. Ringi believes neither node alone: each may be down, lag behind, or lie.

import type { Hex } from "../engine/sheet.ts";

export type Nodes = readonly [string, string];

/**
 * The two that CKB's own documentation lists for the test network (https://docs.nervos.org/docs/getting-started/rpcs).
 * On 23 December 2026 both ran CKB v0.210.0, commit 2592ddf. What `src/chain` says of CKB's behaviour was read in that
 * version's source, and seen in its answers.
 */
export const NODES: Nodes = ["https://testnet.ckb.dev/", "https://testnet.ckbapp.dev/"];

/** The test network's first block. A node with another one is refused, and that keeps the main network out. */
export const FIRST_BLOCK: Hex = "0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606";

/**
 * This deep, a block counts as settled: "24 confirmations when the rate reaches 2.5%", the share of undone blocks that
 * CKB aims at (https://docs.nervos.org/docs/tech-explanation/glossary, "Transaction Confirmation Number"). Neuron
 * waits for as many.
 */
export const SETTLED = 24n;

export interface Limits {
  /** Seconds for one question, from asking to the last byte of the answer. */
  readonly seconds: number;
  /**
   * Seconds for everything that one node is asked in one go, such as all pages of a list. The slower of the two nodes
   * takes about three for a page of 400 cells, so 80 for as many as Ringi takes.
   */
  readonly secondsInAll: number;
  /**
   * Bytes of one answer. The largest transaction that a node's pool takes, 512,000 bytes
   * (`util/types/src/core/tx_pool.rs`), comes as about a million.
   */
  readonly bytes: number;
  /**
   * Entries on one page of a list. CKB's own settings file recommends that a node gives out 400 at most
   * (`resource/ckb.toml`, `request_limit`), and both nodes take a question for that many.
   */
  readonly page: number;
  /** Entries of one list. */
  readonly entries: number;
  /**
   * Bytes of all the past payments that are kept of one address and one node. An ordinary one takes about 1,700, so
   * that's room for more of them than a list may have entries.
   */
  readonly kept: number;
  /** How often a list or a look is started when something changes while Ringi asks. */
  readonly starts: number;
  /** How many looks at an address in a row may build on earlier ones, before one starts from scratch. */
  readonly looks: number;
}

export const LIMITS: Limits = {
  seconds: 10,
  secondsInAll: 120,
  bytes: 4 * 1024 * 1024,
  page: 400,
  entries: 10_000,
  kept: 32 * 1024 * 1024,
  starts: 5,
  looks: 30,
};

/** Why there's no usable answer from a node. */
export type Trouble =
  /** It can't be reached, or it broke off. */
  | "unreachable"
  /** The answer took too long. */
  | "too-slow"
  /** The answer is larger than Ringi takes. */
  | "too-large"
  /** It answered with an HTTP status instead, such as 429 for too many questions. */
  | "http-status"
  /** What it sent isn't an answer to the question. */
  | "nonsense"
  /** It said that it can't answer. */
  | "error"
  /** Its first block isn't the test network's. */
  | "other-network"
  /** Something changed each time while Ringi asked. */
  | "unsettled";

/** Thrown inside `src/chain` only: whoever calls it gets the trouble as data. */
export class NodeTrouble extends Error {
  readonly trouble: Trouble;
  constructor(trouble: Trouble) {
    super(trouble);
    this.trouble = trouble;
  }
}

/** What one node said, or why it said nothing that can be used. */
export type Said<T> = ({ readonly ok: true; readonly node: string } & T) | Silent;
export interface Silent {
  readonly ok: false;
  readonly node: string;
  readonly trouble: Trouble;
}

/** What the two nodes said, in the order in which they're given. */
export type Both<T> = readonly [Said<T>, Said<T>];

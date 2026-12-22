// Sigsheet's test vectors, read from test/vectors.

import { readFileSync, readdirSync } from "node:fs";

const ROOT = new URL("./vectors/", import.meta.url);

export interface IndexEntry {
  readonly id: string;
  readonly kind: "case" | "attack" | "mainnet";
  readonly chain: string;
  readonly files: Readonly<Record<string, string>>;
}

export const INDEX = (
  JSON.parse(readFileSync(new URL("index.json", ROOT), "utf8")) as {
    vectors: readonly IndexEntry[];
  }
).vectors;

const FOLDERS = { case: "cases", attack: "attacks", mainnet: "mainnet" };

const folderOf = (vector: IndexEntry): URL =>
  new URL(`${FOLDERS[vector.kind]}/${vector.id}/`, ROOT);

export function fileOf(vector: IndexEntry, name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(name, folderOf(vector))));
}

/** The names of all files in a vector's folder, as its entry in index.json writes them. */
export function namesOf(vector: IndexEntry): string[] {
  return readdirSync(folderOf(vector), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      entry.parentPath.endsWith("partial")
        ? `partial/${entry.name}`
        : entry.name,
    )
    .sort();
}

export function vector(id: string): IndexEntry {
  const found = INDEX.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no vector ${id}`);
  return found;
}

/** The 2024 multisig's code hash on the development chain that some vectors come from. */
export const DEVELOPMENT_CHAIN = {
  multisig2024:
    "0x6283a479a3cf5d4276cd93594de9f1827ab9b55c7b05b3d28e4c2e0a696cfefd",
} as const;

export const chainOf = (entry: IndexEntry) =>
  entry.chain === "devnet" ? DEVELOPMENT_CHAIN : {};

/** Parsed JSON that a test may take apart and change. */
export type Loose = any;

export function valueOf(id: string, name: string): Loose {
  return JSON.parse(new TextDecoder().decode(fileOf(vector(id), name)));
}

/** The canonical text of plain JSON, written without the engine. */
export function textFrom(value: Loose): string {
  if (Array.isArray(value)) return `[${value.map(textFrom).join(",")}]`;
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  const members = Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${textFrom(value[key])}`);
  return `{${members.join(",")}}`;
}

export const encoded = (value: Loose): Uint8Array =>
  new TextEncoder().encode(textFrom(value));

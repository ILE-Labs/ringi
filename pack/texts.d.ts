// What `pack.ts` puts into the packed Ringi besides its code.
declare module "ringi:texts" {
  /** The page's files, by their paths in `src`, the scripts as finished JavaScript. */
  export const TEXTS: Readonly<Record<string, string>>;
  export const VERSION: string;
}

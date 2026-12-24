// A program looks at its whole group every few seconds, and most of what it works out then can't have changed: who can
// sign by these settings, what an address is. That needn't cost anything the second time.

/** Does a piece of work once for each thing, as long as somebody holds that thing. Only for what never changes. */
export function remembered<Thing extends object, Found>(work: (thing: Thing) => Found): (thing: Thing) => Found {
  const known = new WeakMap<Thing, { readonly found: Found }>();
  return (thing) => {
    const before = known.get(thing);
    if (before !== undefined) return before.found;
    const found = work(thing);
    known.set(thing, { found });
    return found;
  };
}

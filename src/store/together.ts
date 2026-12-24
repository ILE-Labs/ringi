/**
 * Does the same work again and again, never twice at a time. What comes while it's being done waits, and is then done
 * together: that way many callers at once cost one flush of the disk.
 */
export function together<T>(work: (all: readonly T[]) => Promise<void>): (some: readonly T[]) => Promise<void> {
  let last: Promise<void> = Promise.resolve();
  let next: { readonly all: T[]; readonly done: Promise<void> } | null = null;
  return (some) => {
    if (next === null) {
      const all: T[] = [];
      const done = last.then(() => {
        next = null;
        return work(all);
      });
      last = done.catch(() => {});
      next = { all, done };
    }
    for (const each of some) next.all.push(each);
    return next.done;
  };
}

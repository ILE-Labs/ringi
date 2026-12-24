/**
 * Does the same work again and again, never twice at a time. What comes while it's being done waits, and is then done
 * together: that way many callers at once cost one flush of the disk.
 */
export function together<T>(work: (all: readonly T[]) => Promise<void>): (one: T) => Promise<void> {
  let last: Promise<void> = Promise.resolve();
  let next: { readonly all: T[]; readonly done: Promise<void> } | null = null;
  return (one) => {
    if (next === null) {
      const all: T[] = [];
      const done = last.then(() => {
        next = null;
        return work(all);
      });
      last = done.catch(() => {});
      next = { all, done };
    }
    next.all.push(one);
    return next.done;
  };
}

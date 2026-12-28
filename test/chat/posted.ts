// What lies between the members in the long weeks, once more: the delivery as it is, each with a disk in memory, over
// three relays on this computer that do what strfry does. Their time is the weeks' own.

import type { Item } from "../../src/group/items.ts";
import { Post, type Item as Mail } from "../../src/post/index.ts";
import { secretOf } from "../group/items.ts";
import { Disk } from "../post/disk.ts";
import { Keeper } from "../post/keeper.ts";
import { Time } from "../post/time.ts";
import type { Random } from "../random.ts";
import type { Between, Line } from "./between.ts";
import type { Computer, Weeks } from "./weeks.ts";

function letterOf(item: Item): Mail {
  const { id, key, time } = item;
  if (item.type === "request") return { id, key, time, names: item.content.earlier };
  const about = item.type === "signature" || item.type === "refused" || item.type === "told" ? item.content.request : undefined;
  return { id, key, time, ...(about === undefined ? {} : { names: [about] }) };
}

export function posted(weeks: Weeks, random: Random, loss: number): Between {
  const time = new Time();
  const chance = () => random.next();
  const start = weeks.now;
  /** In seconds. */
  const now = (): number => (start + time.now()) / 1000;
  const keepers = [0, 1, 2].map((i) => new Keeper(`wss://${i}.relay.example/`, time, () => Math.floor(now()), () => 5 + 50 * chance()));
  for (const keeper of keepers) {
    // It says that it has taken it.
    keeper.refuses = () => {
      if (!random.chance(loss)) return undefined;
      weeks.count("lost by a relay");
      return "lie";
    };
  }
  /** What's sent is as long as an item, and only names it: to sign them all and to check each one takes too long. */
  const items = new Map<string, Item>();
  const textOf = ({ id }: Item): string => JSON.stringify({ id, room: "x".repeat(900) });

  const lineOf = (home: Computer): Line => {
    const { person, key } = home.ringi;
    const keys = weeks.stage.ringis.map((ringi) => ringi.key);
    const disk = new Disk(time, chance);
    const waiting = new Map<string, Item>();
    let post: Post | undefined;
    /** How many of the items on the disk its rules know. */
    let read = 0;
    let hasNetwork = true;
    let hangUps: (() => void)[] = [];
    const isOut = (id: string): boolean => {
      const { sent, has } = post?.shown(id) ?? { sent: [], has: [] };
      return keys.every((one) => one === key || sent.includes(one) || has.includes(one));
    };

    return {
      opens: () => {
        post = new Post({
          secret: secretOf(person),
          group: weeks.stage.id,
          relays: keepers.map(({ address }) => address),
          store: disk.open(),
          items: [...disk.items.keys()].map((id) => letterOf(items.get(id) as Item)),
          read: (text) => {
            const item = items.get(JSON.parse(text).id);
            return item === undefined ? { outcome: "refused" } : { item: letterOf(item) };
          },
          takes: () => "yes",
          itemsOfKey: 2_000,
          keys: () => keys,
          time: now,
          date: () => now() + home.off / 1000,
          isOpen: () => home.hasOpen,
          arrived: () => {},
          changed: () => {},
          dial: (address, ears) => {
            const line = (keepers.find((each) => each.address === address) as Keeper).dial(address, ears);
            const hangUp = () => {
              line.cut();
              time.after(0, ears.closed);
            };
            if (hasNetwork) hangUps.push(hangUp);
            else hangUp();
            return line;
          },
          clock: time,
          random: chance,
        });
        post.start();
      },
      closes: (isSudden) => {
        if (isSudden) disk.kill();
        void post?.stop();
        post = undefined;
        hangUps = [];
      },
      gives: (item) => {
        items.set(item.id, item);
        disk.items.set(item.id, textOf(item));
        waiting.set(item.id, item);
        post?.send(letterOf(item));
      },
      hears: () => {
        const come = [...disk.items.keys()].slice(read).map((id) => items.get(id) as Item);
        read += come.length;
        return come;
      },
      isUp: () => post?.relays.some(({ isRead }) => isRead) ?? false,
      waiting: () => {
        for (const id of waiting.keys()) if (isOut(id)) waiting.delete(id);
        return [...waiting.values()];
      },
      network: (isThere) => {
        hasNetwork = isThere;
        if (!isThere) for (const hangUp of hangUps.splice(0)) hangUp();
      },
    };
  };

  return {
    relays: keepers.map((keeper) => ({
      goes(isUp: boolean): void {
        keeper.isDown = !isUp;
        if (!isUp) keeper.hangUp();
      },
      forgets: () => keeper.forget(),
    })),
    lineOf,
    passes: async (milliseconds) => {
      await time.pass(milliseconds);
      weeks.stage.now = start + time.now();
    },
  };
}

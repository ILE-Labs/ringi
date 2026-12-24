// The files of finished payments, in the group's folder. Each is on the disk, whole, before the payment is sent: so what
// goes out after a crash is what went out before it.

import { constants } from "node:fs";
import { join } from "node:path";

import type { Hex } from "../engine/sheet.ts";
import { DISK, type Disk } from "../store/index.ts";
import type { Cannot } from "./group.ts";

const NOT_SAVED: Cannot = Object.freeze({
  outcome: "can't",
  reason: "payment.not-saved",
  sentence: "The finished payment can't be saved on this computer, so it isn't sent: make sure that the disk has room and lets Ringi write.",
});

export class PaymentFiles {
  readonly #folder: string;
  readonly #disk: Disk;
  readonly #kept = new Set<Hex>();

  constructor(groupFolder: string, disk: Disk = DISK) {
    this.#folder = join(groupFolder, "payments");
    this.#disk = disk;
  }

  /** Comes back when the file is on the disk. Until it has its own name it's nobody's, so half a one is never read. */
  async keep(payment: Hex, file: Uint8Array): Promise<Cannot | null> {
    if (this.#kept.has(payment)) return null;
    const path = join(this.#folder, `${payment}.json`);
    try {
      await this.#disk.mkdir(this.#folder);
      const { O_CREAT, O_TRUNC, O_WRONLY } = constants;
      const handle = await this.#disk.open(`${path}.part`, O_WRONLY | O_CREAT | O_TRUNC);
      try {
        const bytes = Buffer.from(file);
        for (let at = 0; at < bytes.length; ) {
          const { bytesWritten } = await handle.write(bytes, at, bytes.length - at, at);
          if (bytesWritten === 0) return NOT_SAVED;
          at += bytesWritten;
        }
        await handle.sync();
      } finally {
        await handle.close();
      }
      await this.#disk.rename(`${path}.part`, path);
      this.#kept.add(payment);
      return null;
    } catch {
      return NOT_SAVED;
    }
  }
}

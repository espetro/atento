import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as v from "valibot";
import type { ItemId } from "../domain/item.ts";
import type { Shots } from "../domain/library.ts";

const Stored = v.array(v.string());

/** One file of screenshots per item. An ItemId is 16 digits, so it cannot leave the folder. */
export class ShotFiles implements Shots {
  readonly #directory: string;

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.#directory = directory;
  }

  write(id: ItemId, shots: readonly string[]): void {
    writeFileSync(join(this.#directory, `${id}.json`), JSON.stringify(shots), { mode: 0o600 });
  }

  read(id: ItemId): string[] {
    const path = join(this.#directory, `${id}.json`);
    return existsSync(path) ? v.parse(Stored, JSON.parse(readFileSync(path, "utf8"))) : [];
  }
}

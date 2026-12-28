import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { TABLES } from "../src/core/tables";
import { writeWhole } from "./home";
import type { Mark, StageNote } from "./wire";

/*
 * What someone keeps in Limber, on disk: characters, animations, shots and pages. Every page that
 * connects, and the hidden app, take what they miss from here, so all of them show the same things.
 * The program does not look into the rows. It only keeps the bytes a page gives it.
 */

const fileOf = (table: string, id: string) => createHash("sha256").update(`${table}/${id}`).digest("hex").slice(0, 40);

export class Shelf {
  private readonly marks = new Map<string, Mark>();
  constructor(private readonly folder: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    this.load();
  }
  /** Reads what is there. Of several programs one keeps the shelf at a time, so this is done again when it is this one's turn. */
  load(): void {
    const { folder } = this;
    this.marks.clear();
    for (const name of readdirSync(folder)) {
      if (!name.endsWith(".mark")) continue;
      try {
        const mark = JSON.parse(readFileSync(join(folder, name), "utf8")) as Mark;
        if (mark.gone || existsSync(join(folder, name.replace(/mark$/, "row")))) this.marks.set(name, mark);
      } catch { /* A damaged note is left out, and the page that has the row brings it again. */ }
    }
  }
  get all(): readonly Mark[] { return [...this.marks.values()]; }

  private check(mark: Mark): string {
    if (!(TABLES as readonly string[]).includes(mark.table) || typeof mark.id !== "string" || !mark.id || !Number.isFinite(mark.at)) throw new Error("This is nothing Limber keeps.");
    return `${fileOf(mark.table, mark.id)}.mark`;
  }
  /** Keeps a row, unless a newer one is here. Says whether it was kept. */
  put(mark: Mark, data: Uint8Array): boolean {
    const name = this.check(mark);
    if ((this.marks.get(name)?.at ?? -1) >= mark.at) return false;
    writeWhole(join(this.folder, name.replace(/mark$/, "row")), data);
    this.note(name, { table: mark.table, id: mark.id, at: mark.at });
    return true;
  }
  /** Forgets a row for good, and remembers that it was deleted, so an older copy does not bring it back. */
  drop(mark: Mark): boolean {
    const name = this.check(mark);
    const was = this.marks.get(name);
    if (was && (was.at > mark.at || was.gone)) return false;
    this.note(name, { table: mark.table, id: mark.id, at: mark.at, gone: true });
    rmSync(join(this.folder, name.replace(/mark$/, "row")), { force: true });
    return true;
  }
  read(table: string, id: string): Uint8Array | null {
    const at = join(this.folder, `${fileOf(table, id)}.row`);
    return existsSync(at) ? readFileSync(at) : null;
  }
  private note(name: string, mark: Mark): void {
    writeWhole(join(this.folder, name), JSON.stringify(mark));
    this.marks.set(name, mark);
  }

  // The stage -----------------------------------------------------------------------------------
  get stage(): StageNote | null {
    try { return JSON.parse(readFileSync(join(this.folder, "stage.json"), "utf8")) as StageNote; } catch { return null; }
  }
  putStage(note: StageNote, data: Uint8Array): void {
    writeWhole(join(this.folder, "stage.row"), data);
    writeWhole(join(this.folder, "stage.json"), JSON.stringify(note));
  }
  readStage(): Uint8Array | null { try { return readFileSync(join(this.folder, "stage.row")); } catch { return null; } }
  seen(): void { const now = this.stage; if (now?.unseen) writeWhole(join(this.folder, "stage.json"), JSON.stringify({ ...now, unseen: null })); }
}

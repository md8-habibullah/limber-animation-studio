import type { AnimalShape } from "../labs/animals";
import type { Marks, Stand } from "../labs/autorig";
import type { Page } from "../labs/comic";
import type { Motion } from "./motion";
import { Rig, type RigBone } from "./rig";

/** An animation of the user's own, with the skeleton it was made on. */
export interface SavedMotion {
  readonly id: string;
  readonly savedAt: number;
  readonly motion: Motion;
  readonly bones: readonly RigBone[];
}
export interface SavedCharacter {
  readonly id: string;
  readonly savedAt: number;
  readonly name: string;
  readonly file: Blob;
  /** Set when its skeleton was made here: the file it came from and where the joints were put. */
  readonly rigged?: { readonly name: string; readonly file: Blob; readonly stand: Stand; readonly marks: Marks };
}
/** Enough to find or rebuild a character later. */
export interface CharacterRef {
  readonly id: string;
  readonly name: string;
  /** Set for an animal that was built here. */
  readonly shape?: AnimalShape;
}
export interface SavedFigure {
  readonly name: string;
  /** Someone in a pose, or one of the set pieces. */
  readonly who: { readonly character: CharacterRef; readonly motion: Motion; readonly held: readonly HeldRef[] } | null;
  readonly piece: string | null;
  readonly color: string | null;
  readonly place: readonly [number, number, number];
  readonly yaw: number;
  readonly size: number;
}
export interface HeldRef {
  readonly prop: string;
  readonly side: "l" | "r";
  readonly offset: { readonly move: readonly [number, number, number]; readonly turn: readonly [number, number, number] };
}
/** A picture on the storyboard, with the scene it was taken of. */
export interface SavedShot {
  readonly id: string;
  readonly savedAt: number;
  readonly order: number;
  readonly note: string;
  readonly width: number;
  readonly height: number;
  readonly picture: Blob;
  readonly camera: { readonly position: readonly [number, number, number]; readonly target: readonly [number, number, number]; readonly lens: number; readonly roll: number };
  readonly actor: SavedFigure;
  readonly figures: readonly SavedFigure[];
}
interface Tables {
  motions: SavedMotion;
  characters: SavedCharacter;
  shots: SavedShot;
  pages: Page;
}

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((ok, fail) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error ?? new Error("The browser could not reach its storage."));
  });

/** The user's work, kept in this browser. */
export class Store {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(): Promise<Store> {
    const request = indexedDB.open("limber", 2);
    request.onupgradeneeded = () => {
      for (const name of ["motions", "characters", "shots", "pages"] satisfies (keyof Tables)[]) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: "id" });
    };
    return new Store(await done(request));
  }

  async all<K extends keyof Tables>(table: K): Promise<Tables[K][]> {
    const rows = await done(this.db.transaction(table).objectStore(table).getAll() as IDBRequest<Tables[K][]>);
    return rows.sort((a, b) => b.savedAt - a.savedAt);
  }

  /** Resolves once the browser has the row on disk, not just in memory. */
  put<K extends keyof Tables>(table: K, row: Tables[K]): Promise<void> {
    return this.write(table, (rows) => rows.put(row));
  }
  remove(table: keyof Tables, id: string): Promise<void> {
    return this.write(table, (rows) => rows.delete(id));
  }

  private write(table: keyof Tables, act: (rows: IDBObjectStore) => IDBRequest): Promise<void> {
    return new Promise((ok, fail) => {
      const job = this.db.transaction(table, "readwrite", { durability: "strict" });
      job.oncomplete = () => ok();
      job.onabort = () => fail(job.error ?? new Error("The browser could not save this. Its storage may be full."));
      act(job.objectStore(table));
    });
  }
}

export const rigOf = (saved: SavedMotion): Rig => new Rig(saved.bones);

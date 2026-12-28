import { type Dirent, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { canOpen } from "../src/core/bundle";

/* The files an AI app may touch: only in the allowed folders, and never over another file unless that was allowed. */

export interface Found { /** As shown and sorted: from the folder that was asked for. */ readonly path: string; readonly at: string; readonly size: number }

/** Blender opens its own files for us, when it is there. */
const BLEND = ".blend";
const KINDS = new Set([...canOpen.split(","), BLEND]);
const MOST = 5000;
/** Names Windows keeps for devices, whatever follows the dot. */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

const real = (path: string) => realpathSync.native(path);
const within = (path: string, folder: string) => {
  const [a, b] = process.platform === "win32" ? [path.toLowerCase(), folder.toLowerCase()] : [path, folder];
  return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
};
/** Whether something is there, even a link that leads nowhere. */
const lexists = (path: string) => { try { lstatSync(path); return true; } catch { return false; } };
const home = (path: string) => path.replace(/^~(?=$|[\\/])/, homedir());

export class Folders {
  /** The allowed folders, where they really are. */
  readonly all: readonly string[];
  /** The same as they were given, which may lead through links. */
  private readonly given: readonly string[];
  constructor(folders: readonly string[], private readonly overwrite = false) {
    this.given = folders.map((f) => resolve(home(f)));
    for (const f of this.given) mkdirSync(f, { recursive: true });
    this.all = [...new Set(this.given.map(real))];
    if (!this.all.length) throw new Error("Give at least one folder.");
  }

  /** The real place of a path, or an error when it is outside. */
  private inside(path: string): string {
    let asked = path.trim();
    if (asked.startsWith("file:")) { try { asked = fileURLToPath(asked); } catch { throw new Error(`${path} is not a path on this computer.`); } }
    asked = home(asked);
    if (!asked || asked.includes("\0")) throw new Error("This path is empty or damaged.");
    const outside = () => new Error(`${path} is not in a folder Limber may use. It may use: ${this.all.join(", ")}. Put the file there, or ask the user to allow its folder in the settings of this AI app.`);
    const at = isAbsolute(asked) ? resolve(asked) : resolve(this.all[0]!, asked);
    // First by its words alone: only asking whether a path exists can already reach another computer.
    if (![...this.given, ...this.all].some((f) => within(at, f))) throw outside();
    // Then by where it really is, so no link leads out. What does not exist yet cannot be a link.
    let there = at;
    const rest: string[] = [];
    while (!lexists(there) && dirname(there) !== there) { rest.unshift(basename(there)); there = dirname(there); }
    let found: string;
    try { found = join(real(there), ...rest); } catch { throw new Error(`${path} is a link that leads nowhere.`); }
    if (!this.all.some((f) => within(found, f))) throw outside();
    return found;
  }

  /** Every file behind a path: the file itself, or all that Limber can open in a folder. */
  find(path: string): Found[] {
    const at = this.inside(path);
    if (!existsSync(at)) {
      const near = this.near(at);
      throw new Error(`There is no file at ${path}.${near.length ? ` In that folder: ${near.join(", ")}.` : ""}`);
    }
    if (!statSync(at).isDirectory()) return [{ path: basename(at), at, size: statSync(at).size }];
    const out: Found[] = [];
    this.walk(at, (found) => { if (KINDS.has(extname(found.at).toLowerCase())) out.push(found); return out.length < MOST; });
    if (!out.length) throw new Error(`There is nothing in ${path} that Limber can open.`);
    // Next to files that were exported from it, the .blend file is only the work behind them.
    const ready = out.filter((f) => extname(f.at).toLowerCase() !== BLEND);
    return ready.length ? ready : out;
  }
  /** What is in a folder, for choosing. */
  list(path?: string): { folder: string; files: Found[]; more: boolean } {
    const at = path ? this.inside(path) : this.all[0]!;
    if (!existsSync(at) || !statSync(at).isDirectory()) throw new Error(`There is no folder at ${path}.`);
    const files: Found[] = [];
    let more = false;
    this.walk(at, (found) => {
      if (!KINDS.has(extname(found.at).toLowerCase())) return true;
      if (files.length >= 200) { more = true; return false; }
      files.push(found);
      return true;
    });
    return { folder: at, files, more };
  }
  private near(at: string): string[] {
    const folder = dirname(at);
    return existsSync(folder) && statSync(folder).isDirectory() ? readdirSync(folder).filter((n) => KINDS.has(extname(n).toLowerCase())).slice(0, 12) : [];
  }
  /** Goes through a folder without following links, until `each` says it is enough. */
  private walk(folder: string, each: (found: Found) => boolean): void {
    const queue = [folder];
    for (let n = 0; queue.length && n < 2000; n++) {
      const now = queue.shift()!;
      let entries: Dirent[];
      try { entries = readdirSync(now, { withFileTypes: true }); } catch { continue; }
      for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (e.name.startsWith(".")) continue;
        const at = join(now, e.name);
        if (e.isDirectory()) { if (e.name !== "node_modules") queue.push(at); }
        else if (e.isFile() && !each({ path: relative(folder, at).split(sep).join("/"), at, size: statSync(at).size })) return;
      }
    }
  }

  /**
   * Writes a file that Limber made. `asked` is a name or path from the AI. The ending always stays the
   * one that fits what is in the file.
   */
  async write(made: string, data: Uint8Array, asked?: string): Promise<string> {
    const ending = extname(made);
    // Cleaned before anything looks at the path: on Windows, asking for "con" reaches a device.
    const to = (asked?.trim() || made).replace(/[^\\/]+$/, (n) => (/^(\.\.?|~)$/.test(n) ? n : cleanName(n)));
    let place = this.inside(to);
    if (/[\\/]$/.test(to) || (existsSync(place) && statSync(place).isDirectory())) place = join(place, made);
    if (extname(place).toLowerCase() !== ending.toLowerCase()) place += ending;
    const folder = this.inside(dirname(place));
    const name = cleanName(basename(place));
    mkdirSync(folder, { recursive: true });
    const stem = name.slice(0, name.length - ending.length);
    for (let n = 1; n < 10_000; n++) {
      const at = join(folder, n > 1 ? `${stem} ${n}${ending}` : name);
      // Followed again with its own name, since the file itself may be a link that leads out.
      this.inside(at);
      try {
        const file = await open(at, this.overwrite ? "w" : "wx");
        try { await file.writeFile(data); } finally { await file.close(); }
        return at;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    throw new Error(`There are too many files called ${name} already.`);
  }

  /** Writes files that belong together into a folder of their own, a new one unless overwriting was allowed. */
  async writeAll(name: string, files: readonly { readonly path: string; readonly data: Uint8Array }[], asked?: string): Promise<{ readonly folder: string; readonly written: readonly string[] }> {
    const own = cleanName(name);
    // An ending says what was thought to come out, and a folder has none.
    const to = asked?.trim().replace(/\.(zip|fbx|glb|bvh|vrma)$/i, "") || own;
    let place = this.inside(to);
    if (/[\\/]$/.test(to) || this.all.includes(place)) place = join(place, own);
    place = join(dirname(place), cleanName(basename(place)));
    let folder = place;
    for (let n = 2; !this.overwrite && lexists(folder); n++) folder = `${place} ${n}`;
    mkdirSync(this.inside(folder), { recursive: true });
    const written: string[] = [];
    for (const f of files) written.push(await this.write(f.path, f.data, join(folder, ...f.path.split("/").map(cleanName))));
    return { folder, written };
  }
}

/** A file name that every system accepts. */
export function cleanName(name: string): string {
  const clean = name.normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_").replace(/[. ]+$/, "").slice(-180) || "file";
  return DEVICE.test(clean) || clean.startsWith(".") ? `_${clean}` : clean;
}

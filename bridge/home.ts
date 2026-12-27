import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/*
 * Limber's own folder on this computer: the secret of this installation, the settings, and the
 * things kept in Limber. Other people who log in to the computer cannot read it.
 */

export interface Settings {
  readonly secret: string;
  /** Folders AI apps may read and write in, besides those given at the start. */
  readonly folders?: readonly string[];
  /** Whether a file may be written over. Otherwise the new one gets a number. */
  readonly overwrite?: boolean;
  /** Addresses of other copies of the app that may ask to connect, such as "https://limber.example". */
  readonly sites?: readonly string[];
}

export const homeOf = (env: NodeJS.ProcessEnv = process.env): string => env.LIMBER_HOME || (process.platform === "win32" && env.APPDATA ? join(env.APPDATA, "Limber") : join(homedir(), ".limber"));

/** Writes a file so that a crash leaves the old one or the new one, and never half of one. */
export function writeWhole(path: string, data: string | Uint8Array): void {
  const beside = `${path}.${randomBytes(4).toString("hex")}.new`;
  writeFileSync(beside, data, { mode: 0o600 });
  renameSync(beside, path);
}

export class Home {
  readonly settings: Settings;
  constructor(readonly folder: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (process.platform !== "win32") chmodSync(folder, 0o700);
    const file = join(folder, "settings.json");
    let read: Partial<Settings> = {};
    if (existsSync(file)) {
      try { read = JSON.parse(readFileSync(file, "utf8")) as Partial<Settings>; } catch { throw new Error(`${file} is damaged. Correct it, or delete it to begin with new settings.`); }
    }
    if (typeof read.secret !== "string" || read.secret.length < 32) {
      read = { ...read, secret: randomBytes(32).toString("hex") };
      writeWhole(file, `${JSON.stringify(read, null, 2)}\n`);
      // Two programs that start at the same moment must end up with the same secret.
      read = JSON.parse(readFileSync(file, "utf8")) as Settings;
    }
    this.settings = read as Settings;
  }
  /** The key for one use, such as one website. Nobody can work out another from it. */
  key(what: string): string { return createHmac("sha256", this.settings.secret).update(what).digest("hex"); }
  proof(key: string, word: string): string { return createHmac("sha256", key).update(word).digest("hex"); }
  /** Compares without telling, by the time it takes, how much was right. */
  static same(a: string, b: string): boolean {
    const [x, y] = [Buffer.from(a), Buffer.from(b)];
    return x.length === y.length && timingSafeEqual(x, y);
  }
}

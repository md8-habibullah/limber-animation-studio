import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Newer } from "./said";

/*
 * Looks for a newer version on the project's page, only when a person asks. On Windows it fetches the installer too.
 * GitHub gives the checksum of every file, so a damaged or cut off download is never started.
 */

const LATEST = "https://api.github.com/repos/md8-habibullah/limber-animation-studio/releases/latest";
const OWN = /^https:\/\/github\.com\/md8-habibullah\/limber-animation-studio\/releases\/download\//;

interface Release { readonly tag_name: string; readonly body?: string; readonly assets: readonly { readonly name: string; readonly size: number; readonly digest?: string | null; readonly browser_download_url: string }[] }
export interface Found extends Omit<Newer, "itself"> { readonly checksum: string }

/** The file of a release that fits a computer. `image` is a Linux AppImage. */
export const fileFor = (system: string, arch: string, image = false): string => system === "win32" ? "Limber-Setup.exe" : system === "darwin" ? `Limber-mac-${arch === "arm64" ? "apple-silicon" : "intel"}.dmg` : `Limber-linux-${arch === "arm64" ? "arm64" : "x64"}.${image ? "AppImage" : "deb"}`;

/** Whether `a` is a later version than `b`. Both look like 1.2.3. */
export function later(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.replace(/^v/, "").split(/[-+]/)[0]!.split(".").map((n) => Number(n) || 0)) as [number[], number[]];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

type Fetch = (url: string, set?: RequestInit) => Promise<Response>;
/** The file called `name` of a newer version, or null when this one is the newest. `test` is a server on this computer that stands in for GitHub. */
export async function findNewer(now: string, name: string, get: Fetch, test: string | null = null): Promise<Found | null> {
  const reply = await get(test ?? LATEST, { headers: { accept: "application/vnd.github+json", "user-agent": "Limber" } }).catch(() => { throw new Error("The project's page could not be reached. Look whether this computer has internet."); });
  // Nothing has been released yet.
  if (reply.status === 404) return null;
  if (!reply.ok) throw new Error(`The project's page did not answer as it should (${reply.status}). Try again later.`);
  const release = await reply.json() as Release;
  const version = release.tag_name.replace(/^v/, "");
  const file = release.assets.find((a) => a.name === name);
  if (!file || !later(version, now)) return null;
  const checksum = /^sha256:([0-9a-f]{64})$/.exec(file.digest ?? "")?.[1];
  if (!checksum || !(test ? file.browser_download_url.startsWith(new URL(test).origin) : OWN.test(file.browser_download_url))) throw new Error("The new version cannot be checked, so it is not fetched from here. Get it from the project's page.");
  return { version, size: file.size, notes: (release.body ?? "").slice(0, 4000), from: file.browser_download_url, checksum };
}

/** Fetches the installer into `folder`, and gives back its path once its checksum is right. */
export async function fetchInstaller({ from, checksum, size, version }: Found, folder: string, get: Fetch, onfetch: (done: number) => void): Promise<string> {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const reply = await get(from).catch(() => null);
  if (!reply?.ok || !reply.body) throw new Error("The new version could not be fetched. Try again later.");
  const part = join(folder, "part");
  const file = createWriteStream(part);
  const sum = createHash("sha256");
  let came = 0;
  try {
    for await (const piece of reply.body) {
      sum.update(piece);
      came += piece.length;
      if (came > size) break;
      if (!file.write(piece)) await new Promise<void>((ok) => file.once("drain", ok));
      onfetch(came / size);
    }
  } catch { throw new Error("The connection broke while the new version was fetched. Try again."); } finally { await new Promise<void>((ok) => file.end(ok)); }
  if (came !== size || sum.digest("hex") !== checksum) throw new Error("The new version arrived damaged, so it was not started. Try again.");
  const at = join(folder, `Limber-Setup-${version.replace(/[^\w.-]/g, "")}.exe`);
  await rename(part, at);
  return at;
}

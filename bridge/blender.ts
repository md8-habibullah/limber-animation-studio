import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, win32 } from "node:path";
import { promisify } from "node:util";
import script from "./open_blend.py?raw";

/*
 * Opens .blend files with the Blender on this computer. Only Blender can read them, so it is started
 * hidden, with its own settings left aside and with the scripts inside the file switched off.
 */

const run = promisify(execFile);
const newest = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });
const inside = (folder: string) => { try { return readdirSync(folder).sort(newest); } catch { return []; } };

/** Places where Blender may be, the likeliest first. */
export function blenders(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform, list: (folder: string) => string[] = inside): string[] {
  if (env.LIMBER_BLENDER) return [env.LIMBER_BLENDER];
  if (platform === "win32") {
    const programs = [env.ProgramFiles, env["ProgramFiles(x86)"]].filter((p) => p !== undefined);
    return [
      ...programs.flatMap((p) => { const own = win32.join(p, "Blender Foundation"); return list(own).map((v) => win32.join(own, v, "blender.exe")); }),
      ...programs.map((p) => win32.join(p, "Steam", "steamapps", "common", "Blender", "blender.exe")),
      ...(env.LOCALAPPDATA ? [win32.join(env.LOCALAPPDATA, "Microsoft", "WindowsApps", "blender.exe")] : []),
    ];
  }
  if (platform === "darwin") return ["/Applications", `${env.HOME}/Applications`].flatMap((p) => list(p).filter((n) => /^Blender.*\.app$/.test(n)).map((n) => `${p}/${n}/Contents/MacOS/Blender`));
  return (env.PATH ?? "").split(delimiter).filter(Boolean).map((p) => join(p, "blender"));
}
const runs = (path: string) => { try { accessSync(path, process.platform === "win32" ? constants.F_OK : constants.X_OK); return true; } catch { return false; } };

/** Blender unpacked from a ZIP is in no known place, but Windows knows which program opens its files. */
async function registered(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  for (const key of ["HKCU\\Software\\Classes", "HKLM\\Software\\Classes"]) for (const kind of ["blendfile", ...await run("reg", ["query", `${key}\\.blend`, "/ve"], { windowsHide: true }).then((r) => [/REG_SZ\s+(\S+)/.exec(r.stdout)?.[1] ?? "blendfile"], () => [])]) {
    const said = await run("reg", ["query", `${key}\\${kind}\\shell\\open\\command`, "/ve"], { windowsHide: true }).catch(() => null);
    const program = /"([^"]+\.exe)"/i.exec(said?.stdout ?? "")?.[1];
    const own = program && join(dirname(program), "blender.exe");
    if (own && existsSync(own)) return own;
  }
  return null;
}
let known: string | null = null;
/** Where Blender is, or null. */
export async function findBlender(): Promise<string | null> {
  if (known && runs(known)) return known;
  return known = blenders().find(runs) ?? await registered();
}

export const NO_BLENDER = "Only Blender can read .blend files, and Limber did not find it on this computer. Install Blender, or open the file elsewhere and use File, Export, glTF 2.0.";
/** Turns a .blend file into a GLB. `from` is its path, or what is in it. Pictures that lie beside it come along, from `folders` only if they are given. */
export async function readBlend(from: string | Uint8Array, signal?: AbortSignal, folders: readonly string[] | null = null): Promise<Buffer> {
  const program = await findBlender();
  if (!program) throw new Error(NO_BLENDER);
  const folder = mkdtempSync(join(tmpdir(), "limber-blend-"));
  try {
    const [file, helper, out] = [typeof from === "string" ? from : join(folder, "file.blend"), join(folder, "open_blend.py"), join(folder, "out.glb")];
    if (typeof from !== "string") writeFileSync(file, from);
    writeFileSync(helper, script);
    let heard = "";
    try {
      const said = await run(program, ["--background", "--factory-startup", "--disable-autoexec", file, "--python-exit-code", "1", "--python", helper, "--", out, JSON.stringify(folders)], { signal, timeout: 5 * 60_000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
      heard = said.stdout + said.stderr;
    } catch (error) {
      const { killed, stdout = "", stderr = "", message } = error as Error & { killed?: boolean; stdout?: string; stderr?: string };
      if (signal?.aborted) throw error;
      if (killed) throw new Error("Blender took longer than five minutes with this file. Open it in Blender and use File, Export, glTF 2.0.");
      heard = `${stdout}${stderr}` || message;
    }
    if (!existsSync(out)) throw new Error(`Blender could not turn this file into a GLB. ${why(heard)}Open it in Blender and use File, Export, glTF 2.0.`);
    return await readFile(out);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
/** The line in Blender's many that says what went wrong. */
const why = (heard: string) => { const line = heard.split(/\r?\n/).filter((l) => /error|not a blend|cannot|failed/i.test(l)).at(-1)?.trim(); return line ? `It said: ${line.slice(0, 200)} ` : ""; };
export const glbName = (path: string): string => `${basename(path).replace(/\.blend$/i, "")}.glb`;

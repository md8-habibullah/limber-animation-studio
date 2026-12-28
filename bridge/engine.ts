import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";
import type { Writable } from "node:stream";

/*
 * Runs Limber hidden, in a browser that is on the computer anyway, for as long as an AI app works and
 * no one has Limber open. The browser gets a folder of its own, so it never touches anyone's tabs,
 * history or passwords.
 */

/** Browsers that can run it, the likeliest first. */
export function browsers(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): string[] {
  if (env.LIMBER_BROWSER) return [env.LIMBER_BROWSER];
  if (platform === "win32") {
    const places = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter((p) => p !== undefined);
    return ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"].flatMap((p) => places.map((place) => `${place}\\${p}`));
  }
  if (platform === "darwin") return ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"].flatMap((n) => ["/Applications", `${env.HOME}/Applications`].map((place) => `${place}/${n}.app/Contents/MacOS/${n}`));
  const names = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge-stable", "microsoft-edge", "brave-browser", "brave", "brave-origin"];
  // A browser from a snap cannot use hidden folders, so those come last.
  const places = (env.PATH ?? "").split(delimiter).filter(Boolean).sort((a, b) => Number(a.startsWith("/snap")) - Number(b.startsWith("/snap")));
  return places.flatMap((place) => names.map((n) => ({ at: join(place, n), rank: names.indexOf(n) + (place.startsWith("/snap") ? 100 : 0) }))).sort((a, b) => a.rank - b.rank).map(({ at }) => at);
}
const runs = (path: string) => { try { accessSync(path, process.platform === "win32" ? constants.F_OK : constants.X_OK); return true; } catch { return false; } };

/**
 * The file of a Linux AppImage, if this runs from one. Its inside lies in a new place at every start, so only the file can be
 * started again. An AI app may be an AppImage too, and what it says about its own file must not be taken for ours.
 */
export const appImage = (env: NodeJS.ProcessEnv = process.env, program: string = process.execPath): string | null => env.APPIMAGE && env.APPDIR && program.startsWith(`${env.APPDIR}/`) ? env.APPIMAGE : null;
/** The desktop app brings its own browser: itself. AI apps start it as plain Node, and this starts it as the app again. */
const OWN = process.versions.electron && process.env.ELECTRON_RUN_AS_NODE && !process.env.LIMBER_BROWSER ? appImage() ?? process.execPath : null;
/** On Linux even a hidden window asks for a screen, and ends at once where there is none, such as on a server. */
export const noScreen = (env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): string[] => platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY ? ["--ozone-platform=headless", "--use-angle=swiftshader"] : [];
const ownArgs = (address: string) => [...(process.env.LIMBER_DESKTOP ? [process.env.LIMBER_DESKTOP] : []), ...noScreen(), `--hidden-page=${address}`];
/** The desktop app without the word that makes it plain Node. */
const asApp = (): NodeJS.ProcessEnv => { const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env; return env; };

const FLAGS = [
  "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-component-update", "--disable-background-networking", "--disable-default-apps",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--mute-audio", "--window-size=1280,800",
  // Computers without a graphics card draw with the processor. Only our own page ever runs here.
  "--enable-unsafe-swiftshader",
];

export class Engine {
  /** Told when the hidden browser ended, for whatever reason. */
  onquit: () => void = () => {};
  private child: ChildProcess | null = null;
  private token = "";
  private working = 0;
  private idle: NodeJS.Timeout | undefined;

  /** `folder` is the browser's own. `rest` is how many milliseconds it stays without work. */
  constructor(private readonly folder: string, private readonly rest: number, private readonly say: (text: string) => void) {}

  owns(token: string): boolean { return token === this.token; }

  async start(address: string): Promise<void> {
    if (this.child) return;
    const program = OWN ?? browsers().find(runs);
    if (!program) throw new Error("To work while Limber is closed, it needs Chrome, Edge, Brave or Chromium on this computer, and none was found. Ask the user to open Limber and to connect it with its AI button, or to set LIMBER_BROWSER to the path of their browser.");
    for (let tries = 0; ; tries++) {
      const token = randomBytes(16).toString("hex");
      this.token = token;
      // A browser that did not end yet still holds the folder. Another one is taken then.
      const folder = tries < 2 ? this.folder : `${this.folder}-${process.pid}`;
      // The browser closes by itself when the pipes to this program break, so a crash here leaves nothing behind.
      const child = OWN ? spawn(OWN, ownArgs(`${address}/#hidden=${token}`), { stdio: ["ignore", "ignore", "pipe"], windowsHide: true, env: asApp() })
        : spawn(program, [...FLAGS, `--user-data-dir=${folder}`, "--remote-debugging-pipe", `${address}/#hidden=${token}`], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], windowsHide: true });
      let heard = "";
      child.stderr!.on("data", (d: Buffer) => { heard = (heard + String(d)).slice(-2000); });
      for (const pipe of child.stdio.slice(3)) pipe?.on("error", () => {});
      (child.stdio[4] as NodeJS.ReadableStream | null | undefined)?.resume();
      const early = await new Promise<string | null>((ok) => {
        const timer = setTimeout(() => ok(null), 1200);
        child.once("error", (e) => { clearTimeout(timer); ok(e.message); });
        child.once("exit", (code) => { clearTimeout(timer); ok(`it ended with ${code}. ${heard.trim().split("\n").at(-1) ?? ""}`); });
      });
      if (early === null) {
        this.child = child;
        child.once("exit", () => { if (this.child === child) { this.child = null; this.token = ""; clearTimeout(this.idle); this.onquit(); } });
        this.say(`Limber runs hidden in ${program}.`);
        this.wait();
        return;
      }
      if (tries > 2) throw new Error(`The browser at ${program} could not run Limber hidden: ${early} Ask the user to open Limber and to connect it with its AI button.`);
      await new Promise((ok) => setTimeout(ok, 700));
    }
  }

  /** Counts work, so it never closes in the middle of it. */
  busy(on: boolean): void {
    this.working += on ? 1 : -1;
    this.wait();
  }
  private wait(): void {
    clearTimeout(this.idle);
    if (!this.child || this.working > 0) return;
    this.idle = setTimeout(() => { this.say("Nothing to do for a while, so the hidden Limber closes."); void this.stop(); }, this.rest);
    this.idle.unref();
  }

  async stop(): Promise<void> {
    const { child } = this;
    if (!child) return;
    this.child = null;
    this.token = "";
    clearTimeout(this.idle);
    const gone = new Promise<void>((ok) => child.once("exit", () => ok()));
    if (OWN) child.kill(); else (child.stdio[3] as Writable).write(`${JSON.stringify({ id: 1, method: "Browser.close" })}\0`);
    const late = setTimeout(() => child.kill("SIGKILL"), 4000);
    await gone;
    clearTimeout(late);
    this.onquit();
  }

  /** Opens an address in the person's own browser. */
  showPerson(address: string): void {
    const [program, ...args] = process.env.LIMBER_SHOW ? [process.env.LIMBER_SHOW, address] : OWN ? [OWN, ...(process.env.LIMBER_DESKTOP ? [process.env.LIMBER_DESKTOP] : []), "--from-ai"]
      : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", address] : process.platform === "darwin" ? ["open", address] : ["xdg-open", address];
    const child = spawn(program!, args, { stdio: "ignore", detached: true, windowsHide: true, ...(OWN && { env: asApp() }) });
    child.on("error", (e) => this.say(`Could not open the browser: ${e.message}`));
    child.unref();
  }
}

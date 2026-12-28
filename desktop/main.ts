import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, Menu, nativeTheme, net, protocol, screen, session, shell } from "electron";
import { zipSync } from "fflate";
import { readBlend } from "../bridge/blender";
import { appImage } from "../bridge/engine";
import { Folders } from "../bridge/folders";
import { Guide } from "../bridge/guide";
import { Home, homeOf, writeWhole } from "../bridge/home";
import { pageWord } from "../bridge/hub";
import type { Line } from "../bridge/line";
import { HUBS, pageFile, rules } from "../bridge/pages";
import { makeProgram } from "../bridge/program";
import { DESKTOP } from "../bridge/wire";
import { canOpen } from "../src/core/bundle";
import { type About, type AskName, type Asks, CHANNEL, type Opened, type Start } from "./said";
import { fetchInstaller, fileFor, findNewer, type Found } from "./update";

/*
 * Limber as a program of its own. The window shows the same app as a browser would. This side adds what
 * a page cannot do: the computer's own windows for files, files that open with a double-click, Blender's
 * files, updates, and the program for AI apps, so nothing else has to be installed.
 */

const [SCHEME, HOST] = DESKTOP.split("://") as [string, string];
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }]);

const given = (name: string) => { const found = process.argv.find((a) => a === name || a.startsWith(`${name}=`)); return found === undefined ? null : found.slice(name.length + 1); };
/** Set when an AI app works while nobody has Limber open: the address of the page to run out of sight. */
const HIDDEN = given("--hidden-page");
/** Set when an AI app starts an AppImage, which only passes it on. */
const FOR_AI = given("--for-ai") !== null;
const home = new Home(homeOf());
// Chromium keeps its own files here, beside Limber's and not among them. A hidden Limber must not share them with an open one.
app.setPath("userData", join(home.folder, FOR_AI ? "app-ai" : HIDDEN === null ? "app" : "app-hidden"));
app.setAppUserModelId("dev.habibullah.limber");
// Without a graphics card or its driver, the processor draws. Chromium wants to be told that this is meant, because of foreign pages, and only our own page ever runs here.
app.commandLine.appendSwitch("enable-unsafe-swiftshader");
const say = (text: string) => { process.stderr.write(`Limber: ${text}\n`); };

/** The folder with the program for AI apps. The app's page lies in it too. */
const AI = [join(process.resourcesPath, "ai"), join(import.meta.dirname, "../release/desktop/ai")].find((p) => existsSync(join(p, "limber.mjs")))!;
const PAGE = join(AI, "app");
const IMAGE = appImage();
/** AI apps start this very program as plain Node, so nobody has to install Node. An AppImage can be started only as a whole. */
const START: Start = IMAGE ? { command: IMAGE, args: ["--for-ai"], env: {} } : { command: process.execPath, args: [join(AI, "limber.mjs")], env: { ELECTRON_RUN_AS_NODE: "1", ...(!app.isPackaged && { LIMBER_DESKTOP: import.meta.dirname }) } };

if (FOR_AI) passOn();
else if (HIDDEN !== null) runHidden(HIDDEN);
else if (!app.requestSingleInstanceLock()) app.quit();
else run();

/** Starts the program for AI apps from inside an AppImage, and stays as long as it runs, because the files go when this ends. */
function passOn(): void {
  app.disableHardwareAcceleration();
  const child = spawn(process.execPath, [join(AI, "limber.mjs"), ...process.argv.slice(process.argv.indexOf("--for-ai") + 1)], { stdio: "inherit", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  child.once("error", () => app.exit(1));
  child.once("exit", (code) => app.exit(code ?? 1));
  app.on("will-quit", () => child.kill());
}

// Hidden, for an AI ---------------------------------------------------------------------------------
function runHidden(address: string): void {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/#hidden=\w+$/.test(address)) { app.exit(2); return; }
  app.commandLine.appendSwitch("mute-audio");
  void app.whenReady().then(async () => {
    const window = new BrowserWindow({ show: false, width: 1280, height: 800, paintWhenInitiallyHidden: true, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    guard(window, new URL(address).origin);
    window.webContents.on("render-process-gone", () => app.exit(1));
    await window.loadURL(address).catch(() => app.exit(1));
    // When the program that wanted it is gone, it is of no use to anyone.
    let missed = 0;
    const { origin, hash } = new URL(address);
    setInterval(() => {
      net.fetch(`${origin}/limber/hello?nonce=stay&hidden=${hash.slice("#hidden=".length)}`).then(async (r) => { missed = r.ok && ((await r.json()) as { yours?: boolean }).yours ? 0 : missed + 1; }).catch(() => { missed++; }).finally(() => { if (missed > 1) app.exit(0); });
    }, 3000);
  });
}

// The window ------------------------------------------------------------------------------------------
/** Keeps a window on its own page. Links lead to the person's browser, and nothing gets rights it does not need. */
function guard(window: BrowserWindow, own: string): void {
  const { webContents } = window;
  webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: "deny" }; });
  webContents.on("will-navigate", (e) => { if (!e.url.startsWith(`${own}/`)) e.preventDefault(); });
  webContents.on("will-attach-webview", (e) => e.preventDefault());
  const allowed = new Set(["clipboard-sanitized-write", "fileSystem", "fullscreen", "local-network-access", "loopback-network", "local-network"]);
  session.defaultSession.setPermissionRequestHandler((asker, what, answer) => answer(asker === webContents && allowed.has(what)));
  session.defaultSession.setPermissionCheckHandler((asker, what) => asker === webContents && allowed.has(what));
}

interface Spot { x?: number; y?: number; width: number; height: number; full?: boolean }
function run(): void {
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, "package.json"), "utf8")) as { version: string };
  const about: About = { version, system: process.platform, key: home.key(pageWord(DESKTOP)), start: START };
  const spotFile = join(app.getPath("userData"), "window.json");
  let window: BrowserWindow | null = null;
  let line: Line | null = null;
  /** The page is up and listens. */
  let up = false;
  let waiting: Opened[] = [];
  let closing = false;
  let stored: (() => void) | null = null;
  const crashes: number[] = [];

  // Files -------------------------------------------------------------------------------------------
  /** The only paths the page may write to: those a person chose. */
  const known = new Set<string>();
  const kinds = new Set([...canOpen.split(","), ".blend"]);
  /** Files among the words the program was started with, as Windows gives them after a double-click. */
  const filesIn = (words: readonly string[], from: string) => words.slice(1).filter((w) => !w.startsWith("-") && kinds.has(extname(w).toLowerCase())).map((w) => resolve(from, w)).filter((p) => { try { return statSync(p).isFile(); } catch { return false; } });
  const bring = async (paths: readonly string[]) => {
    for (const place of paths) {
      try {
        const opened: Opened = { name: basename(place), data: await readFile(place), place };
        known.add(place);
        if (up) window?.webContents.send(`${CHANNEL}open`, opened); else waiting.push(opened);
      } catch (error) { void dialog.showMessageBox({ type: "error", title: "Limber", message: `${basename(place)} could not be opened.`, detail: (error as Error).message }); }
    }
  };
  const lastFolder = (() => { let folder: string | null = null; return { get: () => folder ?? app.getPath("documents"), set: (place: string) => { folder = dirname(place); } }; })();

  // What the page asks for ----------------------------------------------------------------------------
  let newer: Found | null = null;
  const asks: { [N in AskName]: (set: Parameters<Asks[N]>[0]) => ReturnType<Asks[N]> | Promise<ReturnType<Asks[N]>> } = {
    place: async ({ name, about: what }) => {
      // Nobody is there to answer while the app is tried out.
      if (process.env.LIMBER_TRY) { const at = join(process.env.LIMBER_TRY, basename(name)); known.add(at); return at; }
      const ending = extname(name).slice(1);
      const { canceled, filePath } = await dialog.showSaveDialog(window!, { defaultPath: join(lastFolder.get(), basename(name)), filters: [...(ending ? [{ name: what, extensions: [ending] }] : []), { name: "All files", extensions: ["*"] }] });
      if (canceled || !filePath) return null;
      lastFolder.set(filePath);
      known.add(filePath);
      return filePath;
    },
    write: ({ place, data }) => {
      if (!known.has(place)) throw new Error("Limber writes only where you said.");
      try { writeWhole(place, data, 0o666); } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        throw new Error(code === "ENOSPC" ? "The disk is full." : code === "EPERM" || code === "EACCES" || code === "EBUSY" ? `${process.platform === "win32" ? "Windows" : "This computer"} did not let Limber write ${basename(place)}. It may be open in another program, or in a folder you may not write in.` : `${basename(place)} could not be written. ${(error as Error).message}`);
      }
    },
    show: ({ place }) => { if (known.has(place)) shell.showItemInFolder(place); },
    blend: async (set) => {
      if ("place" in set && !known.has(set.place)) throw new Error("Limber opens only files you chose.");
      return readBlend("place" in set ? set.place : set.data);
    },
    ready: () => { up = true; const files = waiting; waiting = []; return files; },
    stored: () => { stored?.(); },
    newer: async () => { newer = await findNewer(version, fileFor(process.platform, process.arch, Boolean(IMAGE)), (url, set) => net.fetch(url, set), test()); return newer && { version: newer.version, size: newer.size, notes: newer.notes, from: newer.from, itself: process.platform === "win32" }; },
    update: async () => {
      if (!newer) throw new Error("There is no newer version.");
      if (process.platform !== "win32" || !app.isPackaged) throw new Error("This copy was not installed with the Windows installer, so it is not updated from here. Get the new version from the project's page.");
      const at = await fetchInstaller(newer, join(home.folder, "update"), (url, set) => net.fetch(url, set), (done) => window?.webContents.send(`${CHANNEL}fetch`, done));
      const child = spawn(at, ["--updated", "--force-run"], { detached: true, stdio: "ignore" });
      await new Promise<void>((ok, fail) => { child.once("spawn", ok); child.once("error", () => fail(new Error("The installer of the new version did not start."))); });
      child.unref();
      window?.close();
    },
    folders: async ({ add }) => {
      if (add) {
        const { filePaths: [chosen] } = await dialog.showOpenDialog(window!, { title: "A folder AI apps may read and write in", properties: ["openDirectory", "createDirectory"] });
        if (chosen) { home.keep({ folders: [...new Set([...(home.settings.folders ?? ["~/Limber"]), chosen])] }); startLine(); }
      }
      return aiFolders().all;
    },
  };
  /** A stand-in for GitHub while the installer is being tried out. Only this computer itself can be one. */
  const test = () => { const at = process.env.LIMBER_UPDATES; return at && /^http:\/\/127\.0\.0\.1:\d+\//.test(at) ? at : null; };
  const answer = (name: string, act: (set: never) => unknown) => ipcMain.handle(CHANNEL + name, async (e: IpcMainInvokeEvent, set: unknown) => {
    if (e.senderFrame !== window?.webContents.mainFrame || !e.senderFrame?.url.startsWith(`${DESKTOP}/`)) return { error: "No." };
    try { return { ok: await act(set as never) }; } catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
  });
  for (const [name, act] of Object.entries(asks)) answer(name, act as (set: never) => unknown);
  answer("known", ({ place }: { place: string }) => { known.add(place); return place; });

  // For AI apps ----------------------------------------------------------------------------------------
  const aiFolders = () => new Folders(home.settings.folders?.length ? home.settings.folders : ["~/Limber"], home.settings.overwrite ?? false);
  const startLine = () => {
    const before = line;
    line = null;
    void (before?.close() ?? Promise.resolve()).then(() => {
      line = makeProgram({ home, folders: aiFolders(), guide: new Guide(join(AI, "skills/limber")), version, program: join(AI, "limber.mjs"), app: PAGE, quiet: true, say }).line;
      return line.open();
    }).catch((e: Error) => say(e.message));
  };

  // The window itself ----------------------------------------------------------------------------------
  const readSpot = (): Spot => {
    try {
      const spot = JSON.parse(readFileSync(spotFile, "utf8")) as Spot;
      const { workArea: a } = screen.getDisplayMatching({ x: spot.x ?? 0, y: spot.y ?? 0, width: spot.width, height: spot.height });
      // A screen that is no longer there must not swallow the window.
      const seen = spot.x !== undefined && spot.x + 100 < a.x + a.width && spot.x + spot.width > a.x + 100 && spot.y! >= a.y - 10 && spot.y! < a.y + a.height - 60;
      return { width: Math.min(spot.width, a.width), height: Math.min(spot.height, a.height), full: spot.full, ...(seen && { x: spot.x, y: spot.y }) } as Spot;
    } catch { return { width: 1440, height: 900, full: true }; }
  };
  const open = (again = false) => {
    const { full, ...spot } = readSpot();
    up = false;
    const made = window = new BrowserWindow({
      ...spot, minWidth: 720, minHeight: 480, show: false, title: "Limber", backgroundColor: "#3a3f45", autoHideMenuBar: true, ...(process.platform === "linux" && { icon: join(import.meta.dirname, "icon.png") }),
      webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false, additionalArguments: [`--limber-about=${encodeURIComponent(JSON.stringify(about))}`] },
    });
    guard(made, DESKTOP);
    made.once("ready-to-show", () => { if (full) made.maximize(); made.show(); });
    made.on("close", (e) => {
      const { x, y, width, height } = made.getNormalBounds();
      try { mkdirSync(dirname(spotFile), { recursive: true }); writeWhole(spotFile, JSON.stringify({ x, y, width, height, full: made.isMaximized() } satisfies Spot)); } catch { /* It opens where it did before. */ }
      if (!up || closing) return;
      // What is on the stage is put away first. A page that no longer answers does not hold the window open.
      e.preventDefault();
      closing = true;
      const late = setTimeout(() => made.destroy(), 5000);
      stored = () => { clearTimeout(late); made.destroy(); };
      made.webContents.send(`${CHANNEL}close`);
    });
    made.on("closed", () => { if (window === made) window = null; });
    made.webContents.on("render-process-gone", (_, { reason }) => {
      if (reason === "clean-exit" || closing) return;
      say(`The page ended: ${reason}`);
      up = false;
      const now = Date.now();
      crashes.push(now);
      if (crashes.filter((t) => now - t < 60_000).length > 3) {
        void dialog.showMessageBox(made, { type: "error", title: "Limber", message: "Limber keeps failing.", detail: "Your work is stored. Start the computer again, and get the newest driver for its graphics card if it goes on.", buttons: ["Close Limber"] }).then(() => made.destroy());
        return;
      }
      void made.loadURL(`${DESKTOP}/index.html#again`);
    });
    let asked = false;
    made.on("unresponsive", () => {
      if (asked) return;
      asked = true;
      void dialog.showMessageBox(made, { type: "question", title: "Limber", message: "Limber is still busy with something.", detail: "You can wait for it. If you start it again, you go on from a few seconds before.", buttons: ["Wait", "Start again"], cancelId: 0, defaultId: 0 }).then(({ response }) => { asked = false; if (response) made.webContents.forcefullyCrashRenderer(); });
    });
    made.webContents.on("before-input-event", (e, key) => {
      if (key.type !== "keyDown") return;
      const { webContents: w } = made;
      const ctrl = key.control || key.meta;
      const zoom = ctrl && !key.alt ? ({ "+": 0.5, "=": 0.5, "-": -0.5, "0": -w.getZoomLevel() } as Record<string, number>)[key.key] : undefined;
      if (key.key === "F11") made.setFullScreen(!made.isFullScreen());
      else if (zoom !== undefined) w.setZoomLevel(Math.min(3, Math.max(-3, w.getZoomLevel() + zoom)));
      else if (ctrl && key.shift && key.key.toLowerCase() === "i") w.toggleDevTools();
      else return;
      e.preventDefault();
    });
    made.webContents.on("context-menu", (_, { isEditable, selectionText }) => {
      if (isEditable) Menu.buildFromTemplate([{ role: "undo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }]).popup({ window: made });
      else if (selectionText.trim()) Menu.buildFromTemplate([{ role: "copy" }]).popup({ window: made });
    });
    void made.loadURL(`${DESKTOP}/index.html${again ? "#again" : given("--from-ai") !== null ? "#from-ai" : ""}`);
  };

  app.on("second-instance", (_, words, from) => {
    if (window?.isMinimized()) window.restore();
    window?.show();
    window?.focus();
    void bring(filesIn(words, from));
  });
  // On a Mac, files come this way.
  app.on("open-file", (e, path) => { e.preventDefault(); void bring([path]); });
  app.on("window-all-closed", () => app.quit());
  let left = false;
  app.on("will-quit", (e) => {
    if (left || !line) return;
    // Waiting AI apps hear that this copy goes, and take over.
    e.preventDefault();
    left = true;
    const late = setTimeout(() => app.exit(0), 3000);
    void line.close().catch(() => {}).finally(() => { clearTimeout(late); app.exit(0); });
  });

  void app.whenReady().then(async () => {
    // A Mac gives copy, paste and quit their keys through this menu. The page hears a key first, and keeps those it uses.
    Menu.setApplicationMenu(process.platform !== "darwin" ? null : Menu.buildFromTemplate([{ role: "appMenu" }, { role: "fileMenu" }, { label: "Edit", submenu: [{ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] }, { role: "windowMenu" }]));
    nativeTheme.themeSource = "dark";
    protocol.handle(SCHEME, async (q) => {
      const url = new URL(q.url);
      const none = (status: number) => new Response(null, { status });
      if (url.host !== HOST || (q.method !== "GET" && q.method !== "HEAD")) return none(404);
      if (url.pathname === "/limber.mcpb") return new Response(extension(), { headers: { "content-type": "application/octet-stream" } });
      const file = await pageFile(PAGE, url.pathname);
      if (!file || file === "damaged") return none(404);
      return new Response(file.data as BodyInit, { headers: { "content-type": file.type, "content-security-policy": rules(HUBS), "x-content-type-options": "nosniff", "cache-control": file.lasting ? "max-age=31536000, immutable" : "no-cache" } });
    });
    await bring(filesIn(process.argv, process.cwd()));
    open();
    startLine();
  });
}

/** The extension for the Claude desktop app, put together from what is here anyway. */
function extension(): ArrayBuffer {
  const all = readdirSync(AI, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
  return zipSync(Object.fromEntries(all.map((at) => [relative(AI, at).split(sep).join("/"), new Uint8Array(readFileSync(at))])), { level: 6 }).buffer as ArrayBuffer;
}

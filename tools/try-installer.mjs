/*
 * Installs, uses, updates and removes the Windows app, as a person would. Only for a Windows computer
 * that is thrown away afterwards, such as GitHub's.
 *   node tools/try-installer.mjs <Limber-Setup.exe> <a newer Limber-Setup.exe> <its version>
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drive } from "./browser.mjs";

if (process.platform !== "win32" || !process.env.CI) { console.error("This installs and removes programs, so it runs only on GitHub's Windows computers."); process.exit(1); }
const [older, newer, version] = [resolve(process.argv[2]), resolve(process.argv[3]), process.argv[4]];
const place = mkdtempSync(join(tmpdir(), "limber-install-"));
const home = join(place, "own");
/** Where Limber keeps its things when nobody says otherwise. */
const usual = join(process.env.APPDATA, "Limber");
const env = { ...process.env, LIMBER_HOME: home, LIMBER_TRY: place };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const began = Date.now();
let wrong = 0;
const check = (what, good, seen = "") => { if (!good) wrong++; console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(6)} s  ${good ? "ok   " : "WRONG"} ${what}${good ? "" : `\n          ${String(seen).slice(0, 900)}`}`); return good; };
const shell = (code) => execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", code], { env, encoding: "utf8" }).trim();
const until = async (test, seconds) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) { try { if (await test()) return true; } catch { /* Not yet. */ } } return false; };
/** What Windows lists under installed apps. */
const listed = () => JSON.parse(shell("Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object { $_.DisplayName -like 'Limber*' } | Select-Object DisplayName, DisplayVersion, UninstallString, Publisher | ConvertTo-Json") || "null");
const program = () => { const path = /"([^"]+)\\Uninstall[^"]*\.exe"/i.exec(listed()?.UninstallString ?? "")?.[1]; return path ? join(path, "Limber.exe") : ""; };
const kind = (key) => shell(`(Get-ItemProperty -LiteralPath 'Registry::HKEY_CURRENT_USER\\Software\\Classes\\${key}' -ErrorAction SilentlyContinue).'(default)'`);
const shortcuts = () => [join(process.env.APPDATA, "Microsoft/Windows/Start Menu/Programs/Limber.lnk"), join(process.env.USERPROFILE, "Desktop/Limber.lnk")].filter((p) => existsSync(p)).length;
const windows = () => shell("(Get-Process Limber -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle }).MainWindowTitle");
const none = () => until(() => !shell("(Get-Process Limber -ErrorAction SilentlyContinue).Id"), 20);

// Install -----------------------------------------------------------------------------------------------
const setup = spawnSync(older, ["/S"], { env, timeout: 180_000 });
check("installs without a question", setup.status === 0 && await until(() => existsSync(program()), 60), `${setup.status} ${setup.error}`);
const exe = program();
console.log(`          ${exe}, ${JSON.stringify(listed())}`);
check("needs no administrator, because it goes into the user's own folder", exe.toLowerCase().startsWith(process.env.LOCALAPPDATA.toLowerCase()), exe);
check("is in the start menu and on the desktop", shortcuts() === 2, shortcuts());
const own = kind(".limber");
check("opens .limber files", own && kind(`${own}\\shell\\open\\command`).toLowerCase().includes("limber.exe"), `${own}: ${own && kind(`${own}\\shell\\open\\command`)}`);

// Use ----------------------------------------------------------------------------------------------------
const tried = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "try-desktop.mjs"), exe], { env: { ...process.env }, stdio: "inherit", timeout: 240_000 });
check("works as installed", tried.status === 0, tried.status);
await none();

/** Starts the installed app, so that it can be looked into. */
const start = async (more = {}) => {
  const app = spawn(exe, ["--remote-debugging-port=0"], { env: { ...env, ...more }, stdio: ["ignore", "ignore", "pipe"] });
  const address = await new Promise((ok, fail) => { let said = ""; app.stderr.on("data", (d) => { said += d; const f = /DevTools listening on (ws:\S+)/.exec(said); if (f) ok(f[1]); }); setTimeout(() => fail(new Error(`It did not start. ${said}`)), 40_000).unref(); });
  const page = await (await drive(address, { guided: true })).first(40_000);
  await page.until("document.title.includes('in Limber') && document.body?.dataset.ready", "the studio", 40_000);
  // Both folders this is used with are new, so each start is somebody's first.
  await page.skipWelcome();
  return { app, page, gone: new Promise((ok) => app.once("exit", ok)) };
};
let { page, gone } = await start();
await page.key("k", "KeyK", 2);
await page.run("document.querySelector('.finder input').value = 'Jog'; document.querySelector('.finder input').dispatchEvent(new Event('input'));");
await page.key("Enter", "Enter");
await page.until("document.title.startsWith('Jog')", "another animation");
await page.key("S", "KeyS", 10);
await page.until("document.title.startsWith('project, ')", "the saved project");
await page.call("Page.close").catch(() => {});
await gone;
check("closes and leaves nothing running", await none(), windows());

// A double-click on a file.
shell(`Invoke-Item -LiteralPath '${join(place, "project.limber")}'`);
check("a double-click on a project opens it", await until(() => windows().startsWith("project, "), 40), windows());
shell("Get-Process Limber | Where-Object { $_.MainWindowTitle } | ForEach-Object { [void]$_.CloseMainWindow() }");
check("closes with the button of its window", await none(), windows());

// Update ---------------------------------------------------------------------------------------------------
const data = readFileSync(newer);
const server = createServer((q, a) => {
  if (q.url === "/latest") a.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ tag_name: `v${version}`, body: "A test.", assets: [{ name: "Limber-Setup.exe", size: data.length, digest: `sha256:${createHash("sha256").update(data).digest("hex")}`, browser_download_url: `http://127.0.0.1:${server.address().port}/setup.exe` }] }));
  else createReadStream(newer).pipe(a.writeHead(200, { "content-length": statSync(newer).size }));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
// The installer starts the new version through the desktop, which knows nothing of this test's own folder. So this part uses the usual one, as everyone does.
({ page, gone } = await start({ LIMBER_HOME: "", LIMBER_UPDATES: `http://127.0.0.1:${server.address().port}/latest` }));
await page.key("k", "KeyK", 2);
await page.run("document.querySelector('.finder input').value = 'Jog'; document.querySelector('.finder input').dispatchEvent(new Event('input'));");
await page.key("Enter", "Enter");
await page.until("document.title.startsWith('Jog')", "another animation");
const found = await page.run("return limberDesktop.ask('newer', null)");
check("finds a newer version", found?.version === version, JSON.stringify(found));
await page.run("void limberDesktop.ask('update', null); return true;");
check("closes for the update", await Promise.race([gone.then(() => true), wait(90_000).then(() => false)]));
check("is the new version afterwards", await until(() => listed()?.DisplayVersion === version, 120), JSON.stringify(listed()));
check("starts again by itself, with the work as it was", await until(() => windows().includes("Jog"), 60), windows());
shell("Get-Process Limber | Where-Object { $_.MainWindowTitle } | ForEach-Object { [void]$_.CloseMainWindow() }");
await none();
server.close();
check("is listed once", !Array.isArray(listed()), JSON.stringify(listed()));

// Remove ----------------------------------------------------------------------------------------------------
const remove = /"([^"]+)"/.exec(listed().UninstallString)[1];
spawnSync(remove, ["/S"], { env, timeout: 120_000 });
check("removes itself", await until(() => !existsSync(exe) && !listed(), 90), `${existsSync(exe)} ${JSON.stringify(listed())}`);
check("takes its shortcuts with it", await until(() => shortcuts() === 0, 10), shortcuts());
check("lets go of .limber files", !kind(".limber") || !kind(`${own}\\shell\\open\\command`), kind(".limber"));
check("leaves the person's work alone", [home, usual].every((at) => existsSync(join(at, "app"))) && existsSync(join(home, "settings.json")) && existsSync(join(place, "project.limber")) && readdirSync(home).includes("app"), existsSync(home) && readdirSync(home));
console.log(wrong ? `${wrong} wrong` : "All good");
process.exit(wrong ? 1 : 0);

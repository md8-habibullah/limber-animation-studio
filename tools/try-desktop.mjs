/*
 * Uses the desktop app as a person and as an AI app would.
 *   node tools/try-desktop.mjs                    the app as `node tools/desktop.mjs` built it
 *   node tools/try-desktop.mjs <its program>      an installed one, or a Linux AppImage
 * On Linux it runs without a screen. LIMBER_LOUD=1 shows what the app itself says.
 * LIMBER_FLAT=1 is for a computer that has no 3D at all, such as GitHub's Intel Macs: the app has to say so
 * and do the rest. Should there be 3D after all, everything is tried. On Linux it makes the app go without.
 * LIMBER_PATIENCE=6 waits six times as long for everything. LIMBER_SHOTS=<folder> keeps pictures of the window.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { unzipSync } from "fflate";
import { drive, PATIENCE } from "./browser.mjs";
import { mannequin } from "./samples.mjs";

const root = resolve(fileURLToPath(import.meta.url), "../..");
const installed = process.argv[2] ? resolve(process.argv[2]) : null;
const program = installed ?? createRequire(join(root, "desktop/package.json"))("electron");
const own = installed ? [] : [join(root, "dist-desktop")];
/** On a computer without a screen. */
const flat = Boolean(process.env.LIMBER_FLAT);
const headless = process.platform === "linux" ? ["--ozone-platform=headless", ...(flat ? ["--disable-gpu", "--disable-software-rasterizer"] : ["--use-angle=swiftshader"])] : [];
/** How AI apps start it, as the app itself tells them. */
let forAi = null;
const place = mkdtempSync(join(tmpdir(), "limber-desktop-"));
const files = join(place, "files ü 動");
mkdirSync(files);
const env = { ...process.env, LIMBER_HOME: join(place, "own"), LIMBER_TRY: files };
delete env.ELECTRON_RUN_AS_NODE;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms * PATIENCE));
const began = Date.now();
let wrong = 0;
const check = (what, good, seen = "") => { if (!good) wrong++; console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(5)} s  ${good ? "ok   " : "WRONG"} ${what}${good ? "" : `\n         ${String(seen).slice(0, 900)}`}`); };

const running = new Set();
/** Starts the app and gives back its window. */
async function start(...words) {
  const app = spawn(program, [...own, ...headless, "--remote-debugging-port=0", ...words], { env, stdio: ["ignore", "ignore", "pipe"] });
  running.add(app);
  const gone = new Promise((ok) => app.once("exit", (code) => { running.delete(app); ok(code); }));
  let said = "";
  const address = await new Promise((ok, fail) => {
    app.stderr.on("data", (d) => { said += d; if (process.env.LIMBER_LOUD) process.stderr.write(d); const found = /DevTools listening on (ws:\S+)/.exec(said); if (found) ok(found[1]); });
    void gone.then((code) => fail(new Error(`The app ended with ${code}. ${said.slice(-600)}`)));
    setTimeout(() => fail(new Error(`The app did not start. ${said.slice(-600)}`)), 40_000 * PATIENCE).unref();
  });
  const driver = await drive(address, { guided: true });
  const page = now = await driver.first(40_000);
  await page.until("document.querySelector('.fatal') || document.body?.dataset.ready && document.title.includes('in Limber')", "the studio to be there", 40_000);
  const fatal = await page.run("return document.querySelector('.fatal')?.textContent ?? null");
  if (fatal !== null && !flat) throw new Error(fatal);
  return { fatal, app, page, gone, driver, quit: async () => { await page.call("Page.close").catch(() => {}); return Promise.race([gone, wait(9000).then(() => "late")]); } };
}
async function asAi(name) {
  const client = new Client({ name, version: "1" });
  await client.connect(new StdioClientTransport({ command: forAi.command, args: [...(forAi.args[0] === "--for-ai" ? headless : []), ...forAi.args, "--folder", files], env: { ...env, ...forAi.env }, stderr: process.env.LIMBER_LOUD ? "inherit" : "ignore" }));
  return { client, call: async (tool, args = {}) => { const { content, isError } = await client.callTool({ name: tool, arguments: args }, { timeout: 300_000 * PATIENCE }); return { text: content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), pictures: content.filter((c) => c.type === "image").length, failed: Boolean(isError) }; } };
}
/** The window in use, for a picture of it when something goes wrong. */
let now = null;
const title = (page) => page.run("return document.title");

use: try {
  writeFileSync(join(files, "Hero.glb"), mannequin());
  let { page, quit, app, gone, driver, fatal } = await start();
  check("starts, with the page in its own place", (await page.run("return location.href")).startsWith("limber://app/"));
  forAi = await page.run("return limberDesktop.about.start");
  check("tells AI apps to start a file that stays where it is", existsSync(forAi.command) && !forAi.command.includes("/.mount_") && (!installed || resolve(forAi.command) === program), JSON.stringify(forAi));
  check("gives the page nothing of the computer", await page.run("return typeof require === 'undefined' && typeof process === 'undefined' && Boolean(window.limberDesktop)"));
  check("does not let the page choose where to write", await page.run(`try { await limberDesktop.ask("write", { place: ${JSON.stringify(join(files, "no.txt"))}, data: new Uint8Array(3) }); return false; } catch { return true; }`) && await page.run("try { await limberDesktop.ask('known', { place: 'x' }); return false; } catch { return true; }") && !existsSync(join(files, "no.txt")));
  check("lets nothing through to the internet", await page.run("return fetch('https://example.com').then(() => false, () => true)"));
  check("can make H.264 video", await page.run("return VideoEncoder.isConfigSupported({ codec: 'avc1.42e01f', width: 640, height: 360, bitrate: 1e6, framerate: 30, avc: { format: 'avc' } }).then((r) => r.supported)"));

  // Without 3D there is no studio. The person is told why, and the rest is as it should be.
  if (fatal !== null) {
    check("says plainly that there is no 3D here", /no 3D graphics on this computer/.test(fatal) && !/browser|WebGL/i.test(fatal), fatal);
    const ai = await asAi("claude-code");
    const { tools } = await ai.client.listTools();
    check("the program for AI apps starts and shows its tools", tools.length > 20, tools.length);
    await ai.client.close();
    if (process.env.LIMBER_SHOTS) await page.shot(join(process.env.LIMBER_SHOTS, "desktop-flat.png"));
    check("closes when it is told to", (await quit()) !== "late");
    console.log("         This computer has no 3D, so the studio itself was not tried here.");
    break use;
  }

  await page.skipWelcome();
  await page.until("document.querySelector('.note')?.textContent.includes('Help')", "the word on where to find the welcome again");
  check("welcomes somebody new, and lets them skip it", true);

  // Work, saved to a file and changed after that.
  await page.key("k", "KeyK", 2);
  await page.run("document.querySelector('.finder input').value = 'Jog'; document.querySelector('.finder input').dispatchEvent(new Event('input'));");
  await page.key("Enter", "Enter");
  await page.until("document.title.startsWith('Jog')", "another animation");
  await page.run("document.querySelector('#project-box').showPopover()");
  await page.press("Save project");
  await page.until("document.title.startsWith('project, ')", "the project's name in the title");
  const project = join(files, "project.limber");
  check("saves a project where it was told", existsSync(project) && Boolean(unzipSync(new Uint8Array(readFileSync(project)))["project.json"]));
  await page.key("ArrowRight", "ArrowRight");
  await wait(2000);

  // A crash of the page costs nothing.
  let was = await title(page);
  await page.run("document.body.dataset.crashing = 'yes'");
  await page.press("Pose");
  await page.key("f", "KeyF");
  await page.run("document.querySelector('.finder')?.close?.()");
  page.call("Page.crash").catch(() => {});
  // It is the same window before and after, and before it goes it still answers.
  await page.until("!document.body?.dataset.crashing", "the crash", 60_000).catch(() => {});
  page = now = await driver.first();
  await page.until("document.body?.dataset.ready && document.title.includes('in Limber')", "the page to come back", 30_000);
  check("comes back after a crash, with what was on the stage", (await title(page)).includes("Jog") && await page.run("return document.querySelector('.note')?.textContent.includes('start again')"), `${was} / ${await title(page)}`);

  // An AI app while Limber is open: it works in the window the person sees.
  let ai1 = await asAi("claude-code");
  await page.until("document.querySelector('.ai-button')?.dataset.state === 'on'", "the AI app to be seen");
  let r = await ai1.call("import_files", { files: ["Hero.glb"] });
  check("an AI app works in the open window", /Character "Hero" is in/.test(r.text) && await page.run("return document.body.textContent.includes('Hero')"), r.text);
  r = await ai1.call("take_picture", {});
  check("and sees it", r.pictures === 1, r.text);
  await ai1.client.close();
  await wait(1700);
  check("closes when it is told to", (await quit()) !== "late");

  // While it is closed, the same program works out of sight, and it is all there when the person comes back.
  ai1 = await asAi("claude-code");
  r = await ai1.call("get_state");
  // On a slow computer it says that it is still starting, and an AI app asks again.
  for (let n = 1; n < PATIENCE && /still starting/.test(r.text); n++) r = await ai1.call("get_state");
  check("works out of sight while it is closed", /Hero/.test(r.text), r.text);
  r = await ai1.call("open_animation", { animation: "Dance_Loop" });
  r = await ai1.call("export", { for: "video", file: "dance", width: 320 });
  check("makes a video out of sight", !r.failed && existsSync(join(files, "dance.mp4")), r.text);
  // The models that read a film come with the app, and its rules let them run.
  r = await ai1.call("run_command", { command: "animate_from_video", settings: { files: ["dance.mp4"], to: 0.3, name: "Filmed dance" } });
  check("reads the movement out of a film", !r.failed && /"Filmed dance" is on the stage/.test(r.text), r.text);
  await ai1.client.close();
  await wait(800);
  ({ page, quit, app, gone, driver } = await start(join(files, "project.limber")));
  await page.until("document.title.startsWith('project, ')", "the project that was opened with a double-click", 20_000);
  check("opens a project with a double-click", (await title(page)).includes("Jog"), await title(page));
  // A quick hand saves the very moment a box closes.
  await page.key("k", "KeyK", 2);
  await page.run("document.querySelector('.finder input').value = 'Jog'; document.querySelector('.finder input').dispatchEvent(new Event('input'));");
  await page.key("Enter", "Enter");
  await page.key("S", "KeyS", 10);
  await page.until("document.querySelector('.note')?.textContent.startsWith('Saved project.limber')", "saving to the same file");
  check("saves to the same file again without asking", !existsSync(join(files, "project 2.limber")));

  // A second start hands its file to the window that is there.
  const second = spawn(program, [...own, ...headless.slice(0, 1), join(files, "Hero.glb")], { env, stdio: "ignore" });
  const code = await Promise.race([new Promise((ok) => second.once("exit", ok)), wait(9000).then(() => "late")]);
  await page.until("document.body.textContent.includes('Hero 2')", "the file of the second start", 20_000);
  check("a second start hands its file to the open window", code !== "late", code);
  check("nothing went wrong on the page", !page.problems.length, page.problems.join("\n"));
  if (process.env.LIMBER_SHOTS) await page.shot(join(process.env.LIMBER_SHOTS, "desktop.png"));
  check("closes again", (await quit()) !== "late");
} catch (error) {
  check("no surprise", false, error.stack);
  // What the window was at, unless it is too busy to say.
  const asked = now?.run(`const g = document.createElement("canvas").getContext("webgl2"), i = g?.getExtension("WEBGL_debug_renderer_info"), parts = performance.getEntriesByType("resource");
    return { title: document.title, state: document.readyState, ready: document.body?.dataset.ready ?? "no", text: document.body?.innerText.slice(0, 200), "3D": g ? String(g.getParameter(i ? i.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : "none",
      seconds: Math.round(performance.now() / 1000), parts: parts.length, "last part": parts.at(-1)?.name.split("/").at(-1), "came at": Math.round((parts.at(-1)?.responseEnd ?? 0) / 1000) };`);
  console.log("         The window:", await Promise.race([asked, new Promise((ok) => setTimeout(ok, 20_000, "no answer for 20 s"))]).catch((e) => e.message), now?.problems ?? []);
  if (process.env.LIMBER_SHOTS) await Promise.race([now?.shot(join(process.env.LIMBER_SHOTS, "desktop-wrong.png")), new Promise((ok) => setTimeout(ok, 20_000))]).catch(() => {});
} finally {
  for (const app of running) app.kill();
  await wait(700);
  rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
console.log(wrong ? `${wrong} wrong` : "All good");
process.exit(wrong ? 1 : 0);

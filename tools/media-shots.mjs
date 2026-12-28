/*
 * Records the footage of the film and the loops from the running app, frame by frame, so it is the same every time.
 * Only the app's own sample characters are on screen. Used by tools/media.mjs.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { withPages } from "./browser.mjs";

/** The window of the app is 1280 by 720, recorded at one and a half times that: 1920 by 1080. */
const SIZE = { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false };
const FRAME = "for (let k = 0; k < 2; k++) await new Promise((ok) => requestAnimationFrame(ok));";
const smooth = (t) => t * t * (3 - 2 * t);

/** A drawn pointer, because a recording of a page has none. */
const POINTER = `if (!window.pointer) { const el = document.createElement("div"); el.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:22px;height:28px";
  el.innerHTML = '<svg width="22" height="28" viewBox="0 0 22 28"><path d="M2 2v20l5.200-4.800 3.400 8 3.800-1.600-3.400-7.800h7.200z" fill="#fff" stroke="#1e2226" stroke-width="1.800" stroke-linejoin="round"/></svg>';
  window.pointer = (x, y, down) => { (document.querySelector(":popover-open") ?? document.body).append(el); el.style.translate = (x - 2) + "px " + (y - 2) + "px"; el.style.scale = down ? "0.86" : "1"; }; }`;

function recorder(work, page, name) {
  const folder = join(work, "footage", name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  let count = 0;
  return async () => {
    // Notes and the hints beside the pointer would cover what the shot is about.
    await page.run(`const note = document.querySelector(".note"); if (note) note.hidden = true; for (const b of document.querySelectorAll(".bubble")) b.style.display = "none"; ${FRAME}`);
    const { data } = await page.call("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    writeFileSync(join(folder, `${String(count++).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
  };
}
/** `n` frames; `each` puts the page in the state of one frame. */
async function frames(shoot, n, each) {
  for (let i = 0; i < n; i++) { await each?.(i); await shoot(); }
}
const spot = (page, bone) => page.run(`const { view, studio } = limber; const p = view.onScreen(studio.rig.need("${bone}")); const b = document.querySelector(".marks").getBoundingClientRect(); return [p.x + b.x, p.y + b.y];`);
/** Plays the animation on the stage by hand: frame `n`, over and over. */
const seek = (n) => `limber.studio.seek(${n} % Math.max(1, limber.studio.last))`;
const open = (page, workspace, clip, frame = 0) => page.run(`limber.set({ simple: false, workspace: "${workspace}" }); limber.studio.setPlaying(false); limber.studio.openClip("${clip}"); limber.studio.seek(${frame});`);
/** Points the camera at the middle of the character from `turn` degrees around, `far` away. */
const camera = (turn, far, high = 0.25, up = 0) => `const { view, studio } = limber; const at = view.settle().getWorldPos(studio.body.need("pelvis")); at.y = at.y * 0 + 0.95 + ${up};
  const from = at.clone(); from.x += Math.sin(${turn} * Math.PI / 180) * ${far}; from.z += Math.cos(${turn} * Math.PI / 180) * ${far}; from.y += ${high}; view.lookFrom(from, at); view.redraw();`;
/** Leaves only the 3D picture, for shots of the character alone. */
const BARE = `for (const e of document.querySelectorAll(".marks, .view-tools, .title, .mask-sign, .typed")) e.style.visibility = "hidden";
  const stage = document.querySelector(".stage"); stage.style.cssText = "position:fixed;inset:0;z-index:50"; window.dispatchEvent(new Event("resize"));`;

export const SHOTS = {
  /* The character alone, walking, while the camera goes round it. */
  async hero(page, take) {
    await open(page, "Browse", "Walk_Loop");
    await page.run(`${BARE} ${FRAME}`);
    await page.wait(500);
    await frames(take, 180, (n) => page.run(`${seek(n)}; ${camera(20 + n * 0.28, 3.6, 0.35)}`));
  },
  /* One animation after another, in the whole window. */
  async library(page, take) {
    await open(page, "Browse", "Walk_Loop");
    await page.run(camera(18, 3.1, 0.35));
    const clips = ["Walk_Loop", "Dance_Loop", "Jog_Fwd_Loop", "Punch_Cross", "Sword_Idle"];
    await frames(take, 100, (n) => page.run(`if (${n} % 20 === 0) { limber.studio.openClip("${clips[Math.floor(n / 20)]}"); limber.studio.setPlaying(false); document.querySelector('.library .rows [aria-pressed="true"]')?.scrollIntoView({ block: "center" }); } ${seek((n % 20) + 6)}`));
  },
  /* A hand and then a foot are dragged to a new place, with the real mouse. */
  async pose(page, take) {
    await open(page, "Browse", "Idle_Loop", 10);
    await page.run(camera(12, 2.9, 0.25, 0.1));
    await page.drawn();
    await page.key("w", "KeyW");
    const drag = async (bone, dx, dy, n) => {
      await page.click(...(await spot(page, bone)));
      await page.drawn();
      const [x, y] = await spot(page, bone);
      // The handle that points up is above the joint.
      const from = [x, y - 32];
      const to = [from[0] + dx, from[1] + dy];
      await page.run(POINTER);
      await page.hover(...from);
      await page.run(`pointer(${from[0]}, ${from[1]})`);
      await frames(take, 10);
      await page.mouse("mousePressed", ...from);
      for (let i = 1; i <= n; i++) {
        const k = smooth(i / n), at = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
        await page.mouse("mouseMoved", ...at);
        await page.run(`pointer(${at[0]}, ${at[1]}, true)`);
        await take();
      }
      await page.mouse("mouseReleased", ...to);
      await page.run(`pointer(${to[0]}, ${to[1]})`);
      if (!(await page.run("return limber.studio.layers[0].rot.size"))) throw new Error(`${bone} did not move.`);
      await frames(take, 10);
    };
    await drag("hand_l", 0, -90, 60);
    await drag("hand_r", 0, -70, 60);
  },
  /* The same walk, made sneaky and then tired. */
  async manner(page, take) {
    await open(page, "Browse", "Walk_Loop");
    await page.run(camera(70, 3.1, 0.3));
    await page.press("Shape", ".rail");
    await page.run(POINTER);
    const press = async (word) => {
      await page.press(word, ".tools");
      await page.until("limber.studio.preview", word);
      const at = await page.run(`const r = [...document.querySelectorAll(".tools button")].find((b) => b.textContent.trim() === "${word}").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]`);
      await page.run(`limber.studio.setPlaying(false); pointer(${at[0]}, ${at[1]})`);
    };
    await frames(take, 24, (n) => page.run(seek(n)));
    await press("Sneaky");
    await frames(take, 36, (n) => page.run(seek(n + 24)));
    await press("Tired");
    await frames(take, 40, (n) => page.run(seek(n + 10)));
  },
  /* A video of the app's own mannequin dancing is read, and the movement comes back on the stage. */
  async video(page, take) {
    await open(page, "Browse", "Dance_Loop");
    await page.drawn();
    const data = await page.run(`${camera(0, 3.4, 0.2)} const { filmFile } = await import("/src/ui/give.ts"); limber.studio.setRange([0, 30]); const f = await filmFile(limber.studio, limber.view, "webm", { width: 640, times: 1 }); limber.studio.setRange(null); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.readAsDataURL(f.data); })`);
    await page.run(`limber.studio.openClip("Idle_Loop")`);
    await page.press("Video", ".rail");
    const file = join(page.work, "A mannequin dancing.webm");
    writeFileSync(file, Buffer.from(data, "base64"));
    await page.upload("Choose a video", file);
    await page.until("!document.querySelector('.video-picture').hidden", "the video");
    await page.press("Read the movement", ".tools");
    await page.until("limber.studio.preview", "the movement", 900_000);
    await page.run(`limber.studio.setPlaying(false); document.querySelector(".video-picture").scrollIntoView({ block: "nearest" });`);
    await frames(take, 90, async (n) => { await page.run(seek(Math.floor(n * 0.66))); await page.wait(60); });
  },
  /* A horse that trots and then gallops. */
  async animals(page, take) {
    await open(page, "Browse", "Idle_Loop");
    await page.press("Animals", ".rail");
    await page.press("Bring in a horse", ".tools");
    await page.until("limber.studio.body.fourLegged", "the horse");
    const gait = async (word, n, from) => {
      await page.press(word, ".tools");
      await page.wait(300);
      await page.run("limber.studio.setPlaying(false)");
      await frames(take, n, (i) => page.run(`${seek(i)}; const { view } = limber; const from = view.camera.position.clone().set(5.2, 1.7, ${from} + ${i} * 0.012), at = view.camera.position.clone().set(0, 1.3, 0); view.lookFrom(from, at); view.redraw();`));
    };
    await gait("Trot", 45, 1.2);
    await gait("Gallop", 45, 1.8);
  },
  /* The face of the mannequin that has one, from close. */
  async faces(page, take) {
    await open(page, "Browse", "Idle_Loop");
    await page.press("Face", ".rail");
    await page.press("Use the mannequin with a face", ".tools");
    await page.until("limber.studio.character.source.face", "the mannequin with a face");
    await page.run(`limber.studio.setPlaying(false); limber.studio.seek(10); const { view, studio } = limber; const t = view.settle().getWorldPos(studio.body.need("head")); t.y += 0.09; const c = t.clone(); c.x += 0.12; c.z += 0.95; view.lookFrom(c, t); view.redraw();`);
    const moods = ["Neutral", "Happy", "Surprised", "Angry", "Wink"];
    await frames(take, 90, async (n) => { if (n % 18 === 0) { await page.press("Neutral", ".tools"); await page.press(moods[n / 18], ".tools"); await page.wait(250); } await page.run(`limber.studio.seek(${10 + n}); limber.view.redraw()`); });
  },
  /* Pushed over. */
  async fall(page, take) {
    await open(page, "Browse", "Walk_Loop", 8);
    await page.press("Fall", ".rail");
    await page.drawn();
    await page.press("Push it over", ".tools").catch(async () => page.run(`[...document.querySelectorAll(".tools button.primary")].find((b) => b.offsetParent).click()`));
    await page.until("limber.studio.preview", "the fall", 90_000);
    await page.run(`limber.studio.setPlaying(false); limber.studio.seek(0); ${camera(65, 4.6, 0.9, -0.3)}`);
    await frames(take, 90, (n) => page.run(`limber.studio.seek(Math.min(limber.studio.last, ${n}))`));
  },
  /* A jog becomes a sprite sheet. */
  async sprites(page, take) {
    await open(page, "Browse", "Jog_Fwd_Loop");
    await page.press("Sprites", ".rail");
    await page.drawn();
    if (!(await page.run("return Boolean(document.querySelector('.sheet-view canvas'))")))
      await page.run(`[...document.querySelectorAll(".tools button.primary")].find((b) => b.offsetParent)?.click()`);
    await page.until("document.querySelector('.sheet-view canvas')", "the sprite sheet", 90_000);
    await page.wait(800);
    await frames(take, 40, (n) => page.run(seek(n)));
  },
  /* The window that asks where the file is going. */
  async export(page, take) {
    await open(page, "Browse", "Walk_Loop", 10);
    await page.press("Export", ".top");
    await page.run(POINTER);
    const at = await page.run(`const r = document.querySelector(":popover-open select").getBoundingClientRect(); return [r.x + r.width * 0.7, r.y + r.height / 2]`);
    const programs = ["unity", "unreal", "godot", "blender", "web"];
    await frames(take, 100, async (n) => { if (n % 20 === 0) { await page.choose("Where is it going?", programs[n / 20]); await page.run(`pointer(${at[0]}, ${at[1]})`); } });
  },
  /*
   * The program for AI apps works in an open Limber, as an AI app would drive it. Needs `npm run pack`.
   * The built app shows nothing of its inside, so this is recorded in real time.
   */
  async ai(page, take, again) {
    const program = fileURLToPath(new URL("../release/limber-ai/limber.mjs", import.meta.url));
    if (!existsSync(program)) throw new Error("Run `npm run pack` first: the shot of an AI at work uses the program it makes.");
    const told = join(page.work, "address"), show = join(page.work, "show.sh");
    rmSync(told, { force: true });
    writeFileSync(show, `#!/bin/sh\necho "$1" > "${told}"\n`);
    chmodSync(show, 0o755);
    const client = new Client({ name: "Your AI app", version: "1" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [program, "--folder", join(page.work, "ai")], env: { ...process.env, LIMBER_HOME: join(page.work, "own"), LIMBER_SHOW: show }, stderr: "ignore" }));
    try {
      const call = (name, args = {}) => client.callTool({ name, arguments: args }, { timeout: 120_000 });
      const opened = call("open_limber");
      for (let n = 0; n < 300 && !existsSync(told); n++) await page.wait(50);
      const own = await page.open(readFileSync(told, "utf8").trim());
      await own.call("Emulation.setDeviceMetricsOverride", SIZE);
      await opened;
      await own.until("document.querySelector('.bar .play')", "the app to start", 40_000);
      const shoot = again(own);
      // One frame further with the arrow key, then a picture: playing by itself would depend on the computer's speed.
      const step = async (i) => { await own.key(i % 40 ? "ArrowRight" : "Home"); await own.wait(30); };
      await call("open_animation", { animation: "Walk_Loop" });
      await own.wait(600);
      await frames(shoot, 30, step);
      await call("reshape", { manner: "tired" });
      await own.wait(600);
      await frames(shoot, 30, step);
      const long = call("export", { format: "mp4" }).catch(() => {});
      await own.until("!document.querySelector('.at-work').hidden", "the bar", 20_000);
      await frames(shoot, 40, step);
      await own.press("Stop", ".at-work").catch(() => {});
      await long;
    } finally { await client.close(); }
  },
};

/** Records the shots that are asked for in one browser, one after another, each in storage of its own. */
export async function record(work, app, names = Object.keys(SHOTS)) {
  mkdirSync(work, { recursive: true });
  let failed = false;
  const unknown = names.filter((name) => !SHOTS[name]);
  if (unknown.length) throw new Error(`There is no shot "${unknown[0]}". There are: ${Object.keys(SHOTS).join(", ")}.`);
  const { hostname, port } = new URL(app);
  const jobs = names.map((name, n) => Object.assign(async (page) => {
    const started = Date.now();
    try {
      page.work = work;
      await page.call("Emulation.setDeviceMetricsOverride", SIZE);
      await page.until("window.limber", "the app to start (is the development server running?)", 60_000);
      await SHOTS[name](page, recorder(work, page, name), (other) => recorder(work, other, name));
      console.log(`ok   ${name} (${Math.round((Date.now() - started) / 1000)} s)`);
    } catch (error) {
      failed = true;
      console.log(`FAIL ${name}: ${error.message}`);
    }
    for (const p of page.problems) console.log(`     ${p.slice(0, 300)}`);
  }, { url: hostname === "127.0.0.1" ? `http://${name}-${n}.localhost:${port}/` : app }));
  await withPages(app, { width: SIZE.width, height: SIZE.height, limit: 1_800_000, atOnce: 1 }, jobs);
  return !failed;
}

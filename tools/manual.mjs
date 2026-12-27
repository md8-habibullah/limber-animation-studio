/* Takes the pictures of the manual from the running app, with numbers on what the text talks about. Run: npm run manual [part of a name]. Moving pictures need ffmpeg. */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { strToU8, zipSync } from "fflate";
import { withPages } from "./browser.mjs";
import { heeled, mannequin, statue, withoutBones } from "./samples.mjs";

const out = fileURLToPath(new URL("../docs/manual/images", import.meta.url));
mkdirSync(out, { recursive: true });
const files = mkdtempSync(join(tmpdir(), "limber-manual-"));
const save = (name, data) => { const path = join(files, name); writeFileSync(path, data); return path; };

/** Runs in the page: finds an element by its text or selector, and puts numbers beside elements. */
const HELPERS = `
  window.shown = (what) => { if (Array.isArray(what)) return new DOMRect(...what); const [within, text] = what.split(" :: "); const all = [...document.querySelectorAll(within)].filter((e) => e.checkVisibility()); const el = text ? all.find((e) => e.textContent.trim().startsWith(text)) : all[0]; if (!el) throw new Error("Not on the page: " + what); return el.getBoundingClientRect(); };
  window.number = (marks) => { for (const [n, what, side = "left"] of marks) { const r = shown(what), el = document.createElement("div"); el.className = "manual-mark"; el.textContent = n;
    const [x, y] = { left: [r.x - 6, r.y + r.height / 2], right: [r.right + 6, r.y + r.height / 2], top: [r.x + r.width / 2, r.y - 4], below: [r.x + r.width / 2, r.bottom + 20], corner: [r.x + 20, r.y + 20], middle: [r.x + r.width / 2, r.y + r.height / 2] }[side];
    el.style.cssText = "position:fixed;z-index:99;width:26px;height:26px;border-radius:50%;background:#e0523f;border:2px solid #fff;color:#fff;font:600 15px/21px Barlow,sans-serif;text-align:center;box-shadow:0 1px 5px #0008;pointer-events:none;left:" + (Math.min(Math.max(x, 17), innerWidth - 17) - 15) + "px;top:" + (Math.max(y, 17) - 15) + "px"; ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.querySelector(":popover-open") ?? document.body).append(el); } };`;

/** Saves the part of the page around some elements, as WebP. */
async function snap(page, name, around, marks = [], edge = 0) {
  await page.drawn();
  const clip = await page.run(`${HELPERS} document.querySelector(".note").hidden = true; number(${JSON.stringify(marks)});
    const all = ${JSON.stringify(around)}.map(shown); const x = Math.max(0, Math.min(...all.map((r) => r.x)) - ${edge}), y = Math.max(0, Math.min(...all.map((r) => r.y)) - ${edge});
    return { x, y, width: Math.min(innerWidth, Math.max(...all.map((r) => r.right)) + ${edge}) - x, height: Math.min(innerHeight, Math.max(...all.map((r) => r.bottom)) + ${edge}) - y, scale: 1 };`);
  const { data } = await page.call("Page.captureScreenshot", { format: "webp", quality: 82, clip });
  writeFileSync(`${out}/${name}.webp`, Buffer.from(data, "base64"));
  await page.run("for (const m of document.querySelectorAll('.manual-mark')) m.remove()");
}
/** Saves a short moving picture. `step` is run in the page before each frame, with its number as \`n\`. */
async function film(page, name, around, frames, step, { fps = 15, width = 480 } = {}) {
  const clip = await page.run(`${HELPERS} document.querySelector(".note").hidden = true; const r = shown(${JSON.stringify(around)}); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 };`);
  for (let n = 0; n < frames; n++) {
    await page.run(`const n = ${n}; ${step}; for (let k = 0; k < 2; k++) await new Promise((ok) => requestAnimationFrame(ok));`);
    save(`${name}-${String(n).padStart(3, "0")}.png`, Buffer.from((await page.call("Page.captureScreenshot", { format: "png", clip })).data, "base64"));
  }
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(fps), "-i", join(files, `${name}-%03d.png`), "-vf", `scale=${width}:-2`, "-c:v", "libwebp_anim", "-quality", "62", "-loop", "0", `${out}/${name}.webp`]);
}
const spot = (page, bone) => page.run(`const { view, studio } = limber; const p = view.onScreen(studio.rig.need("${bone}")); const b = document.querySelector(".marks").getBoundingClientRect(); return [p.x + b.x, p.y + b.y];`);
const row = (page, name) => page.run(`[...document.querySelectorAll(".rows .row")].find((r) => r.firstChild.textContent === ${JSON.stringify(name)}).click()`);

const parts = {
  "start": async (page) => {
    await page.run("limber.studio.seek(10)");
    await snap(page, "start", ["body"], [[1, ".top button :: Pose", "below"], [2, ".library input[type=search]", "right"], [3, [640, 260, 1, 1], "middle"], [4, ".sheet-holder", "corner"], [5, ".tools h2", "right"], [6, ".top button :: Export", "left"]]);
  },
  "first animation": async (page) => {
    await page.run("const s = document.querySelector('.library input[type=search]'); s.value = 'walk'; s.dispatchEvent(new Event('input'))");
    await row(page, "Walk");
    await page.run("limber.studio.setPlaying(false); limber.studio.seek(0)");
    await snap(page, "first-1-library", [".library", ".bar"], [[1, ".library input[type=search]", "right"], [2, ".rows .row[aria-pressed=true]", "right"], [3, ".bar .play", "top"]]);
    await page.run("limber.studio.seek(10)");
    await page.drawn();
    await page.key("w", "KeyW");
    await page.click(...(await spot(page, "hand_l")));
    await page.drawn();
    const hand = await spot(page, "hand_l");
    await page.drag([hand[0], hand[1] - 32], [hand[0], hand[1] - 120]);
    await page.drawn();
    if (!(await page.run("return limber.studio.layers[0].rot.size"))) throw new Error("The hand did not move.");
    const now = await spot(page, "hand_l");
    await snap(page, "first-2-joint", [".bar", ".sheet-holder", ".tools", [284, 52, 1, 1]], [[1, ".sheet-holder", "corner"], [2, [now[0], now[1], 1, 1], "right"], [3, ".tools button :: Move", "top"], [4, ".tools input[type=range]", "right"]]);
    await page.press("Export", ".top");
    await snap(page, "first-3-export", [":popover-open", ".top button :: Export"], [[1, ":popover-open select", "left"], [2, ":popover-open button :: Export file", "left"]], 12);
    await page.key("Escape");
    await page.run("limber.studio.select(-1)");
    await film(page, "first-walk", [430, 60, 620, 590], 20, "limber.studio.seek(n * 2)");
  },
  "a character with a skeleton": async (page) => {
    await page.press("Characters", ".library");
    await snap(page, "rigged-1-doors", [".library"], [[1, ".door", "corner"], [2, ".library label :: Choose a folder", "right"]]);
    await page.upload("Rigged character", save("Hero.glb", mannequin((j) => { for (const b of j.skins[0].joints) j.nodes[b].name = `rig_${j.nodes[b].name}`; }, "mannequin-f")));
    await page.until("document.querySelector('.report') || !document.querySelector('.note').hidden", "the end of it", 20_000);
    if (await page.run("return Boolean(document.querySelector('.report'))")) { await snap(page, "rigged-2-report", [".report"], [], 14); await page.press("Done"); }
    await page.run("limber.studio.openClip('Jog_Fwd_Loop'); limber.studio.setPlaying(false); limber.studio.seek(6)");
    await page.wait(200);
    await snap(page, "rigged-3-tiles", [".library", [900, 300, 1, 1]], [[1, ".tile[aria-pressed=true]", "corner"], [2, ".cast .buttons", "right"], [3, ".library .tabs button :: Library", "top"]]);
    await page.upload("Rigged character", save("Unknown.glb", mannequin(heeled)));
    await page.until("document.querySelector('.pairs')", "the pairing screen", 20_000);
    await snap(page, "rigged-4-pairing", [".rigger"], [[1, ".pair.open", "left"], [2, ".rig-picture:first-child circle[aria-label='piece1']", "below"], [3, ".rigger button :: Use these bones", "top"]]);
  },
  "a model without a skeleton": async (page) => {
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('A_TPose')");
    await page.drawn();
    const model = save("Statue.obj", await page.run(statue));
    await page.press("Characters", ".library");
    await page.upload("Unrigged model", model);
    await page.until("document.querySelector('.rigger circle') && !document.querySelector('.rigger .primary').disabled", "the joints", 40_000);
    await snap(page, "unrigged-1-joints", [".rigger"], [[1, ".rig-picture:first-child circle[aria-label^='Elbow, its left']", "top"], [2, ".rigger button :: Left hand", "top"], [3, ".rigger .check :: Move both sides", "right"], [4, ".rigger .check :: Keep what it carries", "right"], [5, ".rigger summary", "left"], [6, ".rigger button :: Give it a skeleton", "left"]]);
    await page.press("Right hand", ".rigger");
    await snap(page, "unrigged-2-hand", [".rig-pictures, .rig-stage"]);
    await page.press("Give it a skeleton", ".rigger");
    await page.until("document.querySelector('.try-stage canvas')", "the skeleton", 40_000);
    const at = (t) => `const s = [...document.querySelectorAll(".rigger .slider")].find((l) => l.textContent.startsWith("Time")).querySelector("input"); s.value = ${t}; s.dispatchEvent(new Event("input"))`;
    await page.run(at(0.3));
    await snap(page, "unrigged-3-try", [".rigger"], [[1, ".rigger .tabs", "left"], [2, ".rigger button :: Use this character", "top"], [3, ".rigger button :: Back", "top"]]);
    await page.press("Walking", ".rigger");
    await film(page, "unrigged-walk", ".try-stage", 24, at("n / 24"));
  },
  "files, folders and ZIPs": async (page) => {
    await page.press("Characters", ".library");
    const pack = save("Heroes.zip", zipSync({
      "Heroes/glb/Hero.glb": mannequin(), "Heroes/obj/Hero.obj": strToU8("v 0 0 0"), "Heroes/glb/Heroine.glb": mannequin(undefined, "mannequin-f"), "Heroes/Statue.glb": mannequin(withoutBones), "Heroes/Hero.blend": strToU8("BLENDER"),
    }, { level: 1 }));
    const data = { items: [], files: [pack], dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver"]) await page.call("Input.dispatchDragEvent", { type, x: 700, y: 400, data });
    await snap(page, "files-1-drop", ["body"]);
    await page.call("Input.dispatchDragEvent", { type: "drop", x: 700, y: 400, data });
    await page.until("document.querySelector('.choices')", "the list of what is in it", 20_000);
    await snap(page, "files-2-list", ["dialog[open]"], [[1, ".choices li", "left"], [2, "dialog[open] button :: Bring in", "left"]], 14);
    await page.press("Bring in 3 files");
    await page.until("document.querySelector('.report-rows')", "the report", 40_000);
    await snap(page, "files-3-report", ["dialog[open]"], [], 14);
    await page.press("Done");
    await snap(page, "files-4-waiting", [".library"], [[1, ".tile.waiting", "corner"]]);
  },
  // Needs the program, made by npm run pack.
  "working with an AI": async (page) => {
    await page.run("limber.studio.setPlaying(false); limber.studio.seek(10)");
    await page.press("AI", ".top");
    await page.press("Claude Code", "dialog[open]");
    await snap(page, "ai-1-box", ["body"], [[1, ".ai-button", "below"], [2, "dialog[open] .tabs button :: Claude Code", "top"], [3, "dialog[open] .copy button", "right"]]);
    const told = join(files, "address");
    const show = save("show.sh", `#!/bin/sh\necho "$1" > "${told}"\n`);
    chmodSync(show, 0o755);
    const client = new Client({ name: "claude-ai", version: "1" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../release/limber-ai/limber.mjs", import.meta.url)), "--folder", join(files, "ai")], env: { ...process.env, LIMBER_HOME: join(files, "own"), LIMBER_SHOW: show }, stderr: "ignore" }));
    try {
      const call = (name, args = {}) => client.callTool({ name, arguments: args }, { timeout: 60_000 });
      const opened = call("open_limber");
      for (let n = 0; n < 200 && !existsSync(told); n++) await page.wait(50);
      await page.wait(100);
      const own = await page.open(readFileSync(told, "utf8").trim());
      await opened;
      // The built app shows nothing of its inside, so this goes by what is on the screen.
      await own.until("document.querySelector('.bar .play')", "the app to start", 25_000);
      await call("open_animation", { animation: "Walk_Loop" });
      await call("reshape", { manner: "tired" });
      await own.run("document.querySelector('.bar .play').click()");
      const long = call("export", { format: "png" }).catch(() => {});
      await own.until("!document.querySelector('.at-work').hidden", "the bar", 8000);
      await snap(own, "ai-2-work", ["body"], [[1, ".at-work", "left"], [2, ".at-work button", "below"], [3, ".timeline button :: Undo", "top"]]);
      await own.press("Stop", ".at-work");
      await long;
    } finally { await client.close(); }
  },
};
const only = process.argv[2];
const chosen = Object.entries(parts).filter(([name]) => !only || only.split("|").some((part) => name.includes(part)));
let bad = false;
try {
  await withPages("http://127.0.0.1:5190/", { width: 1280, height: 800, atOnce: Number(process.env.LIMBER_AT_ONCE ?? 3), limit: Number(process.env.LIMBER_SECONDS ?? 90) * 1000 }, chosen.map(([name, job], n) => Object.assign(async (page) => {
    try {
      await page.until("window.limber", "the app to start", 25_000);
      await job(page);
      console.log(`ok   ${name}`);
    } catch (error) {
      bad = true;
      console.log(`FAIL ${name}: ${error.message}`);
    }
    for (const p of page.problems) console.log(`     ${p}`);
  }, { url: `http://${"abcdefgh"[n]}.localhost:5190/` })));
} finally { rmSync(files, { recursive: true, force: true }); }
process.exitCode = bad ? 1 : 0;

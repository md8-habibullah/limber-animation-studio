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
import { beast, heeled, mannequin, statue, withoutBones } from "./samples.mjs";

const out = fileURLToPath(new URL("../docs/manual/images", import.meta.url));
mkdirSync(out, { recursive: true });
const files = mkdtempSync(join(tmpdir(), "limber-manual-"));
const save = (name, data) => { const path = join(files, name); writeFileSync(path, data); return path; };

/** Runs in the page: finds an element by its text or selector, and puts numbers beside elements. */
const HELPERS = `
  window.shown = (what) => { if (Array.isArray(what)) return new DOMRect(...what); const [within, text] = what.split(" :: "); const all = [...document.querySelectorAll(within)].filter((e) => e.checkVisibility()); const el = text ? all.find((e) => e.textContent.trim().startsWith(text)) : all[0]; if (!el) throw new Error("Not on the page: " + what); return el.getBoundingClientRect(); };
  window.number = (marks) => { for (const [n, what, side = "left"] of marks) { const r = shown(what), el = document.createElement("div"); el.className = "manual-mark"; el.textContent = n;
    const [x, y] = { left: [r.x - 6, r.y + r.height / 2], right: [r.right + 6, r.y + r.height / 2], top: [r.x + r.width / 2, r.y - 4], below: [r.x + r.width / 2, r.bottom + 7], corner: [r.x + 20, r.y + 20], middle: [r.x + r.width / 2, r.y + r.height / 2] }[side];
    el.style.cssText = "position:fixed;z-index:99;width:26px;height:26px;border-radius:50%;background:#e0523f;border:2px solid #fff;color:#fff;font:600 15px/21px Barlow,sans-serif;text-align:center;box-shadow:0 1px 5px #0008;pointer-events:none;left:" + (Math.min(Math.max(x, 17), innerWidth - 17) - 15) + "px;top:" + (Math.max(y, 17) - 15) + "px"; ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.querySelector(":popover-open") ?? document.body).append(el); } };`;

/** Saves the part of the page around some elements, as WebP. */
async function snap(page, name, around, marks = [], edge = 0) {
  await page.drawn();
  const clip = await page.run(`${HELPERS} document.querySelector(".note").hidden = true; document.querySelector(".bubble").style.visibility = "hidden"; number(${JSON.stringify(marks)});
    const all = ${JSON.stringify(around)}.map(shown); const x = Math.max(0, Math.min(...all.map((r) => r.x)) - ${edge}), y = Math.max(0, Math.min(...all.map((r) => r.y)) - ${edge});
    return { x, y, width: Math.min(innerWidth, Math.max(...all.map((r) => r.right)) + ${edge}) - x, height: Math.min(innerHeight, Math.max(...all.map((r) => r.bottom)) + ${edge}) - y, scale: 1 };`);
  const { data } = await page.call("Page.captureScreenshot", { format: "webp", quality: 82, clip });
  writeFileSync(`${out}/${name}.webp`, Buffer.from(data, "base64"));
  await page.run("for (const m of document.querySelectorAll('.manual-mark')) m.remove()");
}
/** Saves a short moving picture. `step` is run in the page before each frame, with its number as \`n\`. */
async function film(page, name, around, frames, step, { fps = 15, width = 480 } = {}) {
  const clip = await page.run(`${HELPERS} document.querySelector(".note").hidden = true; document.querySelector(".bubble").style.visibility = "hidden"; const r = shown(${JSON.stringify(around)}); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 };`);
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
    await snap(page, "start", ["body"], [[1, ".rail button :: Pose", "left"], [2, ".library input[type=search]", "right"], [3, [640, 260, 1, 1], "middle"], [4, ".sheet-holder", "corner"], [5, ".tools button :: Copy pose", "left"], [6, ".top button :: Export", "below"]]);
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
    // Frame 10 on the ruler of the timeline: the names take 132 pixels, with 12 beside them on both sides.
    const ten = await page.run("const r = document.querySelector('.sheet-holder').getBoundingClientRect(), { frame, last } = limber.studio; return [r.x + 144 + (frame / last) * (r.width - 156), r.y + 11]");
    await snap(page, "first-2-joint", [".bar", ".sheet-holder", ".tools", [284, 52, 1, 1]], [[1, [ten[0], ten[1], 1, 1], "right"], [2, [now[0], now[1], 1, 1], "right"], [3, ".tools button :: Move", "top"], [4, ".tools input[type=range]", "right"]]);
    await page.press("Export", ".top");
    await page.choose("Where is it going?", "unity");
    await snap(page, "first-3-export", [":popover-open", ".top button :: Export"], [[1, ":popover-open select", "left"], [2, ":popover-open button :: Export file", "left"]], 12);
    await snap(page, "export-1-window", [":popover-open", ".top button :: Export"], [[1, ":popover-open select", "left"], [2, ":popover-open .tool-part select", "left"], [3, ":popover-open button :: Export file", "left"]], 12);
    await page.press("More choices", ":popover-open");
    await snap(page, "export-2-more", [":popover-open details"], [], 12);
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
  "an animal without a skeleton": async (page) => {
    const model = save("Rex.obj", await page.run(beast("dog")));
    await page.press("Characters", ".library");
    await page.upload("Unrigged model", model);
    await page.until("[...document.querySelectorAll('dialog.rigger button')].some((b) => b.textContent === 'It walks on four legs')", "the window for joints", 40_000);
    await page.press("It walks on four legs", ".rigger");
    await page.until("document.querySelector('.rigger[aria-label=\"Give an animal a skeleton\"] circle') && !document.querySelector('.rigger .primary').disabled", "its joints", 40_000);
    await page.wait(400);
    await snap(page, "unrigged-4-animal", [".rigger"]);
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
  "around the screen": async (page) => {
    await page.run("limber.set({ simple: false, workspace: 'Animate' }); limber.studio.openClip('Walk_Loop'); limber.studio.seek(10)");
    await page.drawn();
    await snap(page, "screen", ["body"], [[1, ".spaces button :: Animate", "below"], [2, ".dock-joints .dock-head", "right"], [3, [560, 200, 1, 1], "middle"], [4, ".sheet-holder", "corner"], [5, ".rail", "left"], [6, ".top button :: Find", "below"], [7, ".top button :: Simple", "below"]]);
    await page.run("limber.studio.select(limber.studio.body.need('hand_l'))");
    await page.drawn();
    // Picking a joint scrolls the list to it, which moves the picture of the body out of sight.
    // A higher window has room for the list too.
    await page.call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await page.wait(300);
    await page.run("for (const e of [document.querySelector('.dock-joints'), ...document.querySelectorAll('.dock-joints *')]) e.scrollTop = 0");
    await snap(page, "screen-joints", [".dock-joints"], [[1, ".body-map", "corner"], [2, ".parts .row", "middle"], [3, ".dock-joints summary :: All joints", "right"]]);
  },
  "help on the screen": async (page) => {
    await page.run("limber.studio.openClip('Walk_Loop'); limber.studio.seek(10); limber.studio.select(limber.studio.body.need('hand_l'))");
    await page.press("Help", ".top");
    await page.press("Welcome: ways to begin", ".menu");
    await page.hover(1400, 850);
    await page.wait(300);
    await snap(page, "welcome", ["body"]);
    await page.press("Skip", ".welcome");
    await page.press("Help", ".top");
    await page.press("Your first animation, step by step", ".menu");
    await page.wait(300);
    await snap(page, "first-guide", [".stage", ".bar"]);
    await page.run("document.querySelector('.guide [aria-label=Close]').click(); document.querySelector('[data-panel=tools] .how').click()");
    await page.hover(3, 400);
    await page.wait(400);
    await snap(page, "screen-how-to", ["body"]);
    await page.run("document.querySelector('.guide [aria-label=Close]').click()");
  },
  "the library": async (page) => {
    await page.run("limber.set({ simple: false, workspace: 'Browse' }); const s = document.querySelector('.library input[type=search]'); s.value = 'sword'; s.dispatchEvent(new Event('input'))");
    await page.wait(200);
    await page.hover(...(await page.run("const r = document.querySelectorAll('.library .rows .row')[5].getBoundingClientRect(); return [r.x + 40, r.y + 10]")));
    await page.wait(900);
    await snap(page, "library", [".library", ".moving"], [[1, ".library input[type=search]", "middle"], [2, ".library .rows li:nth-child(6) .row", "left"], [3, ".library .star", "left"], [4, ".library label :: Show", "middle"]], 8);
    await page.hover(600, 300);
    await page.run("limber.studio.openClip('Punch_Cross'); limber.studio.setPlaying(false); limber.studio.seek(12)");
    await page.press("Poses", ".library");
    for (const [name, clip, frame] of [["Punch", "Punch_Cross", 12], ["Run", "Jog_Fwd_Loop", 6]]) {
      await page.run(`limber.studio.openClip('${clip}'); limber.studio.seek(${frame})`);
      await page.drawn();
      await page.press("Keep this pose", ".library");
      await page.name(name);
      await page.until(`[...document.querySelectorAll('.library .tile')].some((t) => t.textContent.includes('${name}') && t.querySelector('img')?.naturalWidth)`, "the picture of the pose");
    }
    await snap(page, "library-poses", [".library"], []);
  },
  "posing and the timeline": async (page) => {
    await page.run("limber.set({ simple: false, workspace: 'Animate' }); limber.studio.openClip('Idle_Loop'); limber.studio.setPlaying(false); limber.studio.seek(10)");
    await page.drawn();
    await page.key("e", "KeyE");
    await page.click(...(await spot(page, "upperarm_l")));
    await page.drawn();
    const at = await spot(page, "upperarm_l");
    await snap(page, "posing-1-turn", [".stage", ".tools"], [[1, ".tools button :: Turn", "left"], [2, [at[0], at[1] - 60, 1, 1], "middle"], [3, ".tools .numbers", "left"]]);
    await page.run("const { studio } = limber; const { Quaternion, Vector3 } = await import('/node_modules/.vite/deps/three.js').catch(() => ({})); const { Pose } = await import('/src/core/pose.ts'); for (const [f, bones] of [[10, ['upperarm_l', 'lowerarm_l']], [25, ['upperarm_l', 'lowerarm_l', 'head']], [45, ['upperarm_l', 'head']]]) { studio.seek(f); const p = studio.poseAt(f, new Pose(studio.rig)); for (const [n, b] of bones.entries()) { const i = studio.body.need(b); const q = p.getWorldRot(i); const t = q.clone().set(0, 0, Math.sin((n ? 0.2 : 0.45) * (f === 25 ? 1 : 0.4)), 0); t.w = Math.sqrt(1 - t.z * t.z); p.setWorldRot(i, t.multiply(q)); } p.update(); studio.keyPose('Turn', p); } studio.seek(25);");
    await page.run("limber.studio.select(limber.studio.body.need('upperarm_l'))");
    await page.drawn();
    const [key, feet] = await page.run("const b = document.querySelector('.sheet').getBoundingClientRect(), t = limber.timeline; return [[b.x + t.x(25), b.y + t.head + 11, 1, 1], [b.x + t.x(12), b.y + 48, 1, 1]]");
    await snap(page, "timeline-1-keys", [".timeline"], [[1, key, "right"], [2, feet, "middle"], [3, ".bar-tools select", "top"]]);
    await page.key("F3");
    await page.drawn();
    await snap(page, "timeline-2-curves", [".timeline"]);
    await page.run("limber.studio.openClip('Walk_Loop')");
    await page.key("F4");
    await page.drawn();
    await page.run("limber.timeline.putStrip(limber.studio.libraryMotion('Punch_Cross'))");
    await page.drawn();
    const strip = await page.run("const b = document.querySelector('.sheet').getBoundingClientRect(), t = limber.timeline; return [b.x + t.x(50), b.y + t.head + 18, 1, 1]");
    await snap(page, "timeline-3-strips", [".timeline"], [[1, strip, "middle"], [2, ".bar-tools", "corner"]]);
    await page.run("limber.studio.undo()");
    await page.press("Between", ".rail");
    await page.drawn();
    await snap(page, "timeline-4-between", [".tools"]);
  },
  "the shape, tools and surface": async (page) => {
    await page.run("limber.set({ simple: false, workspace: 'Browse' }); limber.studio.openClip('Walk_Loop'); limber.studio.setPlaying(false); limber.studio.seek(10)");
    await page.press("Shape", ".rail");
    await page.press("Sneaky", ".tools");
    await page.until("limber.studio.preview", "the sneaky walk");
    await page.drawn();
    await snap(page, "reshape-1-shape", [".stage", ".tools"], [[1, ".tools button :: Sneaky", "left"], [2, ".tools input[type=range]", "left"], [3, ".tools .verdict .primary", "left"]]);
    await page.press("Fall", ".rail");
    await page.drawn();
    await snap(page, "tools-1-fall", [".stage", ".tools"], [[1, ".tools .dial", "left"], [2, ".tools select", "left"], [3, ".tools .primary", "left"]]);
    await page.press("Hold", ".rail");
    await page.run("limber.studio.openClip('Sword_Idle'); const s = document.querySelector('.tools select'); s.value = [...s.options].find((o) => /sword/i.test(o.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true }))");
    await page.wait(600);
    await page.drawn();
    await snap(page, "tools-2-hold", [".stage", ".tools"]);
    await page.run("limber.studio.setPreview(null); limber.studio.openClip('Idle_Loop')");
    await page.press("Surface", ".rail");
    await page.run("const c = [...document.querySelectorAll('.tools input[type=color]')].find((e) => e.offsetParent); c.value = '#b5412f'; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true }));");
    await page.wait(300);
    await snap(page, "surface", [".stage", ".tools"], [[1, ".tools label :: Surface", "left"], [2, ".tools input[type=color]", "left"], [3, ".tools .slider", "left"]]);
  },
  "a story": async (page) => {
    await page.run("limber.set({ simple: false, workspace: 'Browse' }); limber.studio.openClip('Sword_Idle'); limber.studio.setPlaying(false); limber.studio.seek(8)");
    await page.press("Story", ".rail");
    await page.press("Leave a copy here", ".tools");
    await page.wait(400);
    await page.run("limber.studio.openClip('Punch_Cross'); limber.studio.seek(12)");
    await page.run("const s = document.querySelector('.tools select[aria-label=\\'Add a set piece\\']'); s.value = [...s.options].find((o) => /tree/i.test(o.textContent)).value; s.dispatchEvent(new Event('change'))");
    await page.wait(400);
    await page.run("const [man, tree] = limber.scene.figures; man.group.position.x += 1.05; man.group.rotation.y = -0.9; tree.group.position.set(-1.7, 0, -2.2); limber.view.redraw()");
    await page.wait(300);
    await page.drawn();
    await snap(page, "tools-3-story", [".stage", ".tools"]);
  },
  "a walk from nothing": async (page) => {
    await page.run("limber.set({ simple: false, workspace: 'Animate' }); limber.studio.setPlaying(false)");
    await page.drawn();
    const type = (text) => page.call("Input.insertText", { text });
    const pick = async (joint) => { await page.run(`limber.studio.select(limber.studio.body.need('${joint}'))`); await page.drawn(); };
    const by = async (axis, value) => { await page.key(axis, `Key${axis.toUpperCase()}`); for (const c of String(value)) await page.key(c, /\d/.test(c) ? `Digit${c}` : c); await page.key("Enter"); await page.drawn(); };
    const go = (f) => page.run(`limber.studio.seek(${f})`);
    await page.key("n", "KeyN");
    await page.until("document.querySelector('dialog[open] input[type=text]')", "the box for a new animation");
    await type("My walk");
    await page.key("Enter");
    await page.until("limber.studio.motion.name === 'My walk'", "the new animation");
    await page.key("2", "Digit2");
    await page.key("w", "KeyW");
    for (const [joint, z] of [["foot_l", 30], ["foot_r", -28], ["hand_l", -25], ["hand_r", 25], ["pelvis", 0]]) if (z) { await pick(joint); await by("z", z); }
    await pick("pelvis");
    await by("y", -4);
    await page.key("c", "KeyC", 2);
    await pick("foot_l");
    await snap(page, "walk-1-step", [".stage"]);
    await go(15); await page.key("V", "KeyV", 10);
    await go(30); await page.key("v", "KeyV", 2);
    await page.wait(200);
    await go(7); await page.drawn();
    await pick("foot_r"); await by("y", 16);
    await pick("pelvis"); await by("y", 6);
    await pick("foot_r");
    await page.key("c", "KeyC", 2);
    await snap(page, "walk-2-passing", [".stage"]);
    await go(22); await page.key("V", "KeyV", 10);
    await page.run("limber.studio.select(-1)");
    await film(page, "walk", ".stage", 20, "limber.studio.seek(n * 1.5)");
  },
  "faces": async (page) => {
    await page.run("limber.set({ simple: false, workspace: 'Browse' }); limber.studio.setPlaying(false); limber.studio.openClip('Idle_Loop')");
    await page.press("Face", ".rail");
    await page.press("Use the mannequin with a face", ".tools");
    await page.until("limber.studio.character.source.face", "the mannequin with a face");
    await page.run("limber.studio.seek(10)");
    await page.press("Happy", ".tools");
    await page.run("const { view, studio } = limber; const p = view.settle().getWorldPos(studio.body.need('head')); const t = p.clone(); t.y += 0.09; const c = t.clone(); c.x += 0.12; c.z += 1.15; view.lookFrom(c, t); view.redraw()");
    await page.wait(300);
    await snap(page, "faces-1-tool", [".stage", ".tools"], [[1, ".tools .chips", "left"], [2, ".tools .slider", "left"], [3, ".tools .eye-pad", "left"], [4, ".tools button :: Speak with the sound", "left"]]);
    const four = [];
    await page.run("document.querySelector('.view-tools').style.visibility = 'hidden'; limber.view.bones = false; for (const m of document.querySelectorAll('.marks')) m.style.visibility = 'hidden'");
    const box = await page.run("const r = document.querySelector('.stage').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.height]");
    for (const [n, name] of ["Happy", "Surprised", "Angry", "Wink"].entries()) {
      await page.run(`limber.studio.seek(${20 + n * 12})`);
      await page.press("Neutral", ".tools");
      await page.press(name, ".tools");
      await page.wait(150);
      await page.drawn();
      const { data } = await page.call("Page.captureScreenshot", { format: "png", clip: { x: box[0] - box[2] * 0.36, y: box[1] - box[2] * 0.42, width: box[2] * 0.72, height: box[2] * 0.84, scale: 1 } });
      four.push(save(`face-${n}.png`, Buffer.from(data, "base64")));
    }
    execFileSync("ffmpeg", ["-v", "error", "-y", ...four.flatMap((f) => ["-i", f]), "-filter_complex", "hstack=inputs=4,scale=1200:-2", "-quality", "84", `${out}/faces.webp`]);
    // The tile of this character among the others.
    const small = fileURLToPath(new URL("../public/library/characters/mannequin-face.webp", import.meta.url));
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", four[0], "-vf", "scale=240:300:force_original_aspect_ratio=increase,crop=240:300", "-quality", "84", small]);
  },
  "from a video": async (page) => {
    await page.run("limber.set({ simple: false, workspace: 'Browse' }); limber.studio.setPlaying(false); limber.studio.openClip('Dance_Loop')");
    await page.drawn();
    const data = await page.run("const { filmFile } = await import('/src/ui/give.ts'); limber.studio.setRange([0, 14]); const f = await filmFile(limber.studio, limber.view, 'webm', { width: 640, times: 1 }); limber.studio.setRange(null); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(f.data); })");
    await page.run("limber.studio.openClip('Idle_Loop')");
    await page.press("Video", ".rail");
    await page.upload("Choose a video", save("My dance.webm", Buffer.from(data, "base64")));
    await page.until("!document.querySelector('.video-picture').hidden", "the video");
    await page.run("const t = document.querySelector('.tools input[aria-label^=Ends]'); t.value = '0.4'; t.dispatchEvent(new Event('change'))");
    await page.press("Read the movement", ".tools");
    await page.until("limber.studio.preview", "the movement", 100_000);
    await page.run("limber.studio.setPlaying(false); limber.studio.seek(6)");
    await page.drawn();
    await snap(page, "video-1-tool", [".stage", ".tools"]);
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
      await snap(own, "ai-2-work", ["body"], [[1, ".at-work", "left"], [2, ".at-work button", "below"], [3, ".top button :: Undo", "left"]]);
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
  }, { url: `http://${"abcdefghijklmnopqrs"[n]}.localhost:5190/` })));
} finally { rmSync(files, { recursive: true, force: true }); }
process.exitCode = bad ? 1 : 0;

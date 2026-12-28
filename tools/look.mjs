/* Opens the running app, uses it as a person would, and saves pictures. Run: npm run look -- <folder> [part of a name, or several with | between]. On a slow computer, set LIMBER_AT_ONCE to 2 and LIMBER_SECONDS to 200. */
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { strToU8, unzipSync, zipSync } from "fflate";
import { withPages } from "./browser.mjs";
import { mannequin, nameless, statue, withoutBones } from "./samples.mjs";
import { help } from "./look-help.mjs";
import { workspace } from "./look-workspace.mjs";

const out = resolve(process.argv[2] ?? "look");
mkdirSync(out, { recursive: true });
const saved = `${out}/saved-files`;
rmSync(saved, { recursive: true, force: true });
mkdirSync(saved);
/** Waits for a file the page saved, and returns its path. */
const file = async (page, name) => {
  const path = `${saved}/${name}`;
  for (let n = 0; n < Math.max(100, Number(process.env.LIMBER_SECONDS ?? 0) * 1.5); n++, await page.wait(100)) if (existsSync(path) && statSync(path).size) return path;
  throw new Error(`${name} was not saved.`);
};

/** Has a page save a project, and moves the file out of the way of the other pages, which save theirs under the same name. */
let projects = 0;
let saving = Promise.resolve();
const project = (page) => (saving = saving.catch(() => {}).then(async () => {
  rmSync(`${saved}/project.limber`, { force: true });
  await page.press("Project", ".top");
  await page.press("Save project", ".popover");
  const path = `${saved}/project-${++projects}.limber`;
  renameSync(await file(page, "project.limber"), path);
  return path;
}));

/** Stands for another computer, and counts who asks it for anything. */
let asked = 0;
const elsewhere = createServer((_, reply) => { asked++; reply.writeHead(200, { "access-control-allow-origin": "*" }).end(); });
await new Promise((ok) => elsewhere.listen(0, "127.0.0.1", ok));

/** A small GLB file with a flat stick in it, 60 cm long. Its picture is kept elsewhere. */
function stick() {
  const points = new Float32Array([-0.02, 0, 0, 0.02, 0, 0, 0.02, 0.6, 0, -0.02, 0, 0, 0.02, 0.6, 0, -0.02, 0.6, 0]);
  const text = JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: "Stick" }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], textures: [{ source: 0 }], images: [{ uri: `http://127.0.0.1:${elsewhere.address().port}/picture.png` }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 6, type: "VEC3", min: [-0.02, 0, 0], max: [0.02, 0.6, 0] }], bufferViews: [{ buffer: 0, byteLength: 72 }], buffers: [{ byteLength: 72 }],
  });
  const json = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4));
  const number = (...n) => Buffer.from(new Uint32Array(n).buffer);
  return Buffer.concat([Buffer.from("glTF"), number(2, 12 + 8 + json.length + 8 + 72, json.length), Buffer.from("JSON"), json, number(72), Buffer.from("BIN\0"), Buffer.from(points.buffer)]);
}

const near = (a, b, by = 0.02) => Math.hypot(...a.map((v, i) => v - b[i])) < by;

/** Each part starts from a freshly opened app, so they run side by side. */
const parts = {
  "pose, fall and weight": async ({ page, expect, at }) => {
    await page.drawn();
    await page.shot(`${out}/1-start.png`);
    await page.run("limber.studio.seek(10)");
    await page.drawn();
    const start = await at("lowerarm_l");
    await page.click(...start);
    expect("a click in the view picks the joint under it", await page.run("return limber.studio.rig.bones[limber.studio.selected]?.name") === "lowerarm_l");
    await page.key("w", "KeyW");
    await page.click(...(await at("hand_l")));
    await page.drawn();
    expect("a joint under the gizmo can be picked", await page.run("return limber.studio.rig.bones[limber.studio.selected]?.name") === "hand_l");
    await page.choose("Hand shape", "point");
    expect("a hand shape is one step, with keys on the fingers", await page.run("const { studio } = limber; return studio.layers[0].rot.has(studio.rig.need('middle_01_l')) && !studio.layers[0].rot.has(studio.rig.need('middle_01_r'))"));
    await page.key("z", "KeyZ", 2);
    expect("and Ctrl+Z takes it back", await page.run("return limber.studio.layers[0].rot.size") === 0);
    const hand = await at("hand_l");
    await page.drag([hand[0], hand[1] - 40], [hand[0], hand[1] - 130]);
    await page.drawn();
    const lifted = await at("hand_l");
    expect("dragging a hand up lifts it with IK", lifted[1] < hand[1] - 50, `${Math.round(hand[1] - lifted[1])} px`);
    expect("and makes keys", await page.run("return limber.studio.layers[0].rot.size") > 0);
    await page.shot(`${out}/2-pose.png`);
    await page.key("z", "KeyZ", 2);
    expect("Ctrl+Z takes it back", await page.run("return limber.studio.layers[0].rot.size") === 0);

    await page.press("Fall", ".rail");
    await page.press("Make it fall", ".tools");
    await page.until("limber.studio.preview", "the fall");
    await page.run("limber.studio.setPlaying(false); limber.studio.seek(limber.studio.last * 0.55)");
    await page.drawn();
    await page.shot(`${out}/3-fall.png`);
    await page.press("Keep the fall", ".tools");
    expect("keeping a fall puts it on the stage", (await page.run("return limber.studio.motion.name")).includes("fall"));
    await page.run("limber.studio.openClip('Walk_Loop')");
    await page.choose("Lands on", "front");
    await page.press("Make it fall", ".tools");
    await page.until("limber.studio.preview", "the fall on his front");
    const lying = await page.run("limber.studio.seek(limber.studio.last); const { body, rig } = limber.studio, p = limber.studio.poseAt(limber.studio.last, limber.view.settle()); const at = (n) => p.getWorldPos(body.need(n)); const across = at('thigh_l').sub(at('thigh_r')), up = at('head').sub(at('pelvis')); return across.cross(up).normalize().y;");
    expect("he falls on his front when asked to", lying < -0.4, lying.toFixed(2));
    await page.press("Discard", ".tools");
    await page.choose("Lands on", "any");

    await page.press("Weight", ".rail");
    await page.run("limber.studio.openClip('Jog_Fwd_Loop')");
    await page.run("const r = document.querySelector('.tools input[type=range]'); r.value = 140; r.dispatchEvent(new Event('input'));");
    await page.until("limber.studio.preview", "the weight preview");
    await page.drawn();
    await page.shot(`${out}/4-weight.png`);
    await page.press("Keep the changes", ".tools");
  },
  "weapons": async ({ page, expect, at }) => {
    await page.press("Hold", ".rail");
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Sword_Attack'); limber.studio.seek(18)");
    await page.choose("Holds", "sword");
    await page.until("limber.studio.preview", "his fingers to close");
    await page.press("Hold it with both hands", ".tools");
    await page.drawn();
    await page.shot(`${out}/5-weapon.png`);
    await page.press("First person", ".tools");
    await page.drawn();
    await page.shot(`${out}/6-first-person.png`);
    await page.press("Keep the grip", ".tools");
  },
  "directing": async ({ page, expect, at }) => {
    await page.press("Direct", ".rail");
    await page.press("Take control", ".tools");
    await page.key("r", "KeyR");
    await page.hold("KeyW", "w", true);
    await page.wait(1500);
    await page.hold("KeyW", "w", false);
    await page.key("2", "Digit2");
    await page.wait(1700);
    await page.key("r", "KeyR");
    const take = await page.run("return [...document.querySelectorAll('.takes .row')].map((r) => r.textContent)");
    expect("steering him records a take", take.length === 1, take.join());
    await page.key("r", "KeyR");
    await page.hold("KeyD", "d", true);
    await page.wait(900);
    await page.shot(`${out}/7-direct.png`);
    await page.hold("KeyD", "d", false);
    await page.key("Escape");
    expect("a second take is recorded beside the first", await page.run("return document.querySelectorAll('.takes .row').length") === 2);
  },
  "sprites": async ({ page, expect, at }) => {
    await page.press("Sprites", ".rail");
    await page.run("limber.studio.openClip('Jog_Fwd_Loop')");
    await page.choose("Size of each picture", "96");
    await page.press("Draw the sheet", ".tools");
    await page.until("document.querySelector('.sheet-view canvas')", "the sprite sheet");
    const drawn = await page.run(`const c = document.querySelector(".sheet-view canvas"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let solid = 0, edge = 0; const cell = 96; for (let i = 3, p = 0; i < d.length; i += 4, p++) if (d[i] > 40) { solid++; const x = (p % c.width) % cell, y = Math.floor(p / c.width) % cell; if (!x || !y || x === cell - 1 || y === cell - 1) edge++; }
      return { size: [c.width, c.height], filled: solid / (c.width * c.height), edge, corner: d[3], url: c.toDataURL() };`);
    expect("the sheet has him on a clear background", drawn.filled > 0.05 && drawn.filled < 0.6 && drawn.corner === 0, `${drawn.size.join(" by ")}, ${Math.round(drawn.filled * 100)}% filled`);
    expect("no picture cuts him off at its edge", drawn.edge === 0, `${drawn.edge} pixels`);
    writeFileSync(`${out}/8-sheet.png`, Buffer.from(drawn.url.split(",")[1], "base64"));
    await page.shot(`${out}/9-sprites.png`);
  },
  "animals": async ({ page, expect, at }) => {
    await page.press("Animals", ".rail");
    for (const [n, kind] of ["horse", "deer", "dog", "cat", "bear"].entries()) {
      await page.choose("Animal", kind);
      if (!n) await page.press("Bring in a horse", ".tools");
      await page.press(["Walk", "Trot", "Gallop", "Bound", "Canter"][n], ".tools");
      await page.run("limber.studio.setPlaying(false); limber.studio.seek(Math.round(limber.studio.last * 0.3))");
      await page.drawn();
      await page.shot(`${out}/10-${kind}.png`);
    }
    await page.press("Keep this gait", ".tools");
    expect("an animal's gait goes on the stage", (await page.run("return limber.studio.motion.name")) === "Bear canter");
  },
  "story": async ({ page, expect }) => {
    await page.press("Story", ".rail");
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Sword_Idle'); limber.studio.seek(5)");
    await page.press("Leave a copy here", ".tools");
    await page.run("const s = [...document.querySelectorAll('.tools .slider')].find((l) => l.textContent.startsWith('Facing')).querySelector('input'); s.value = 180; s.dispatchEvent(new Event('input'));");
    await page.run("limber.scene.group.children[0].position.set(0.2, 0, 1.7)");
    await page.run("limber.studio.openClip('Punch_Cross'); limber.studio.seek(12)");
    await page.run("const s = document.querySelector('.tools select[aria-label]'); s.value = 'tree'; s.dispatchEvent(new Event('change'))");
    await page.run("limber.scene.group.children[1].position.set(-1.9, 0, 0.6)");
    expect("the scene holds a copy and a set piece", await page.run("return limber.scene.group.children.length") === 2);
    await page.press("Tree 1", ".tools").catch(() => page.run("[...document.querySelectorAll('.takes .row')].at(-1).click()"));
    await page.choose("Behind them", "day");
    await page.run("const s = [...document.querySelectorAll('.tools .slider')].find((l) => l.textContent.startsWith('Seen from')).querySelector('input'); s.value = 70; s.dispatchEvent(new Event('input'));");
    await page.drawn();
    await page.shot(`${out}/11-story.png`);
    await page.choose("Picture size", "800");
    const take = async (n) => { await page.press("Take the picture", ".tools"); await page.until(`document.querySelectorAll('.shots .thumb').length === ${n}`, `shot ${n}`); };
    await take(1);
    await page.choose("Drawn as", "flat");
    await take(2);
    await page.choose("Shows", "close");
    await page.choose("Drawn as", "dots");
    await take(3);
    await page.choose("Shows", "medium");
    await page.choose("Camera height", "low");
    await page.choose("Drawn as", "wash");
    await page.choose("Behind them", "white");
    await take(4);
    const urls = await page.run("return Promise.all([...document.querySelectorAll('.shots img')].map(async (i) => { const b = new Uint8Array(await (await fetch(i.src)).arrayBuffer()); let s = ''; for (let k = 0; k < b.length; k += 8192) s += String.fromCharCode(...b.subarray(k, k + 8192)); return btoa(s); }))");
    urls.forEach((u, i) => writeFileSync(`${out}/12-shot-${i + 1}.png`, Buffer.from(u, "base64")));
    expect("four pictures went on the storyboard", urls.length === 4);
    await page.run("limber.scene.clear()");
    await page.run("document.querySelector('.shots .thumb').click()");
    await page.until("limber.scene.group.children.length === 2", "the scene of the first shot");
    expect("going back to a shot brings its scene back", (await page.run("return limber.scene.group.children[0].position.toArray().map((v) => Math.round(v * 10) / 10).join()")) === "0.2,0,1.7");
    await page.press("Save as PDF", ".tools");
    expect("the storyboard is a PDF other programs can read", /Pages:\s+1/.test(execFileSync("pdfinfo", [await file(page, "storyboard.pdf")]).toString()));

  },
  "comic": async ({ page, expect }) => {
    await page.run(`const shot = async (n, color) => { const c = Object.assign(document.createElement("canvas"), { width: 1600, height: 900 }); const k = c.getContext("2d"); k.fillStyle = color; k.fillRect(0, 0, 1600, 900); k.fillStyle = "#1e2226"; k.beginPath(); k.arc(400 + n * 260, 450, 260, 0, 7); k.fill();
      const picture = await new Promise((ok) => c.toBlob(ok)); await limber.board.put({ id: "test-" + n, savedAt: n, order: n, note: "", width: 1600, height: 900, picture, camera: null, actor: null, figures: [] }); };
      for (const [n, color] of ["#8fc1e3", "#f0a676", "#b9d6a3", "#ffffff"].entries()) await shot(n, color);`);
    await page.press("Comic", ".rail");
    await page.until("document.querySelectorAll('.thumbs .thumb').length === 4", "the shots");
    await page.choose("Panels", "five");
    const box = () => page.run("const b = document.querySelector('.page').getBoundingClientRect(); return [b.x, b.y, b.width, b.height];");
    await page.drawn();
    const [x, y, w, t] = await box();
    for (const [i, [px, py]] of [[0.3, 0.2], [0.8, 0.2], [0.5, 0.5], [0.3, 0.8]].entries()) {
      await page.click(x + w * px, y + t * py);
      await page.run(`document.querySelectorAll('.thumbs .thumb')[${[1, 2, 0, 3][i]}].click()`);
    }
    await page.click(x + w * 0.3, y + t * 0.2);
    await page.press("Speech", ".tools");
    await page.run("const a = document.querySelector('.tools textarea'); a.value = 'You should not have come back here.'; a.dispatchEvent(new Event('input'));");
    await page.click(x + w * 0.5, y + t * 0.5);
    await page.press("Sound", ".tools");
    await page.click(x + w * 0.8, y + t * 0.24);
    await page.press("Thought", ".tools");
    await page.click(x + w * 0.3, y + t * 0.85);
    await page.press("Caption", ".tools");
    await page.press("Shout", ".tools");
    await page.wait(700);
    await page.shot(`${out}/13-comic.png`);
    await page.press("All pages as PDF", ".tools");
    const pdf = await file(page, "comic.pdf");
    expect("the comic is a PDF other programs can read", /Page size:\s+477 x 73[78]/.test(execFileSync("pdfinfo", [pdf]).toString()), `${Math.round(readFileSync(pdf).length / 1024)} KB`);
    await page.run("location.reload()").catch(() => {});
    await page.wait(500);
    await page.until("window.limber && document.querySelector('.rail button')", "the app again");
    await page.press("Comic", ".rail");
    await page.until("document.querySelectorAll('.thumbs .thumb').length === 4", "the saved shots");
    expect("shots and pages are still there after closing", (await page.run("return document.querySelector('.tools select:nth-of-type(1)') && [...document.querySelectorAll('.tools select')].map((s) => s.value).join()")).includes("five"));
  },
  "files": async ({ page, expect }) => {
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Jog_Fwd_Loop')");
    await page.press("Export", ".top");
    expect("the export asks where the file goes before anything else", await page.run("const b = document.querySelector('#export-box'); return b.querySelectorAll('select').length === 1 && b.querySelector('.primary').hidden"));
    await page.key("Escape");
    const kept = async (target, name, change) => {
      await page.press("Export", ".top");
      await page.choose("Where is it going?", target);
      await change?.();
      await page.shot(`${out}/13-export-${target}.png`);
      await page.press("Export file", "#export-box");
      return file(page, name);
    };
    const glb = await kept("web", "Jog_forward.glb");
    const inside = async (name) => { const zip = unzipSync(readFileSync(name)); return Object.fromEntries(Object.entries(zip).map(([k, v]) => [k, Buffer.from(v)])); };
    const unity = await inside(await kept("unity", "Jog_forward_for_unity.zip"));
    expect("Unity gets the file, what sets it up and the steps", Object.keys(unity).sort().join() === "Editor/LimberImport.cs,Jog_forward.fbx,Read me first.txt,limber.json" && unity["Jog_forward.fbx"].includes("LeftUpperLeg") && unity["Read me first.txt"].includes("Drag"), Object.keys(unity).join());
    const godot = await inside(await kept("godot", "Jog_forward_for_godot.zip"));
    expect("Godot is told that it is a loop by its name", godot["Jog_forward.glb"].includes('"Jog forward-loop"') && godot["Jog_forward.glb"].includes("LeftUpperLeg"));
    const fbx = await kept("other", "Jog_forward.fbx");
    const part = await kept("blender", "slow_Jog_forward.glb", async () => {
      await page.press("More choices", "#export-box");
      await page.run(`const set = (name, value) => { const el = [...document.querySelectorAll("#export-box label")].find((l) => l.querySelector("span")?.textContent === name).querySelector("input"); el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); };
        set("First frame", "3"); set("Last frame", "9"); set("File name", "slow {name}");`);
    });
    expect("the folded choices stay open and are kept for the next time", await page.run("return document.querySelector('#export-box details').open && JSON.parse(localStorage.getItem('limber.export')).sets.blender.pattern === 'slow {name}'"));
    expect("a part of an animation can go out alone", statSync(part).size < statSync(glb).size - 5000, `${Math.round((statSync(glb).size - statSync(part).size) / 1024)} KB less`);
    await page.run("limber.studio.openClip('Jog_Fwd_Loop')");
    expect("export saves an FBX and a GLB", statSync(fbx).size > 1e5 && statSync(glb).size > 1e5, [fbx, glb].map((f) => `${Math.round(statSync(f).size / 1024)} KB`).join(" and "));
    const frames = await page.run("return limber.studio.motion.frames");
    await page.press("My animations", ".library");
    await page.upload("Import animations", glb);
    await page.until("limber.studio.saved.length === 1", "the imported animation");
    expect("an animation comes back with every frame", (await page.run("return limber.studio.motion.frames")) === frames, `${frames} frames`);
    await page.press("Characters", ".library");
    await page.upload("Rigged character", fbx);
    await page.until("limber.studio.character.name === 'Jog_forward'", "the imported character");
    await page.until("document.querySelector('.tile[aria-pressed=true] img')?.naturalWidth", "its picture");
    await page.drawn();
    expect("a character comes back from an FBX and is on the stage", (await page.run("return document.querySelector('.tile[aria-pressed=true]').innerText.replace(/\\s+/g, ' ')")) === "Jog_forward Ready");
    expect("and its one animation with it", (await page.run("return limber.studio.saved.length")) === 2);
    await page.shot(`${out}/14-imported.png`);
    await page.press("Save", ".top");
    await page.name("My own jog");
    await page.until("limber.studio.saved.some((s) => s.motion.name === 'My own jog')", "the saved animation");
    await page.press("Library", ".library");
    await page.choose("Character", "mannequin-f");
    await page.until("limber.studio.character.id === 'mannequin-f'", "the other mannequin");
    expect("changing character keeps the animation", (await page.run("return limber.studio.motion.frames")) === frames);
    await page.run("location.reload()").catch(() => {});
    await page.wait(500);
    await page.until("window.limber && document.querySelector('.library .tabs')", "the app again");
    await page.press("My animations", ".library");
    const mine = await page.run("return [...document.querySelectorAll('.library .row span')].map((s) => s.textContent)");
    expect("saved animations are still there after closing", mine.includes("My own jog") && mine.length === 3, mine.join(", "));
    await page.run("document.querySelector('.library .row').click()");
    expect("and open again", (await page.run("return limber.studio.motion.name")) === mine[0]);
  },
  "skeleton for a statue": async ({ page, expect }) => {
    // A plain statue made of the other mannequin: no skeleton, in centimetres, looking aside.
    await page.choose("Character", "mannequin-f");
    await page.until("limber.studio.character.id === 'mannequin-f'", "the other mannequin");
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('A_TPose')");
    await page.drawn();
    writeFileSync(`${saved}/statue.obj`, await page.run(statue));
    await page.press("Characters", ".library");
    await page.upload("Unrigged model", `${saved}/statue.obj`);
    await page.until("document.querySelector('.rigger circle') && !document.querySelector('.rigger .primary').disabled", "the joints to be guessed", 20_000);
    await page.drawn();
    expect("what it carries is kept apart from its body", await page.run("return [...document.querySelectorAll('.rigger .check')].find((l) => l.textContent === 'Keep what it carries apart')?.querySelector('input').checked === true"));
    const dot = (name) => page.run(`const r = [...document.querySelectorAll('.rigger circle')].find((c) => c.getAttribute('aria-label') === ${JSON.stringify(name)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];`);
    const [left, right] = [await dot("Elbow, its left"), await dot("Elbow, its right")];
    await page.drag(left, [left[0] - 14, left[1] + 5]);
    const [left2, right2] = [await dot("Elbow, its left"), await dot("Elbow, its right")];
    expect("dragging a joint moves the one on the other side too", Math.abs(left2[0] - left[0] + 14) < 1.5 && Math.abs(right2[0] - right[0] - 14) < 1.5, [left, left2, right, right2].flat().map(Math.round).join(", "));
    await page.shot(`${out}/19-joints.png`);
    await page.key("z", "KeyZ", 2);
    await page.drawn();
    expect("Ctrl Z puts it back, and does nothing behind the box", Math.hypot(...(await dot("Elbow, its left")).map((v, k) => v - left[k])) < 1.5);
    await page.drag(left, [left[0] - 14, left[1] + 5]);
    await page.press("Right hand", ".rigger");
    await page.drawn();
    await page.shot(`${out}/19-hand.png`);
    expect("the hand close up shows its fifteen finger joints", (await page.run("return document.querySelectorAll('.rig-picture:first-child circle').length")) === 17);
    await page.press("Give it a skeleton", ".rigger");
    await page.until("document.querySelector('.try-stage canvas')", "the skeleton", 20_000);
    await page.wait(2500);
    await page.shot(`${out}/20-try.png`);
    await page.press("Use this character", ".rigger");
    await page.until("limber.studio.character.name === 'statue'", "the character", 20_000);
    await page.run("limber.studio.openClip('Jog_Fwd_Loop'); limber.studio.seek(6)");
    await page.drawn();
    expect("the statue has a skeleton and jogs", await page.run("return limber.studio.rig.size") === 53);
    const holds = await page.run(`const all = new Set(); limber.studio.character.model.traverse((o) => { if (!o.isSkinnedMesh || !o.name.startsWith("Stick")) return; const { skinIndex: i, skinWeight: w } = o.geometry.attributes; for (let k = 0; k < i.count; k++) for (const c of [0, 1, 2, 3]) if (w.getComponent(k, c)) all.add(o.skeleton.bones[i.getComponent(k, c)].name + " " + w.getComponent(k, c)); }); return [...all].join()`);
    expect("the stick stays stiff in its hand", holds === "hand_l 1", holds);
    await page.shot(`${out}/20-statue.png`);
    await page.press("Hold", ".rail");
    await page.choose("Holds", "sword");
    await page.until("limber.studio.preview", "its fingers to close");
    await page.drawn();
    await page.shot(`${out}/21-statue-sword.png`);
    await page.press("Pose", ".rail");
    await page.press("Move its joints", ".library");
    await page.until("document.querySelector('.rigger circle') && !document.querySelector('.rigger .primary').disabled", "the joints again", 20_000);
    await page.drawn();
    const kept = await dot("Elbow, its left");
    expect("its joints can be moved again from where they were put", Math.hypot(kept[0] - left2[0], kept[1] - left2[1]) < 1.5);
    await page.press("Cancel", ".rigger");
    await page.until("!document.querySelector('.rigger')", "the box to close");
  },
  "a pack in a ZIP": async ({ page, expect }) => {
    await page.press("Characters", ".library");
    writeFileSync(`${saved}/pack.zip`, zipSync({
      "Pack/glb/Hero.glb": mannequin(), "Pack/obj/Hero.obj": strToU8("v 0 0 0"), "Pack/glb/Heroine.glb": mannequin(undefined, "mannequin-f"), "Pack/Statue.glb": mannequin(withoutBones),
      "Pack/broken.fbx": strToU8("no"), "Pack/Hero.blend": strToU8("BLENDER"), "Pack/licence.txt": strToU8("CC0"),
    }, { level: 1 }));
    await page.upload("Rigged character", `${saved}/pack.zip`);
    await page.until("document.querySelector('.choices')", "the list of what is in it");
    const ticked = await page.run("return [...document.querySelectorAll('.choices label')].map((l) => l.firstChild.nextSibling.textContent + (l.querySelector('input').checked ? '+' : '-')).join(' ')");
    expect("a pack is listed, with the poorer copy of a model left out", ticked.split(" ").sort().join(" ") === "Hero.glb+ Hero.obj- Heroine.glb+ Statue.glb+ broken.fbx+", ticked);
    await page.shot(`${out}/25-pack.png`);
    await page.press("Bring in 4 files");
    await page.until("document.querySelector('.report-rows')", "the report", 20_000);
    const report = await page.run("return document.querySelector('.report').innerText.replace(/\\s+/g, ' ')");
    expect("the report says what came in, what waits and what could not be read", /^Brought in 2 characters and 1 model without a skeleton/.test(report) && report.includes("broken.fbx") && report.includes("1 file could not be used"), report);
    await page.shot(`${out}/26-report.png`);
    await page.press("Done");
    await page.until("document.querySelectorAll('.tile').length === 6", "six characters");
    expect("a model without a skeleton waits for one", (await page.run("return [...document.querySelectorAll('.tile.waiting')].map((t) => t.innerText.replace(/\\s+/g, ' ')).join()")) === "Statue Needs a skeleton");
    await page.run("document.querySelector('.tile.waiting').click()");
    await page.press("Give it a skeleton", ".library");
    await page.until("document.querySelector('.rigger circle')", "the joints", 20_000);
    await page.press("Cancel", ".rigger");
    await page.run("[...document.querySelectorAll('.tile')].find((t) => t.title === 'Hero').click()");
    await page.until("limber.studio.character.name === 'Hero'", "the hero on the stage");
    await page.wait(300);
    await page.press("Rename", ".library");
    await page.name("Captain");
    await page.until("[...document.querySelectorAll('.tile')].some((t) => t.title === 'Captain')", "its new name");
    await page.press("Delete", ".library");
    await page.press("Delete", "dialog[open]");
    await page.until("document.querySelectorAll('.tile').length === 5 && limber.studio.character.id === 'mannequin'", "the mannequin in its place");
    expect("a character can be named again and deleted", true);
  },
  "pairing bones by hand": async ({ page, expect }) => {
    writeFileSync(`${saved}/nameless.glb`, mannequin(nameless));
    await page.press("Characters", ".library");
    await page.upload("Rigged character", `${saved}/nameless.glb`);
    await page.until("document.querySelector('.pairs')", "the pairing screen");
    await page.drawn();
    const { json, order } = (() => { let json; mannequin((j) => { json = structuredClone(j); }); return { json, order: json.skins[0].joints.map((b) => json.nodes[b].name) }; })();
    const open = () => page.run("return document.querySelectorAll('.pair.open').length");
    expect("every part a body needs is asked for", (await open()) === 14 && json.nodes.length > 0);
    // The first is clicked in the picture, where nothing else lies over it.
    const spot = await page.run(`const c = [...document.querySelectorAll('.rig-picture:first-child circle')].find((c) => c.getAttribute('aria-label') === 'piece${order.indexOf("pelvis")}'); const r = c.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];`);
    await page.click(...spot);
    expect("a click on a dot pairs the part that is asked for", (await open()) === 13);
    for (const [part, bone] of [["Head", "Head"], ["Left upper arm", "upperarm_l"], ["Left lower arm", "lowerarm_l"], ["Left hand", "hand_l"], ["Left upper leg", "thigh_l"], ["Left lower leg", "calf_l"], ["Left foot", "foot_l"]])
      await page.run(`const s = document.querySelector('select[aria-label="${part}"]'); s.value = 'piece${order.indexOf(bone)}'; s.dispatchEvent(new Event('change'));`);
    const right = await page.run("return ['upper arm', 'lower arm', 'hand', 'upper leg', 'lower leg'].map((p) => document.querySelector(`select[aria-label=\"Right ${p}\"]`).value).join()");
    expect("the right side follows the left where it can be found", right === ["upperarm_r", "lowerarm_r", "hand_r", "thigh_r", "calf_r"].map((b) => `piece${order.indexOf(b)}`).join(), right);
    await page.run(`const s = document.querySelector('select[aria-label="Right foot"]'); s.value = 'piece${order.indexOf("foot_r")}'; s.dispatchEvent(new Event('change'));`);
    await page.drawn();
    await page.shot(`${out}/27-pairing.png`);
    await page.press("Use these bones", ".rigger");
    await page.until("limber.studio.character.name === 'nameless'", "the character");
    await page.until("document.querySelector('.report') || !document.querySelector('.note').hidden", "the end");
    if (await page.run("return Boolean(document.querySelector('.report'))")) await page.press("Done");
    writeFileSync(`${saved}/again.glb`, mannequin(nameless));
    await page.upload("Rigged character", `${saved}/again.glb`);
    await page.until("limber.studio.character.name === 'again' || document.querySelector('.pairs')", "the next one");
    expect("the next file with this skeleton needs no pairing", await page.run("return limber.studio.character.name") === "again");
  },
  "dropping a folder": async ({ page, expect }) => {
    mkdirSync(`${saved}/folder/deeper`, { recursive: true });
    writeFileSync(`${saved}/folder/deeper/Hero.glb`, mannequin());
    // A body with a picture of an old kind, which no browser shows by itself: two by two points, all green.
    const tga = Buffer.from([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 24, 0, ...Array.from({ length: 4 }, () => [0, 200, 0]).flat()]);
    writeFileSync(`${saved}/folder/box.obj`, "mtllib box.mtl\nusemtl skin\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nf 1/1 2/2 3/3\n");
    writeFileSync(`${saved}/folder/box.mtl`, "newmtl skin\nmap_Kd C:\\\\work\\\\Skin.tga\n");
    writeFileSync(`${saved}/folder/deeper/skin.tga`, tga);
    await page.drop(`${saved}/folder`, 700, 400);
    await page.until("document.querySelector('.choices')", "the list");
    expect("a dropped folder is listed with everything inside it", (await page.run("return document.querySelectorAll('.choices li').length")) === 2);
    await page.press("Bring in 2 files");
    await page.until("document.querySelector('.report-rows')", "the report", 20_000);
    const green = await page.run(`const { openModel } = await import("/src/core/import.ts"); const { pieceOf } = await import("/src/core/bundle.ts");
      const box = (await limber.studio.store.all("characters")).find((c) => c.name === "box");
      const { model } = await openModel(pieceOf(box.path, box.file), box.beside.map((b) => pieceOf(b.path, b.file)));
      let map; model.traverse((o) => { if (o.isMesh) map = o.material.map; });
      const c = new OffscreenCanvas(2, 2).getContext("2d"); c.drawImage(map.image, 0, 0); return [...c.getImageData(0, 0, 1, 1).data].join();`);
    expect("a model's colors and pictures are found, whatever folder its maker had them in", near(green.split(",").map(Number), [0, 200, 0, 255], 3), green);
  },
  "layers, props and pictures": async ({ page, expect }) => {
    /** Where a bone is, from the hips. */
    const from = (bone) => page.run(`await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const { source } = limber.studio.character; const p = (n) => { const o = source.objects[source.rig.need(n)]; return o.getWorldPosition(o.position.clone()); }; return p("${bone}").sub(p("pelvis")).toArray();`);
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Walk_Loop'); limber.studio.seek(2)");
    const right = await from("foot_r");
    await page.press("Copy pose", ".tools");
    await page.run("limber.studio.seek(12)");
    const before = await from("foot_l");
    await page.press("Add layer", ".tools");
    await page.press("Paste flipped", ".tools");
    const flipped = await from("foot_l");
    expect("a flipped pose puts the right foot's place on the left", near(flipped, [-right[0], right[1], right[2]], 0.04) && !near(flipped, before, 0.05), [before, right, flipped].map((p) => p.map((v) => v.toFixed(2)).join(" ")).join("; "));
    await page.press("Mute", ".tools");
    expect("muting its layer brings the walk back", near(await from("foot_l"), before));
    await page.press("Mute", ".tools");
    await page.press("Merge all", ".tools");
    expect("merging folds the layers into one and keeps the pose", (await page.run("return limber.studio.layers.length")) === 1 && near(await from("foot_l"), flipped));

    await page.press("Hold", ".rail");
    writeFileSync(`${saved}/stick.glb`, stick());
    await page.upload("Import a prop", `${saved}/stick.glb`);
    await page.until("limber.studio.preview", "his fingers to close");
    expect("a prop of one's own goes in his hand", await page.run("let held = 0; limber.studio.character.model.traverse((o) => { if (o.userData.held) held++; }); return held") === 1);
    expect("a picture the prop names elsewhere is not asked for", asked === 0, `${asked} times`);
    await page.press("Keep the grip", ".tools");

    await page.press("Export", ".top");
    await page.choose("Where is it going?", "video");
    await page.choose("Format", "png");
    await page.choose("Width", "640");
    await page.press("Export file", ".popover");
    const pictures = Object.entries(unzipSync(readFileSync(await file(page, `${(await page.run("return limber.studio.shown.name")).replace(/[^\w-]+/g, "_")}_pictures.zip`))));
    // Byte 25 of a PNG says what its points hold: 6 is color with transparency.
    expect("PNG pictures are saved, one a frame, with a clear background", pictures.length === await page.run("return limber.studio.last") && pictures.every(([, d]) => d[1] === 80 && d[25] === 6), `${pictures.length} pictures`);
    writeFileSync(`${out}/22-picture.png`, pictures[4][1]);
  },
  "moving the cast and keeping an animal": async ({ page, expect }) => {
    await page.press("Story", ".rail");
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Sword_Idle'); limber.studio.seek(5)");
    await page.press("Leave a copy here", ".tools");
    await page.drawn();
    /** Finds the red arrow of the tool that moves things, and pulls it. */
    const arrow = await page.run(`const { view, scene } = limber; const g = scene.group.children[0]; const box = document.querySelector(".marks").getBoundingClientRect();
      const on = (dx) => { const p = g.position.clone(); p.x += dx; p.project(view.camera); return [box.x + (p.x + 1) / 2 * box.width, box.y + (1 - p.y) / 2 * box.height]; };
      return [on(0), on(0.5)];`);
    const [ox, oy] = arrow[0];
    const long = Math.hypot(arrow[1][0] - ox, arrow[1][1] - oy);
    const way = [(arrow[1][0] - ox) / long, (arrow[1][1] - oy) / long];
    let at = null;
    for (let r = 20; r < 130 && !at; r += 6) {
      await page.hover(ox + way[0] * r, oy + way[1] * r);
      if (await page.run("return limber.view.panes[0].gizmo.axis") === "X") at = [ox + way[0] * r, oy + way[1] * r];
    }
    expect("the arrows to move someone are there", Boolean(at));
    if (at) await page.drag(at, [at[0] + way[0] * 120, at[1] + way[1] * 120]);
    const moved = await page.run("return limber.scene.group.children[0].position.toArray()");
    expect("dragging one moves him along the floor", Math.hypot(moved[0], moved[2]) > 0.2 && Math.abs(moved[1]) < 0.01, moved.map((v) => v.toFixed(2)).join(", "));
    await page.run("limber.studio.openClip('Punch_Cross'); limber.studio.seek(12)");
    await page.press("Pose this one", ".tools");
    await page.drawn();
    const swap = await page.run("const { studio, scene } = limber; const o = studio.character.source.objects[studio.rig.need('pelvis')]; return { name: studio.motion.name, others: scene.group.children.length, x: o.getWorldPosition(o.position.clone()).x };");
    expect("the copy can come to the stage to be posed, where it stood", swap.others === 1 && Math.abs(swap.x - moved[0]) < 0.12, `${swap.name}, ${swap.x.toFixed(2)}`);
    await page.shot(`${out}/23-swapped.png`);

    await page.press("Pose", ".rail");
    const inPose = await page.run("return limber.view.extras.visible");
    await page.press("Animals", ".rail");
    expect("the others stay in sight for posing, and only there", inPose && !(await page.run("return limber.view.extras.visible")));
    await page.press("Bring in a horse", ".tools");
    await page.until("limber.studio.body.fourLegged", "the horse");
    await page.press("Save to my characters", ".tools");
    await page.name("My horse");
    await page.until("[...document.querySelectorAll('.cast option')].some((o) => o.textContent === 'My horse')", "the saved horse");
    const id = await page.run("return [...document.querySelectorAll('.cast option')].find((o) => o.textContent === 'My horse').value");
    await page.choose("Character", "mannequin");
    await page.until("!limber.studio.body.fourLegged", "a person again");
    await page.choose("Character", id);
    await page.until("limber.studio.body.fourLegged", "the saved horse on the stage");
    await page.drawn();
    expect("a saved animal comes back as a character", await page.run("return limber.studio.character.name") === "My horse");
    await page.shot(`${out}/24-horse.png`);
  },
  "shape and join": async ({ page, expect }) => {
    const slide = (label, value) => page.run(`const s = [...document.querySelectorAll('.tools .slider')].find((l) => l.offsetParent && l.querySelector('span').textContent === ${JSON.stringify(label)}).querySelector('input'); s.value = ${value}; s.dispatchEvent(new Event('input'))`);
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Walk_Loop')");
    await page.press("Shape", ".rail");
    await page.press("Sneaky", ".tools");
    await page.until("limber.studio.preview", "the sneaky walk");
    await page.run("limber.studio.seek(12)");
    await page.drawn();
    await page.shot(`${out}/15-shape.png`);
    await page.choose("Goes", "90");
    await page.drawn();
    const went = await page.run("const m = limber.studio.preview, b = limber.studio.body.need('pelvis'); const at = (f, k) => { const P = limber.studio.poseAt(f, limber.view.settle()).getWorldPos(b); return P.getComponent(k); }; return [at(limber.studio.last, 0) - at(0, 0), at(limber.studio.last, 2) - at(0, 2)]");
    expect("a walk can be steered to his left", went[0] > 0.8 && Math.abs(went[1]) < 0.1, went.map((v) => v.toFixed(2)).join(", "));
    await page.press("Save all eight directions", ".tools");
    await page.until("limber.studio.saved.length === 8", "eight saved directions");
    expect("eight directions are saved", (await page.run("return limber.studio.saved.map((s) => s.motion.name).slice(0, 2).join()")) === "Walk forward,Walk forward left", await page.run("return limber.studio.saved[0].motion.name"));
    await page.press("Discard", ".tools");
    expect("discarding puts the sliders back", (await page.run("return [...document.querySelectorAll('.tools .slider')].find((l) => l.textContent.startsWith('Speed')).querySelector('input').value")) === "1");

    const before = await page.run("return limber.studio.motion.frames");
    await page.run("for (const [n, v] of [['First frame', 5], ['Last frame', 15]]) { const i = [...document.querySelectorAll('.tools .pick')].find((l) => l.offsetParent && l.textContent.startsWith(n)).querySelector('input'); i.value = v; i.dispatchEvent(new Event('change')); }");
    await page.press("Keep what comes before and after", ".tools");
    await slide("Speed", 0.5);
    await slide("Hold the last frame", 1);
    await page.until(`limber.studio.preview?.frames === ${before + 10 + 30}`, "ten frames at half speed and a second of stillness");
    await page.drawn();
    await page.shot(`${out}/15b-part.png`);
    await page.press("Discard", ".tools");

    await page.press("Join", ".rail");
    await page.press("Add what is on the stage", ".tools");
    await page.run("const s = document.querySelector('.tools select[aria-label=\"Add from the library\"]'); s.value = 'Roll'; s.dispatchEvent(new Event('change')); s.value = 'Jog_Fwd_Loop'; s.dispatchEvent(new Event('change'));");
    await slide("Plays", 2);
    await page.drawn();
    const joined = await page.run("return [limber.studio.preview.frames, document.querySelectorAll('.tools .layers li').length, limber.studio.preview.name]");
    expect("three animations play as one", joined[1] === 3 && joined[0] > 100, joined.join(", "));
    await page.run("limber.studio.seek(70)");
    await page.drawn();
    await page.shot(`${out}/16-join.png`);
    await page.press("Keep the joined animation", ".tools");
    expect("and go on the stage as one", (await page.run("return limber.studio.motion.frames")) === joined[0]);
  },
  "timeline": async ({ page, expect, at }) => {
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Walk_Loop'); limber.studio.seek(10)");
    await page.drawn();
    await page.click(...(await at("lowerarm_l")));
    await page.key("k", "KeyK");
    await page.run("limber.studio.seek(20)");
    await page.key("k", "KeyK");
    const spot = (frame) => page.run(`const b = document.querySelector('.sheet').getBoundingClientRect(), t = limber.timeline; return [b.x + t.x(${frame}), b.y + t.head + 22 * (t.rows().indexOf(limber.studio.selected) + 0.5)]`);
    await page.drag(await spot(20), await spot(30));
    const keys = "return limber.studio.layers[0].rot.get(limber.studio.selected).map((k) => k.frame).join()";
    expect("a key can be dragged to another frame", (await page.run(keys)) === "10,30", await page.run(keys));
    await page.press("Curves", ".timeline");
    await page.drawn();
    await page.press("View", ".stage");
    await page.press("Motion trails", ".popover");
    await page.press("Ghosts of nearby frames", ".popover");
    await page.shot(`${out}/17-curves.png`);
    await page.key("Escape");
    await page.drawn();
    expect("Escape closes an open box and keeps the joint picked", await page.run("return !document.querySelector(':popover-open') && limber.studio.selected >= 0"));
    // Finds the red dot of the X curve at frame 10 on the sheet and pulls it up.
    const [x, y] = await page.run("const c = document.querySelector('.sheet'), b = c.getBoundingClientRect(), k = c.getContext('2d'), x = limber.timeline.x(10), r = c.width / b.width; const d = k.getImageData(Math.round((x + 3) * r), 0, 1, c.height).data; const ys = []; for (let i = 26 * r; i < c.height; i++) { const p = Math.round(i) * 4; if (Math.abs(d[p] - 184) + Math.abs(d[p + 1] - 64) + Math.abs(d[p + 2] - 46) < 24) ys.push(i / r); } const mid = ys[Math.floor(ys.length / 2)]; return [b.x + x, b.y + mid]");
    const turn = "return limber.studio.poseAt(10, limber.view.settle()).rot.slice(limber.studio.selected * 4, limber.studio.selected * 4 + 4).join()";
    const before = await page.run(turn);
    await page.drag([x, y], [x, y - 30]);
    expect("pulling a dot on a curve turns the joint", (await page.run(turn)) !== before);
    await page.key("z", "KeyZ", 2);
    expect("and Ctrl+Z puts it back", (await page.run(turn)) === before);
  },
  "video and project": async ({ page, expect }) => {
    await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Punch_Cross')");
    const frames = await page.run("return limber.studio.motion.frames - (limber.studio.motion.loop ? 1 : 0)");
    let video;
    for (const [format, codec] of [["mp4", "h264"], ["webm", "vp8"]]) {
      await page.press("Export", ".top");
      await page.choose("Where is it going?", "video");
      await page.choose("Format", format);
      await page.choose("Width", "640");
      await page.press("Export file", "#export-box");
      video = await file(page, `Punch_cross.${format}`);
      const said = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=codec_name,width,height,nb_read_frames,r_frame_rate:format=duration", "-of", "json", video]).toString());
      const [s] = said.streams;
      expect(`the ${format} video has every frame and other programs can read it`, Number(s.nb_read_frames) === frames && s.width === 640 && s.codec_name === codec && Math.abs(Number(said.format.duration) - frames / 30) < 0.05, `${s.codec_name} ${s.width} by ${s.height}, ${frames} frames, ${said.format.duration} s`);
      const wrong = execFileSync("ffmpeg", ["-v", "warning", "-i", video, "-f", "null", "-"], { stdio: ["ignore", "ignore", "pipe"] })?.toString();
      if (wrong) expect(`the ${format} video has no faults`, false, wrong);
      execFileSync("ffmpeg", ["-v", "error", "-y", "-i", video, "-vf", "select=eq(n\\,12)", "-frames:v", "1", `${out}/18-video-${format}.png`]);
    }
    await page.press("Export", ".top");
    await page.choose("Where is it going?", "web");
    await page.choose("What", "Moving");
    await page.press("Export file", "#export-box");
    const many = readFileSync(await file(page, "Moving.glb"));
    const names = JSON.parse(many.subarray(20, 20 + many.readUInt32LE(12)).toString()).animations.map((a) => a.name);
    expect("a whole category goes in one file", names.length > 1 && new Set(names).size === names.length, `${names.length} animations`);
    await page.press("Export", ".top");
    await page.choose("Where is it going?", "unreal");
    await page.choose("What", "Fighting");
    await page.shot(`${out}/13-export-many.png`);
    await page.press("Export file", "#export-box");
    const each = Object.keys(unzipSync(readFileSync(await file(page, "Fighting_for_unreal.zip"))));
    expect("Unreal gets a file for each animation, and one for the character", each.filter((f) => f.endsWith(".fbx")).length > 3 && each.includes("Mannequin.fbx") && each.includes("limber_unreal.py"), each.slice(0, 5).join());

    await page.press("Save", ".top");
    await page.name("Kept");
    await page.until("limber.studio.saved.length", "the saved animation");
    const kept = await project(page);
    await page.run("return limber.studio.forget(limber.studio.saved[0])");
    await page.run("limber.studio.openClip('Walk_Loop')");
    await page.press("Project", ".top");
    await page.pickFiles(kept, () => page.press("Open project", ".popover"));
    await page.until("limber.studio.saved.length === 1", "the project to open");
    await page.drawn();
    const back = await page.run("return `${limber.studio.motion.name}, ${limber.studio.saved.map((s) => s.motion.name)}`");
    expect("a project file brings the stage and the saved work back", back === "Kept, Kept", back);
  },
};
Object.assign(parts, workspace({ out, saved, file, near, project }), help({ out, file }));
/** These keep things in the browser, so they get an address, and with it storage, of their own. */
for (const [n, name] of ["comic", "shape and join", "video and project", "files", "skeleton for a statue", "moving the cast and keeping an animal", "a pack in a ZIP", "pairing bones by hand", "dropping a folder", "a walk from nothing, with the mouse", "a walk from nothing, with the keyboard only", "panels and views", "strips, curves and sound", "in between, poses and surface", "a part of the body, preferences and the manual", "a face that speaks", "animation from a video", "two people in a film", "the guide for newcomers", "steps and hints everywhere"].entries()) Object.assign(parts[name], { url: `http://${n ? `${"abcdefghijklmnopqrstuvwxyz"[n - 1]}.` : ""}localhost:5190/` });

const only = process.argv[3];
const chosen = Object.entries(parts).filter(([name]) => !only || only.split("|").some((part) => name.includes(part)));
const reports = await withPages("http://127.0.0.1:5190/", { downloads: saved, atOnce: Number(process.env.LIMBER_AT_ONCE ?? 7), limit: Number(process.env.LIMBER_SECONDS ?? 55) * 1000 }, chosen.map(([name, job]) => Object.assign(async (page) => {
  const started = Date.now();
  const results = [];
  const expect = (what, ok, detail = "") => results.push(`${ok ? "ok  " : "FAIL"} ${what}${detail === "" ? "" : ` (${detail})`}`);
  const at = (bone) => page.run(`const { view, studio } = limber; const p = view.onScreen(studio.rig.need("${bone}")); const b = document.querySelector(".marks").getBoundingClientRect(); return [p.x + b.x, p.y + b.y];`);
  try {
    await page.until("window.limber || document.querySelector('.fatal')", "the app to start", 25_000);
    const fatal = await page.run("return document.querySelector('.fatal')?.textContent ?? null");
    if (fatal) throw new Error(fatal);
    await page.run("limber.set({ simple: false, workspace: 'Browse' }); limber.open('Pose')");
    await job({ page, expect, at });
  } catch (error) {
    expect(`${name} finished`, false, error.message);
    await page.shot(`${out}/stopped-${name.replace(/\W+/g, "-")}.png`).catch(() => {});
  }
  const said = [`${name}, ${((Date.now() - started) / 1000).toFixed(1)} s`, ...results, ...page.problems.filter((p) => !/landmark_projection|gl_context|FaceBlendshapesGraph|XNNPACK delegate/.test(p)).map((p) => `console ${p}`)];
  console.log(said.join("\n"));
  return said;
}, { url: job.url })));
elsewhere.close();
const lines = reports.flat();
process.exitCode = lines.some((r) => r.startsWith("FAIL") || r.startsWith("console error")) ? 1 : 0;

/* The parts of the walkthrough about the workspace: a walk made from nothing, the timeline's sheets, panels, poses, surfaces, sound and the manual. `look.mjs` runs them. */
import { beast } from "./samples.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

export function workspace({ out, saved, file, near, project }) {
  const CTRL = 2, SHIFT = 8, ALT = 1;
  /** How long a film may take to be read, which is long on a computer without a graphics card at hand. */
  const reading = Math.max(110_000, Number(process.env.LIMBER_SECONDS ?? 0) * 850);
  /** Where a joint is on a frame, in metres: to its left, up, forward. */
  const place = (page, joint, frame) => page.run(`const { studio } = limber; const b = studio.body.find(${JSON.stringify(joint)}); return studio.poseAt(${frame}, limber.view.settle()).getWorldPos(b < 0 ? studio.rig.need(${JSON.stringify(joint)}) : b).toArray()`);
  const keysAt = (page) => page.run("const all = new Set(limber.studio.spots.map((s) => s.frame)); return [...all].sort((a, b) => a - b).join()");
  /** Clicks a frame on the ruler of the timeline. */
  const toFrame = async (page, frame) => {
    const at = await page.run(`const b = document.querySelector('.sheet').getBoundingClientRect(); const t = limber.timeline; return [b.x + t.x(${frame}), b.y + 12];`);
    await page.click(...at);
    await page.drawn();
  };
  /** What makes a walk a walk: legs that change places, feet that lift, and an end like the beginning. */
  const judge = async (page, expect, how) => {
    const [l0, r0, l15, r15] = [await place(page, "foot_l", 0), await place(page, "foot_r", 0), await place(page, "foot_l", 15), await place(page, "foot_r", 15)];
    expect(`${how}: the legs change places half way`, l0[2] - r0[2] > 0.3 && r15[2] - l15[2] > 0.3 && Math.abs((l0[2] - r0[2]) - (r15[2] - l15[2])) < 0.06, [l0, r0, l15, r15].map((p) => p[2].toFixed(2)).join(", "));
    const [r7, l22] = [await place(page, "foot_r", 7), await place(page, "foot_l", 22)];
    expect(`${how}: the free foot is lifted on its way`, r7[1] - r0[1] > 0.04 && Math.abs(r7[1] - l22[1]) < 0.03, `${r7[1].toFixed(2)} and ${l22[1].toFixed(2)} m`);
    if (process.env.DBG) console.log(JSON.stringify(await page.run("const { Pose } = await import('/src/core/pose.ts'); const { studio } = limber; const a = studio.poseAt(0, new Pose(studio.rig)), b = studio.poseAt(30, new Pose(studio.rig)); const l = studio.layers[0]; const out = []; studio.rig.bones.forEach((x, i) => { let d = 0, p = 0; for (let k = 0; k < 4; k++) d += a.rot[i * 4 + k] * b.rot[i * 4 + k]; for (let k = 0; k < 3; k++) p += Math.abs(a.pos[i * 3 + k] - b.pos[i * 3 + k]); if (Math.abs(d) < 1 - 1e-6 || p > 1e-4) out.push([x.name, d.toFixed(4), p.toFixed(3), l.rot.get(i)?.map((k) => k.frame).join(), l.pos.get(i)?.map((k) => k.frame).join()]); }); return [studio.motion.loop, studio.layers.length, out]")));
    const [first, last] = [await place(page, "foot_l", 0), await place(page, "foot_l", 30)];
    expect(`${how}: it ends as it begins`, near(first, last, 0.005), `${first.map((v) => v.toFixed(3))} and ${last.map((v) => v.toFixed(3))}`);
    expect(`${how}: five poses made it`, (await keysAt(page)) === "0,7,15,22,30", await keysAt(page));
  };

  return {
    "a walk from nothing, with the mouse": async ({ page, expect, at }) => {
      await page.run("limber.set({ workspace: 'Animate' })");
      await page.drawn();
      await page.press("New animation", ".tools");
      await page.press("Begin", "dialog[open]");
      await page.drawn();
      expect("a new animation stands still for 31 frames", await page.run("return limber.studio.motion.frames === 31 && limber.studio.motion.loop && !limber.studio.spots.length"));
      await page.press("Move", ".tools");
      await page.key("2", "Digit2");
      await page.drawn();
      /** Pulls the arrow of a joint's handle by so many metres along up or forward. */
      const pull = async (joint, axis, metres) => {
        await page.run("limber.studio.select(-1)");
        await page.click(...(await at(joint)));
        await page.drawn();
        const ends = await page.run(`const { view, studio } = limber; const { camera, gizmo } = view.panes[0]; const b = document.querySelector(".marks").getBoundingClientRect(); const from = view.proxy.getWorldPosition(view.camera.position.clone());
          const on = (d) => { const p = from.clone(); p.${axis} += d; p.project(camera); return [b.x + (p.x + 1) / 2 * b.width, b.y + (1 - p.y) / 2 * b.height]; }; return [on(0), on(1)];`);
        const [[x, y], [x1, y1]] = ends;
        const metre = Math.hypot(x1 - x, y1 - y);
        const way = [(x1 - x) / metre, (y1 - y) / metre];
        let hold = null;
        for (let r = 18; r < 120 && !hold; r += 5) { await page.hover(x + way[0] * r, y + way[1] * r); if ((await page.run("return limber.view.panes[0].gizmo.axis")) === axis.toUpperCase()) hold = [x + way[0] * r, y + way[1] * r]; }
        if (!hold) throw new Error(`No ${axis} arrow at ${joint}.`);
        await page.drag(hold, [hold[0] + way[0] * metre * metres, hold[1] + way[1] * metre * metres]);
        await page.drawn();
      };
      await pull("foot_l", "z", 0.3);
      await pull("foot_r", "z", -0.28);
      await pull("hand_l", "z", -0.25);
      await pull("hand_r", "z", 0.25);
      await page.shot(`${out}/30-contact.png`);
      await page.press("Copy pose", ".tools");
      await toFrame(page, 15);
      expect("a click on the ruler goes to that frame", (await page.run("return limber.studio.frame")) === 15);
      await page.press("Paste flipped", ".tools");
      await toFrame(page, 30);
      await page.press("Paste", ".tools");
      await toFrame(page, 7);
      await pull("foot_r", "y", 0.2);
      await page.press("Copy pose", ".tools");
      await toFrame(page, 22);
      await page.press("Paste flipped", ".tools");
      await page.drawn();
      await judge(page, expect, "mouse");
      await toFrame(page, 7);
      await page.shot(`${out}/31-walk-mouse.png`);
      await page.press("Play", ".timeline");
      await page.wait(500);
      expect("and it plays", await page.run("return limber.studio.playing && limber.studio.frame !== 7"));
    },

    "a walk from nothing, with the keyboard only": async ({ page, expect }) => {
      await page.run("limber.set({ workspace: 'Animate' })");
      await page.drawn();
      const type = (text) => page.call("Input.insertText", { text });
      const find = async (words) => { await page.key("k", "KeyK", CTRL); await page.until("document.querySelector('.finder input')", "the search box"); await type(words); await page.key("Enter"); await page.drawn(); };
      const number = async (axis, value) => { await page.key(axis, `Key${axis.toUpperCase()}`); for (const c of String(value)) await page.key(c, /\d/.test(c) ? `Digit${c}` : c); await page.key("Enter"); await page.drawn(); };
      const go = async (frame) => { await page.key("Home"); for (let n = 0; n < Math.floor(frame / 10); n++) await page.key("ArrowRight", "ArrowRight", SHIFT); for (let n = 0; n < frame % 10; n++) await page.key("ArrowRight"); };
      await page.key("n", "KeyN");
      await page.until("document.querySelector('dialog[open] input[type=text]')", "the box for a new animation");
      await type("Keyboard walk");
      await page.key("Enter");
      await page.until("limber.studio.motion.name === 'Keyboard walk'", "the new animation");
      await page.key("w", "KeyW");
      await find("left foot");
      expect("a joint is found by its plain name", (await page.run("return limber.studio.selected === limber.studio.body.need('foot_l')")));
      await number("z", 30);
      await page.key("M", "KeyM", CTRL | SHIFT);
      expect("Ctrl+Shift+M goes to the other foot", (await page.run("return limber.studio.selected === limber.studio.body.need('foot_r')")));
      await number("z", -28);
      await find("left hand");
      await number("z", -25);
      await page.key("M", "KeyM", CTRL | SHIFT);
      await number("z", 25);
      await page.key("c", "KeyC", CTRL);
      await go(15);
      await page.key("V", "KeyV", CTRL | SHIFT);
      await page.key("End");
      await page.key("v", "KeyV", CTRL);
      await go(7);
      await find("right foot");
      await number("y", 20);
      await page.key("c", "KeyC", CTRL);
      await go(22);
      await page.key("V", "KeyV", CTRL | SHIFT);
      await page.drawn();
      await judge(page, expect, "keyboard");
      await page.shot(`${out}/32-walk-keys.png`);
      await page.key(" ", "Space");
      await page.wait(400);
      expect("Space plays it", await page.run("return limber.studio.playing"));
      await page.key(" ", "Space");
      await page.key("s", "KeyS", CTRL);
      await page.until("document.querySelector('dialog[open] input[type=text]')", "the box for its name");
      await page.key("Enter");
      await page.until("limber.studio.saved.some((s) => s.motion.name === 'Keyboard walk')", "the saved walk");
      expect("Ctrl+S and Enter keep it", true);
    },

    "panels and views": async ({ page, expect }) => {
      const wide = (id) => page.run(`return document.querySelector('.dock-${id}')?.getBoundingClientRect().width ?? 0`);
      await page.run("limber.set({ workspace: 'Animate' })");
      await page.drawn();
      const [x, y] = await page.run("const b = document.querySelector('.splitter.left').getBoundingClientRect(); return [b.x + b.width / 2, b.y + 200]");
      const before = await wide("joints");
      await page.drag([x, y], [x + 90, y]);
      await page.drawn();
      expect("pulling the edge of a panel makes it wider", Math.abs((await wide("joints")) - before - 90) < 4, `${before} to ${await wide("joints")}`);
      const head = await page.run("const b = document.querySelector('.dock-joints .dock-head').getBoundingClientRect(); return [b.x + 60, b.y + 12]");
      const right = await page.run("const b = document.querySelector('.dock-tools').getBoundingClientRect(); return [b.x + 60, b.y + b.height * 0.8]");
      await page.drag(head, right, 14);
      await page.drawn();
      expect("a panel can be carried to the other edge", await page.run("return document.querySelector('.dock-joints').getBoundingClientRect().x > 700"));
      await page.shot(`${out}/33-carried.png`);
      await page.run("location.reload()").catch(() => {});
      await page.wait(400);
      await page.until("window.limber && document.querySelector('.rail button')", "the app again");
      await page.drawn();
      expect("the panels lie there again after closing", await page.run("return document.querySelector('.dock-joints').getBoundingClientRect().x > 700"));
      await page.press("View", ".stage");
      await page.press("Put the panels back", ".view-box");
      await page.key("Escape");
      await page.drawn();
      expect("and can be put back", await page.run("return document.querySelector('.dock-joints').getBoundingClientRect().x < 10"));
      await page.key("F", "KeyF", CTRL | SHIFT);
      await page.drawn();
      expect("one key hides all panels", (await wide("joints")) + (await wide("tools")) === 0);
      await page.key("F", "KeyF", CTRL | SHIFT);
      await page.drawn();
      expect("and brings them back", (await wide("joints")) > 100 && (await wide("tools")) > 100);
      await page.key("4", "Digit4");
      await page.key("6", "Digit6");
      await page.key("7", "Digit7");
      await page.run("limber.studio.setPlaying(false); limber.studio.seek(12); limber.studio.select(limber.studio.rig.need('hand_l'))");
      await page.drawn();
      expect("four views are there at once", await page.run("return limber.view.four && document.querySelectorAll('.marks').length === 4"));
      await page.shot(`${out}/34-four-views.png`);
      await page.key("4", "Digit4");
      await page.key("5", "Digit5");
      await page.drawn();
      await page.shot(`${out}/35-silhouette.png`);
      await page.key("5", "Digit5");
      for (const [n, name] of ["Setup", "Animate", "Browse", "Scene"].entries()) {
        await page.key("!@#$"[n], `Digit${n + 1}`, SHIFT);
        await page.drawn();
        expect(`Shift+${n + 1} opens ${name}`, (await page.run("return document.querySelector('.spaces [aria-current]').textContent")) === name);
        await page.shot(`${out}/36-space-${n + 1}.png`);
      }
      await page.press("Simple", ".top");
      await page.drawn();
      const left = await page.run("return [...document.querySelectorAll('.rail button')].filter((b) => b.offsetParent).length");
      expect("Simple hides what a beginner does not need", await page.run("return document.querySelector('#app').classList.contains('simple') && ![...document.querySelectorAll('.expert')].some((e) => e.offsetParent)"), `${left} tools left`);
      await page.shot(`${out}/37-simple.png`);
      await page.press("Simple", ".top");
      for (const [width, height] of [[1100, 700], [820, 640]]) {
        await page.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
        await page.run("limber.set({ workspace: 'Animate' })");
        await page.drawn();
        await page.wait(200);
        const over = await page.run("return [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight, document.querySelector('.stage').getBoundingClientRect().width]");
        expect(`nothing sticks out of a window of ${width} by ${height}`, over[0] <= 0 && (over[1] <= 0 || width < 900) && over[2] > 240, over.join(", "));
        await page.shot(`${out}/38-${width}.png`);
      }
    },

    "strips, curves and sound": async ({ page, expect }) => {
      await page.run("limber.set({ workspace: 'Animate' }); limber.studio.setPlaying(false); limber.studio.openClip('Walk_Loop')");
      await page.key("F4");
      await page.drawn();
      const before = await page.run("return limber.studio.last");
      await page.press("Add animation", ".timeline");
      await page.until("document.querySelector('.finder input')", "the list of animations");
      await page.call("Input.insertText", { text: "punch cross" });
      await page.key("Enter");
      await page.until("limber.studio.now.strips.length === 2", "the second strip");
      await page.drawn();
      const two = await page.run("return [limber.studio.last, limber.studio.now.strips.map((s) => `${s.motion.name} at ${s.at}`).join(', ')]");
      expect("a second animation follows the first", two[0] > before + 15, two.join(": "));
      await page.shot(`${out}/40-strips.png`);
      await page.run("limber.studio.seek(20)");
      const [sx, sy, w] = await page.run("const b = document.querySelector('.sheet').getBoundingClientRect(), t = limber.timeline; return [b.x + t.x(15), b.y + t.laneTop(0) + 18, t.x(1) - t.x(0)]");
      await page.click(sx, sy);
      await page.press("Cut", ".timeline");
      expect("a strip is cut at the red line", (await page.run("return limber.studio.now.strips.length")) === 3);
      await page.key("z", "KeyZ", CTRL);
      expect("Ctrl+Z puts it together again", (await page.run("return limber.studio.now.strips.length")) === 2);
      const later = await page.run("const b = document.querySelector('.sheet').getBoundingClientRect(), t = limber.timeline, s = limber.studio.now.strips[1]; return [b.x + t.x(s.at + 12), b.y + t.laneTop(0) + 18, s.at]");
      await page.drag([later[0], later[1]], [later[0] - w * 8, later[1]]);
      await page.drawn();
      const nowAt = await page.run("return limber.studio.now.strips[1].at");
      expect("a strip can be dragged in time", nowAt < later[2] - 4, `${later[2]} to ${nowAt}`);
      // Three seconds of a tone, made here.
      const sound = `${saved}/tone.wav`;
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1.5", sound]);
      const sheet = await page.run("const b = document.querySelector('.sheet').getBoundingClientRect(); return [b.x + 300, b.y + 60]");
      await page.mouse("mousePressed", ...sheet, { button: "right", buttons: 2 });
      await page.mouse("mouseReleased", ...sheet, { button: "right", buttons: 0 });
      await page.until("document.querySelector('.menu')", "the menu of the timeline");
      await page.shot(`${out}/41-menu.png`);
      await page.pickFiles(sound, () => page.press("Add a sound", ".menu"));
      await page.until("limber.media.sound", "the sound");
      await page.drawn();
      await page.shot(`${out}/42-sound.png`);
      expect("a sound lies on the timeline with its waves", await page.run("return limber.media.sound.name === 'tone.wav' && Math.max(...limber.media.loudAt ? [limber.media.loudAt(10)] : [0]) > 0"));
      await page.press("Export", ".top");
      await page.choose("Where is it going?", "video");
      await page.choose("Width", "640");
      await page.press("Export file", "#export-box");
      const name = `${(await page.run("return limber.studio.shown.name")).replace(/[^\w-]+/g, "_")}.mp4`;
      const said = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,duration", "-of", "json", await file(page, name)]).toString());
      expect("the video that is exported has the sound", said.streams.some((s) => s.codec_type === "audio"), said.streams.map((s) => `${s.codec_name} ${s.duration} s`).join(", "));
      await page.run("location.reload()").catch(() => {});
      await page.wait(500);
      await page.until("window.limber && limber.media.sound", "the sound after closing");
      expect("strips and sound are there again after closing", (await page.run("return limber.studio.now.strips.length")) === 2);
      await page.press("Save", ".top");
      await page.name("Two in a row");
      await page.until("limber.studio.saved.length", "the saved animation");
      const kept = await project(page);
      await page.run("return limber.media.setSound(null)");
      await page.run("limber.studio.openClip('Jog_Fwd_Loop')");
      await page.press("Project", ".top");
      await page.pickFiles(kept, () => page.press("Open project", ".popover"));
      await page.until("limber.media.sound && limber.studio.now.strips.length === 2", "the project to open").catch(async (e) => {
        throw new Error(`${e.message}. ${await page.run("const { studio, media } = limber; return `${studio.motion.name}, ${studio.now.strips.length} strips, ${media.sound ? 'with' : 'no'} sound`")}`);
      });
      expect("a project file brings strips and sound back", true);
    },

    "in between, poses and surface": async ({ page, expect }) => {
      await page.run("limber.set({ workspace: 'Browse' }); limber.studio.setPlaying(false); limber.studio.openClip('Walk_Loop'); limber.studio.seek(6)");
      await page.press("Between", ".rail");
      await page.press("Turn into keys", ".tools");
      await page.until("limber.studio.spots.length > 20", "the keys of the walk");
      const [few, all] = await page.run("const l = limber.studio.layers[0]; return [limber.studio.spots.length, (l.rot.size + l.pos.size) * limber.studio.motion.frames]");
      expect("a walk with a pose on every frame becomes a few keys", few < all * 0.6, `${few} of ${all}`);
      const off = await page.run("const { sampleMotion } = await import('/src/core/motion.ts'); const { Pose } = await import('/src/core/pose.ts'); const { studio } = limber; const was = { ...studio.libraryMotion('Walk_Loop'), loop: false }, a = new Pose(studio.rig), b = new Pose(studio.rig); let far = 0; for (let f = 0; f < was.frames; f++) { sampleMotion(was, f, a); studio.poseAt(f, b); for (const n of ['hand_l', 'foot_r', 'Head']) far = Math.max(far, a.getWorldPos(studio.rig.need(n)).distanceTo(b.getWorldPos(studio.rig.need(n)))); } return far");
      expect("and still moves as it did", off < 0.04, `${(off * 100).toFixed(1)} cm off at most`);
      await page.shot(`${out}/43-between.png`);
      await page.press("Poses", ".library");
      await page.press("Keep this pose", ".library");
      await page.name("Stride");
      await page.until("document.querySelector('.library .tile img')?.naturalWidth", "the picture of the pose");
      await page.shot(`${out}/44-poses.png`);
      const foot = await place(page, "foot_l", 6);
      await page.run("limber.studio.openClip('Idle_Loop'); limber.studio.seek(10)");
      await page.run("[...document.querySelectorAll('.library .tile')].find((t) => t.offsetParent).click()");
      await page.drawn();
      const [foot2, hips2] = [await place(page, "foot_l", 10), await place(page, "pelvis", 10)];
      expect("a kept pose goes on another animation", Math.abs((foot2[2] - hips2[2]) - (foot[2] - (await page.run("const { sampleMotion } = await import('/src/core/motion.ts'); const { Pose } = await import('/src/core/pose.ts'); const { studio } = limber; const p = new Pose(studio.rig); sampleMotion(studio.libraryMotion('Walk_Loop'), 6, p); return p.getWorldPos(studio.rig.need('pelvis')).z")))) < 0.05, `${foot2.map((v) => v.toFixed(2)).join(" ")}`);
      await page.press("Library", ".library");
      const row = await page.run("const r = [...document.querySelectorAll('.library .row')][3].getBoundingClientRect(); return [r.x + 40, r.y + 12]");
      await page.hover(...row);
      await page.wait(900);
      expect("pointing at an animation shows it moving", await page.run("return Boolean([...document.querySelectorAll('.moving')].some((e) => e.isConnected && getComputedStyle(e).display !== 'none'))"));
      await page.shot(`${out}/45-preview.png`);
      await page.run("document.querySelector('.library .star').click()");
      await page.until("document.querySelector('.library .star.on')", "the favorite");
      await page.choose("Show", "*");
      expect("favorites can be listed alone", (await page.run("return document.querySelectorAll('.library .rows .row').length")) === 1);
      await page.choose("Show", "All");
      await page.press("Surface", ".rail");
      await page.run("const c = document.querySelector('.tools input[type=color]'); c.value = '#c0392b'; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true }));");
      await page.wait(1600);
      await page.drawn();
      const color = "let c; const paint = 'M Main'; limber.studio.character.model.traverse((o) => { for (const m of [o.material].flat()) if (m?.color && m.name.replace(/[_.]+/g, ' ') === paint) c = m.color.getHexString(); }); return c";
      expect("a surface takes another color", (await page.run(color)) === "c0392b", await page.run(color));
      await page.shot(`${out}/46-surface.png`);
      await page.run("location.reload()").catch(() => {});
      await page.wait(500);
      await page.until("window.limber && document.querySelector('.rail button')", "the app again");
      await page.drawn();
      expect("and keeps it after closing", (await page.run(color)) === "c0392b", await page.run(color));
    },

    "a part of the body, preferences and the manual": async ({ page, expect }) => {
      await page.run("limber.set({ workspace: 'Animate' }); limber.studio.setPlaying(false); limber.studio.openClip('Walk_Loop'); limber.studio.seek(10)");
      await page.drawn();
      await page.run("document.querySelector('.parts .quiet-button').click()");
      await page.drawn();
      expect("the stage says that only a part is changed", await page.run("return document.querySelector('.mask-sign').offsetParent && document.querySelector('.mask-sign').innerText.trim()") === "Only upper body", await page.run("return document.querySelector('.mask-sign').innerText.trim()"));
      await page.run("limber.studio.openClip('Punch_Cross')");
      await page.drawn();
      await page.shot(`${out}/47-mask.png`);
      await page.run("limber.studio.setMask('', null)");
      await page.key(",", "Comma", CTRL);
      await page.until("document.querySelector('.prefs')", "the preferences");
      await page.shot(`${out}/48-prefs.png`);
      await page.run("const s = [...document.querySelectorAll('.prefs label.pick')].find((l) => l.textContent.startsWith('Style')).querySelector('select'); s.value = 'blender'; s.dispatchEvent(new Event('change'))");
      await page.press("Done", ".prefs");
      await page.run("limber.studio.select(limber.studio.rig.need('upperarm_l')); limber.studio.seek(8)");
      await page.key("i", "KeyI");
      expect("with Blender's keys, I makes a key", (await page.run("return limber.studio.spots.some((s) => s.frame === 8)")));
      const turn = "return limber.studio.poseAt(8, limber.view.settle()).rot.slice(limber.studio.selected * 4, limber.studio.selected * 4 + 4).join()";
      const before = await page.run(turn);
      for (const [k, c] of [["r", "KeyR"], ["x", "KeyX"], ["3", "Digit3"], ["0", "Digit0"]]) await page.key(k, c);
      await page.drawn();
      await page.shot(`${out}/49-typed.png`);
      await page.key("Enter");
      expect("R, X, 30 and Enter turn a joint as in Blender", (await page.run(turn)) !== before);
      await page.run("limber.set({ keyStyle: 'standard' })");
      const timeline = await page.run("const b = document.querySelector('.timeline').getBoundingClientRect(); return [b.x + 300, b.y + 90]");
      await page.hover(...timeline);
      await page.key("F1");
      await page.until("document.querySelector('.manual h1')", "the manual");
      expect("F1 opens the page about what is under the pointer", /timeline/i.test(await page.run("return document.querySelector('.manual h1').textContent")), await page.run("return document.querySelector('.manual h1').textContent"));
      const pages = await page.run("return [...document.querySelectorAll('.manual select option')].map((o) => o.value)");
      const bad = [];
      for (const p of pages) {
        await page.run(`const s = document.querySelector('.manual select'); s.value = ${JSON.stringify(p)}; s.dispatchEvent(new Event('change'));`);
        await page.wait(60);
        const found = await page.run("await Promise.all([...document.querySelectorAll('.manual img')].map((i) => { i.loading = 'eager'; return Promise.race([i.decode().catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))]); })); return [document.querySelector('.manual h1')?.textContent ?? '', [...document.querySelectorAll('.manual img')].filter((i) => !i.naturalWidth).map((i) => i.src).join()]");
        if (!found[0] || found[1]) bad.push(`${p}: ${found.join(" ")}`);
      }
      expect("every page of the manual opens with its pictures", !bad.length && pages.length > 20, bad.join("; ") || `${pages.length} pages`);
      await page.shot(`${out}/50-manual.png`);
    },

    "a face that speaks": async ({ page, expect }) => {
      await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Idle_Loop')");
      await page.press("Face", ".rail");
      await page.press("Use the mannequin with a face", ".tools");
      await page.until("limber.studio.character.source.face", "the mannequin with a face");
      await page.drawn();
      const face = (frame, name) => page.run(`const { shapeAt } = await import('/src/core/face.ts'); return limber.studio.poseAt(${frame}, limber.view.settle()).face[shapeAt('${name}')]`);
      await page.run("limber.studio.seek(10)");
      await page.press("Happy", ".tools");
      await page.drawn();
      expect("a face is keyed with one press", (await face(10, "mouthSmileLeft")) > 0.4, await face(10, "mouthSmileLeft"));
      await page.run("limber.studio.select(limber.studio.body.need('head')); limber.view.focus?.()");
      await page.key("f", "KeyF");
      await page.key("1", "Digit1");
      await page.wait(500);
      await page.drawn();
      await page.shot(`${out}/51-face.png`);
      await page.press("Let it blink", ".tools");
      const blinks = await page.run("const { shapeAt } = await import('/src/core/face.ts'); const i = shapeAt('eyeBlinkLeft'); let n = 0, was = 0; for (let f = 0; f <= limber.studio.last; f++) { const v = limber.studio.poseAt(f, limber.view.settle()).face[i]; if (v > 0.8 && was <= 0.8) n++; was = v; } return n");
      expect("it blinks by itself", blinks >= 1, `${blinks} times in ${await page.run("return limber.studio.last / limber.studio.motion.fps")} s`);
      const box = await page.run("const r = document.querySelector('.eye-pad').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width]");
      await page.drag([box[0], box[1]], [box[0] + box[2] * 0.4, box[1]]);
      expect("dragging in the field turns the eyes", Math.max(await face(10, "eyeLookOutLeft"), await face(10, "eyeLookInLeft")) > 0.3);
      await page.choose("They follow", "camera");
      await page.drawn();
      const sound = `${saved}/words.wav`;
      // Three loud pieces with silence between them.
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=180:d=2", "-af", "volume='if(lt(mod(t,0.6),0.3),1,0)':eval=frame", sound]);
      await page.run("limber.studio.seek(0)");
      await page.pickFiles(sound, () => page.press("Add a sound", ".tools"));
      await page.until("limber.media.sound", "the sound");
      await page.press("Speak with the sound", ".tools");
      const jaw = await page.run("const { shapeAt } = await import('/src/core/face.ts'); const i = shapeAt('jawOpen'); return Array.from({ length: 50 }, (_, f) => limber.studio.poseAt(f, limber.view.settle()).face[i])");
      expect("the mouth opens with the sound and closes in silence", Math.max(...jaw.slice(2, 8)) > 0.2 && Math.min(...jaw.slice(11, 17)) < 0.05, jaw.slice(0, 20).map((v) => v.toFixed(1)).join(" "));
      await page.run("limber.studio.seek(5)");
      await page.drawn();
      await page.shot(`${out}/52-speaks.png`);
      expect("a face without shapes in the way: nothing sticks out of the panel", await page.run("const t = document.querySelector('.tools'); return t.scrollWidth <= t.clientWidth + 1"));
    },

    "skeleton for an animal": async ({ page, expect }) => {
      writeFileSync(`${saved}/Rex.obj`, await page.run(beast("dog")));
      await page.press("Characters", ".library");
      await page.upload("Unrigged model", `${saved}/Rex.obj`);
      await page.until("[...document.querySelectorAll('dialog[open] button')].some((b) => b.textContent === 'It walks on four legs' || b.textContent === 'Give it a skeleton')", "the window for joints", 30_000);
      await page.until("[...document.querySelectorAll('dialog.rigger button')].some((b) => b.textContent === 'It walks on four legs')", "the choice of legs", 30_000);
      await page.press("It walks on four legs", ".rigger");
      await page.until("document.querySelector('.rigger[aria-label=\"Give an animal a skeleton\"] circle') && !document.querySelector('.rigger .primary').disabled", "its joints", 30_000);
      await page.wait(500);
      await page.shot(`${out}/60-beast.png`);
      expect("four legs, a back and a head are seen", (await page.run("return document.querySelector('.rigger [role=status]').textContent")).startsWith("Drag a dot"), await page.run("return document.querySelector('.rigger [role=status]').textContent"));
      await page.press("Give it a skeleton", ".rigger");
      await page.until("!document.querySelector('.rigger') && limber.studio.motion.name === 'Rex walk'", "the animal to walk", 60_000);
      await page.run("limber.studio.setPlaying(false); limber.studio.seek(8)");
      await page.drawn();
      await page.shot(`${out}/61-beast-walks.png`);
      expect("a walk, a trot and a gallop are kept", (await page.run("return limber.studio.saved.map((s) => s.motion.name).sort().join()")) === "Rex gallop,Rex trot,Rex walk", await page.run("return limber.studio.saved.map((s) => s.motion.name).join()"));
      expect("it is an animal to every tool", await page.run("return limber.studio.body.fourLegged"));
      await page.reload?.();
      await page.press("Characters", ".library");
      await page.run("[...document.querySelectorAll('.tile')].find((t) => t.title === 'Rex').click()");
      await page.wait(600);
      await page.press("Move its joints", ".library");
      await page.until("document.querySelector('.rigger[aria-label=\"Give an animal a skeleton\"] circle') && !document.querySelector('.rigger .primary').disabled", "the same joints again", 30_000);
      expect("its joints can be moved again", true);
      await page.press("Cancel", ".rigger");
    },
    "animation from a video": async ({ page, expect }) => {
      // Films a movement from the library, and reads it back.
      await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Punch_Cross'); limber.studio.setRange([0, 14])");
      const film = await page.run("const { filmFile } = await import('/src/ui/give.ts'); const f = await filmFile(limber.studio, limber.view, 'webm', { width: 640, times: 1 }); limber.studio.setRange(null); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(f.data); })");
      writeFileSync(`${saved}/punch.webm`, Buffer.from(film, "base64"));
      await page.run("limber.studio.openClip('Idle_Loop')");
      await page.press("Video", ".rail");
      await page.shot(`${out}/53-video.png`);
      await page.upload("Choose a video", `${saved}/punch.webm`);
      await page.until("!document.querySelector('.video-picture').hidden", "the video");
      await page.press("Read the movement", ".tools");
      await page.wait(300);
      expect("it can be stopped", await page.run("return [...document.querySelectorAll('.tools button')].some((b) => b.offsetParent && b.textContent === 'Stop')"));
      await page.until("limber.studio.preview", "the movement", reading);
      await page.run("limber.studio.setPlaying(false); limber.studio.seek(7)");
      await page.drawn();
      await page.shot(`${out}/54-read.png`);
      const reach = (from) => page.run(`const { studio } = limber; const p = studio.poseAt(${from}, limber.view.settle()); return p.getWorldPos(studio.body.need('hand_r')).sub(p.getWorldPos(studio.body.need('upperarm_r'))).z`);
      expect("he does what the film shows", (await reach(12)) > 0.2, `right hand ${(await reach(12)).toFixed(2)} m before the shoulder`);
      const outside = await page.run("return performance.getEntriesByType('resource').map((e) => e.name).filter((n) => !n.startsWith(location.origin) && !/^(blob|data):/.test(n))");
      expect("nothing is asked for outside this computer", !outside.length, outside.join());
      const before = await page.run("return limber.studio.preview.rot.slice(0, 400).join()");
      await page.run("const s = [...document.querySelectorAll('.tools .slider')].find((l) => l.textContent.startsWith('Calm')).querySelector('input'); s.value = 3; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change'))");
      await page.drawn();
      expect("Calm changes it without reading again", (await page.run("return limber.studio.preview.rot.slice(0, 400).join()")) !== before);
      await page.press("Keep the movement", ".tools");
      expect("and it can be kept", await page.run("return !limber.studio.preview && limber.studio.motion.name === 'punch'"));
    },

    "two people in a film": async ({ page, expect }) => {
      await page.run("limber.studio.setPlaying(false); limber.studio.openClip('Punch_Cross'); limber.studio.setRange([0, 8])");
      const film = await page.run("const { filmFile } = await import('/src/ui/give.ts'); const f = await filmFile(limber.studio, limber.view, 'webm', { width: 480, times: 1 }); limber.studio.setRange(null); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(f.data); })");
      writeFileSync(`${saved}/one.webm`, Buffer.from(film, "base64"));
      execFileSync("ffmpeg", ["-v", "error", "-y", "-i", `${saved}/one.webm`, "-i", `${saved}/one.webm`, "-filter_complex", "[0]crop=iw*0.55:ih[a];[1]crop=iw*0.55:ih,hflip[b];[a][b]hstack", "-c:v", "libvpx", "-b:v", "3M", `${saved}/two.webm`]);
      await page.press("Video", ".rail");
      await page.upload("Choose a video", `${saved}/two.webm`);
      await page.until("!document.querySelector('.video-picture').hidden", "the video");
      await page.press("Everyone in the picture", ".tools");
      await page.press("Read the movement", ".tools");
      await page.until("limber.studio.preview", "the movements", reading);
      await page.run("limber.studio.setPlaying(false); limber.studio.seek(4)");
      await page.drawn();
      await page.shot(`${out}/55-two.png`);
      await page.press("Save everyone to My animations", ".tools");
      await page.until("limber.studio.saved.length === 2", "both of them");
      expect("two people become two animations", true, await page.run("return limber.studio.saved.map((s) => s.motion.name).join(', ')"));
      await page.choose("Shows", "1");
      await page.drawn();
      expect("the other one can be looked at", await page.run("return limber.studio.preview.name.endsWith('person 2')"));
    },
  };
}

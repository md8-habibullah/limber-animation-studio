import { Object3D, type Raycaster, Vector3 } from "three";
import { strToU8 } from "fflate";
import { moveBody, placeMotion, standing } from "../core/blend";
import { Pose } from "../core/pose";
import type { CharacterRef, SavedShot } from "../core/store";
import { type Style, STYLES } from "../labs/ink";
import { PIECES } from "../labs/pieces";
import { frameShot, LEVELS, type ShotLevel, type ShotSize, SIZES, type Subject } from "../labs/shots";
import { type Backdrop, BACKDROPS } from "./backdrops";
import { characterOf, refOf } from "./characters";
import { askToDelete, h, percent, pick, slider } from "./dom";
import type { Hands } from "./hands";
import { saveFile } from "./computer";
import { zipOf } from "./photo";
import { type Board, boardPdf, bodyAt, degreesOf, dress, type Figure, figureAt, groupAt, newShot, paint, photograph, RATIOS, recordActor, recordFigure, type Scene } from "./scene";
import type { Character, Studio } from "./studio";
import type { Viewport } from "./viewport";

const DEG = 180 / Math.PI;

/** Lens length on a full-size camera. */
const LENSES = [[18, "18 mm, very wide"], [28, "28 mm, wide"], [40, "40 mm, natural"], [60, "60 mm, portrait"], [100, "100 mm, long"]] as const;

export function storyPanel(studio: Studio, view: Viewport, board: Board, scene: Scene, hands: Hands): HTMLElement {
  let chosen: Figure | "actor" | null = null;
  let turning = false;
  let sizing = false;
  let working = false;
  const shot = newShot();
  const actorAt = () => standing(studio.body, view.settle());

  // Who is in the scene -------------------------------------------------------------------------
  const freezeActor = () => scene.freeze(studio.character, studio.baked(), Math.round(studio.frame), scene.nextName(studio.character.name));
  const placeOf = (f: Figure) => ({ place: f.group.position.clone().setY(0), yaw: f.group.rotation.y });

  const pickOne = (next: typeof chosen) => {
    chosen = next;
    if (next === "actor") {
      const proxy = new Object3D();
      const from = actorAt();
      const start = new Pose(studio.rig).copy(view.settle());
      proxy.position.copy(from.place);
      proxy.rotation.y = from.yaw;
      const now = () => ({ place: proxy.position.clone().setY(0), yaw: yawOf(proxy) });
      view.setMover({
        object: proxy, turn: turning,
        during: () => { const { place, yaw } = now(); view.live = { pose: moveBody(studio.body, new Pose(studio.rig).copy(start), from.place, yaw - from.yaw, place), frame: 0 }; },
        done: () => { const { place, yaw } = now(); view.live = null; studio.open(placeMotion(studio.rig, studio.baked(), Math.round(studio.frame), place, yaw), "Move him"); pickOne("actor"); },
      });
    } else if (next) {
      view.setMover({ object: next.group, turn: turning, size: sizing, done: () => { const yaw = yawOf(next.group); next.group.rotation.set(0, yaw, 0); showChosen(); } });
    } else view.setMover(null);
    showCast();
  };
  const yawOf = (o: Object3D) => { const ahead = new Vector3(0, 0, 1).applyQuaternion(o.quaternion); return Math.atan2(ahead.x, ahead.z); };

  /** Swaps places: he comes to the stage to be posed, and whoever was there stays as a figure. */
  const workOn = async (f: Figure) => {
    const { character, motion, frame } = f.who!;
    const { place, yaw } = placeOf(f);
    freezeActor();
    scene.drop(f);
    const placed = placeMotion(character.source.rig, motion, frame, place, yaw);
    if (character !== studio.character) studio.wear(character, placed);
    else studio.open(placed, `Work on ${f.name}`);
    studio.setPlaying(false);
    studio.seek(frame);
    pickOne("actor");
    studio.say(`${f.name} is on the stage. Use Pose or the library, then come back here.`);
  };

  const cast = h("ul", { class: "rows takes" });
  const chosenBox = h("div", { class: "tool-part" });
  const showCast = () => {
    const row = (name: string, kind: string, on: boolean, act: () => void) => h("li", {}, h("button", { class: "row", "aria-pressed": String(on), onclick: act }, h("span", {}, name), h("small", {}, kind)));
    cast.replaceChildren(
      row(studio.character.name, "on the stage", chosen === "actor", () => pickOne(chosen === "actor" ? null : "actor")),
      ...scene.figures.map((f) => row(f.name, f.who ? "still" : "set piece", chosen === f, () => pickOne(chosen === f ? null : f))));
    showChosen();
  };
  const showChosen = () => {
    if (!chosen) { chosenBox.replaceChildren(h("p", { class: "hint" }, "Click someone in the view or the list to move them.")); return; }
    const modes = h("div", { class: "tabs" }, ...([["Move", false], ["Turn", true]] as const).map(([name, on]) =>
      h("button", { "aria-selected": String(turning === on), onclick: () => { turning = on; sizing = false; pickOne(chosen); } }, name)));
    if (chosen === "actor") { chosenBox.replaceChildren(modes); return; }
    const f = chosen;
    const color = h("input", { type: "color", value: f.color ?? "#d9ddd9", oninput: () => { f.color = color.value; paint(f.group, color.value); view.redraw(); } });
    chosenBox.replaceChildren(modes,
      slider({ label: "Facing", min: -180, max: 180, step: 1, value: Math.round(f.group.rotation.y * DEG), show: (v) => `${v}°`, onmove: (v) => { f.group.rotation.y = v / DEG; view.redraw(); } }),
      slider({ label: "Size", min: 0.3, max: 3, step: 0.01, value: f.group.scale.x, show: percent, onmove: (v) => { f.group.scale.setScalar(v); view.redraw(); } }),
      h("label", { class: "check" }, color, "Color"),
      h("div", { class: "buttons" },
        f.who && h("button", { title: "Swaps places with the one on the stage", onclick: () => void studio.attempt(() => workOn(f)) }, "Pose this one"),
        h("button", { onclick: () => { scene.drop(f); pickOne(null); } }, "Remove")));
  };
  const pieceMenu = h("select", { "aria-label": "Add a set piece", onchange: () => {
    const kind = PIECES.find((p) => p.id === pieceMenu.value);
    pieceMenu.value = "";
    if (!kind) return;
    const { place, yaw } = actorAt();
    const made = scene.piece(kind.id, scene.nextName(kind.name));
    made.group.position.copy(place).add(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(1.6));
    pickOne(made);
  } }, h("option", { value: "" }, "Add a set piece"), ...PIECES.map((p) => h("option", { value: p.id }, p.name)));

  const pickAt = (ray: Raycaster) => {
    const hit = ray.intersectObjects([view.extras, studio.character.model], true)[0]?.object;
    let up: Object3D | null = hit ?? null;
    while (up && !up.userData.figure && up !== studio.character.model) up = up.parent;
    pickOne(!up ? null : up === studio.character.model ? "actor" : scene.figures.find((f) => f.id === up.userData.figure) ?? null);
  };

  // The camera ----------------------------------------------------------------------------------
  const subject = (): Subject => {
    if (chosen && chosen !== "actor") return figureAt(chosen);
    const actor = bodyAt(studio.rig, view.settle());
    const others = scene.figures.filter((f) => f.who);
    // Nobody picked: the whole group. A closer shot has room for one, so it takes the one on the stage.
    return chosen === "actor" || !others.length || !["wide", "full"].includes(shot.size) ? actor : groupAt([actor, ...others.map(figureAt)], actor.yaw);
  };
  const aim = () => {
    view.setLens(degreesOf(shot.lens));
    view.roll = shot.roll;
    const { position, target } = frameShot(subject(), shot, view.frameLens(shot.ratio), shot.ratio);
    view.lookFrom(position, target);
  };
  const layOut = () => { view.setLayout({ ratio: shot.ratio, pick: pickAt }); view.roll = shot.roll; view.setLens(degreesOf(shot.lens)); };

  // Taking pictures -----------------------------------------------------------------------------
  const take = h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
    studio.setPlaying(false);
    const pose = view.settle();
    const canvas = photograph(view, shot, view.shotCamera(shot.ratio));
    const { position, target } = view.look();
    const kept = await board.add(canvas, { note: "", camera: { position: position.toArray(), target: target.toArray(), lens: shot.lens, roll: shot.roll }, actor: recordActor(studio, pose), figures: scene.figures.map(recordFigure) });
    studio.say(`Shot ${board.numberOf(kept)} is on the storyboard.`);
  }) }, "Take the picture");

  const goBack = async (s: SavedShot) => {
    const known = new Map<string, Promise<Character>>([[JSON.stringify(refOf(studio.character)), Promise.resolve(studio.character)]]);
    const find = (ref: CharacterRef) => { const key = JSON.stringify(ref); if (!known.has(key)) known.set(key, characterOf(studio.store, ref)); return known.get(key)!; };
    const actor = await find(s.actor.who!.character);
    const people = await Promise.all(s.figures.map(async (f) => f.who && { f, character: await find(f.who.character) }));
    working = true;
    scene.clear();
    s.figures.forEach((f, i) => {
      let made: Figure;
      const person = people[i];
      if (person) {
        made = hands.lend(person.character, f.who!.held, () => scene.freeze(person.character, f.who!.motion, 0, f.name, f.color));
      } else made = scene.piece(f.piece!, f.name, f.color);
      made.group.position.fromArray(f.place);
      made.group.rotation.set(0, f.yaw, 0);
      made.group.scale.setScalar(f.size);
    });
    const { motion, held } = s.actor.who!;
    studio.together("Go back to a shot", null, () => {
      if (actor !== studio.character) studio.wear(actor, motion);
      studio.open(motion, "Go back to a shot", hands.from(held));
    });
    studio.setPlaying(false);
    working = false;
    shot.lens = s.camera.lens;
    shot.roll = s.camera.roll;
    const near = RATIOS.map(([, r]) => r).sort((a, b) => Math.abs(a - s.width / s.height) - Math.abs(b - s.width / s.height))[0]!;
    shot.ratio = near;
    showCamera();
    layOut();
    view.lookFrom(new Vector3(...s.camera.position), new Vector3(...s.camera.target));
    pickOne(null);
  };

  const list = h("ol", { class: "shots" });
  const saves = h("div", { class: "buttons" },
    h("button", { onclick: () => void studio.attempt(async () => {
      const pictures = board.shots.map((s, i) => [`shot_${String(i + 1).padStart(2, "0")}.png`, s.picture] as const);
      const notes = board.shots.map((s, i) => `${i + 1}. ${s.note}`).join("\n");
      await saveFile(await zipOf({ ...Object.fromEntries(pictures), "notes.txt": strToU8(notes) }), "shots.zip");
    }) }, "Save pictures"),
    h("button", { onclick: () => void studio.attempt(async () => { await saveFile(await boardPdf(board), "storyboard.pdf"); }) }, "Save as PDF"));
  const showBoard = () => {
    saves.hidden = !board.shots.length;
    list.replaceChildren(...board.shots.map((s, i) => {
      const note = h("textarea", { rows: 2, value: s.note, placeholder: "What happens here", "aria-label": `Note for shot ${i + 1}`, onchange: () => void studio.attempt(() => board.put({ ...board.shots.find((o) => o.id === s.id)!, note: note.value })) });
      return h("li", {},
        h("button", { class: "thumb", title: "Go back to this shot", onclick: () => void studio.attempt(() => goBack(s)) }, h("img", { src: board.url(s), alt: `Shot ${i + 1}` })),
        note,
        h("div", { class: "buttons" }, h("span", { class: "quiet" }, `Shot ${i + 1}`), h("span", { class: "gap" }),
          h("button", { class: "quiet-button", disabled: i === 0, "aria-label": `Move shot ${i + 1} earlier`, onclick: () => void studio.attempt(() => board.move(s, -1)) }, "Earlier"),
          h("button", { class: "quiet-button", disabled: i === board.shots.length - 1, "aria-label": `Move shot ${i + 1} later`, onclick: () => void studio.attempt(() => board.move(s, 1)) }, "Later"),
          h("button", { class: "quiet-button", "aria-label": `Delete shot ${i + 1}`, onclick: () => void studio.attempt(async () => { if (await askToDelete(`Delete shot ${i + 1}?`, "This cannot be undone.")) await board.remove(s); }) }, "Delete")));
    }));
    if (!board.shots.length) list.append(h("li", { class: "hint" }, "No shots yet. Frame something and take its picture."));
  };

  const camera = h("div", { class: "tool-part" });
  const showCamera = () => camera.replaceChildren(
    pick("Shows", Object.entries(SIZES).map(([id, s]) => [id as ShotSize, s.name] as const), shot.size, (v) => { shot.size = v; aim(); }),
    pick("Camera height", Object.entries(LEVELS) as [ShotLevel, string][], shot.level, (v) => { shot.level = v; aim(); }),
    slider({ label: "Seen from", min: -180, max: 180, step: 5, value: shot.around, show: (v) => sideOf(v), onmove: (v) => { shot.around = v; aim(); } }),
    pick("Lens", LENSES.map(([mm, name]) => [String(mm), name] as const), String(shot.lens), (v) => { shot.lens = Number(v); aim(); }),
    slider({ label: "Tip the picture", min: -30, max: 30, step: 1, value: shot.roll, show: (v) => `${v}°`, onmove: (v) => { shot.roll = v; view.roll = v; view.redraw(); } }),
    pick("Shape", RATIOS.map(([name, r]) => [String(r), name] as const), String(shot.ratio), (v) => { shot.ratio = Number(v); layOut(); }),
    pick("Drawn as", Object.entries(STYLES) as [Style, string][], shot.style, (v) => { shot.style = v; }),
    pick("Picture size", [["800", "800 pixels"], ["1600", "1600 pixels"], ["2400", "2400 pixels"], ["3840", "3840 pixels"]], String(shot.long), (v) => { shot.long = Number(v); }),
    pick("Behind them", Object.entries(BACKDROPS).map(([id, b]) => [id as Backdrop, b.name] as const), shot.backdrop, (v) => { shot.backdrop = v; dress(view, v); }));

  const panel = h("div", { class: "tool" }, h("h2", {}, "Who is in the scene"), cast, chosenBox,
    h("div", { class: "buttons" }, h("button", { title: "Leaves a still copy here, so you can bring in someone else", onclick: () => { pickOne(freezeActor()); studio.say("Left a still copy here. Drag it aside, or move the one on the stage."); } }, "Leave a copy here"), pieceMenu),
    h("h2", {}, "Camera"), camera, take, h("h2", {}, "Storyboard"), list, saves);
  panel.addEventListener("shown", () => { layOut(); dress(view, shot.backdrop); aim(); showCast(); });
  panel.addEventListener("left", () => { chosen = null; view.live = null; view.setLayout(null); view.setBackdrop(null, null); });
  studio.on("character", () => { if (panel.isConnected && !working) showCast(); });
  studio.on("motion", () => { if (panel.isConnected && !working && chosen === "actor" && !view.live) { chosen = null; view.setMover(null); showCast(); } });
  panel.addEventListener("mode", (e) => {
    const to = (e as CustomEvent<"rotate" | "translate" | "scale">).detail;
    if (!chosen) { studio.say("Pick someone or something in the scene first."); return; }
    if (to === "scale" && chosen === "actor") { studio.say("The one on the stage keeps the size it has. Pieces and the others can be made bigger or smaller."); return; }
    turning = to === "rotate";
    sizing = to === "scale";
    pickOne(chosen);
  });
  studio.on("shots", showBoard);
  showCamera();
  showBoard();
  return panel;
}

const sideOf = (v: number) => {
  const a = Math.abs(v);
  if (a <= 10) return "the front";
  if (a >= 170) return "behind";
  return `${a}° to ${v > 0 ? "their left" : "their right"}`;
};

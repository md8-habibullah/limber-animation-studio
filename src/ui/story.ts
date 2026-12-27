import { CanvasTexture, Color, Group, type Material, type Mesh, type MeshStandardMaterial, Object3D, type Raycaster, SRGBColorSpace, Vector3 } from "three";
import { clone as cloneModel } from "three/addons/utils/SkeletonUtils.js";
import { strToU8, zipSync } from "fflate";
import { moveBody, placeMotion, standing } from "../core/blend";
import { Humanoid } from "../core/humanoid";
import { type Motion, sampleMotion, withFrames } from "../core/motion";
import { pdfOf } from "../core/pdf";
import { Pose } from "../core/pose";
import type { CharacterRef, HeldRef, SavedFigure, SavedShot } from "../core/store";
import { wrap } from "../labs/comic";
import { type Style, STYLES } from "../labs/ink";
import { PIECES } from "../labs/pieces";
import { frameShot, LEVELS, type ShotLevel, type ShotSize, SIZES, type Subject } from "../labs/shots";
import { attach, PROPS } from "../labs/weapons";
import { characterOf, refOf } from "./characters";
import { h, percent, pick, slider } from "./dom";
import { jpegOf, pngOf, saveFile, takePicture } from "./photo";
import type { Character, Studio } from "./studio";
import type { Viewport } from "./viewport";

const DEG = 180 / Math.PI;
const UP = new Vector3(0, 1, 0);

interface Figure {
  readonly id: string;
  name: string;
  readonly group: Group;
  /** Someone in a pose, taken from their animation at this frame. */
  readonly who: { readonly character: Character; readonly motion: Motion; readonly frame: number } | null;
  readonly piece: string | null;
  color: string | null;
}

export const RATIOS = [["16:9", 16 / 9], ["4:3", 4 / 3], ["1:1", 1], ["3:4", 3 / 4], ["9:16", 9 / 16], ["2.39:1", 2.39]] as const;
/** Lens length on a full-size camera, and the height it sees in degrees. */
const LENSES = [[18, "18 mm, very wide"], [28, "28 mm, wide"], [40, "40 mm, natural"], [60, "60 mm, portrait"], [100, "100 mm, long"]] as const;
const degreesOf = (mm: number) => 2 * Math.atan(12 / mm) * DEG;

const BACKDROPS = {
  desk: { name: "Plain", sky: ["#4b5259", "#4b5259"], ground: null },
  white: { name: "White", sky: ["#ffffff", "#ffffff"], ground: null },
  day: { name: "Day", sky: ["#8fc1e3", "#e6f1f5"], ground: "#c9c7a8" },
  dusk: { name: "Dusk", sky: ["#4c4f7c", "#f0a676"], ground: "#6d5a5c" },
  night: { name: "Night", sky: ["#0f1628", "#33405f"], ground: "#1e2636" },
  clear: { name: "None, see-through", sky: null, ground: null },
} as const;
type Backdrop = keyof typeof BACKDROPS;
function paintSky(ink: CanvasRenderingContext2D, w: number, t: number, which: Backdrop): void {
  const { sky } = BACKDROPS[which];
  if (!sky) return;
  const fade = ink.createLinearGradient(0, 0, 0, t * 0.75);
  fade.addColorStop(0, sky[0]);
  fade.addColorStop(1, sky[1]);
  ink.fillStyle = fade;
  ink.fillRect(0, 0, w, t);
}

/** The storyboard, shared by the Story and Comic screens. */
export class Board {
  shots: SavedShot[] = [];
  private readonly urls = new Map<string, string>();
  constructor(private readonly studio: Studio) {}
  async load(): Promise<void> {
    this.shots = (await this.studio.store.all("shots")).sort((a, b) => a.order - b.order);
    this.studio.emit("shots");
  }
  url(shot: SavedShot): string {
    if (!this.urls.has(shot.id)) this.urls.set(shot.id, URL.createObjectURL(shot.picture));
    return this.urls.get(shot.id)!;
  }
  async put(shot: SavedShot): Promise<void> {
    await this.studio.store.put("shots", shot);
    await this.load();
  }
  async remove(shot: SavedShot): Promise<void> {
    await this.studio.store.remove("shots", shot.id);
    URL.revokeObjectURL(this.urls.get(shot.id) ?? "");
    this.urls.delete(shot.id);
    await this.load();
  }
  async move(shot: SavedShot, by: 1 | -1): Promise<void> {
    const other = this.shots[this.shots.indexOf(shot) + by];
    if (!other) return;
    await this.studio.store.put("shots", { ...shot, order: other.order });
    await this.studio.store.put("shots", { ...other, order: shot.order });
    await this.load();
  }
}

const heldBy = (thing: Object3D): HeldRef[] => {
  const held: HeldRef[] = [];
  thing.traverse((o) => { if (o.userData.held) held.push(o.userData.held as HeldRef); });
  return held;
};
function paint(group: Object3D, color: string): void {
  group.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || /joint|dark/i.test((mesh.material as Material).name)) return;
    for (let up: Object3D | null = mesh; up; up = up.parent) if (up.userData.held) return;
    mesh.material = (mesh.material as Material).clone();
    (mesh.material as MeshStandardMaterial).color?.set(color);
  });
}

export function storyPanel(studio: Studio, view: Viewport, board: Board): HTMLElement {
  let figures: Figure[] = [];
  let chosen: Figure | "actor" | null = null;
  let turning = false;
  let working = false;
  const shot = { size: "full" as ShotSize, level: "eye" as ShotLevel, around: 30, lens: 40, roll: 0, ratio: 16 / 9, style: "plain" as Style, backdrop: "desk" as Backdrop, long: 1600 };
  const actorAt = () => standing(studio.body, view.settle());

  // Who is in the scene -------------------------------------------------------------------------
  const add = (f: Omit<Figure, "id">): Figure => {
    const figure = { id: crypto.randomUUID(), ...f };
    if (figure.color) paint(figure.group, figure.color);
    figure.group.userData.figure = figure.id;
    view.extras.add(figure.group);
    figures.push(figure);
    return figure;
  };
  /** Someone frozen as `character`'s model stands now, in a group whose origin is the floor under him. */
  const freeze = (character: Character, motion: Motion, frame: number, name: string, color: string | null = null): Figure => {
    const pose = sampleMotion({ ...motion, loop: false }, frame, new Pose(character.source.rig));
    pose.applyTo(character.source);
    character.model.updateMatrixWorld(true);
    const { place, yaw } = standing(new Humanoid(character.source.rig), pose);
    const inner = cloneModel(character.model);
    inner.position.copy(place).negate().applyAxisAngle(UP, -yaw);
    inner.rotation.y = -yaw;
    const group = new Group().add(inner);
    group.position.copy(place);
    group.rotation.y = yaw;
    return add({ name, group, who: { character, motion, frame }, piece: null, color });
  };
  const freezeActor = () => freeze(studio.character, studio.baked(), Math.round(studio.frame), nextName(studio.character.name));
  const nextName = (base: string) => { for (let n = 1; ; n++) if (!figures.some((f) => f.name === `${base} ${n}`)) return `${base} ${n}`; };
  const drop = (f: Figure) => { f.group.removeFromParent(); figures = figures.filter((o) => o !== f); };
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
      view.setMover({ object: next.group, turn: turning, done: () => { const yaw = yawOf(next.group); next.group.rotation.set(0, yaw, 0); showChosen(); } });
    } else view.setMover(null);
    showCast();
  };
  const yawOf = (o: Object3D) => { const ahead = new Vector3(0, 0, 1).applyQuaternion(o.quaternion); return Math.atan2(ahead.x, ahead.z); };

  /** Swaps places: he comes to the stage to be posed, and whoever was there stays as a figure. */
  const workOn = async (f: Figure) => {
    const { character, motion, frame } = f.who!;
    const { place, yaw } = placeOf(f);
    freezeActor();
    drop(f);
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
      ...figures.map((f) => row(f.name, f.who ? "still" : "set piece", chosen === f, () => pickOne(chosen === f ? null : f))));
    showChosen();
  };
  const showChosen = () => {
    if (!chosen) { chosenBox.replaceChildren(h("p", { class: "hint" }, "Click someone in the view or the list to move them.")); return; }
    const modes = h("div", { class: "tabs" }, ...([["Move", false], ["Turn", true]] as const).map(([name, on]) =>
      h("button", { "aria-selected": String(turning === on), onclick: () => { turning = on; pickOne(chosen); } }, name)));
    if (chosen === "actor") { chosenBox.replaceChildren(modes); return; }
    const f = chosen;
    const color = h("input", { type: "color", value: f.color ?? "#d9ddd9", oninput: () => { f.color = color.value; paint(f.group, color.value); view.redraw(); } });
    chosenBox.replaceChildren(modes,
      slider({ label: "Facing", min: -180, max: 180, step: 1, value: Math.round(f.group.rotation.y * DEG), show: (v) => `${v}°`, onmove: (v) => { f.group.rotation.y = v / DEG; view.redraw(); } }),
      slider({ label: "Size", min: 0.3, max: 3, step: 0.01, value: f.group.scale.x, show: percent, onmove: (v) => { f.group.scale.setScalar(v); view.redraw(); } }),
      h("label", { class: "check" }, color, "Color"),
      h("div", { class: "buttons" },
        f.who && h("button", { title: "Swaps places with the one on the stage", onclick: () => void studio.attempt(() => workOn(f)) }, "Pose this one"),
        h("button", { onclick: () => { drop(f); pickOne(null); } }, "Remove")));
  };
  const pieceMenu = h("select", { "aria-label": "Add a set piece", onchange: () => {
    const kind = PIECES.find((p) => p.id === pieceMenu.value);
    pieceMenu.value = "";
    if (!kind) return;
    const { place, yaw } = actorAt();
    const group = kind.make();
    group.position.copy(place).add(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(1.6));
    pickOne(add({ name: nextName(kind.name), group, who: null, piece: kind.id, color: null }));
  } }, h("option", { value: "" }, "Add a set piece"), ...PIECES.map((p) => h("option", { value: p.id }, p.name)));

  const pickAt = (ray: Raycaster) => {
    const hit = ray.intersectObjects([view.extras, studio.character.model], true)[0]?.object;
    let up: Object3D | null = hit ?? null;
    while (up && !up.userData.figure && up !== studio.character.model) up = up.parent;
    pickOne(!up ? null : up === studio.character.model ? "actor" : figures.find((f) => f.id === up.userData.figure) ?? null);
  };

  // The camera ----------------------------------------------------------------------------------
  const subject = (): Subject => {
    const bodyOf = (rig: Studio["rig"], pose: Pose, matrix?: Group): Subject => {
      const body = new Humanoid(rig);
      const { place, yaw } = standing(body, pose);
      const head = pose.getWorldPos(body.need("head"));
      const rest = new Pose(rig).getWorldPos(body.need("head")).y * 1.08;
      if (matrix) { head.sub(place).applyAxisAngle(UP, matrix.rotation.y - yaw).multiplyScalar(matrix.scale.x).add(matrix.position); place.copy(matrix.position).setY(0); }
      return { place, head, tall: rest * (matrix?.scale.x ?? 1), wide: 0.8, yaw: matrix?.rotation.y ?? yaw };
    };
    const of = (f: Figure): Subject => f.who
      ? bodyOf(f.who.character.source.rig, sampleMotion({ ...f.who.motion, loop: false }, f.who.frame, new Pose(f.who.character.source.rig)), f.group)
      : { place: f.group.position.clone().setY(0), head: f.group.position.clone().setY(1.2 * f.group.scale.x), tall: 1.5 * f.group.scale.x, wide: 2 * f.group.scale.x, yaw: f.group.rotation.y };
    const actor = bodyOf(studio.rig, view.settle());
    if (chosen && chosen !== "actor") return of(chosen);
    if (chosen === "actor" || !figures.some((f) => f.who) || !["wide", "full"].includes(shot.size)) return actor;
    // Nobody picked: the whole group. A closer shot has room for one, so it takes the one on the stage.
    const all = [actor, ...figures.filter((f) => f.who).map(of)];
    const middle = all.reduce((sum, s) => sum.add(s.place), new Vector3()).divideScalar(all.length);
    const head = all.reduce((sum, s) => sum.add(s.head), new Vector3()).divideScalar(all.length);
    return { place: middle, head, tall: Math.max(...all.map((s) => s.tall)), wide: 2 * Math.max(...all.map((s) => s.place.distanceTo(middle))) + 0.9, yaw: actor.yaw };
  };
  const aim = () => {
    view.setLens(degreesOf(shot.lens));
    view.roll = shot.roll;
    const { position, target } = frameShot(subject(), shot, view.frameLens(shot.ratio), shot.ratio);
    view.lookFrom(position, target);
  };
  const dress = () => {
    const { sky, ground } = BACKDROPS[shot.backdrop];
    if (shot.backdrop === "desk" || !sky) { view.setBackdrop(null, null); return; }
    if (sky[0] === sky[1]) { view.setBackdrop(new Color(sky[0]), ground); return; }
    const canvas = h("canvas", { width: 4, height: 512 });
    paintSky(canvas.getContext("2d")!, 4, 512, shot.backdrop);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    view.setBackdrop(texture, ground);
  };
  const layOut = () => { view.setLayout({ ratio: shot.ratio, pick: pickAt }); view.roll = shot.roll; view.setLens(degreesOf(shot.lens)); };

  // Taking pictures -----------------------------------------------------------------------------
  const still = (character: Character, motion: Motion, frame: number): Motion =>
    withFrames(motion, [sampleMotion({ ...motion, loop: false }, frame, new Pose(character.source.rig))], { loop: false });
  const recordActor = (): SavedFigure => {
    const { place, yaw } = actorAt();
    const { character } = studio;
    return { name: character.name, who: { character: refOf(character), motion: still(character, studio.baked(), studio.frame), held: heldBy(character.model) }, piece: null, color: null, place: place.toArray(), yaw, size: 1 };
  };
  const recordFigure = (f: Figure): SavedFigure => ({
    name: f.name, piece: f.piece, color: f.color, place: f.group.position.toArray(), yaw: f.group.rotation.y, size: f.group.scale.x,
    who: f.who && { character: refOf(f.who.character), motion: still(f.who.character, f.who.motion, f.who.frame), held: heldBy(f.group) },
  });
  const take = h("button", { class: "primary", onclick: () => void studio.attempt(async () => {
    studio.setPlaying(false);
    const width = shot.ratio >= 1 ? shot.long : Math.round(shot.long * shot.ratio);
    const canvas = takePicture(view, shot.ratio, width, shot.style, (ink, w, t) => paintSky(ink, w, t, shot.backdrop));
    const { position, target } = view.look();
    await board.put({
      id: crypto.randomUUID(), savedAt: Date.now(), order: (board.shots.at(-1)?.order ?? 0) + 1, note: "", width: canvas.width, height: canvas.height, picture: await pngOf(canvas),
      camera: { position: position.toArray(), target: target.toArray(), lens: shot.lens, roll: shot.roll }, actor: recordActor(), figures: figures.map(recordFigure),
    });
    studio.say(`Shot ${board.shots.length} is on the storyboard.`);
  }) }, "Take the picture");

  const goBack = async (s: SavedShot) => {
    const known = new Map<string, Promise<Character>>([[JSON.stringify(refOf(studio.character)), Promise.resolve(studio.character)]]);
    const find = (ref: CharacterRef) => { const key = JSON.stringify(ref); if (!known.has(key)) known.set(key, characterOf(studio.store, ref)); return known.get(key)!; };
    const actor = await find(s.actor.who!.character);
    const people = await Promise.all(s.figures.map(async (f) => f.who && { f, character: await find(f.who.character) }));
    working = true;
    for (const f of [...figures]) drop(f);
    s.figures.forEach((f, i) => {
      let made: Figure;
      const person = people[i];
      if (person) {
        const own = heldBy(person.character.model);
        const things = f.who!.held.flatMap((held) => { const thing = PROPS.find((p) => p.id === held.prop)?.make(); return thing ? [{ thing, held }] : []; });
        const shown: Object3D[] = [];
        person.character.model.traverse((o) => { if (o.userData.held) shown.push(o); });
        const homes = own.length ? shown.map((o) => [o, o.parent!] as const) : [];
        for (const [o] of homes) o.removeFromParent();
        for (const { thing, held } of things) { thing.userData = { held }; attach(person.character.source, held.side, thing, held.offset); }
        made = freeze(person.character, f.who!.motion, 0, f.name, f.color);
        for (const { thing } of things) thing.removeFromParent();
        for (const [o, home] of homes) home.add(o);
      } else made = add({ name: f.name, group: PIECES.find((p) => p.id === f.piece)!.make(), who: null, piece: f.piece, color: f.color });
      made.group.position.fromArray(f.place);
      made.group.rotation.set(0, f.yaw, 0);
      made.group.scale.setScalar(f.size);
    });
    if (actor !== studio.character) studio.wear(actor, s.actor.who!.motion);
    else studio.open(s.actor.who!.motion, "Go back to a shot");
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
      const files = await Promise.all(board.shots.map(async (s, i) => [`shot_${String(i + 1).padStart(2, "0")}.png`, [new Uint8Array(await s.picture.arrayBuffer()), { level: 0 }]] as const));
      const notes = board.shots.map((s, i) => `${i + 1}. ${s.note}`).join("\n");
      saveFile(new Blob([zipSync({ ...Object.fromEntries(files), "notes.txt": strToU8(notes) } as Parameters<typeof zipSync>[0]) as BlobPart]), "shots.zip");
    }) }, "Save pictures"),
    h("button", { onclick: () => void studio.attempt(async () => { saveFile(new Blob([(await boardPdf(board)) as BlobPart], { type: "application/pdf" }), "storyboard.pdf"); }) }, "Save as PDF"));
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
          h("button", { class: "quiet-button", "aria-label": `Delete shot ${i + 1}`, onclick: () => { if (confirm(`Delete shot ${i + 1}? This cannot be undone.`)) void studio.attempt(() => board.remove(s)); } }, "Delete")));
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
    pick("Behind them", Object.entries(BACKDROPS).map(([id, b]) => [id as Backdrop, b.name] as const), shot.backdrop, (v) => { shot.backdrop = v; dress(); }));

  const panel = h("div", { class: "tool" }, h("h2", {}, "Who is in the scene"), cast, chosenBox,
    h("div", { class: "buttons" }, h("button", { title: "Leaves a still copy here, so you can bring in someone else", onclick: () => { pickOne(freezeActor()); studio.say("Left a still copy here. Drag it aside, or move the one on the stage."); } }, "Leave a copy here"), pieceMenu),
    h("h2", {}, "Camera"), camera, take, h("h2", {}, "Storyboard"), list, saves);
  panel.addEventListener("shown", () => { layOut(); dress(); aim(); showCast(); });
  panel.addEventListener("left", () => { chosen = null; view.live = null; view.setLayout(null); view.setBackdrop(null, null); });
  studio.on("character", () => { if (panel.isConnected && !working) showCast(); });
  studio.on("motion", () => { if (panel.isConnected && !working && chosen === "actor" && !view.live) { chosen = null; view.setMover(null); showCast(); } });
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

/** Six shots to a page, with their notes. */
async function boardPdf(board: Board): Promise<Uint8Array> {
  const pages = [];
  const [wide, tall, across, down] = [1754, 1240, 3, 2];
  for (let from = 0; from < board.shots.length; from += across * down) {
    const canvas = h("canvas", { width: wide, height: tall });
    const ink = canvas.getContext("2d")!;
    ink.fillStyle = "#fff";
    ink.fillRect(0, 0, wide, tall);
    for (const [n, s] of board.shots.slice(from, from + across * down).entries()) {
      const picture = await createImageBitmap(s.picture);
      const [w, high] = [520, 340];
      const x = 60 + (n % across) * (w + 37);
      const y = 60 + Math.floor(n / across) * 570;
      const k = Math.min(w / s.width, high / s.height);
      const [pw, ph] = [s.width * k, s.height * k];
      ink.drawImage(picture, x + (w - pw) / 2, y + (high - ph) / 2, pw, ph);
      ink.strokeStyle = "#1e2226";
      ink.lineWidth = 2;
      ink.strokeRect(x, y, w, high);
      ink.fillStyle = "#1e2226";
      ink.font = "600 26px Barlow";
      ink.fillText(`Shot ${from + n + 1}`, x, y + high + 38);
      ink.font = "500 24px Barlow";
      wrap(s.note, w, (t) => ink.measureText(t).width).slice(0, 4).forEach((line, i) => ink.fillText(line, x, y + high + 72 + i * 31));
      picture.close();
    }
    pages.push({ jpeg: await jpegOf(canvas), width: wide, height: tall, inches: 11.69 });
  }
  return pdfOf(pages);
}

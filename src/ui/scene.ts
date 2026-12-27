import { CanvasTexture, Color, Group, type Material, type Mesh, type MeshStandardMaterial, type Object3D, type PerspectiveCamera, SRGBColorSpace, Vector3 } from "three";
import { clone as cloneModel } from "three/addons/utils/SkeletonUtils.js";
import { standing } from "../core/blend";
import { Humanoid } from "../core/humanoid";
import { type Motion, sampleMotion, withFrames } from "../core/motion";
import { pdfOf } from "../core/pdf";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";
import type { HeldRef, SavedFigure, SavedShot } from "../core/store";
import { wrap } from "../labs/comic";
import type { Style } from "../labs/ink";
import { PIECES } from "../labs/pieces";
import type { ShotLevel, ShotSize, Subject } from "../labs/shots";
import { type Backdrop, BACKDROPS, paintSky } from "./backdrops";
import { refOf } from "./characters";
import { h } from "./dom";
import { jpegOf, pngOf, takePicture } from "./photo";
import type { Character, Studio } from "./studio";
import type { Viewport } from "./viewport";

const UP = new Vector3(0, 1, 0);

export interface Figure {
  readonly id: string;
  name: string;
  /** Its origin is the floor under the middle of it. */
  readonly group: Group;
  /** Someone in a pose, taken from their animation at this frame. */
  readonly who: { readonly character: Character; readonly motion: Motion; readonly frame: number } | null;
  readonly piece: string | null;
  color: string | null;
}

export const RATIOS = [["16:9", 16 / 9], ["4:3", 4 / 3], ["1:1", 1], ["3:4", 3 / 4], ["9:16", 9 / 16], ["2.39:1", 2.39]] as const;
/** The height a lens sees in degrees, by its length on a full-size camera. */
export const degreesOf = (mm: number) => (2 * Math.atan(12 / mm) * 180) / Math.PI;

export interface ShotSet { size: ShotSize; level: ShotLevel; around: number; lens: number; roll: number; ratio: number; style: Style; backdrop: Backdrop; long: number }
export const newShot = (): ShotSet => ({ size: "full", level: "eye", around: 30, lens: 40, roll: 0, ratio: 16 / 9, style: "plain", backdrop: "desk", long: 1600 });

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
  /** Puts a new picture at the end, or in the place of another, with the scene it was taken of. */
  async add(canvas: HTMLCanvasElement, scene: Pick<SavedShot, "note" | "camera" | "actor" | "figures">, instead?: SavedShot): Promise<SavedShot> {
    const shot: SavedShot = { id: instead?.id ?? crypto.randomUUID(), savedAt: Date.now(), order: instead?.order ?? (this.shots.at(-1)?.order ?? 0) + 1, width: canvas.width, height: canvas.height, picture: await pngOf(canvas), ...scene };
    if (instead) this.forgetUrl(instead);
    await this.put(shot);
    return shot;
  }
  numberOf(shot: SavedShot): number { return this.shots.findIndex((s) => s.id === shot.id) + 1; }
  private forgetUrl(shot: SavedShot): void {
    URL.revokeObjectURL(this.urls.get(shot.id) ?? "");
    this.urls.delete(shot.id);
  }
  async remove(shot: SavedShot): Promise<void> {
    await this.studio.store.remove("shots", shot.id);
    this.forgetUrl(shot);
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

export const heldBy = (thing: Object3D): HeldRef[] => {
  const held: HeldRef[] = [];
  thing.traverse((o) => { if (o.userData.held) held.push(o.userData.held as HeldRef); });
  return held;
};
export function paint(group: Object3D, color: string): void {
  group.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || /joint|dark/i.test((mesh.material as Material).name)) return;
    for (let up: Object3D | null = mesh; up; up = up.parent) if (up.userData.held) return;
    mesh.material = (mesh.material as Material).clone();
    (mesh.material as MeshStandardMaterial).color?.set(color);
  });
}
const still = (character: Character, motion: Motion, frame: number): Motion =>
  withFrames(motion, [sampleMotion({ ...motion, loop: false }, frame, new Pose(character.source.rig))], { loop: false });

/** People frozen in a pose and things, that stand together. */
export class Scene {
  readonly group = new Group();
  figures: Figure[] = [];

  add(f: Omit<Figure, "id">): Figure {
    const figure = { id: crypto.randomUUID(), ...f };
    if (figure.color) paint(figure.group, figure.color);
    figure.group.userData.figure = figure.id;
    this.group.add(figure.group);
    this.figures.push(figure);
    return figure;
  }
  /** Someone as `character`'s model stands on this frame. The model itself is left in that pose. */
  freeze(character: Character, motion: Motion, frame: number, name: string, color: string | null = null): Figure {
    const pose = sampleMotion({ ...motion, loop: false }, frame, new Pose(character.source.rig));
    pose.applyTo(character.source);
    character.model.updateMatrixWorld(true);
    const { place, yaw } = standing(new Humanoid(character.source.rig), pose);
    const inner = cloneModel(character.model);
    inner.visible = true;
    inner.position.copy(place).negate().applyAxisAngle(UP, -yaw);
    inner.rotation.y = -yaw;
    const group = new Group().add(inner);
    group.position.copy(place);
    group.rotation.y = yaw;
    return this.add({ name, group, who: { character, motion, frame }, piece: null, color });
  }
  piece(id: string, name: string, color: string | null = null): Figure {
    return this.add({ name, group: PIECES.find((p) => p.id === id)!.make(), who: null, piece: id, color });
  }
  drop(f: Figure): void {
    f.group.removeFromParent();
    this.figures = this.figures.filter((o) => o !== f);
  }
  clear(): void { for (const f of [...this.figures]) this.drop(f); }
  nextName(base: string): string { for (let n = 1; ; n++) if (!this.figures.some((f) => f.name === `${base} ${n}`)) return `${base} ${n}`; }
}

/** Where someone is and how tall, for the camera. `group` is where a frozen copy of them was put. */
export function bodyAt(rig: Rig, pose: Pose, group?: Group): Subject {
  const body = new Humanoid(rig);
  const { place, yaw } = standing(body, pose);
  const head = pose.getWorldPos(body.need("head"));
  const rest = new Pose(rig).getWorldPos(body.need("head")).y * 1.08;
  if (group) { head.sub(place).applyAxisAngle(UP, group.rotation.y - yaw).multiplyScalar(group.scale.x).add(group.position); place.copy(group.position).setY(0); }
  return { place, head, tall: rest * (group?.scale.x ?? 1), wide: 0.8, yaw: group?.rotation.y ?? yaw };
}
export function figureAt(f: Figure): Subject {
  const { x: size } = f.group.scale;
  if (!f.who) return { place: f.group.position.clone().setY(0), head: f.group.position.clone().setY(1.2 * size), tall: 1.5 * size, wide: 2 * size, yaw: f.group.rotation.y };
  const { rig } = f.who.character.source;
  return bodyAt(rig, sampleMotion({ ...f.who.motion, loop: false }, f.who.frame, new Pose(rig)), f.group);
}
/** Several people as one subject, faced the way `yaw` says. */
export function groupAt(all: readonly Subject[], yaw: number): Subject {
  const middle = (of: (s: Subject) => Vector3) => all.reduce((sum, s) => sum.add(of(s)), new Vector3()).divideScalar(all.length);
  const place = middle((s) => s.place);
  return { place, head: middle((s) => s.head), tall: Math.max(...all.map((s) => s.tall)), wide: all.length > 1 ? 2 * Math.max(...all.map((s) => s.place.distanceTo(place))) + 0.9 : 0.8, yaw };
}

export const recordFigure = (f: Figure): SavedFigure => ({
  name: f.name, piece: f.piece, color: f.color, place: f.group.position.toArray(), yaw: f.group.rotation.y, size: f.group.scale.x,
  who: f.who && { character: refOf(f.who.character), motion: still(f.who.character, f.who.motion, f.who.frame), held: heldBy(f.group) },
});
export function recordActor(studio: Studio, pose: Pose): SavedFigure {
  const { character } = studio;
  const { place, yaw } = standing(studio.body, pose);
  return { name: character.name, who: { character: refOf(character), motion: still(character, studio.baked(), studio.frame), held: heldBy(character.model) }, piece: null, color: null, place: place.toArray(), yaw, size: 1 };
}

/** Puts the backdrop behind the scene in the view. */
export function dress(view: Viewport, backdrop: Backdrop): void {
  const { sky, ground } = BACKDROPS[backdrop];
  if (backdrop === "desk" || !sky) { view.setBackdrop(null, null); return; }
  if (sky[0] === sky[1]) { view.setBackdrop(new Color(sky[0]), ground); return; }
  const canvas = h("canvas", { width: 4, height: 512 });
  paintSky(canvas.getContext("2d")!, 4, 512, backdrop);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  view.setBackdrop(texture, ground);
}
export function photograph(view: Viewport, set: ShotSet, camera: PerspectiveCamera): HTMLCanvasElement {
  const width = set.ratio >= 1 ? set.long : Math.round(set.long * set.ratio);
  return takePicture(view, camera, set.ratio, width, set.style, (ink, w, t) => paintSky(ink, w, t, set.backdrop));
}

/** Six shots to a page, with their notes. */
export async function boardPdf(board: Board): Promise<Blob> {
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
  return new Blob([pdfOf(pages) as BlobPart], { type: "application/pdf" });
}

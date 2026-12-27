import { GridHelper, PerspectiveCamera, Vector3 } from "three";
import { standing } from "../core/blend";
import { type Motion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import type { CLOSE_NAMES, VIEW_NAMES } from "../commands/list";
import { surfaceOf } from "../labs/sprites";
import { h } from "./dom";
import { Photographer } from "./photo";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

/* Pictures for whoever cannot see the screen: the same body on several frames, side by side. */

export type From = (typeof VIEW_NAMES)[number];
export type Close = (typeof CLOSE_NAMES)[number];

const UP = new Vector3(0, 1, 0);
/** Where the camera stands, as its left, up and ahead. */
const SIDES: Record<Exclude<From, "screen">, readonly [number, number, number]> = {
  front: [0, 0.08, 1], back: [0, 0.08, -1], left: [1, 0.08, 0], right: [-1, 0.08, 0], three_quarter: [0.62, 0.28, 0.78], back_three_quarter: [-0.62, 0.28, -0.78], top: [0, 1, 0.02],
};
/** The parts that have to be in the picture, and how much room they need round them as a share of the body's height. */
const PARTS: Record<Exclude<Close, "whole">, readonly [parts: readonly string[], room: number]> = {
  upper_body: [["pelvis", "head", "hand_l", "hand_r", "lowerarm_l", "lowerarm_r"], 0.13], head: [["head"], 0.15], hand_l: [["hand_l", "middle1_l"], 0.09], hand_r: [["hand_r", "middle1_r"], 0.09],
  legs: [["pelvis", "calf_l", "calf_r", "foot_l", "foot_r"], 0.1], feet: [["foot_l", "foot_r", "toe_l", "toe_r"], 0.07],
};
const LENS = 22;
/** The side of a square on the floor of these pictures, in metres. */
export const SQUARE = 0.25;

export interface Cell {
  readonly frame: number;
  readonly label: string;
  readonly from: Exclude<From, "screen">;
  /** Points to name in the picture, such as joints. */
  readonly dots?: ReadonlyMap<string, Vector3>;
}
export interface LookSet {
  readonly close?: Close;
  /** Height of each picture in pixels. */
  readonly size?: number;
  /** Another animation than the one on the stage. */
  readonly motion?: Motion;
}

/** Everything a picture has to hold, as points about the middle of the body, for one way of looking. */
function framed(points: readonly Vector3[], way: Vector3, right: Vector3, up: Vector3) {
  let [wide, low, high, deep] = [0, Infinity, -Infinity, 0];
  for (const p of points) {
    const [x, y] = [p.dot(right), p.dot(up)];
    wide = Math.max(wide, Math.abs(x));
    low = Math.min(low, y);
    high = Math.max(high, y);
    deep = Math.max(deep, p.dot(way));
  }
  return { wide, low, high, deep };
}

/**
 * One picture with a cell for each frame. The camera goes along with the body over the floor, but not
 * up and down, and keeps its distance, so the cells can be compared.
 */
export function lookSheet(studio: Studio, view: Viewport, cells: readonly Cell[], { close = "whole", size = 360, motion }: LookSet = {}): HTMLCanvasElement {
  const { body, rig } = studio;
  const { source, model } = studio.character;
  const pose = new Pose(rig);
  const poseAt = (frame: number) => (motion ? sampleMotion({ ...motion, loop: false }, frame, pose) : studio.poseAt(frame, pose));
  const { yaw } = standing(body, poseAt(cells[0]!.frame));
  const tall = new Pose(rig).getWorldPos(body.need("head")).y * 1.1;
  const four = body.fourLegged;
  const surface = close === "whole" ? surfaceOf(model, 500) : null;
  const seen = cells.map(({ frame }) => {
    poseAt(frame).applyTo(source);
    model.updateMatrixWorld(true);
    const place = standing(body, pose).place;
    if (surface) return { place, points: surface().map((p) => p.sub(place)) };
    const [parts, room] = PARTS[close as Exclude<Close, "whole">];
    // A close look follows the part itself, wherever it goes.
    const at = parts.flatMap((p) => (body.find(p) >= 0 ? [pose.getWorldPos(body.find(p))] : []));
    const middle = parts.length < 3 ? at.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(at.length) : place;
    const by = room * tall * (four ? 1.4 : 1);
    return { place: middle, points: at.flatMap((p) => [-by, by].flatMap((x) => [-by, by].flatMap((y) => [-by, by].map((z) => p.clone().sub(middle).add(new Vector3(x, y, z)))))) };
  });

  const half = Math.tan((LENS * Math.PI) / 360);
  const ways = new Map<string, { way: Vector3; aim: Vector3; far: number; ratio: number }>();
  for (const from of new Set(cells.map((c) => c.from))) {
    const way = new Vector3(...SIDES[from]).normalize().applyAxisAngle(UP, yaw);
    const right = from === "top" ? new Vector3(1, 0, 0).applyAxisAngle(UP, yaw) : UP.clone().cross(way).normalize();
    const up = way.clone().cross(right);
    const box = framed(cells.flatMap((c, i) => (c.from === from ? seen[i]!.points : [])), way, right, up);
    const [high, wide] = [((box.high - box.low) / 2) * 1.08, box.wide * 1.08];
    ways.set(from, { way, aim: up.clone().multiplyScalar((box.high + box.low) / 2), far: high / half + box.deep, ratio: Math.min(Math.max(wide / high, 0.45), 1.9) });
  }
  // Every cell is as wide as the widest needs, so that they stand in a grid.
  const ratio = Math.max(...[...ways.values()].map((w) => w.ratio));
  const [w, t, line] = [Math.round(size * ratio), size, Math.max(16, Math.round(size * 0.065))];
  // As many side by side as fill the rows and leave the whole about half as wide again as high.
  const poor = (n: number) => { const rows = Math.ceil(cells.length / n); return (2 * (rows * n - cells.length)) / cells.length + Math.abs(Math.log((n * w) / (rows * (t + line)) / 1.5)); };
  const across = Array.from({ length: Math.min(cells.length, Math.max(1, Math.floor(1560 / (w + 4)))) }, (_, i) => i + 1).reduce((a, b) => (poor(b) < poor(a) ? b : a));
  const down = Math.ceil(cells.length / across);
  const sheet = h("canvas", { width: across * (w + 4) - 4, height: down * (t + line + 4) - 4 });
  const ink = sheet.getContext("2d")!;
  ink.fillStyle = "#1e2226";
  ink.fillRect(0, 0, sheet.width, sheet.height);
  ink.textBaseline = "middle";

  const lens = new Photographer(view, w, t);
  const put = view.clearTools();
  // Narrow lines on the floor show a foot that slides. They stay where they are while the camera goes along.
  const squares = new GridHelper(12, 12 / SQUARE, "#626c74", "#626c74");
  view.scene.add(squares);
  try {
    cells.forEach((cell, i) => {
      const { way, aim, far } = ways.get(cell.from)!;
      const { place } = seen[i]!;
      poseAt(cell.frame).applyTo(source);
      view.lightAt(standing(body, pose).place);
      squares.position.set(Math.round(place.x), -0.006, Math.round(place.z));
      const camera = new PerspectiveCamera(LENS, w / t, 0.02, 200);
      const target = place.clone().add(aim);
      camera.up.copy(cell.from === "top" ? new Vector3(0, 0, -1).applyAxisAngle(UP, yaw) : UP);
      camera.position.copy(target).addScaledVector(way, far);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      const [x, y] = [(i % across) * (w + 4), Math.floor(i / across) * (t + line + 4)];
      ink.drawImage(lens.shoot(camera), x, y);
      ink.fillStyle = "#e9ecea";
      ink.textAlign = "left";
      ink.font = `600 ${Math.round(line * 0.72)}px Barlow, sans-serif`;
      ink.fillText(cell.label, x + 6, y + t + line / 2 + 1);
      if (cell.dots) nameDots(ink, cell.dots, camera, x, y, w, t);
    });
  } finally {
    squares.removeFromParent();
    squares.dispose();
    put();
    lens.close();
    view.settle();
    view.redraw();
  }
  return sheet;
}

/** Draws points over a cell with their names beside them, those of its left on one side and of its right on the other. */
function nameDots(ink: CanvasRenderingContext2D, dots: ReadonlyMap<string, Vector3>, camera: PerspectiveCamera, x: number, y: number, w: number, t: number): void {
  const at = [...dots].map(([name, p]) => { const v = p.clone().project(camera); return { name, px: x + ((v.x + 1) / 2) * w, py: y + ((1 - v.y) / 2) * t }; });
  ink.font = `500 ${Math.max(9, Math.round(t * 0.03))}px Barlow, sans-serif`;
  const line = Math.max(10, Math.round(t * 0.034));
  const middle = x + w / 2;
  const names = [true, false].flatMap((left) => {
    // Names on one side never cover each other: each goes below the one before, tied to its point by a line.
    let floor = -Infinity;
    return at.filter((d) => d.px < middle === left).sort((a, b) => a.py - b.py || (left ? a.px - b.px : b.px - a.px)).map((d) => {
      floor = Math.max(d.py, floor + line);
      return { ...d, left, ny: floor, nx: d.px + (left ? -1 : 1) * (floor - d.py > 2 ? 14 : 6) };
    });
  });
  for (const { px, py, nx, ny } of names) {
    ink.strokeStyle = "#f2c14e";
    ink.lineWidth = 1;
    ink.beginPath();
    ink.moveTo(px, py);
    ink.lineTo(nx, ny);
    ink.stroke();
    ink.fillStyle = "#f2c14e";
    ink.strokeStyle = "#1e2226";
    ink.lineWidth = 1.5;
    ink.beginPath();
    ink.arc(px, py, Math.max(2.5, t * 0.008), 0, Math.PI * 2);
    ink.fill();
    ink.stroke();
  }
  for (const { name, left, nx, ny } of names) {
    ink.textAlign = left ? "right" : "left";
    ink.strokeStyle = "#1e2226";
    ink.lineWidth = 3;
    ink.strokeText(name, nx + (left ? -2 : 2), ny);
    ink.fillStyle = "#fff";
    ink.fillText(name, nx + (left ? -2 : 2), ny);
  }
}

/** What the person sees now, without the tools drawn over it. */
export function lookScreen(studio: Studio, view: Viewport, frames: readonly number[], size = 480): HTMLCanvasElement {
  const { frame } = studio;
  const w = Math.round(size * view.ratio);
  const across = Math.min(frames.length, Math.max(1, Math.floor(1560 / w)));
  const sheet = h("canvas", { width: across * w, height: Math.ceil(frames.length / across) * size });
  const ink = sheet.getContext("2d")!;
  const lens = new Photographer(view, w, size);
  const put = view.clearTools(true);
  try {
    frames.forEach((f, i) => {
      studio.seek(f);
      view.drawNow();
      const [x, y] = [(i % across) * w, Math.floor(i / across) * size];
      ink.drawImage(lens.shoot(view.shotCamera(view.ratio, true)), x, y);
      ink.font = "600 20px Barlow, sans-serif";
      ink.fillStyle = "#fff";
      ink.fillText(String(f), x + 8, y + 24);
    });
  } finally {
    put();
    lens.close();
    studio.seek(frame);
  }
  return sheet;
}

/** A camera that goes along with the body and sees it from one side all the way, for videos. */
export function follow(studio: Studio, from: Exclude<From, "screen">): (ratio: number) => PerspectiveCamera {
  const { body } = studio;
  const pose = new Pose(studio.rig);
  const { yaw } = standing(body, studio.poseAt(0, pose));
  const surface = surfaceOf(studio.character.model, 400);
  let [low, high, wide] = [0, 0, 0];
  for (let f = 0; f <= studio.last; f += Math.max(1, Math.floor(studio.last / 12))) {
    studio.poseAt(f, pose).applyTo(studio.character.source);
    const { place } = standing(body, pose);
    for (const p of surface()) { low = Math.min(low, p.y); high = Math.max(high, p.y); wide = Math.max(wide, Math.hypot(p.x - place.x, p.z - place.z)); }
  }
  const way = new Vector3(...SIDES[from]).normalize().applyAxisAngle(UP, yaw);
  return (ratio) => {
    const camera = new PerspectiveCamera(LENS, ratio, 0.05, 200);
    const { place } = standing(body, studio.poseAt(studio.frame, pose));
    const target = place.clone().setY((low + high) / 2);
    const half = Math.tan((LENS * Math.PI) / 360);
    camera.up.copy(from === "top" ? new Vector3(0, 0, -1).applyAxisAngle(UP, yaw) : UP);
    camera.position.copy(target).addScaledVector(way, Math.max((high - low) * 0.56 / half, (wide * 1.1) / half / ratio) + wide);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return camera;
  };
}

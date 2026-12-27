import { type Mesh, type Object3D, Vector3 } from "three";
import type { Motion } from "../core/motion";

export interface SheetPlan {
  readonly frames: readonly number[];
  readonly directions: number;
  /** Width and height of one picture, in pixels. */
  readonly cell: number;
  readonly width: number;
  readonly height: number;
}

/** Largest picture every common game engine and graphics card can load. */
export const MOST_PIXELS = 8192;
const NAMES = ["front", "front_left", "left", "back_left", "back", "back_right", "right", "front_right"];

/** Turn of the character for a direction, going round from facing the camera. */
export const directionAngle = (n: number, of: number): number => (n / of) * Math.PI * 2;
export function directionName(n: number, of: number): string {
  const eighth = (n / of) * 8;
  return Number.isInteger(eighth) ? NAMES[eighth]! : `turn_${Math.round((n / of) * 360)}`;
}

/** One row a direction, one column a frame. A loop leaves out its last frame, which repeats the first. */
export function planSheet(motion: Motion, every: number, directions: number, cell: number): SheetPlan {
  const last = motion.loop && motion.frames > 1 ? motion.frames - 2 : motion.frames - 1;
  const frames = Array.from({ length: Math.floor(last / every) + 1 }, (_, i) => i * every);
  const plan = { frames, directions, cell, width: frames.length * cell, height: directions * cell };
  if (plan.width > MOST_PIXELS || plan.height > MOST_PIXELS)
    throw new Error(`This sheet would be ${plan.width} by ${plan.height} pixels. Keep it within ${MOST_PIXELS}: use fewer frames or a smaller picture.`);
  return plan;
}

export interface Framing {
  /** Side of the square the camera sees, in metres. */
  readonly size: number;
  /** Height on the character's own axis that the camera looks at. */
  readonly lookAt: number;
}

/** A way to read points spread over everything a model shows, where they are now in the world. */
export function surfaceOf(model: Object3D, most = 1500): () => Vector3[] {
  const meshes: Mesh[] = [];
  model.traverseVisible((o) => { if ((o as Mesh).isMesh && (o as Mesh).geometry.getAttribute("position")) meshes.push(o as Mesh); });
  const count = (m: Mesh) => m.geometry.getAttribute("position").count;
  const every = Math.max(1, Math.ceil(meshes.reduce((sum, m) => sum + count(m), 0) / most));
  const points = meshes.flatMap((mesh) => Array.from({ length: Math.ceil(count(mesh) / every) }, (_, n) => ({ mesh, i: n * every })));
  return () => {
    model.updateMatrixWorld(true);
    return points.map(({ mesh, i }) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
  };
}

/** One camera framing that holds these points, given from the character's own axis, turned to every direction. */
export function frameAll(seen: readonly Vector3[], pitch: number, directions: number): Framing {
  let [wide, low, high] = [0, Infinity, -Infinity];
  const [flat, tip] = [Math.cos(pitch), Math.sin(pitch)];
  for (let d = 0; d < directions; d++) {
    const turn = directionAngle(d, directions);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    for (const { x, y, z } of seen) {
      wide = Math.max(wide, Math.abs(x * c - z * s));
      const up = y * flat - (x * s + z * c) * tip;
      low = Math.min(low, up);
      high = Math.max(high, up);
    }
  }
  // The points are spread over the surface, so its very tips can lie a little further out.
  return { size: Math.max(wide * 2, high - low) * 1.05, lookAt: (low + high) / 2 / flat };
}

/** The list of pictures, in the layout most engines and sprite tools import. */
export function sheetJson(plan: SheetPlan, motion: Motion, image: string): string {
  const { frames, directions, cell, width, height } = plan;
  const pause = Math.round((1000 / motion.fps) * (frames.length > 1 ? frames[1]! - frames[0]! : 1));
  const list = Array.from({ length: directions }, (_, d) => frames.map((_f, n) => ({
    filename: `${directionName(d, directions)}_${String(n).padStart(3, "0")}`,
    frame: { x: n * cell, y: d * cell, w: cell, h: cell },
    rotated: false, trimmed: false,
    spriteSourceSize: { x: 0, y: 0, w: cell, h: cell }, sourceSize: { w: cell, h: cell }, duration: pause,
  }))).flat();
  const tags = Array.from({ length: directions }, (_, d) => ({
    name: directionName(d, directions), from: d * frames.length, to: (d + 1) * frames.length - 1, direction: "forward",
  }));
  return JSON.stringify({ frames: list, meta: { app: "Limber", image, format: "RGBA8888", size: { w: width, h: height }, scale: "1", frameTags: tags } }, null, 2);
}

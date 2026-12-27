import { Bone, BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Group, MeshStandardMaterial, Quaternion, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from "three";
import { Humanoid, type Side } from "../core/humanoid";
import { solveLimb } from "../core/ik";
import { type Motion, restMotion, withFrames } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";

/** The build of a four-legged animal. Lengths are in metres, angles in degrees. */
export interface AnimalShape {
  readonly name: string;
  /** Height of the hip joint. */
  readonly hip: number;
  /** Height of the back above the front legs. */
  readonly shoulder: number;
  /** Hip joint to shoulder. */
  readonly length: number;
  /** Half the depth of the body at each place. */
  readonly chest: number;
  readonly belly: number;
  readonly rump: number;
  readonly neck: number;
  readonly neckRise: number;
  readonly head: number;
  readonly headDrop: number;
  /** Length of the muzzle, as a part of a horse's. */
  readonly snout: number;
  readonly ears: number;
  readonly earWide: number;
  readonly tail: number;
  readonly tailRise: number;
  readonly tailThick: number;
  /** Half the width of the leg above the knee. */
  readonly leg: number;
  readonly foot: "paw" | "hoof";
  /** How far the back bends at a gallop. */
  readonly supple: number;
  readonly coat: string;
  readonly dark: string;
}

export const ANIMALS: Record<string, AnimalShape> = {
  horse: { name: "Horse", hip: 1.3, shoulder: 1.55, length: 1.18, chest: 0.36, belly: 0.33, rump: 0.34, neck: 0.78, neckRise: 48, head: 0.6, headDrop: 42, snout: 1, earWide: 1, ears: 0.15, tail: 0.85, tailRise: -62, tailThick: 0.075, leg: 0.1, foot: "hoof", supple: 4, coat: "#9a7455", dark: "#3d3029" },
  deer: { name: "Deer", hip: 0.98, shoulder: 1.05, length: 0.84, chest: 0.21, belly: 0.17, rump: 0.19, neck: 0.5, neckRise: 58, head: 0.32, headDrop: 24, snout: 0.85, earWide: 1.15, ears: 0.17, tail: 0.16, tailRise: -40, tailThick: 0.035, leg: 0.055, foot: "hoof", supple: 9, coat: "#b07e52", dark: "#4a3728" },
  dog: { name: "Dog", hip: 0.55, shoulder: 0.62, length: 0.55, chest: 0.135, belly: 0.095, rump: 0.105, neck: 0.22, neckRise: 45, head: 0.25, headDrop: 12, snout: 0.7, earWide: 1.7, ears: 0.09, tail: 0.36, tailRise: -18, tailThick: 0.022, leg: 0.04, foot: "paw", supple: 13, coat: "#cba774", dark: "#5b4630" },
  cat: { name: "Cat", hip: 0.27, shoulder: 0.28, length: 0.29, chest: 0.062, belly: 0.056, rump: 0.055, neck: 0.075, neckRise: 38, head: 0.1, headDrop: 8, snout: 0.42, earWide: 1.9, ears: 0.045, tail: 0.29, tailRise: 12, tailThick: 0.012, leg: 0.02, foot: "paw", supple: 17, coat: "#94979c", dark: "#54575c" },
  bear: { name: "Bear", hip: 0.92, shoulder: 1.12, length: 1.02, chest: 0.36, belly: 0.37, rump: 0.36, neck: 0.32, neckRise: 14, head: 0.42, headDrop: 14, snout: 0.6, earWide: 2.6, ears: 0.09, tail: 0.1, tailRise: -30, tailThick: 0.04, leg: 0.125, foot: "paw", supple: 8, coat: "#6d5544", dark: "#33281f" },
};

const RAD = Math.PI / 180;
const X = new Vector3(1, 0, 0);
type Weights = readonly (readonly [string, number])[];
interface Ring { at: Vector3; wide: number; deep: number; on: Weights }

/** Where every joint of the animal rests. Left is +X and it faces +Z. The front legs carry an arm's names. */
export function joints(s: AnimalShape): { name: string; parent: string | null; at: Vector3 }[] {
  const list: { name: string; parent: string | null; at: Vector3 }[] = [];
  const add = (name: string, parent: string | null, x: number, y: number, z: number) => { list.push({ name, parent, at: new Vector3(x, y, z) }); };
  const [back, front] = [-s.length / 2, s.length / 2];
  const [y0, y1] = [s.hip * 1.05, s.shoulder * 0.93];
  add("root", null, 0, 0, 0);
  add("pelvis", "root", 0, y0, back);
  [0.28, 0.56, 0.84].forEach((t, n) => add(`spine_0${n + 1}`, n ? `spine_0${n}` : "pelvis", 0, y0 + (y1 - y0) * t, back + s.length * t));
  const rise = s.neckRise * RAD;
  const base = new Vector3(0, s.shoulder * 0.9, front + s.chest * 0.42);
  const up = (t: number) => base.clone().add(new Vector3(0, Math.sin(rise), Math.cos(rise)).multiplyScalar(s.neck * t));
  add("neck_01", "spine_03", ...base.toArray());
  add("neck_02", "neck_01", ...up(0.5).toArray());
  const skull = up(1);
  add("head", "neck_02", ...skull.toArray());
  const drop = s.headDrop * RAD;
  for (const [side, x] of [["l", 1], ["r", -1]] as const) {
    const round = 1 + (1 - s.snout) * 0.75;
    add(`ear_${side}`, "head", x * s.head * 0.15 * round, skull.y + s.head * 0.17 * round * Math.cos(drop), skull.z + s.head * 0.04);
  }
  const tail = new Vector3(0, s.hip * 1.06, back - s.rump * 0.82);
  for (let n = 0; n < 4; n++) {
    add(`tail_0${n + 1}`, n ? `tail_0${n}` : "pelvis", ...tail.toArray());
    // Each length of the tail hangs or lifts a little more than the one before.
    const a = (s.tailRise + (s.tailRise < 0 ? -9 : 9) * n) * RAD;
    tail.add(new Vector3(0, Math.sin(a), -Math.cos(a)).multiplyScalar(s.tail / 4));
  }
  const ankle = s.foot === "hoof" ? 0.105 : 0.05;
  for (const [side, x] of [["l", 1], ["r", -1]] as const) {
    const h = s.hip;
    const hx = x * s.rump * 0.52;
    add(`thigh_${side}`, "pelvis", hx, h, back);
    add(`calf_${side}`, `thigh_${side}`, hx, h * 0.62, back + h * 0.17);
    add(`foot_${side}`, `calf_${side}`, hx, h * 0.32, back - h * 0.12);
    add(`ball_${side}`, `foot_${side}`, hx, h * ankle, back - h * 0.07);
    const f = s.shoulder;
    const fx = x * s.chest * 0.52;
    add(`clavicle_${side}`, "spine_03", fx * 0.75, f * 0.92, front - f * 0.05);
    add(`upperarm_${side}`, `clavicle_${side}`, fx, f * 0.64, front + f * 0.1);
    add(`lowerarm_${side}`, `upperarm_${side}`, fx, f * 0.49, front - f * 0.09);
    add(`hand_${side}`, `lowerarm_${side}`, fx, f * 0.255, front - f * 0.02);
    add(`paw_${side}`, `hand_${side}`, fx, (h * ankle + f * ankle) / 2, front - f * 0.012);
  }
  return list;
}

/** Skins a smooth tube through a row of rings. */
class Skin {
  private readonly pos: number[] = [];
  private readonly faces: number[] = [];
  private readonly joint: number[] = [];
  private readonly weight: number[] = [];
  constructor(private readonly order: ReadonlyMap<string, number>) {}

  private point(p: Vector3, on: ReadonlyMap<string, number>): number {
    p.toArray(this.pos, this.pos.length);
    const top = [...on].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((n, [, w]) => n + w, 0);
    for (let k = 0; k < 4; k++) {
      this.joint.push(top[k] ? this.order.get(top[k][0])! : 0);
      this.weight.push(top[k] ? top[k][1] / sum : 0);
    }
    return this.pos.length / 3 - 1;
  }

  tube(rings: readonly Ring[], around = 14, between = 5): this {
    const line = new CatmullRomCurve3(rings.map((r) => r.at), false, "centripetal");
    const steps = (rings.length - 1) * between;
    const rows: number[][] = [];
    const row = (at: Vector3, along: Vector3, wide: number, deep: number, on: ReadonlyMap<string, number>) => {
      const side = X.clone().addScaledVector(along, -X.dot(along)).normalize();
      const up = along.clone().cross(side);
      rows.push(Array.from({ length: around }, (_, a) => {
        const turn = (a / around) * Math.PI * 2;
        return this.point(at.clone().addScaledVector(side, Math.cos(turn) * wide).addScaledVector(up, Math.sin(turn) * deep), on);
      }));
    };
    const tips: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const n = Math.min(Math.floor(i / between), rings.length - 2);
      const t = i / between - n;
      const ease = t * t * (3 - 2 * t);
      const [a, b] = [rings[n]!, rings[n + 1]!];
      const on = new Map<string, number>();
      for (const [name, w] of a.on) on.set(name, w * (1 - t));
      for (const [name, w] of b.on) on.set(name, (on.get(name) ?? 0) + w * t);
      const u = i / steps;
      const [at, along] = [line.getPoint(u), line.getTangent(u)];
      const [wide, deep] = [a.wide + (b.wide - a.wide) * ease, a.deep + (b.deep - a.deep) * ease];
      const round = Math.min(wide, deep);
      const cap = (sign: 1 | -1) => [0.55, 0.85].map((k) => () => row(at.clone().addScaledVector(along, sign * round * k * 0.62), along, wide * Math.sqrt(1 - k * k), deep * Math.sqrt(1 - k * k), on));
      const tip = (sign: 1 | -1) => tips.push(this.point(at.clone().addScaledVector(along, sign * round * 0.62), on));
      if (i === 0) { tip(-1); for (const c of cap(-1).reverse()) c(); }
      row(at, along, wide, deep, on);
      if (i === steps) { for (const c of cap(1)) c(); tip(1); }
    }
    for (let r = 0; r + 1 < rows.length; r++)
      for (let a = 0; a < around; a++) {
        const [p, q] = [rows[r]!, rows[r + 1]!];
        const b = (a + 1) % around;
        this.faces.push(p[a]!, p[b]!, q[a]!, p[b]!, q[b]!, q[a]!);
      }
    for (let a = 0; a < around; a++) {
      const b = (a + 1) % around;
      this.faces.push(tips[0]!, rows[0]![b]!, rows[0]![a]!, tips[1]!, rows.at(-1)![a]!, rows.at(-1)![b]!);
    }
    return this;
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("skinIndex", new Uint16BufferAttribute(this.joint, 4));
    g.setAttribute("skinWeight", new Float32BufferAttribute(this.weight, 4));
    g.setIndex(this.faces);
    g.computeVertexNormals();
    return g;
  }
}

/** Builds the animal: a skeleton, and a smooth body that bends with it. */
export function buildAnimal(s: AnimalShape): Group {
  const list = joints(s);
  const at = new Map(list.map((j) => [j.name, j.at]));
  const bones = new Map<string, Bone>();
  for (const j of list) {
    const bone = new Bone();
    bone.name = j.name;
    bone.position.copy(j.at);
    if (j.parent) {
      bone.position.sub(at.get(j.parent)!);
      bones.get(j.parent)!.add(bone);
    }
    bones.set(j.name, bone);
  }
  const order = new Map(list.map((j, i) => [j.name, i]));
  const p = (name: string, x = 0, y = 0, z = 0) => at.get(name)!.clone().add(new Vector3(x, y, z));
  const ring = (where: Vector3, wide: number, deep: number, ...on: [string, number][]): Ring => ({ at: where, wide, deep, on });
  const mid = (a: string, b: string, t = 0.5) => p(a).lerp(p(b), t);

  const coat = new Skin(order);
  const dark = new Skin(order);
  const [y0, y1] = [s.hip * 1.12, s.shoulder * 0.98];
  // The back keeps its line and the belly below it takes the depth.
  const body = (t: number, half: number, wide: number, ...on: [string, number][]) => ring(new Vector3(0, y0 + (y1 - y0) * t - half, (t - 0.5) * s.length), wide, half, ...on);
  coat.tube([
    ring(new Vector3(0, y0 - s.rump * 0.95, -s.length / 2 - s.rump * 0.62), s.rump * 0.5, s.rump * 0.62, ["pelvis", 1]),
    body(0, s.rump, s.rump * 0.82, ["pelvis", 1]),
    body(0.28, (s.rump + s.belly) / 2, s.belly * 0.82, ["pelvis", 0.45], ["spine_01", 0.55]),
    body(0.56, s.belly, s.belly * 0.86, ["spine_01", 0.45], ["spine_02", 0.55]),
    body(0.84, s.chest, s.chest * 0.78, ["spine_02", 0.3], ["spine_03", 0.7]),
    body(1.04, s.chest * 0.96, s.chest * 0.72, ["spine_03", 1]),
    ring(new Vector3(0, y1 - s.chest * 1.02, s.length / 2 + s.chest * 0.62), s.chest * 0.46, s.chest * 0.56, ["spine_03", 1]),
  ], 20, 5);

  const drop = s.headDrop * RAD;
  const along = new Vector3(0, -Math.sin(drop), Math.cos(drop));
  const face = (t: number, lift = 0) => p("head").addScaledVector(along, s.head * t).add(new Vector3(0, lift * s.head, 0));
  coat.tube([
    ring(p("neck_01", 0, -s.chest * 0.34, -s.chest * 0.5), s.chest * 0.5, s.chest * 0.66, ["spine_03", 1]),
    ring(p("neck_01"), s.chest * 0.44, s.chest * 0.56, ["spine_03", 0.4], ["neck_01", 0.6]),
    ring(p("neck_02"), Math.max(s.chest * 0.3, s.head * 0.17), Math.max(s.chest * 0.38, s.head * 0.2), ["neck_01", 0.5], ["neck_02", 0.5]),
    ring(p("head"), s.head * 0.17, s.head * 0.2, ["neck_02", 0.4], ["head", 0.6]),
  ], 16, 5);
  // A short muzzle goes with a rounder, wider skull.
  const skull = 1 + (1 - s.snout) * 0.75;
  const nose = (t: number) => face(0.2 * skull + t * s.snout, -0.02 - 0.05 * (1 - s.snout));
  const thin = 1 - (1 - s.snout) * 0.25;
  coat.tube([
    ring(face(-0.06 * skull), s.head * 0.15 * skull, s.head * 0.18 * skull, ["head", 1]),
    ring(face(0.14 * skull), s.head * 0.225 * skull, s.head * 0.235 * skull, ["head", 1]),
    ring(nose(0.22), s.head * 0.16 * (s.snout < 1 ? thin : 1), s.head * 0.18 * thin, ["head", 1]),
    ring(nose(0.52), s.head * 0.115 * thin, s.head * 0.125 * thin, ["head", 1]),
  ], 16, 5);
  // The dark nose: a whole muzzle end on hoofed animals, a button on the others.
  if (s.foot === "hoof") dark.tube([ring(nose(0.5), s.head * 0.119 * thin, s.head * 0.129 * thin, ["head", 1]), ring(nose(0.66), s.head * 0.1 * thin, s.head * 0.11 * thin, ["head", 1])], 16, 3);
  else dark.tube([ring(nose(0.54).add(new Vector3(0, s.head * 0.05, 0)), s.head * 0.055, s.head * 0.045, ["head", 1]), ring(nose(0.6).add(new Vector3(0, s.head * 0.05, 0)), s.head * 0.05, s.head * 0.04, ["head", 1])], 10, 2);
  for (const [side, x] of [["l", 1], ["r", -1]] as const) {
    const e = `ear_${side}`;
    coat.tube([
      ring(p(e, 0, -s.ears * 0.2), s.ears * 0.2 * s.earWide, s.ears * 0.14, [e, 1]),
      ring(p(e, x * s.ears * 0.1, s.ears * 0.42, 0), s.ears * 0.21 * s.earWide, s.ears * 0.1, [e, 1]),
      ring(p(e, x * s.ears * 0.2, s.ears * (s.earWide > 2 ? 0.75 : 1), s.ears * 0.05), s.ears * (s.earWide > 2 ? 0.3 : 0.05), s.ears * 0.04, [e, 1]),
    ], 10, 4);
    const eye = (t: number) => face(t * skull, 0.085 * skull).setX(x * s.head * 0.18 * skull);
    dark.tube([ring(eye(0.24), s.head * 0.022 * skull, s.head * 0.026 * skull, ["head", 1]), ring(eye(0.27), s.head * 0.022 * skull, s.head * 0.026 * skull, ["head", 1])], 8, 1);

    const [thigh, calf, foot, ball] = ["thigh", "calf", "foot", "ball"].map((n) => `${n}_${side}`) as [string, string, string, string];
    coat.tube([
      ring(p(thigh, -x * s.rump * 0.08, s.rump * 0.12), s.rump * 0.42, s.rump * 0.66, ["pelvis", 0.6], [thigh, 0.4]),
      ring(mid(thigh, calf, 0.45), s.leg * 1.25, s.leg * 1.95, [thigh, 1]),
      ring(p(calf), s.leg * 0.92, s.leg * 1.25, [thigh, 0.5], [calf, 0.5]),
      ring(mid(calf, foot), s.leg * 0.68, s.leg * 0.86, [calf, 1]),
      ring(p(foot), s.leg * 0.5, s.leg * 0.66, [calf, 0.5], [foot, 0.5]),
      ring(mid(foot, ball), s.leg * 0.42, s.leg * 0.46, [foot, 1]),
      ring(p(ball), s.leg * 0.48, s.leg * 0.52, [foot, 0.5], [ball, 0.5]),
    ], 14, 4);
    const [blade, upper, lower, hand, paw] = ["clavicle", "upperarm", "lowerarm", "hand", "paw"].map((n) => `${n}_${side}`) as [string, string, string, string, string];
    coat.tube([
      ring(p(blade, 0, -s.chest * 0.15), s.chest * 0.2, s.chest * 0.42, ["spine_03", 0.5], [blade, 0.5]),
      ring(mid(blade, upper, 0.75), s.chest * 0.3, s.chest * 0.44, [blade, 0.8], [upper, 0.2]),
      ring(mid(upper, lower, 0.6), s.leg * 1.05, s.leg * 1.5, [upper, 1]),
      ring(p(lower), s.leg * 0.84, s.leg * 1.05, [upper, 0.5], [lower, 0.5]),
      ring(mid(lower, hand), s.leg * 0.62, s.leg * 0.7, [lower, 1]),
      ring(p(hand), s.leg * 0.54, s.leg * 0.56, [lower, 0.5], [hand, 0.5]),
      ring(mid(hand, paw), s.leg * 0.43, s.leg * 0.45, [hand, 1]),
      ring(p(paw), s.leg * 0.5, s.leg * 0.54, [hand, 0.5], [paw, 0.5]),
    ], 14, 4);
    for (const [end, tall] of [[ball, s.hip], [paw, s.shoulder]] as const) {
      const high = at.get(end)!.y;
      if (s.foot === "hoof") dark.tube([
        ring(p(end, 0, -high * 0.3, tall * 0.004), s.leg * 0.5, s.leg * 0.54, [end, 1]),
        ring(p(end, 0, -high * 0.62, tall * 0.02), s.leg * 0.56, s.leg * 0.66, [end, 1]),
        ring(p(end, 0, -high + s.leg * 0.36, tall * 0.03), s.leg * 0.66, s.leg * 0.84, [end, 1]),
      ], 14, 3);
      else dark.tube([
        ring(p(end, 0, -high * 0.28, -tall * 0.018), s.leg * 0.56, high * 0.66, [end, 1]),
        ring(p(end, 0, -high * 0.3, tall * 0.03), s.leg * 0.74, high * 0.68, [end, 1]),
        ring(p(end, 0, -high * 0.48, tall * 0.075), s.leg * 0.6, high * 0.5, [end, 1]),
      ], 14, 4);
    }
  }
  const [t1, t2, t3, t4] = [1, 2, 3, 4].map((n) => `tail_0${n}`) as [string, string, string, string];
  const thick = s.tailThick;
  const bushy = s.tailRise < -50 ? 1.35 : 0.9;
  (s.tailRise < -50 ? dark : coat).tube([
    ring(p(t1, 0, 0, s.rump * 0.25), thick, thick, ["pelvis", 0.7], [t1, 0.3]),
    ring(p(t2), thick * bushy, thick * bushy, [t1, 0.5], [t2, 0.5]),
    ring(p(t3), thick * bushy, thick * bushy, [t2, 0.5], [t3, 0.5]),
    ring(p(t4), thick * bushy * 0.8, thick * bushy * 0.8, [t3, 0.5], [t4, 0.5]),
    ring(p(t4).multiplyScalar(2).sub(p(t3)), thick * 0.3, thick * 0.3, [t4, 1]),
  ], 12, 4);

  const model = new Group();
  model.name = s.name;
  const top = bones.get("root")!;
  model.add(top);
  model.updateMatrixWorld(true);
  const skeleton = new Skeleton(list.map((j) => bones.get(j.name)!));
  for (const [name, skin, color] of [["Coat", coat, s.coat], ["Dark", dark, s.dark]] as const) {
    const mesh = new SkinnedMesh(skin.geometry(), new MeshStandardMaterial({ name, color, roughness: 0.85 }));
    mesh.name = name;
    model.add(mesh);
    mesh.bind(skeleton);
  }
  return model;
}

type Foot = "lh" | "lf" | "rh" | "rf";
interface Gait {
  readonly name: string;
  /** When each foot lands, as a part of the whole stride. */
  readonly lands: Readonly<Record<Foot, number>>;
  /** Part of the stride a foot spends on the floor. */
  readonly down: number;
  /** How far a foot sweeps back while down, in hip heights. */
  readonly sweep: number;
  /** Length of a stride, in the time a pendulum as long as the leg takes over one radian. */
  readonly time: number;
  readonly lift: number;
  readonly bounce: number;
  readonly bounces: 1 | 2;
  /** When the body is highest. */
  readonly high: number;
  readonly pitch: number;
  /** When the front is highest: while the hind feet carry. */
  readonly rear: number;
  /** Part of the animal's suppleness used, and when the back is most rounded. */
  readonly flex: number;
  readonly sway: number;
  readonly nod: number;
  readonly narrow: number;
  readonly tail: number;
}

export const GAITS = {
  stand: { name: "Stand", lands: { lh: 0, lf: 0, rh: 0, rf: 0 }, down: 1, sweep: 0, time: 11, lift: 0, bounce: 0.004, bounces: 1, high: 0.5, pitch: 0, rear: 0, flex: 0, sway: 0, nod: 1.5, narrow: 0, tail: 0 },
  walk: { name: "Walk", lands: { lh: 0, lf: 0.25, rh: 0.5, rf: 0.75 }, down: 0.64, sweep: 0.72, time: 3, lift: 0.1, bounce: 0.009, bounces: 2, high: 0.32, pitch: 0, rear: 0, flex: 0, sway: 1, nod: 4, narrow: 0.1, tail: 0 },
  pace: { name: "Pace", lands: { lh: 0, lf: 0.03, rh: 0.5, rf: 0.53 }, down: 0.46, sweep: 0.7, time: 2.1, lift: 0.13, bounce: 0.018, bounces: 2, high: 0.48, pitch: 0, rear: 0, flex: 0, sway: 1.4, nod: 1.5, narrow: 0.25, tail: 14 },
  trot: { name: "Trot", lands: { lh: 0, lf: 0.5, rh: 0.5, rf: 0 }, down: 0.44, sweep: 0.72, time: 2, lift: 0.17, bounce: 0.026, bounces: 2, high: 0.47, pitch: 0, rear: 0, flex: 0, sway: 0.5, nod: 1.5, narrow: 0.25, tail: 18 },
  canter: { name: "Canter", lands: { lh: 0.28, lf: 0.53, rh: 0, rf: 0.29 }, down: 0.37, sweep: 0.82, time: 1.65, lift: 0.2, bounce: 0.045, bounces: 1, high: 0.99, pitch: 5, rear: 0.2, flex: 0.45, sway: 0.2, nod: 5, narrow: 0.3, tail: 26 },
  gallop: { name: "Gallop", lands: { lh: 0.1, lf: 0.56, rh: 0, rf: 0.45 }, down: 0.26, sweep: 0.92, time: 1.32, lift: 0.24, bounce: 0.045, bounces: 1, high: 0.92, pitch: 5, rear: 0.12, flex: 1, sway: 0, nod: 5, narrow: 0.35, tail: 40 },
  bound: { name: "Bound", lands: { lh: 0.02, lf: 0.5, rh: 0, rf: 0.48 }, down: 0.28, sweep: 0.85, time: 1.6, lift: 0.24, bounce: 0.07, bounces: 1, high: 0.9, pitch: 9, rear: 0.12, flex: 1.1, sway: 0, nod: 4, narrow: 0.3, tail: 30 },
} as const satisfies Record<string, Gait>;
export type GaitId = keyof typeof GAITS;

export interface GaitSettings {
  readonly gait: GaitId;
  /** Each of these is a share of what is natural for the gait: 1 leaves it alone. */
  readonly stride: number;
  readonly tempo: number;
  readonly lift: number;
  readonly bounce: number;
  readonly sway: number;
  /** 0 stands tall, 1 creeps. */
  readonly crouch: number;
  /** Degrees the head and tail are raised. */
  readonly head: number;
  readonly tail: number;
  /** Off: it moves on the spot, as games expect. */
  readonly travel: boolean;
  readonly strides: number;
}
export const NATURAL: GaitSettings = { gait: "walk", stride: 1, tempo: 1, lift: 1, bounce: 1, sway: 1, crouch: 0, head: 0, tail: 0, travel: false, strides: 1 };

export interface GaitResult {
  readonly motion: Motion;
  /** Metres a second over the ground that keep the feet from sliding. */
  readonly speed: number;
}

const TAU = Math.PI * 2;
const part = (v: number) => ((v % 1) + 1) % 1;
const about = (x: number, y = 0, z = 0) => {
  const q = new Quaternion().setFromAxisAngle(X, x * RAD);
  if (y) q.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), y * RAD));
  if (z) q.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), z * RAD));
  return q;
};

/** The end joint of each leg: the one the toes or hoof turn on. */
export const pawOf = (rig: Rig, foot: Foot): number => rig.need(`${foot[1] === "h" ? "ball" : "paw"}_${foot[0]}`);
export const FEET: readonly Foot[] = ["lh", "rh", "lf", "rf"];
export const FOOT_NAMES: Record<Foot, string> = { lh: "Left hind", rh: "Right hind", lf: "Left front", rf: "Right front" };

/** Makes one gait, worked out from when each foot lands. Feet on the floor stay where they are put. */
export function gaitMotion(rig: Rig, shape: AnimalShape, set: GaitSettings): GaitResult {
  const fps = 30;
  const gait: Gait = GAITS[set.gait];
  const body = new Humanoid(rig);
  const rest = new Pose(rig);
  const tall = shape.hip;
  const frames = Math.max(8, Math.round((gait.time * Math.sqrt(tall / 9.81) * fps) / set.tempo));
  const seconds = frames / fps;
  const span = (a: number, b: number) => rest.getWorldPos(a).distanceTo(rest.getWorldPos(b));

  const legs = FEET.map((foot) => {
    const side = foot[0] as Side;
    const hind = foot[1] === "h";
    const limb = hind ? body.leg(side) : body.arm(side);
    const paw = pawOf(rig, foot);
    const spot = rest.getWorldPos(paw);
    const shin = rest.getWorldPos(limb.end).sub(spot);
    return { foot, side, hind, limb, paw, spot, shin, reach: 0.985 * (span(limb.upper, limb.lower) + span(limb.lower, limb.end)) };
  });
  const toe = shape.foot === "hoof" ? 0.055 * tall : 0.1 * tall;
  const [pelvis, neck, neck2, head] = [body.need("pelvis"), rig.need("neck_01"), rig.need("neck_02"), body.need("head")];
  const tails = [1, 2, 3, 4].map((n) => rig.need(`tail_0${n}`));
  const flex = gait.flex * shape.supple * Math.min(set.stride, 1.3);
  const wave = (p: number, times: number, top: number) => Math.cos(TAU * times * (p - top));

  /** One frame. Returns how far short of the floor the worst standing foot falls. */
  const frame = (pose: Pose, p: number, sweep: number, z: number): number => {
    pose.reset();
    if (z) pose.setWorldPos(0, new Vector3(0, 0, z));
    const up = wave(p, gait.bounces, gait.high) * gait.bounce * tall * set.bounce;
    const nose = gait.pitch * set.bounce * wave(p, 1, gait.rear);
    const round = flex * wave(p, 1, gait.high);
    const [hipYaw, chestYaw] = [wave(p, 1, gait.lands.lh), wave(p, 1, gait.lands.lf)].map((v) => -4 * v * gait.sway * set.sway) as [number, number];
    const roll = 2.6 * gait.sway * set.sway * Math.sin(TAU * (p - gait.lands.lh));
    const low = set.crouch * 0.2 * tall;
    const at = rest.getWorldPos(pelvis);
    at.y += up - low - (Math.sin(nose * RAD) * shape.length) / 2 + Math.sin(round * RAD) * shape.length * 0.18;
    at.z += z;
    pose.setWorldRot(pelvis, about(-nose - round, hipYaw, roll));
    pose.setWorldPos(pelvis, at);
    body.spine.forEach((b, n) => {
      const t = (n + 1) / body.spine.length;
      pose.setWorldRot(b, about(-nose + round * (2 * t - 1), hipYaw + (chestYaw - hipYaw) * t, roll * (1 - 2 * t)));
    });
    const nod = gait.nod * set.bounce * wave(p, gait.bounces, gait.bounces === 1 ? 0.6 : gait.high + 0.12);
    const lower = set.crouch * 34 - set.head;
    pose.setWorldRot(neck, about(-nose * 0.35 + nod * 0.6 + lower * 0.6, chestYaw * 0.5));
    pose.setWorldRot(neck2, about(nod * 0.8 + lower * 0.8, chestYaw * 0.2));
    pose.setWorldRot(head, about(nod * 0.35 + lower * 0.25));
    tails.forEach((b, n) => {
      const later = p - 0.11 * (n + 1);
      const raise = gait.tail + set.tail;
      const swing = (set.gait === "stand" ? 7 : 5 + 4 * gait.sway) * set.sway * (0.5 + n * 0.45);
      pose.setWorldRot(b, about(raise * (1 - n * 0.12) + 2.5 * gait.bounce * 30 * wave(later, gait.bounces, gait.high), swing * Math.sin(TAU * later)));
    });

    let worst = 0;
    for (const leg of legs) {
      const { limb, paw, spot, shin, hind, reach } = leg;
      const phase = part(p - gait.lands[leg.foot]);
      const standing = phase <= gait.down;
      const s = phase / gait.down;
      const u = standing ? 0 : (phase - gait.down) / (1 - gait.down);
      let ahead: number;
      if (standing) ahead = sweep * (0.5 - s);
      else {
        // Off the floor it swings forward, leaving and landing with some of the speed of the ground.
        const start = -Math.min(0.75, (0.45 * (1 - gait.down)) / gait.down) * sweep;
        const [u2, u3] = [u * u, u * u * u];
        ahead = (2 * u3 - 3 * u2 + 1) * -0.5 * sweep + (u3 - 2 * u2 + u) * start + (3 * u2 - 2 * u3) * 0.5 * sweep + (u3 - u2) * start;
      }
      const air = standing ? 0 : Math.sin(Math.PI * u);
      const target = spot.clone();
      target.x *= 1 - gait.narrow;
      target.z += ahead + z;
      target.y += air * gait.lift * tall * set.lift * (hind ? 0.85 : 1.1);

      // The toes stay flat until the foot leaves, then trail, then reach for the floor.
      const curl = standing ? 0 : (hind ? 62 : 78) * air * (1 - u) * 1.5 - 10 * Math.sin(Math.PI * u) * u;
      const turn = about(curl);
      for (const sole of [new Vector3(0, -spot.y, toe), new Vector3(0, -spot.y, -toe * 0.25)]) target.y = Math.max(target.y, -sole.applyQuaternion(turn).y);

      if (!hind) {
        const blade = body.find(`clavicle_${leg.side}`);
        pose.setWorldRot(blade, pose.getWorldRot(blade).premultiply(about(-(ahead / tall) * 44)));
      }
      const hip = pose.getWorldPos(limb.upper);
      let tilt = (-Math.atan2(target.z - hip.z, tall) / RAD) * 0.62 + (standing ? 0 : air * (hind ? 34 * (1 - u) : 62 * (1 - u * 0.55)));
      const ankle = () => shin.clone().applyQuaternion(about(tilt)).add(target);
      // When the leg is stretched, the heel comes up to give it length.
      for (let k = 0; k < 14 && ankle().distanceTo(hip) > reach; k++) tilt += target.z < hip.z ? 3.5 : -3.5;
      const knee = pose.getWorldPos(limb.lower).add(new Vector3(0, 0, hind ? tall : -tall));
      solveLimb(pose, limb, ankle(), knee, about(tilt));
      pose.setWorldRot(paw, turn);
      if (standing) { const miss = pose.getWorldPos(paw).distanceTo(target); if (miss > worst && miss > 0.0015 * tall) (globalThis as Record<string, unknown>).worstLeg = `${leg.foot}@${(ahead / tall).toFixed(2)}`; worst = Math.max(worst, miss); }
    }
    return worst;
  };

  // A stride too long for these legs is shortened until every foot can stay down.
  let sweep = gait.sweep * tall * set.stride;
  const trial = new Pose(rig);
  const slips = () => Math.max(...Array.from({ length: frames }, (_, f) => frame(trial, f / frames, sweep, 0)));
  for (let k = 0; k < 24 && slips() > 0.0015 * tall; k++) sweep *= 0.95;

  const speed = sweep / (gait.down * seconds);
  const strides = Math.max(1, Math.round(set.strides));
  const poses = Array.from({ length: frames * strides + 1 }, (_, f) => {
    const pose = new Pose(rig);
    frame(pose, (f % frames) / frames, sweep, set.travel ? (speed * f) / fps : 0);
    return pose;
  });
  const like = restMotion(rig, `${shape.name} ${gait.name.toLowerCase()}`, 1, fps, !set.travel);
  return { motion: withFrames(like, poses), speed };
}

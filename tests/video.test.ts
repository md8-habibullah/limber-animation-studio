import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FACE, shapeAt } from "../src/core/face";
import { Humanoid } from "../src/core/humanoid";
import { type Motion, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { doubtsOf, evenOut, moveLike, READ_SET, type Seen, type SeenFrame } from "../src/labs/mocap";
import { loadLibrary } from "./load";

const library = loadLibrary();
const { rig } = library;
const body = new Humanoid(rig);

/** What a perfect reader would see of an animation: the body points of a person, from a camera in front. */
function seenOf(motion: Motion, o: { yaw?: number; shake?: number; away?: number } = {}): Seen {
  const pose = new Pose(rig);
  let seed = 7;
  const chance = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const frames = Array.from({ length: motion.frames }, (_, f): SeenFrame => {
    sampleMotion({ ...motion, loop: false }, f, pose);
    const at = (name: string) => pose.getWorldPos(body.need(name));
    const list: Vector3[] = Array.from({ length: 33 }, () => new Vector3());
    const head = body.need("head");
    const inHead = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(pose.getWorldRot(head).multiply(new Pose(rig).getWorldRot(head).invert())).add(pose.getWorldPos(head));
    for (let i = 0; i < 11; i++) list[i] = inHead(0, 0.08, 0.12);
    list[2] = inHead(0.03, 0.1, 0.1); list[5] = inHead(-0.03, 0.1, 0.1);
    list[7] = inHead(0.075, 0.098, 0); list[8] = inHead(-0.075, 0.098, 0);
    (["l", "r"] as const).forEach((s, n) => {
      list[11 + n] = at(`upperarm_${s}`); list[13 + n] = at(`lowerarm_${s}`); list[15 + n] = at(`hand_${s}`);
      list[17 + n] = at(`pinky1_${s}`); list[19 + n] = at(`index1_${s}`); list[21 + n] = at(`thumb1_${s}`);
      list[23 + n] = at(`thigh_${s}`); list[25 + n] = at(`calf_${s}`); list[27 + n] = at(`foot_${s}`);
      const toe = at(`toe_${s}`);
      const heel = at(`foot_${s}`).lerp(toe, -0.4);
      list[31 + n] = toe; list[29 + n] = heel;
    });
    const spun = list.map((p) => p.clone().applyAxisAngle(new Vector3(0, 1, 0), o.yaw ?? 0));
    const hips = spun[23]!.clone().add(spun[24]!).multiplyScalar(0.5);
    const room = Float32Array.from(spun.flatMap((p) => p.clone().sub(hips).toArray().map((v) => v + chance() * (o.shake ?? 0))));
    // A camera one metre up, that shows one metre at a distance of 1.2.
    const flat = Float32Array.from(spun.flatMap((p) => { const near = 1.2 / ((o.away ?? 5) - p.z); return [0.9 + p.x * near, 0.5 + (p.y - 1) * near]; }));
    return { body: { room, flat, sure: new Float32Array(33).fill(1) }, hands: { l: null, r: null }, face: null, head: null };
  });
  return { fps: motion.fps, wide: 1.8, frames };
}
/** How far joints are off on average, in metres, seen from the hips. */
function off(a: Motion, b: Motion, names: readonly string[]): number {
  const [x, y] = [new Pose(rig), new Pose(rig)];
  let sum = 0;
  for (let f = 0; f < a.frames; f++) {
    sampleMotion({ ...a, loop: false }, f, x);
    sampleMotion({ ...b, loop: false }, f, y);
    const [p, q] = [x, y].map((o) => o.getWorldPos(body.need("pelvis")));
    for (const n of names) sum += x.getWorldPos(body.need(n)).sub(p!).distanceTo(y.getWorldPos(body.need(n)).sub(q!));
  }
  return sum / a.frames / names.length;
}
const LIMBS = ["head", "hand_l", "hand_r", "lowerarm_l", "lowerarm_r", "foot_l", "foot_r", "calf_l", "calf_r"];
const plain = { ...READ_SET, front: false, feet: false };

describe("movement read from a video", () => {
  it.each(["Walk_Loop", "Punch_Cross", "Idle_Loop", "Dance_Loop", "Roll"])("does what the person did: %s", (id) => {
    const was = library.read(id);
    const { motion, doubts } = moveLike(rig, seenOf(was), plain, id);
    expect(motion.frames).toBe(was.frames);
    expect(off(was, motion, LIMBS)).toBeLessThan(0.05);
    expect(doubts).toEqual([]);
  });
  it("keeps calm when the points tremble", () => {
    const was = library.read("Walk_Loop");
    const { motion } = moveLike(rig, seenOf(was, { shake: 0.04 }), plain, "");
    expect(off(was, motion, LIMBS)).toBeLessThan(0.07);
  });
  it("walks as far as the person walked, and begins facing forward", () => {
    const was = library.read("Walk_Loop");
    const { motion } = moveLike(rig, seenOf(was, { yaw: 0.9 }), READ_SET, "");
    const [a, b] = [was, motion].map((m) => { const p = new Pose(rig); const at = (f: number) => sampleMotion({ ...m, loop: false }, f, p).getWorldPos(body.need("pelvis")); return at(m.frames - 1).sub(at(0)); }) as [Vector3, Vector3];
    expect(b.distanceTo(a)).toBeLessThan(0.25);
  });
  it("stays on the spot when asked to", () => {
    const { motion } = moveLike(rig, seenOf(library.read("Walk_Loop")), { ...plain, spot: true }, "");
    const p = new Pose(rig);
    const at = (f: number) => sampleMotion({ ...motion, loop: false }, f, p).getWorldPos(body.need("pelvis"));
    expect(Math.hypot(at(motion.frames - 1).x - at(0).x, at(motion.frames - 1).z - at(0).z)).toBeLessThan(0.02);
  });
  it("carries the face over, and bridges pictures in which it was not seen", () => {
    const seen = seenOf(library.read("Idle_Loop"));
    const smile = Float32Array.from(FACE, (n) => (n === "mouthSmileLeft" ? 0.8 : 0));
    const frames = seen.frames.map((f, i) => ({ ...f, face: i % 7 === 3 ? null : smile }));
    const { motion } = moveLike(rig, { ...seen, frames }, READ_SET, "");
    expect(sampleMotion(motion, 10, new Pose(rig)).face[shapeAt("mouthSmileLeft")]).toBeCloseTo(0.8, 1);
  });
  it("says where something was hidden, and when nobody is there", () => {
    const seen = seenOf(library.read("Walk_Loop"));
    const frames = seen.frames.map((f, i) => (i < 8 || i > 20 ? f : { ...f, body: { ...f.body!, sure: f.body!.sure.map((v, k) => (k === 15 ? 0.1 : v)) } }));
    expect(doubtsOf(frames, 30)).toEqual([{ from: 8, to: 20, what: "The left arm was hidden" }]);
    expect(() => moveLike(rig, { ...seen, frames: seen.frames.map((f) => ({ ...f, body: null })) }, READ_SET, "")).toThrow("No person was found");
  });
  it("evens out single jumps without softening the rest", () => {
    const line = Float32Array.from({ length: 30 }, (_, f) => f * 0.01);
    line[12] = 3;
    const even = evenOut(line, 1, new Float32Array(30).fill(1), 1);
    expect(even[12]).toBeCloseTo(0.12, 2);
    expect(even[20]).toBeCloseTo(0.2, 2);
  });
});

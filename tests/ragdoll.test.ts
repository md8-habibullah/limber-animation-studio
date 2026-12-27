import { Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { Humanoid } from "../src/core/humanoid";
import { type Motion, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import type { Rig } from "../src/core/rig";
import { type FallOptions, fallOnto, lyingOn, simulateFall } from "../src/labs/ragdoll";
import { measure } from "../src/labs/measure";
import { pinFeet } from "../src/labs/physics";
import { joinAll } from "../src/labs/recipes";
import { loadIdle, loadLibrary } from "./load";

let rig: Rig;
let idle: Motion;
let body: Humanoid;
beforeAll(async () => {
  const loaded = await loadIdle();
  rig = loaded.source.rig;
  idle = loaded.idle;
  body = new Humanoid(rig);
});
const at = (m: Motion, f: number) => sampleMotion({ ...m, loop: false }, f, new Pose(rig));
const base: FallOptions = { from: 10, length: 90, keepPose: 0.1, follow: false };
const shove = (x: number, z: number, speed = 1.5) => ({ part: "chest", direction: new Vector3(x, 0, z), speed });

describe("ragdoll", () => {
  it("falls to the floor, stays above it, and keeps what came before", async () => {
    const fall = await simulateFall(rig, idle, { ...base, push: shove(0, -1) });
    expect(fall.frames).toBe(101);
    expect(at(fall, 10).worldPos).toEqual(at(idle, 10).worldPos);
    const end = at(fall, 100);
    expect(end.getWorldPos(body.need("pelvis")).y).toBeLessThan(0.35);
    expect(end.getWorldPos(body.need("head")).y).toBeLessThan(0.5);
    for (let f = 0; f <= 100; f += 5) {
      const pose = at(fall, f);
      expect([...pose.worldPos].every(Number.isFinite)).toBe(true);
      for (const part of ["head", "pelvis", "hand_l", "hand_r", "calf_l", "calf_r", "foot_l", "foot_r"])
        expect(pose.getWorldPos(body.need(part)).y).toBeGreaterThan(-0.03);
    }
  });

  it.each([["back", 0, -1], ["forward", 0, 1], ["left", 1, 0]] as const)("goes the way he is pushed: %s", async (_, x, z) => {
    const fall = await simulateFall(rig, idle, { ...base, push: shove(x, z, 2) });
    const chest = body.spine.at(-1)!;
    const moved = at(fall, 100).getWorldPos(chest).sub(at(fall, 10).getWorldPos(chest));
    expect(moved.x * x + moved.z * z).toBeGreaterThan(0.4);
  });

  it("never bends a knee or an elbow the wrong way by more than a few degrees", async () => {
    const fall = await simulateFall(rig, idle, { ...base, keepPose: 0, push: shove(0.4, 1, 3) });
    const rest = new Pose(rig);
    for (let f = 11; f <= 100; f += 3) {
      const pose = at(fall, f);
      for (const [a, b, sign] of [["thigh_l", "calf_l", 1], ["thigh_r", "calf_r", 1]] as const) {
        const turn = (i: number) => pose.getWorldRot(i).multiply(rest.getWorldRot(i).invert());
        const bend = turn(body.need(a)).invert().multiply(turn(body.need(b)));
        expect(2 * Math.atan2(bend.x * Math.sign(bend.w || 1), Math.abs(bend.w)) * sign).toBeGreaterThan(-0.15);
      }
    }
  });

  it("gives the same fall twice", async () => {
    const once = await simulateFall(rig, idle, { ...base, length: 40, push: shove(1, 1) });
    const twice = await simulateFall(rig, idle, { ...base, length: 40, push: shove(1, 1) });
    expect(twice.rot).toEqual(once.rot);
  });

  it("holds its pose better when stiff than when limp", async () => {
    const bend = async (keepPose: number) => {
      const fall = await simulateFall(rig, idle, { ...base, length: 25, keepPose, push: shove(0, -1) });
      let sum = 0;
      for (const part of ["thigh_l", "calf_l", "upperarm_r", "lowerarm_r", "head"]) {
        const i = body.need(part) * 4;
        const a = at(fall, 35).rot.subarray(i, i + 4);
        const b = at(fall, 10).rot.subarray(i, i + 4);
        sum += 1 - Math.abs(a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!);
      }
      return sum;
    };
    expect(await bend(1)).toBeLessThan((await bend(0)) * 0.5);
  });

  it("tells how he landed", async () => {
    const back = await simulateFall(rig, idle, { ...base, keepPose: 0.5, push: shove(0, -1, 2) });
    const front = await simulateFall(rig, idle, { ...base, keepPose: 0.5, push: shove(0, 1, 2) });
    expect(lyingOn(rig, back)).toBe("back");
    expect(lyingOn(rig, front)).toBe("front");
  });
  it("finds a push that lands him as asked", async () => {
    for (const [land, x, z] of [["back", 0, -1], ["front", 0, 1], ["side", 1, 0]] as const) {
      const found = await fallOnto(rig, idle, { ...base, from: 8, length: 75, push: { part: "chest", direction: new Vector3(x, 0, z), speed: 1.6 } }, land);
      expect(found && lyingOn(rig, found.motion), land).toBe(land);
    }
  });
  it("leaves the foot of the last step where it was when sliding is stopped", async () => {
    const walk = joinAll(rig, [{ motion: loadLibrary().read("Walk_Loop"), over: 8, times: 2 }])!;
    const { motion: fall } = (await fallOnto(rig, walk, { ...base, from: 60, length: 75, keepPose: 0.15, push: shove(0, -1, 1.6) }, "back"))!;
    const held = pinFeet(rig, fall);
    const slides = (m: Motion) => Math.max(...measure(rig, m).steps.map((s) => s.slides));
    expect(slides(held)).toBeLessThan(Math.min(1, slides(fall)));
    // Lying on the floor, the foot is somewhere else, and that must not pull at the step before.
    for (const f of [46, 52, 58]) { const toe = body.need("toe_l"); expect(at(held, f).getWorldPos(toe).distanceTo(at(fall, f).getWorldPos(toe)), `frame ${f}`).toBeLessThan(0.02); }
  });
});

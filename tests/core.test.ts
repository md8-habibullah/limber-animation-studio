import { Bone, Group, Quaternion, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { type Limb, solveLimb } from "../src/core/ik";
import { applyLayers, flatten, keyBone, newLayer, valueAt } from "../src/core/layers";
import { clipFromMotion, type Motion, motionFromClip, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { type Rig, type RigSource, readRig } from "../src/core/rig";
import { loadIdle } from "./load";

let source: RigSource;
let rig: Rig;
let idle: Motion;
beforeAll(async () => {
  ({ source, idle } = await loadIdle());
  rig = source.rig;
});

const biggestGap = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  expect(a.length).toBe(b.length);
  let gap = 0;
  for (let i = 0; i < a.length; i++) gap = Math.max(gap, Math.abs(a[i]! - b[i]!));
  return gap;
};
const limb = (upper: string, lower: string, end: string, bend: Vector3): Limb => ({
  upper: rig.need(upper), lower: rig.need(lower), end: rig.need(end), bend,
});

describe("rig and pose", () => {
  it("reads the mannequin at its real size", () => {
    expect(rig.size).toBe(65);
    const hip = new Pose(rig).getWorldPos(rig.need("pelvis"));
    expect(hip.distanceTo(new Vector3(0, 0.917, -0.05))).toBeLessThan(0.01);
  });

  it("puts bones where three.js puts them", () => {
    const pose = sampleMotion(idle, 31.4, new Pose(rig));
    pose.applyTo(source);
    source.objects[0]!.parent!.updateMatrixWorld(true);
    const seen = new Vector3();
    source.objects.forEach((o, i) => {
      expect(o.getWorldPosition(seen).distanceTo(pose.getWorldPos(i))).toBeLessThan(1e-4);
    });
  });

  it("reads a model in centimetres under a turned, scaled node as metres", () => {
    const model = new Group();
    const holder = new Group();
    holder.scale.setScalar(0.01);
    holder.rotation.x = -Math.PI / 2;
    const hip = new Bone();
    hip.name = "hip";
    hip.position.set(0, 0, 100);
    const knee = new Bone();
    knee.name = "knee";
    knee.position.set(0, 0, -45);
    model.add(holder.add(hip.add(knee)));
    const scaled = readRig(model);
    const pose = new Pose(scaled.rig);
    expect(pose.getWorldPos(0).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-6);
    expect(pose.getWorldPos(1).distanceTo(new Vector3(0, 0.55, 0))).toBeLessThan(1e-6);
    pose.applyTo(scaled);
    expect(hip.position.distanceTo(new Vector3(0, 0, 100))).toBeLessThan(1e-3);
    expect(knee.position.distanceTo(new Vector3(0, 0, -45))).toBeLessThan(1e-3);
  });
});

describe("motion", () => {
  it("reads the idle clip as 76 frames that join up", () => {
    expect(idle.frames).toBe(76);
    const first = sampleMotion({ ...idle, loop: false }, 0, new Pose(rig));
    const last = sampleMotion({ ...idle, loop: false }, 75, new Pose(rig));
    for (let i = 0; i < rig.size; i++) expect(first.getWorldPos(i).distanceTo(last.getWorldPos(i))).toBeLessThan(0.0005);
  });

  it("comes back the same after a trip through a clip", () => {
    const again = motionFromClip(clipFromMotion(idle, source), source, 30, true);
    expect(again.frames).toBe(idle.frames);
    expect(biggestGap(again.pos, idle.pos)).toBeLessThan(1e-4);
    const a = new Pose(rig);
    const b = new Pose(rig);
    for (const f of [0, 20, 74]) {
      sampleMotion(idle, f, a);
      sampleMotion(again, f, b);
      expect(biggestGap(a.worldPos, b.worldPos)).toBeLessThan(1e-3);
    }
  });
});

describe("limb IK", () => {
  const cases: [string, [string, string, string], Vector3, Vector3][] = [
    ["arm", ["upperarm_l", "lowerarm_l", "hand_l"], new Vector3(0, 0, -1), new Vector3(0.35, 1.2, 0.3)],
    ["leg", ["thigh_r", "calf_r", "foot_r"], new Vector3(0, 0, 1), new Vector3(-0.15, 0.45, 0.2)],
  ];
  it.each(cases)("puts the end of an %s on its target and keeps bone lengths", (_, names, bend, target) => {
    const pose = sampleMotion(idle, 10, new Pose(rig));
    const l = limb(...names, bend);
    const before = pose.getWorldPos(l.upper).distanceTo(pose.getWorldPos(l.lower));
    const turn = pose.getWorldRot(l.end);
    solveLimb(pose, l, target);
    expect(pose.getWorldPos(l.end).distanceTo(target)).toBeLessThan(1e-3);
    expect(pose.getWorldPos(l.upper).distanceTo(pose.getWorldPos(l.lower))).toBeCloseTo(before, 4);
    expect(pose.getWorldRot(l.end).angleTo(turn)).toBeLessThan(2e-3);
  });

  it("points the knee at its pole", () => {
    const pose = sampleMotion(idle, 0, new Pose(rig));
    const l = limb("thigh_l", "calf_l", "foot_l", new Vector3(0, 0, 1));
    const hip = pose.getWorldPos(l.upper);
    const target = hip.clone().add(new Vector3(0, -0.6, 0));
    solveLimb(pose, l, target, hip.clone().add(new Vector3(2, -0.3, 0)));
    const knee = pose.getWorldPos(l.lower).sub(hip);
    expect(knee.x).toBeGreaterThan(0.2);
    expect(Math.abs(knee.z)).toBeLessThan(1e-3);
  });

  it("straightens toward a target out of reach and stays finite", () => {
    const pose = new Pose(rig);
    const l = limb("upperarm_r", "lowerarm_r", "hand_r", new Vector3(0, 0, -1));
    const shoulder = pose.getWorldPos(l.upper);
    solveLimb(pose, l, new Vector3(-5, 1.4, 3));
    const aim = new Vector3(-5, 1.4, 3).sub(shoulder).normalize();
    expect(pose.getWorldPos(l.end).sub(shoulder).normalize().dot(aim)).toBeGreaterThan(0.99999);
    expect([...pose.rot].every(Number.isFinite)).toBe(true);
  });
});

describe("layers", () => {
  const turned = (bone: number, frame: number) =>
    new Quaternion().fromArray(sampleMotion(idle, frame, new Pose(rig)).rot, bone * 4)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.8));

  it.each(["additive", "override"] as const)("lands an %s key on the pose asked for", (mode) => {
    const head = rig.need("Head");
    const wanted = turned(head, 20);
    const layers = keyBone([newLayer("Edits", mode)], 0, idle, rig, "rot", head, 20, wanted.toArray());
    const pose = applyLayers(layers, 20, sampleMotion(idle, 20, new Pose(rig)));
    expect(new Quaternion().fromArray(pose.rot, head * 4).angleTo(wanted)).toBeLessThan(2e-3);
  });

  it("changes nothing when muted, silenced by a solo, or at no weight", () => {
    const head = rig.need("Head");
    const [edit] = keyBone([newLayer("Edits")], 0, idle, rig, "rot", head, 0, turned(head, 0).toArray());
    const plain = sampleMotion(idle, 5, new Pose(rig));
    for (const stack of [[{ ...edit!, mute: true }], [{ ...edit!, weight: 0 }], [edit!, { ...newLayer("Other"), solo: true }]])
      expect(biggestGap(applyLayers(stack, 5, sampleMotion(idle, 5, new Pose(rig))).rot, plain.rot)).toBeLessThan(1e-6);
  });

  it("holds, steps and eases between keys", () => {
    const keys = (ease: "smooth" | "linear" | "step") =>
      [{ frame: 0, value: [0, 0, 0], ease }, { frame: 10, value: [1, 2, 3], ease }];
    expect(valueAt(keys("linear"), 5)).toEqual([0.5, 1, 1.5]);
    expect(valueAt(keys("step"), 9.9)).toEqual([0, 0, 0]);
    expect(valueAt(keys("smooth"), 2)[0]).toBeCloseTo(0.104);
    expect(valueAt(keys("linear"), -4)).toEqual([0, 0, 0]);
    expect(valueAt(keys("linear"), 40)).toEqual([1, 2, 3]);
  });

  it("flattens to the same animation when there is nothing to fold in", () => {
    const flat = flatten(rig, idle, []);
    expect(biggestGap(flat.rot, idle.rot)).toBeLessThan(1e-5);
    expect(biggestGap(flat.pos, idle.pos)).toBeLessThan(1e-6);
  });
});

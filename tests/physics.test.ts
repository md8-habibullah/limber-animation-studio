import { Quaternion, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { Humanoid } from "../src/core/humanoid";
import { type Motion, restMotion, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import type { Rig } from "../src/core/rig";
import { closeLoop, findContacts, fitJumps, followThrough, pinFeet, setWeight, smoothTurns } from "../src/labs/physics";
import { measure } from "../src/labs/measure";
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
const furthest = (a: Pose, b: Pose) => Math.max(...rig.bones.map((_, i) => a.getWorldPos(i).distanceTo(b.getWorldPos(i))));
/** The mannequin at rest with its hips moved by `offset` on each frame. */
const movedHips = (frames: number, offset: (f: number) => Vector3): Motion => {
  const m = restMotion(rig, "test", frames);
  const pose = new Pose(rig);
  const hip = body.need("pelvis");
  for (let f = 0; f < frames; f++) {
    pose.reset().setWorldPos(hip, pose.getWorldPos(hip).add(offset(f)));
    m.pos.set(pose.pos, f * rig.size * 3);
  }
  return m;
};

describe("physics passes", () => {
  it("does nothing at no strength", () => {
    for (const same of [smoothTurns(idle, 0), followThrough(rig, idle, 0), setWeight(rig, idle, 75)]) {
      expect(same.rot).toEqual(idle.rot);
      expect(same.pos).toEqual(idle.pos);
    }
  });

  it("takes the quick low step of a lunge for a step, and does not hold the foot between its places", () => {
    const library = loadLibrary();
    const lunge = library.read("Sword_Attack");
    expect(findContacts(library.rig, lunge).filter((c) => c.side === "r").length).toBeGreaterThan(1);
    const held = pinFeet(library.rig, lunge);
    const toe = new Humanoid(library.rig).need("toe_r");
    const place = (m: Motion, f: number) => sampleMotion({ ...m, loop: false }, f, new Pose(library.rig)).getWorldPos(toe);
    // The step is 147 cm. Where it stands, it also slips by 13 cm, and is held in the middle of that.
    for (const f of [2, 20, 44]) expect(place(held, f).distanceTo(place(lunge, f))).toBeLessThan(0.1);
  });
  it("leaves no foot sliding in any animation of the library, and changes nothing when done twice", () => {
    const library = loadLibrary();
    const slides = (m: Motion) => Math.max(0, ...measure(library.rig, m).steps.map((s) => s.slides));
    for (const { id } of library.index.clips) {
      const once = pinFeet(library.rig, library.read(id));
      expect(slides(once), id).toBeLessThan(2.5);
      expect(slides(pinFeet(library.rig, once)), `${id}, twice`).toBeLessThan(2.5);
    }
  });

  it("closes the seam in a loop without moving its start", () => {
    const torn: Motion = { ...idle, rot: idle.rot.slice() };
    const pose = at(idle, 75);
    const chest = body.spine[0]!;
    pose.setWorldRot(chest, pose.getWorldRot(chest).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.05)));
    torn.rot.set(pose.rot, 75 * rig.size * 4);
    const closed = closeLoop(rig, torn);
    expect(furthest(at(torn, 0), at(torn, 75))).toBeGreaterThan(0.01);
    expect(furthest(at(closed, 0), at(closed, 75))).toBeLessThan(1e-5);
    expect(furthest(at(closed, 0), at(idle, 0))).toBeLessThan(1e-6);
  });

  it("keeps a still body still, and a loop joined, with follow-through", () => {
    const still = restMotion(rig, "still", 20);
    expect(furthest(at(followThrough(rig, still, 1), 19), at(still, 19))).toBeLessThan(1e-4);
    const swung = followThrough(rig, closeLoop(rig, idle), 0.8);
    expect(furthest(at(swung, 0), at(swung, 75))).toBeLessThan(0.002);
    expect(furthest(at(swung, 30), at(idle, 30))).toBeGreaterThan(0.001);
  });

  it("drags behind a sudden turn, then swings past it", () => {
    const turn = restMotion(rig, "turn", 40);
    const pose = new Pose(rig);
    const chest = body.spine[0]!;
    const turned = pose.getWorldRot(chest).premultiply(pose.getWorldRot(0).identity().setFromAxisAngle(new Vector3(0, 1, 0), 0.8));
    for (let f = 5; f < 40; f++) turn.rot.set(pose.reset().setWorldRot(chest, turned).rot, f * rig.size * 4);
    const hand = body.need("hand_l");
    const swung = followThrough(rig, turn, 1);
    const angle = (f: number) => {
      const p = at(swung, f).getWorldPos(hand);
      return Math.atan2(-p.z, p.x);
    };
    const goal = (() => { const p = at(turn, 39).getWorldPos(hand); return Math.atan2(-p.z, p.x); })();
    expect(angle(6)).toBeLessThan(goal - 0.1);
    expect(Math.max(...Array.from({ length: 34 }, (_, i) => angle(i + 5)))).toBeGreaterThan(goal + 0.02);
    expect(Math.abs(angle(39) - goal)).toBeLessThan(0.05);
  });

  it("stops planted feet from sliding", () => {
    const sway = movedHips(40, (f) => new Vector3(0.012 * Math.sin(f / 5), -0.02, 0));
    expect(findContacts(rig, sway).length).toBeGreaterThan(0);
    const pinned = pinFeet(rig, sway);
    const toe = body.need("toe_l");
    const path = Array.from({ length: 40 }, (_, f) => at(pinned, f).getWorldPos(toe));
    expect(Math.max(...path.map((p) => p.distanceTo(path[0]!)))).toBeLessThan(0.002);
  });

  it("sees the feet of a walk on the spot as standing on a moving floor", () => {
    const walk = loadLibrary().read("Walk_Loop");
    const down = (treadmill: boolean) => ["l", "r"].map((s) => findContacts(rig, walk, treadmill).filter((c) => c.side === s).reduce((n, c) => n + c.to - c.from + 1, 0) / walk.frames);
    // The heel lands first, so the toe is down for a little less than the foot's 60% of the stride.
    for (const share of down(true)) {
      expect(share).toBeGreaterThan(0.38);
      expect(share).toBeLessThan(0.65);
    }
  });

  it("sinks a heavier body through its knees and leaves the feet alone", () => {
    const heavy = setWeight(rig, idle, 140);
    const hip = body.need("pelvis");
    for (const f of [0, 25, 60]) {
      expect(at(heavy, f).getWorldPos(hip).y).toBeLessThan(at(idle, f).getWorldPos(hip).y - 0.01);
      for (const s of ["l", "r"]) {
        const foot = body.need(`foot_${s}`);
        expect(at(heavy, f).getWorldPos(foot).distanceTo(at(idle, f).getWorldPos(foot))).toBeLessThan(0.003);
      }
    }
  });

  it("makes a jump fall at the rate of gravity", () => {
    const jump = movedHips(31, (f) => new Vector3(0, f < 8 || f > 22 ? 0 : 0.3 * (1 - Math.abs(f - 15) / 8), 0));
    const fitted = fitJumps(rig, jump, 1);
    const y = Array.from({ length: 31 }, (_, f) => at(fitted, f).getWorldPos(body.need("pelvis")).y);
    for (let f = 12; f < 19; f++) expect((y[f + 1]! - 2 * y[f]! + y[f - 1]!) * 900).toBeCloseTo(-9.81, 1);
    expect(y[0]).toBeCloseTo(y[30]!, 5);
  });
});

import { Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { standing } from "../src/core/blend";
import { Humanoid } from "../src/core/humanoid";
import type { Library } from "../src/core/library";
import { type Motion, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { inPlace } from "../src/core/retarget";
import { type RigSource, readRig } from "../src/core/rig";
import { Director } from "../src/labs/director";
import { directionAngle, directionName, frameAll, planSheet, sheetJson, surfaceOf } from "../src/labs/sprites";
import { attach, closeHand, gripOf, holdWithBoth, NO_OFFSET, PROPS } from "../src/labs/weapons";
import { loadCharacter, loadLibrary } from "./load";

let library: Library;
let source: RigSource;
let body: Humanoid;
beforeAll(async () => {
  library = loadLibrary();
  source = readRig(await loadCharacter());
  body = new Humanoid(source.rig);
});
const at = (m: Motion, f: number) => sampleMotion({ ...m, loop: false }, f, new Pose(source.rig));

describe("sprite sheets", () => {
  it("gives every direction a row and skips a loop's repeated frame", () => {
    const plan = planSheet(library.read("Walk_Loop"), 4, 8, 128);
    expect(plan.frames).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32, 36]);
    expect([plan.width, plan.height]).toEqual([1280, 1024]);
    const { frames, meta } = JSON.parse(sheetJson(plan, library.read("Walk_Loop"), "walk.png"));
    expect(frames).toHaveLength(80);
    expect(frames[11]).toMatchObject({ filename: "front_left_001", frame: { x: 128, y: 128, w: 128, h: 128 }, duration: 133 });
    expect(meta.frameTags[2]).toMatchObject({ name: "left", from: 20, to: 29 });
    expect(directionName(1, 16)).toBe("turn_23");
  });

  it("refuses a sheet no engine could load", () => {
    expect(() => planSheet(library.read("Sword_Heavy_Combo"), 1, 8, 512)).toThrow(/8192/);
  });

  it("frames all of him from every side, and not much more", async () => {
    const model = await loadCharacter();
    const him = readRig(model);
    const surface = surfaceOf(model);
    const all = surfaceOf(model, Infinity);
    for (const id of ["Jog_Fwd_Loop", "Sword_Attack", "Jump_Start"]) {
      const motion = inPlace(library.rig, library.read(id));
      const centre = standing(body, at(motion, 0)).place;
      const frames = [0, 0.3, 0.6, 0.9].map((t) => Math.round(t * (motion.frames - 1)));
      const on = (read: () => Vector3[]) => frames.flatMap((f) => { at(motion, f).applyTo(him); return read().map((p) => p.sub(centre)); });
      const [few, every] = [on(surface), on(all)];
      for (const pitch of [0, 0.5, 1]) {
        const { size, lookAt } = frameAll(few, pitch, 8);
        const up = new Vector3(0, Math.cos(pitch), -Math.sin(pitch));
        let [across, low, high] = [0, Infinity, -Infinity];
        for (let d = 0; d < 8; d++) {
          const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -directionAngle(d, 8));
          for (const point of every) {
            const p = point.clone().applyQuaternion(turn).sub(new Vector3(0, lookAt, 0));
            across = Math.max(across, Math.abs(p.x));
            [low, high] = [Math.min(low, p.dot(up)), Math.max(high, p.dot(up))];
          }
        }
        expect(Math.max(across, -low, high)).toBeLessThan(size / 2);
        expect(size).toBeLessThan(Math.max(across * 2, high - low) * 1.08);
      }
    }
  });
});

describe("weapons", () => {
  it("puts a grip in the palm, blade to the thumb's side, on either hand", () => {
    const rest = new Pose(source.rig);
    for (const side of ["l", "r"] as const) {
      const hand = body.need(`hand_${side}`);
      const world = new Matrix4().compose(rest.getWorldPos(hand), rest.getWorldRot(hand), new Vector3(1, 1, 1)).multiply(gripOf(source.rig, side));
      const palm = new Vector3().setFromMatrixPosition(world);
      expect(palm.distanceTo(rest.getWorldPos(body.need(`middle1_${side}`)))).toBeLessThan(0.07);
      expect(new Vector3().setFromMatrixColumn(world, 1).z).toBeGreaterThan(0.9);
      expect(world.determinant()).toBeCloseTo(1, 4);
    }
  });

  it("hangs a prop on the hand bone at its real size", () => {
    for (const kind of PROPS) {
      const thing = kind.make();
      attach(source, "r", thing);
      thing.updateWorldMatrix(true, true);
      expect(thing.getWorldScale(new Vector3()).x).toBeCloseTo(1, 4);
      expect(thing.children.every((c) => c instanceof Mesh)).toBe(true);
      thing.removeFromParent();
    }
  });

  it("keeps both hands on the grip, moving the holding hand only when the free arm cannot reach", () => {
    const palm = new Vector3().setFromMatrixPosition(gripOf(source.rig, "l"));
    for (const [id, kind, moves] of [["Sword_Attack", "sword", true], ["Pistol_Idle_Loop", "pistol", false]] as const) {
      const before = library.read(id);
      const second = PROPS.find((p) => p.id === kind)!.second!;
      const held = holdWithBoth(source.rig, before, "r", second, NO_OFFSET);
      const spot = second.clone().applyMatrix4(gripOf(source.rig, "r"));
      let drawn = 0;
      for (let f = 0; f < held.frames; f++) {
        const pose = at(held, f);
        const place = (local: Vector3, hand: string) => local.clone().applyQuaternion(pose.getWorldRot(body.need(hand))).add(pose.getWorldPos(body.need(hand)));
        expect(place(palm, "hand_l").distanceTo(place(spot, "hand_r")), `${id} ${f}`).toBeLessThan(0.02);
        drawn = Math.max(drawn, pose.getWorldPos(body.need("hand_r")).distanceTo(at(before, f).getWorldPos(body.need("hand_r"))));
      }
      expect(drawn > 0.05).toBe(moves);
      expect(drawn).toBeLessThan(0.6);
    }
  });

  it("closes the fingers toward the palm", () => {
    const idle = library.read("A_TPose");
    const fist = closeHand(source.rig, idle, "r", 1);
    const tip = body.need("middle3_r");
    const open = at(closeHand(source.rig, idle, "r", 0), 0);
    expect(at(fist, 0).getWorldPos(tip).distanceTo(at(fist, 0).getWorldPos(body.need("hand_r")))).toBeLessThan(
      open.getWorldPos(tip).distanceTo(open.getWorldPos(body.need("hand_r"))) * 0.95);
    expect(at(fist, 0).getWorldPos(body.need("middle3_l")).distanceTo(at(idle, 0).getWorldPos(body.need("middle3_l")))).toBeLessThan(1e-6);
  });
});

describe("director", () => {
  const make = () => new Director(source.rig, library.read("Idle_Loop"), library.read("Walk_Loop"), library.read("Jog_Fwd_Loop"));
  const record = (d: Director, frames: number, steer: (f: number) => [number, number, boolean]) =>
    Array.from({ length: frames }, (_, f) => { const [x, z, run] = steer(f); return new Pose(source.rig).copy(d.step({ x, z, run })); });
  const biggestStep = (poses: Pose[]) => {
    let most = 0;
    for (let f = 1; f < poses.length; f++)
      for (const part of ["pelvis", "head", "hand_l", "hand_r", "foot_l", "foot_r"])
        most = Math.max(most, poses[f]!.getWorldPos(body.need(part)).distanceTo(poses[f - 1]!.getWorldPos(body.need(part))));
    return most;
  };

  /** The furthest any part moves between two frames of the animation itself. */
  const ownStep = (id: string) => {
    const m = library.read(id);
    return biggestStep(Array.from({ length: m.frames }, (_, f) => at(m, f)));
  };

  it("walks the way he is steered, faces it, and stops", () => {
    const d = make();
    record(d, 60, () => [1, 0, false]);
    expect(d.place.x).toBeGreaterThan(1.5);
    expect(d.yaw).toBeCloseTo(Math.PI / 2, 2);
    const [stop] = [d.place.clone()];
    record(d, 60, () => [0, 0, false]);
    expect(d.place.distanceTo(stop)).toBeLessThan(0.4);
  });

  it("runs faster than he walks and never jumps between frames", () => {
    const [walk, run] = [make(), make()];
    record(walk, 60, () => [0, 1, false]);
    const poses = record(run, 150, (f) => (f < 40 ? [0, 1, false] : f < 90 ? [0, 1, true] : f < 110 ? [1, 0, true] : [0, 0, false]));
    expect(run.topSpeed).toBeGreaterThan(2);
    expect(walk.place.z).toBeLessThan(poses[89]!.getWorldPos(body.need("pelvis")).z);
    expect(biggestStep(poses)).toBeLessThan(ownStep("Jog_Fwd_Loop") * 1.05);
  });

  it("plays a roll from where he stands and carries on from where it ends", () => {
    const d = make();
    record(d, 20, () => [0, 0, false]);
    d.perform(library.read("Roll"));
    const poses = record(d, 80, () => [0, 0, false]);
    expect(d.acting).toBe(false);
    expect(d.place.z).toBeGreaterThan(1);
    expect(biggestStep(poses)).toBeLessThan(ownStep("Roll") * 1.05);
  });

  it("does not walk through someone", () => {
    const d = make();
    const other = new Vector3(0, 0, 1.5);
    for (let f = 0; f < 90; f++) {
      d.step({ x: 0, z: 1, run: false }, [other]);
      expect(d.place.distanceTo(other)).toBeGreaterThan(0.599);
    }
  });
});

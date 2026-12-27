import { beforeAll, describe, expect, it } from "vitest";
import { Humanoid } from "../src/core/humanoid";
import type { Library } from "../src/core/library";
import { sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { retarget } from "../src/core/retarget";
import { readRig } from "../src/core/rig";
import { loadCharacter, loadLibrary } from "./load";

let library: Library;
beforeAll(() => { library = loadLibrary(); });

describe("library", () => {
  it("shares its skeleton with the mannequin it ships with", async () => {
    const { rig } = readRig(await loadCharacter());
    expect(rig.bones.map((b) => b.name)).toEqual(library.rig.bones.map((b) => b.name));
  });

  it("reads every animation as a whole body standing on or above the floor", () => {
    expect(library.index.clips.length).toBe(85);
    const pose = new Pose(library.rig);
    const hip = library.rig.need("pelvis");
    for (const clip of library.index.clips) {
      const motion = library.read(clip.id);
      for (const f of [0, Math.floor(clip.frames / 2), clip.frames - 1]) {
        sampleMotion({ ...motion, loop: false }, f, pose);
        expect([...pose.worldPos].every(Number.isFinite), clip.id).toBe(true);
        // The floor is the waterline for swimming, so a swimmer's hips dip under it.
        expect(pose.getWorldPos(hip).y, clip.id).toBeGreaterThan(clip.id.startsWith("Swim") ? -0.5 : 0.02);
        expect(pose.getWorldPos(hip).y, clip.id).toBeLessThan(2.6);
      }
    }
  });

  it("knows which animations travel", () => {
    const of = (id: string) => library.index.clips.find((c) => c.id === id)!;
    expect(of("Walk_Loop").travels).toBeGreaterThan(0.8);
    expect(of("Sprint_Loop").travels).toBeGreaterThan(of("Walk_Loop").travels);
    expect(of("Idle_Loop").travels).toBe(0);
  });

  it("plays on the female mannequin", async () => {
    const { rig } = readRig(await loadCharacter("mannequin-f"));
    expect(new Humanoid(rig).missing()).toEqual([]);
    const walk = retarget(library.read("Walk_Loop"), library.rig, rig);
    const hip = sampleMotion(walk, 5, new Pose(rig)).getWorldPos(rig.need("pelvis"));
    expect(hip.y).toBeGreaterThan(0.75);
    expect(hip.y).toBeLessThan(1.1);
  });
});

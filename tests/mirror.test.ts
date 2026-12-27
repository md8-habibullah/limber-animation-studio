import { expect, it } from "vitest";
import { mirrorMotion } from "../src/core/mirror";
import { sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { loadLibrary } from "./load";

it("swaps the sides of a punch, and swapping twice gives it back", () => {
  const { rig, ...library } = loadLibrary();
  void library;
  const punch = loadLibrary().read("Punch_Cross");
  const flipped = mirrorMotion(rig, punch);
  const back = mirrorMotion(rig, flipped);
  for (const f of [0, 12, punch.frames - 1]) {
    const at = (m: typeof punch) => sampleMotion({ ...m, loop: false }, f, new Pose(rig));
    for (const [a, b] of [["hand_l", "hand_r"], ["foot_r", "foot_l"], ["Head", "Head"]] as const) {
      const one = at(punch).getWorldPos(rig.need(a));
      one.x = -one.x;
      expect(at(flipped).getWorldPos(rig.need(b)).distanceTo(one)).toBeLessThan(0.01);
      expect(at(back).getWorldPos(rig.need(a)).distanceTo(at(punch).getWorldPos(rig.need(a)))).toBeLessThan(0.002);
    }
  }
});

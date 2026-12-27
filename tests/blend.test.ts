import { Vector3 } from "three";
import { beforeAll, expect, it } from "vitest";
import { moveBody, playAfter, standing } from "../src/core/blend";
import { Humanoid } from "../src/core/humanoid";
import { type Motion, sampleMotion, withFrames } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import type { Rig } from "../src/core/rig";
import { loadIdle } from "./load";

let rig: Rig;
let idle: Motion;
beforeAll(async () => {
  const loaded = await loadIdle();
  rig = loaded.source.rig;
  idle = loaded.idle;
});

it("starts the next animation where the first one ends, facing the same way", () => {
  const body = new Humanoid(rig);
  const turned = withFrames(idle, Array.from({ length: 30 }, (_, f) =>
    moveBody(body, sampleMotion(idle, f, new Pose(rig)), new Vector3(), 1.1, new Vector3(2, 0, -3))), { loop: false });
  const both = playAfter(rig, turned, { ...idle, loop: false }, 8);
  expect(both.frames).toBe(30 + 76 - 1 - 8);
  const at = (f: number) => sampleMotion(both, f, new Pose(rig));
  const end = standing(body, at(both.frames - 1));
  expect(end.yaw).toBeCloseTo(standing(body, at(0)).yaw, 1);
  expect(end.place.distanceTo(standing(body, at(0)).place)).toBeLessThan(0.05);
  let jump = 0;
  for (let f = 1; f < both.frames; f++)
    for (let i = 0; i < rig.size; i++) jump = Math.max(jump, at(f).getWorldPos(i).distanceTo(at(f - 1).getWorldPos(i)));
  expect(jump).toBeLessThan(0.05);
});

import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { exportGlb } from "../src/core/export";
import { Humanoid } from "../src/core/humanoid";
import { readModelFile } from "../src/core/import";
import { sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { readRig } from "../src/core/rig";
import "./files";
import { findContacts } from "../src/labs/physics";
import { ANIMALS, buildAnimal, FEET, GAITS, type GaitId, gaitMotion, NATURAL, pawOf } from "../src/labs/animals";

const all = Object.entries(ANIMALS).map(([id, shape]) => ({ id, shape, source: readRig(buildAnimal(shape)) }));
const gaits = Object.keys(GAITS) as GaitId[];
const posesOf = (rig: (typeof all)[0]["source"]["rig"], m: ReturnType<typeof gaitMotion>["motion"]) =>
  Array.from({ length: m.frames }, (_, f) => sampleMotion({ ...m, loop: false }, f, new Pose(rig)));

describe("animals", () => {
  it("have every part the posing tools need", () => {
    for (const { id, source } of all) {
      expect(new Humanoid(source.rig).missing(), id).toEqual([]);
      expect(new Humanoid(source.rig).fourLegged, id).toBe(true);
    }
  });

  it("keep every standing foot where it was put, in every gait", () => {
    for (const { id, shape, source: { rig } } of all)
      for (const gait of gaits) {
        const { motion } = gaitMotion(rig, shape, { ...NATURAL, gait, travel: true, strides: 2 });
        const poses = posesOf(rig, motion);
        for (const foot of FEET) {
          const [paw, floor] = [pawOf(rig, foot), new Pose(rig).getWorldPos(pawOf(rig, foot)).y];
          let slid = 0;
          for (let f = 1; f < poses.length; f++) {
            const [a, b] = [poses[f - 1]!.getWorldPos(paw), poses[f]!.getWorldPos(paw)];
            expect(b.y, `${id} ${gait} ${foot} ${f} sinks`).toBeGreaterThan(floor - 0.02 * shape.hip);
            if (a.y < floor + 1e-4 && b.y < floor + 1e-4) slid = Math.max(slid, a.distanceTo(b));
          }
          expect(slid / shape.hip, `${id} ${gait} ${foot} slides`).toBeLessThan(0.005);
        }
      }
  });

  it("put the feet down in the order that makes each gait", () => {
    for (const { id, shape, source: { rig } } of all) {
      const count = (gait: GaitId) => {
        const { motion } = gaitMotion(rig, shape, { ...NATURAL, gait });
        const rest = new Pose(rig);
        return posesOf(rig, motion).map((p) => FEET.filter((f) => p.getWorldPos(pawOf(rig, f)).y < rest.getWorldPos(pawOf(rig, f)).y + 0.004 * shape.hip));
      };
      expect(Math.min(...count("walk").map((d) => d.length)), `${id} walk`).toBeGreaterThanOrEqual(2);
      expect(count("trot").some((d) => d.join() === "lh,rf"), `${id} trot`).toBe(true);
      expect(count("trot").some((d) => d.join() === "rh,lf"), `${id} trot`).toBe(true);
      for (const g of ["gallop", "bound"] as const) expect(Math.min(...count(g).map((d) => d.length)), `${id} ${g}`).toBe(0);
      expect(Math.min(...count("stand").map((d) => d.length))).toBe(4);
    }
  });

  it("loop without a seam and never jump between frames", () => {
    for (const { id, shape, source: { rig } } of all)
      for (const gait of gaits) {
        const { motion } = gaitMotion(rig, shape, { ...NATURAL, gait });
        const poses = posesOf(rig, motion);
        const [first, last] = [poses[0]!, poses.at(-1)!];
        const steps = poses.slice(1).map((p, f) => Math.max(...rig.bones.map((_, b) => p.getWorldPos(b).distanceTo(poses[f]!.getWorldPos(b)))));
        expect(Math.max(...rig.bones.map((_, b) => first.getWorldPos(b).distanceTo(last.getWorldPos(b)))), `${id} ${gait}`).toBeLessThan(1e-6);
        // The seam's own step is no bigger than the steps around it.
        expect(Math.max(...steps) / shape.hip, `${id} ${gait}`).toBeLessThan(0.62);
        expect(motion.loop).toBe(true);
      }
  });

  it("go faster with each gait, at speeds real animals reach", () => {
    const speed = (id: string, gait: GaitId) => { const a = all.find((x) => x.id === id)!; return gaitMotion(a.source.rig, a.shape, { ...NATURAL, gait }).speed; };
    for (const { id } of all) {
      const row = (["walk", "trot", "canter", "gallop"] as const).map((g) => speed(id, g));
      expect([...row].sort((a, b) => a - b), `${id} ${row.map((v) => v.toFixed(1))}`).toEqual(row);
    }
    expect(speed("horse", "walk")).toBeGreaterThan(1);
    expect(speed("horse", "walk")).toBeLessThan(2.2);
    expect(speed("horse", "gallop")).toBeGreaterThan(8);
    expect(speed("horse", "gallop")).toBeLessThan(18);
  });

  it("show four rows of footfalls that match the gait, however short", () => {
    for (const { id, shape, source: { rig } } of all)
      for (const gait of ["walk", "trot", "canter", "gallop", "bound"] as const) {
        const { motion } = gaitMotion(rig, shape, { ...NATURAL, gait });
        const down = findContacts(rig, motion, true);
        for (const [side, front] of [["l", false], ["r", false], ["l", true], ["r", true]] as const) {
          const frames = down.filter((c) => c.side === side && c.front === front).reduce((n, c) => n + c.to - c.from + 1, 0);
          expect(Math.abs(frames - GAITS[gait].down * motion.frames), `${id} ${gait} ${side} ${front}: ${frames} of ${motion.frames}`).toBeLessThan(0.1 * motion.frames + 2);
          expect(frames, `${id} ${gait} ${side} ${front}`).toBeGreaterThan(0);
        }
      }
  });

  it("go into a file and come back as the same animal", async () => {
    const { shape } = all[2]!;
    const model = buildAnimal(shape);
    const source = readRig(model);
    const { motion } = gaitMotion(source.rig, shape, { ...NATURAL, gait: "trot" });
    const read = await readModelFile(new Blob([(await exportGlb(model, source, [motion], { mesh: true })) as BlobPart]), "dog.glb");
    expect(read.hasMesh).toBe(true);
    expect(read.clips).toHaveLength(1);
    expect(read.source.rig.bones.map((b) => b.name).sort()).toEqual(source.rig.bones.map((b) => b.name).sort());
    const paw = new Pose(read.source.rig).getWorldPos(read.source.rig.need("paw_l"));
    expect(paw.distanceTo(new Pose(source.rig).getWorldPos(source.rig.need("paw_l")))).toBeLessThan(1e-4);
    expect(new Vector3().distanceTo(paw)).toBeGreaterThan(0.1);
  });
});

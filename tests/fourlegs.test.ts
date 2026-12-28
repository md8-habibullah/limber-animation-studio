import "./files";
import { AnimationClip, Bone, BoxGeometry, BufferAttribute, Group, MeshBasicMaterial, Quaternion, QuaternionKeyframeTrack, Skeleton, SkinnedMesh, Vector3, VectorKeyframeTrack } from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import { exportGlb } from "../src/core/export";
import { Humanoid } from "../src/core/humanoid";
import { NeedsSkeleton, type ReadModel, readModelFile } from "../src/core/import";
import { mirrorPose } from "../src/core/mirror";
import { sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { retarget } from "../src/core/retarget";
import { readRig } from "../src/core/rig";
import { ANIMALS, buildAnimal, gaitMotion, NATURAL } from "../src/labs/animals";
import { measure } from "../src/labs/measure";
import { NO_WEIGHT, giveWeight, mirrored } from "../src/labs/recipes";

/** A bone's name, the bone it hangs from, and where it stands: aside, up, ahead. Without skin it carries none. */
type Plan = readonly (readonly [name: string, parent: string, x: number, y: number, z: number, bare?: "bare"])[];
const both = (rows: (s: "L" | "R", k: 1 | -1) => Plan): Plan => [...rows("L", 1), ...rows("R", -1)];
const spine: Plan = [["Body", "", 0, 0.7, 0], ["Back", "Body", 0, 1.1, -0.6], ["Torso", "Back", 0, 1.08, 0], ["Neck1", "Torso", 0, 1.1, 0.5], ["Head", "Neck1", 0, 1.5, 0.9], ["Tail1", "Back", 0, 1.1, -0.7], ["Tail2", "Tail1", 0, 0.7, -0.9], ["Tail3", "Tail2", 0, 0.2, -0.95]];

export const PLANS = {
  "whose feet hang from nothing": [...spine, ...both((s, k) => [
    [`FrontShoulder${s}`, "Torso", 0.1 * k, 0.95, 0.45], [`FrontUpperLeg${s}`, `FrontShoulder${s}`, 0.2 * k, 0.9, 0.45], [`FrontLowerLeg${s}`, `FrontUpperLeg${s}`, 0.2 * k, 0.45, 0.48],
    [`BackLeg${s}`, "Back", 0.2 * k, 0.95, -0.5], [`BackUpperLeg${s}`, `BackLeg${s}`, 0.2 * k, 0.65, -0.4], [`BackLowerLeg${s}`, `BackUpperLeg${s}`, 0.2 * k, 0.4, -0.65],
    [`PoleTarget${s}`, "Body", 0.2 * k, 0.4, 1.4, "bare"], [`IKFrontLeg${s}`, "", 0.2 * k, 0.1, 0.46], [`FF${s}`, `IKFrontLeg${s}`, 0.2 * k, 0.03, 0.5], [`IKBackLeg${s}`, "", 0.2 * k, 0.1, -0.6],
  ])],
  "without a name for any bone": [["b0", "", 0, 1, -0.5], ["b1", "b0", 0, 1, 0.4], ["b2", "b1", 0, 1.2, 0.6], ["b3", "b2", 0, 1.4, 0.85], ["b4", "b0", 0, 1.2, -0.8], ["b5", "b4", 0, 1.6, -0.9], ...both((s, k) => [
    [`f1${s === "L" ? 1 : 2}`, "b1", 0.2 * k, 0.9, 0.4], [`f2${s === "L" ? 1 : 2}`, `f1${s === "L" ? 1 : 2}`, 0.2 * k, 0.5, 0.45], [`f3${s === "L" ? 1 : 2}`, `f2${s === "L" ? 1 : 2}`, 0.2 * k, 0.05, 0.4],
    [`h1${s === "L" ? 1 : 2}`, "b0", 0.2 * k, 0.9, -0.5], [`h2${s === "L" ? 1 : 2}`, `h1${s === "L" ? 1 : 2}`, 0.2 * k, 0.5, -0.4], [`h3${s === "L" ? 1 : 2}`, `h2${s === "L" ? 1 : 2}`, 0.2 * k, 0.05, -0.5],
  ])],
  "with one bone for each leg": [["All", "", 0, 0.6, 0, "bare"], ["Body", "All", 0, 0.8, -0.5], ["Neck", "Body", 0, 0.8, 0.4], ["Head", "Neck", 0, 1.3, 0.5], ...both((s, k) => [
    [`FrontLeg${s}`, "All", 0.2 * k, 0.6, 0.4], [`FrontLeg${s}_end`, `FrontLeg${s}`, 0.2 * k, 0.03, 0.4, "bare"], [`BackLeg${s}`, "All", 0.2 * k, 0.6, -0.5], [`BackLeg${s}_end`, `BackLeg${s}`, 0.2 * k, 0.03, -0.5, "bare"],
  ])],
} satisfies Record<string, Plan>;
const at = (plan: Plan, name: string) => { const [, , x, y, z] = plan.find((b) => b[0] === name)!; return new Vector3(x, y, z); };

/** The made-up animal as a file. Its body goes down and up again over feet that stay where they are. */
export async function fileOf(plan: Plan, turn = 0, names: (name: string) => string = (n) => n): Promise<Blob> {
  const scene = new Group();
  scene.name = "Armature";
  scene.rotation.y = turn;
  const bones = new Map(plan.map(([name]) => { const b = new Bone(); b.name = names(name); return [name, b]; }));
  for (const [name, parent] of plan) {
    const place = at(plan, name);
    bones.get(name)!.position.copy(parent ? place.sub(at(plan, parent)) : place);
    (parent ? bones.get(parent)! : scene).add(bones.get(name)!);
  }
  const all = plan.map(([name]) => bones.get(name)!);
  const skin = plan.flatMap(([name, parent, , , , bare]) => {
    // A leg of one bone reaches down to its end.
    if (bare && !name.endsWith("_end")) return [];
    const i = plan.findIndex(([n]) => n === (bare ? parent : name));
    const box = new BoxGeometry(0.06, 0.06, 0.06).translate(...at(plan, name).toArray());
    const n = box.getAttribute("position").count;
    box.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(n * 4).map((_, k) => (k % 4 ? 0 : i)), 4));
    box.setAttribute("skinWeight", new BufferAttribute(new Float32Array(n * 4).map((_, k) => (k % 4 ? 0 : 1)), 4));
    return [box];
  });
  const mesh = new SkinnedMesh(mergeGeometries(skin), new MeshBasicMaterial());
  scene.add(mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new Skeleton(all));
  const top = bones.get(plan[0]![0])!;
  const [x, y, z] = top.position.toArray();
  const lean = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.1);
  const times = [0, 0.5, 1];
  const down = [new VectorKeyframeTrack(`${top.name}.position`, times, [x!, y!, z!, x!, y! - 0.1, z!, x!, y!, z!]), new QuaternionKeyframeTrack(`${bones.get("Head")?.name ?? top.name}.quaternion`, times, [0, 0, 0, 1, ...lean.toArray(), 0, 0, 0, 1])];
  const animations = [new AnimationClip("AnimalArmature|Idle", 1, down), new AnimationClip("AnimalArmature|AnimalArmature|Bow", 1, [down[1]!.clone()]), new AnimationClip("Idle", 1, down.map((t) => t.clone()))];
  return new Blob([(await new GLTFExporter().parseAsync(scene, { binary: true, animations })) as ArrayBuffer]);
}
const place = (r: ReadModel, part: string, pose = new Pose(r.source.rig)) => pose.getWorldPos(new Humanoid(r.source.rig).need(part));

describe("an animal that brings a skeleton of its own", () => {
  it.each(Object.entries(PLANS))("is understood %s", async (_, plan) => {
    const got = await readModelFile(await fileOf(plan), "beast.glb");
    const body = new Humanoid(got.source.rig);
    expect([got.how, got.hasMesh, body.fourLegged, body.missing()]).toEqual(["shape", true, true, []]);
    // It looks forward with its left at its left, and its front legs are the ones by its head.
    expect(place(got, "hand_l").x).toBeGreaterThan(0.1);
    expect(place(got, "foot_r").x).toBeLessThan(-0.1);
    expect(place(got, "hand_l").z).toBeGreaterThan(place(got, "foot_l").z + 0.5);
    expect(place(got, "head").z).toBeGreaterThan(0.3);
    for (const p of ["upperarm_l", "thigh_l"]) expect(place(got, p).y).toBeGreaterThan(0.5);
    for (const p of ["lowerarm_r", "calf_r"]) expect(place(got, p).y).toBeGreaterThan(place(got, p === "calf_r" ? "foot_r" : "hand_r").y + 0.15);
    // The same take under two names comes in once.
    expect(got.motions().map((m) => m.name)).toEqual(["Idle", "Bow"]);
  });

  it("is turned to the front, and its sides are told by where it looks", async () => {
    const plan = PLANS["whose feet hang from nothing"];
    // Its maker saw it from the front, and so named left and right the other way round.
    const got = await readModelFile(await fileOf(plan, Math.PI / 2, (n) => n.replace(/[LR]$/, (s) => (s === "L" ? "R" : "L"))), "beast.glb");
    expect(got.notes.map((n) => n.text).join(" ")).toContain("turned to the front");
    expect(place(got, "head").z).toBeGreaterThan(0.3);
    expect(place(got, "hand_l").x).toBeGreaterThan(0.1);
    expect(got.source.rig.parts!.upperarm_l).toBe("FrontUpperLegR");
  });

  it("keeps loose feet where its animations had them, now hanging from the legs", async () => {
    const plan = PLANS["whose feet hang from nothing"];
    const got = await readModelFile(await fileOf(plan), "beast.glb");
    const { rig } = got.source;
    expect(got.notes.map((n) => n.text).join(" ")).toContain("joined to its legs");
    for (const s of ["L", "R"]) for (const p of ["Front", "Back"]) expect(rig.bones[rig.bones[rig.find(`IK${p}Leg${s}`)]!.parent]!.name).toBe(`${p}LowerLeg${s}`);
    expect(rig.parts).toMatchObject({ hand_l: "IKFrontLegL", foot_l: "BackLowerLegL", toe_l: "IKBackLegL", clavicle_r: "FrontShoulderR", pelvis: "Back" });
    const [idle] = got.motions();
    const pose = sampleMotion(idle!, 15, new Pose(rig));
    expect(place(got, "head", pose).y).toBeCloseTo(place(got, "head").y - 0.1, 2);
    for (const p of ["hand_l", "hand_r", "toe_l", "toe_r"]) expect(place(got, p, pose).distanceTo(place(got, p))).toBeLessThan(0.002);
    const { steps, seam } = measure(rig, idle!);
    expect(steps).toHaveLength(4);
    expect(Math.max(...steps.map((s) => s.slides))).toBeLessThan(0.3);
    expect(seam).toBeLessThan(0.1);
  });

  it.each(["whose feet hang from nothing", "without a name for any bone"] as const)("lifts the other paw when mirrored, %s", async (kind) => {
    const { source: { rig } } = await readModelFile(await fileOf(PLANS[kind]), "beast.glb");
    const body = new Humanoid(rig);
    const pose = new Pose(rig);
    const knee = body.need("lowerarm_l");
    pose.setWorldRot(knee, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1).multiply(pose.getWorldRot(knee)));
    const lifted = pose.getWorldPos(body.need("hand_l"));
    const other = mirrorPose(rig, pose);
    expect(other.getWorldPos(body.need("hand_r")).distanceTo(lifted.clone().setX(-lifted.x))).toBeLessThan(0.002);
    expect(other.getWorldPos(body.need("hand_l")).y).toBeCloseTo(new Pose(rig).getWorldPos(body.need("hand_l")).y, 3);
  });

  it.each(["whose feet hang from nothing", "with one bone for each leg"] as const)("takes over a gait made for another animal and lands on its own feet, %s", async (kind) => {
    const { source: { rig } } = await readModelFile(await fileOf(PLANS[kind]), "beast.glb");
    const horse = readRig(buildAnimal(ANIMALS.horse!)).rig;
    const walk = gaitMotion(horse, ANIMALS.horse!, { ...NATURAL, gait: "walk" }).motion;
    const made = retarget(walk, horse, rig);
    const [rest, pose, body] = [new Pose(rig), new Pose(rig), new Humanoid(rig)];
    const lowest = body.stands().map(({ toe }) => Math.min(...Array.from({ length: made.frames }, (_, f) => sampleMotion(made, f, pose).getWorldPos(toe).y)) - rest.getWorldPos(toe).y);
    expect(lowest).toHaveLength(4);
    for (const off of lowest) expect(Math.abs(off)).toBeLessThan(0.012);
    expect(measure(rig, made).steps.length).toBe(measure(horse, walk).steps.length);
  });

  it("can be worked on and sent out like any other body", async () => {
    const got = await readModelFile(await fileOf(PLANS["whose feet hang from nothing"]), "beast.glb");
    const { rig } = got.source;
    const [idle] = got.motions();
    for (const made of [mirrored(rig, idle!), giveWeight(rig, idle!, { ...NO_WEIGHT, pin: true, loop: true, smooth: 0.4 })]) {
      expect([...made.pos, ...made.rot].every(Number.isFinite)).toBe(true);
      expect(place(got, "toe_l", sampleMotion(made, 15, new Pose(rig))).distanceTo(place(got, "toe_l"))).toBeLessThan(0.03);
    }
    const again = await readModelFile(new Blob([(await exportGlb(got.model, got.source, [idle!], { mesh: true })) as BlobPart]), "again.glb");
    expect(new Humanoid(again.source.rig).fourLegged).toBe(true);
    const [a, b] = [new Pose(rig), new Pose(again.source.rig)];
    sampleMotion(idle!, 15, a);
    sampleMotion(again.motions()[0]!, 15, b);
    for (const p of ["head", "hand_l", "toe_r"]) expect(place(got, p, a).distanceTo(place(again, p, b))).toBeLessThan(0.004);
  });

  it("is not turned round when its heels stand ahead of its paws", async () => {
    // Limber's own names, with the hind legs stretched far back in the middle of a step.
    const plan: Plan = [["root", "", 0, 0, 0, "bare"], ["pelvis", "root", 0, 0.7, -0.4], ["spine_01", "pelvis", 0, 0.7, 0], ["neck_01", "spine_01", 0, 0.8, 0.4], ["head", "neck_01", 0, 1, 0.6], ...both((s, k) => {
      const e = s.toLowerCase();
      return [[`thigh_${e}`, "pelvis", 0.1 * k, 0.6, -0.4], [`calf_${e}`, `thigh_${e}`, 0.1 * k, 0.4, -0.35], [`foot_${e}`, `calf_${e}`, 0.1 * k, 0.2, -0.45], [`ball_${e}`, `foot_${e}`, 0.1 * k, 0.03, -0.6],
        [`upperarm_${e}`, "spine_01", 0.1 * k, 0.6, 0.3], [`lowerarm_${e}`, `upperarm_${e}`, 0.1 * k, 0.4, 0.25], [`hand_${e}`, `lowerarm_${e}`, 0.1 * k, 0.15, 0.3], [`paw_${e}`, `hand_${e}`, 0.1 * k, 0.03, 0.32]];
    })];
    const got = await readModelFile(await fileOf(plan), "cat.glb");
    expect(got.notes.map((n) => n.text)).toEqual([]);
    expect(place(got, "head").z).toBeGreaterThan(0.3);
    expect(got.source.rig.parts!.foot_l).toBe("foot_l");
  });

  it("is not made up where there are no four legs", async () => {
    const snake: Plan = [["Head", "", 0, 0.6, 0.5], ...Array.from({ length: 7 }, (_, n) => [`s${n}`, n ? `s${n - 1}` : "Head", 0, 0.5 - n * 0.07, 0.3 - n * 0.2] as const)];
    await expect(readModelFile(await fileOf(snake), "snake.glb")).rejects.toThrow(NeedsSkeleton);
  });
});

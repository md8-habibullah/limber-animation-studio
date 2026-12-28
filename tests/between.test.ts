import { Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { cleanKeys, countKeys, dropSpots, faceRow, holdFrames, keysFromMotion, moveSpots, shiftTime, spotsOf, tween } from "../src/core/between";
import { FACE, FACE_TWINS, faceOf, shapeAt } from "../src/core/face";
import { Humanoid } from "../src/core/humanoid";
import { applyLayers, easeAt, flatten, keyBone, newLayer, setKey, valueAt } from "../src/core/layers";
import { mirrorPose } from "../src/core/mirror";
import { cut, type Motion, restMotion, sampleMotion, writeFrame } from "../src/core/motion";
import { groupsOf, jointsOf, onlyPart } from "../src/core/part";
import { Pose } from "../src/core/pose";
import { arrange, closeGaps, endOf, splitStrip, stripOf } from "../src/core/strips";
import { loadLibrary } from "./load";

const library = loadLibrary();
const { rig } = library;
const body = new Humanoid(rig);
const walk = library.read("Walk_Loop");
const jog = library.read("Jog_Fwd_Loop");
const punch = library.read("Punch_Cross");
const at = (m: Motion, f: number) => sampleMotion({ ...m, loop: false }, f, new Pose(rig));
/** The furthest any of these joints is turned apart in two poses, in degrees. */
const apart = (a: Pose, b: Pose, joints: Iterable<number> = rig.bones.keys()) => Math.max(...[...joints].filter((j) => j >= 0).map((j) => new Quaternion().fromArray(a.rot, j * 4).angleTo(new Quaternion().fromArray(b.rot, j * 4)) * (180 / Math.PI)));
const off = (a: Pose, b: Pose) => Math.max(...a.worldPos.map((v, i) => Math.abs(v - b.worldPos[i]!)));

describe("parts of a body", () => {
  it("splits a person into parts that meet without a gap", () => {
    expect(groupsOf(body)).toHaveLength(12);
    const [up, low] = [jointsOf(body, "upper_body"), jointsOf(body, "lower_body")];
    expect([...up].filter((b) => low.has(b))).toEqual([]);
    expect(up.has(body.need("hand_l")) && up.has(body.need("head")) && low.has(body.need("foot_r")) && low.has(body.need("pelvis"))).toBe(true);
    for (const b of jointsOf(body, "hand_l")) if (b >= 0) expect(jointsOf(body, "arm_l").has(b), rig.bones[b]!.name).toBe(true);
  });
  it("changes only the joints it is told to", () => {
    const arms = jointsOf(body, "arms");
    const mixed = onlyPart(rig, walk, punch, arms);
    expect(mixed.frames).toBe(walk.frames);
    const others = [...rig.bones.keys()].filter((b) => !arms.has(b));
    for (const f of [0, 9, 20]) {
      expect(apart(at(mixed, f), at(walk, f), others)).toBeLessThan(0.05);
      expect(apart(at(mixed, f), at(punch, Math.min(f, punch.frames - 1)), arms)).toBeLessThan(0.05);
    }
  });
});

describe("in-between tools", () => {
  const [before, now, after] = [at(walk, 0), at(walk, 9), at(walk, 20)];
  const round = { before, now, after, at: 9 / 20, sample: (t: number) => at(walk, t * 20) };
  it("reaches the keys on both sides, and leaves the pose alone in the middle", () => {
    expect(apart(tween(rig, "breakdown", -1, round), before)).toBeLessThan(0.05);
    expect(apart(tween(rig, "breakdown", 1, round), after)).toBeLessThan(0.05);
    expect(apart(tween(rig, "neighbor", -1, round), before)).toBeLessThan(0.05);
    expect(apart(tween(rig, "rest", 1, round), new Pose(rig))).toBeLessThan(0.05);
    for (const kind of ["neighbor", "ease", "push", "rest"] as const) expect(apart(tween(rig, kind, 0, round), now), kind).toBeLessThan(0.05);
  });
  it("pushes a pose further than it was, and pulls it back to the line between the keys", () => {
    const line = tween(rig, "push", -1, round);
    const [soft, own, strong] = [tween(rig, "push", -0.5, round), now, tween(rig, "push", 0.5, round)].map((p) => apart(p, line));
    expect(soft!).toBeLessThan(own!);
    expect(strong!).toBeGreaterThan(own! * 1.3);
  });
  it("shifts a joint in time, round the end of a loop", () => {
    const arm = jointsOf(body, "arm_l");
    const late = shiftTime(rig, walk, arm, 4);
    expect(apart(at(late, 10), at(walk, 6), arm)).toBeLessThan(0.05);
    expect(apart(at(late, 0), at(late, walk.frames - 1))).toBeLessThan(0.3);
    expect(apart(at(late, 10), at(walk, 10), jointsOf(body, "legs"))).toBeLessThan(0.05);
  });
  it("holds each pose for two or three frames", () => {
    const twos = holdFrames(rig, walk, 2);
    expect(apart(at(twos, 6), at(twos, 7))).toBeLessThan(0.05);
    expect(apart(at(twos, 7), at(twos, 8))).toBeGreaterThan(0.5);
    expect(apart(at(twos, walk.frames - 1), at(walk, walk.frames - 1))).toBeLessThan(0.05);
  });
  it("makes few keys that play the same animation", () => {
    const layer = keysFromMotion(rig, walk);
    const made = flatten(rig, restMotion(rig, "", walk.frames, walk.fps), [layer]);
    const all = [...layer.rot.keys()].length * walk.frames;
    expect(countKeys(layer)).toBeLessThan(all * 0.6);
    for (let f = 0; f < walk.frames; f++) { expect(apart(at(made, f), at(walk, f))).toBeLessThan(1.6); expect(off(at(made, f), at(walk, f))).toBeLessThan(0.05); }
  });
  it("takes away keys that change nothing, and no others", () => {
    let layer = newLayer("Edits");
    for (const [frame, v] of [[0, 0], [5, 0.05], [10, 0.1], [20, 0.3]] as const) layer = setKey(layer, "pos", 1, { frame, value: [v, 0, 0], ease: "linear" });
    const clean = cleanKeys(layer);
    expect(clean.pos.get(1)!.map((k) => k.frame)).toEqual([0, 10, 20]);
    for (let f = 0; f <= 20; f++) expect(valueAt(clean.pos.get(1)!, f)[0]).toBeCloseTo(valueAt(layer.pos.get(1)!, f)[0]!, 4);
  });
  it("moves, copies and drops picked keys, of joints and of the face", () => {
    let layer = newLayer("Edits");
    for (const frame of [0, 10, 20]) layer = setKey(setKey(layer, "pos", 3, { frame, value: [frame, 0, 0], ease: "smooth" }), "face", 5, { frame, value: [frame / 20], ease: "smooth" });
    expect(spotsOf(layer)).toHaveLength(6);
    const spots = [{ bone: 3, frame: 10 }, { bone: faceRow(5), frame: 10 }];
    const moved = moveSpots(layer, spots, (f) => f + 10);
    expect(moved.pos.get(3)!.map((k) => [k.frame, k.value[0]])).toEqual([[0, 0], [20, 10]]);
    expect(moved.face.get(5)!.map((k) => [k.frame, k.value[0]])).toEqual([[0, 0], [20, 0.5]]);
    expect(moveSpots(layer, spots, (f) => f + 3, true).pos.get(3)).toHaveLength(4);
    expect(dropSpots(layer, spots).face.get(5)!.map((k) => k.frame)).toEqual([0, 20]);
  });
  it("starts and ends every way of easing where it should", () => {
    for (const ease of ["smooth", "linear", "in", "out", "over"] as const) { expect(easeAt(ease, 0), ease).toBeCloseTo(0, 6); expect(easeAt(ease, 1), ease).toBeCloseTo(1, 6); }
    expect(Math.max(...Array.from({ length: 20 }, (_, i) => easeAt("over", i / 20)))).toBeGreaterThan(1.05);
    const turn = (d: number) => new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 } as never, (d * Math.PI) / 180).toArray();
    const past = new Quaternion().fromArray(valueAt([{ frame: 0, value: turn(0), ease: "over" }, { frame: 20, value: turn(50), ease: "linear" }], 14));
    expect(past.angleTo(new Quaternion().fromArray(turn(0))) * (180 / Math.PI)).toBeGreaterThan(52);
  });
});

describe("strips", () => {
  it("plays one after another, going on from where the one before stood", () => {
    const strips = [stripOf(walk), stripOf(jog, walk.frames - 1 - 6)];
    const made = arrange(rig, strips, "Walk and jog", 30);
    expect(made.frames).toBe(walk.frames + jog.frames - 1 - 6);
    let jump = 0;
    for (let f = 1; f < made.frames; f++) jump = Math.max(jump, off(at(made, f), at(made, f - 1)));
    const own = Math.max(...[walk, jog].flatMap((m) => Array.from({ length: m.frames - 1 }, (_, f) => off(at(m, f), at(m, f + 1)))));
    expect(jump).toBeLessThan(own * 1.6);
    expect(apart(at(made, 0), at(walk, 0))).toBeLessThan(0.05);
    // Only the way it faces differs, since it goes on from where the walk ended.
    expect(apart(at(made, made.frames - 1), at(jog, jog.frames - 1), jointsOf(body, "upper_body"))).toBeLessThan(0.2);
  });
  it("repeats, speeds up and leaves an untouched one exactly as it was", () => {
    expect(arrange(rig, [stripOf(walk)], "Walk", 30).rot).toBe(walk.rot);
    const twice = arrange(rig, [stripOf(walk, 0, { times: 2 })], "Walk", 30);
    expect(twice.frames).toBe(2 * (walk.frames - 1) + 1);
    expect(apart(at(twice, walk.frames + 4), at(walk, 5))).toBeLessThan(0.05);
    expect(arrange(rig, [stripOf(walk, 0, { speed: 2 })], "Walk", 30).frames).toBe(Math.round((walk.frames - 1) / 2) + 1);
  });
  it("holds the last pose in a gap", () => {
    const made = arrange(rig, [stripOf(punch), stripOf(walk, punch.frames + 9)], "Gap", 30);
    expect(apart(at(made, punch.frames - 1), at(made, punch.frames + 8))).toBeLessThan(0.05);
  });
  it("lets a strip on the upper row change its joints only, and fades it", () => {
    const arm = [...jointsOf(body, "arm_r")];
    const made = arrange(rig, [stripOf(walk, 0, { times: 3 }), stripOf(punch, 20, { joints: arm, fade: 4 })], "Walk, punch", 30);
    const under = arrange(rig, [stripOf(walk, 0, { times: 3 })], "Walk", 30);
    expect(apart(at(made, 30), at(under, 30), arm)).toBeGreaterThan(10);
    expect(apart(at(made, 30), at(under, 30), jointsOf(body, "legs"))).toBeLessThan(0.05);
    expect(apart(at(made, 10), at(under, 10))).toBeLessThan(0.05);
  });
  it("cuts in two and closes gaps", () => {
    const [a, b] = splitStrip(stripOf(walk), 12, 30)!;
    expect([endOf(a!, 30), b!.at, endOf(b!, 30)]).toEqual([12, 12, walk.frames - 1]);
    const again = arrange(rig, [a!, b!], "Walk", 30);
    expect(off(at(again, 20), at(walk, 20))).toBeLessThan(0.002);
    expect(closeGaps([stripOf(walk, 5), stripOf(jog, 90)], 30, 4).map((s) => s.at)).toEqual([0, walk.frames - 1 - 4]);
  });
});

describe("faces in poses and animations", () => {
  const smile = faceOf({ mouthSmileLeft: 0.8, eyeBlinkRight: 1, eyeLookInLeft: 0.4 });
  const shown = restMotion(rig, "Smile", 11);
  for (let f = 0; f < 11; f++) { const p = new Pose(rig); smile.forEach((v, i) => { p.face[i] = (v * f) / 10; }); writeFrame(shown, f, p); }
  it("knows 52 shapes and the other side of each", () => {
    expect(FACE).toHaveLength(52);
    FACE_TWINS.forEach((t, i) => expect(FACE_TWINS[t], FACE[i]).toBe(i));
    expect(FACE[FACE_TWINS[shapeAt("eyeLookInLeft")]!]).toBe("eyeLookOutRight");
    expect(FACE[FACE_TWINS[shapeAt("jawLeft")]!]).toBe("jawRight");
  });
  it("carries them through cutting, layers and mirroring", () => {
    expect(at(shown, 5).face[shapeAt("mouthSmileLeft")]).toBeCloseTo(0.4, 4);
    expect(at(cut(shown, 5, 10), 0).face[shapeAt("eyeBlinkRight")]).toBeCloseTo(0.5, 4);
    expect(mirrorPose(rig, at(shown, 10)).face[shapeAt("mouthSmileRight")]).toBeCloseTo(0.8, 4);
    const layers = keyBone([newLayer("Edits")], 0, shown, rig, "face", shapeAt("jawOpen"), 5, [0.7]);
    expect(applyLayers(layers, 5, at(shown, 5)).face[shapeAt("jawOpen")]).toBeCloseTo(0.7, 4);
    expect(sampleMotion(flatten(rig, shown, layers), 5, new Pose(rig)).face[shapeAt("jawOpen")]).toBeCloseTo(0.7, 4);
    const keys = keysFromMotion(rig, shown);
    expect(keys.face.get(shapeAt("mouthSmileLeft"))!.map((k) => k.frame)).toEqual([0, 10]);
  });
  it("leaves animations without a face as small as before", () => {
    expect(walk.face).toBeUndefined();
    expect(flatten(rig, walk, []).face).toBeUndefined();
  });
});

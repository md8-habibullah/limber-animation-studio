import { beforeAll, describe, expect, it } from "vitest";
import { matchParts, NEEDED, partLabel, partsByName, skeletonKey, twinOf, withSpineOf, wrongWith } from "../src/core/match";
import { Rig, readRig } from "../src/core/rig";
import { loadCharacter } from "./load";
import { bonesOf, SKELETONS } from "./skeletons";

const rigFrom = (text: string) => new Rig(bonesOf(text));
let body: Rig;
/** The mannequin's skeleton under other names. */
const renamed = (name: (n: string, i: number) => string) => new Rig(body.bones.map((b, i) => ({ ...b, name: name(b.name, i) })));
beforeAll(async () => { body = readRig(await loadCharacter()).rig; });

describe("telling which bone is which", () => {
  it.each(Object.keys(SKELETONS))("knows a body's parts by the names of %s", (kind) => {
    const { how, gaps, parts } = matchParts(rigFrom(SKELETONS[kind as keyof typeof SKELETONS]));
    expect([how, gaps]).toEqual(["names", []]);
    for (const p of NEEDED) if (/_[lr]$/.test(p)) expect(parts[p], p).toMatch(p.endsWith("l") ? /left|l/i : /right|r/i);
    expect(new Set(Object.values(parts)).size).toBe(Object.values(parts).length);
  });

  it.each([
    ["biped", { pelvis: "Bip01 Pelvis", upperarm_l: "Bip01 L UpperArm", thumb1_l: "Bip01 L Finger0", index2_l: "Bip01 L Finger11", spine1: "Bip01 Spine" }],
    ["ue5", { pelvis: "pelvis", lowerarm_l: "lowerarm_l", index1_l: "index_01_l", spine5: "spine_05" }],
    ["cc", { pelvis: "CC_Base_Hip", thigh_l: "CC_Base_L_Thigh", middle1_l: "CC_Base_L_Mid1", neck: "CC_Base_NeckTwist01" }],
    ["bvh", { upperarm_l: "LeftShoulder", clavicle_l: "LeftCollar", hand_l: "LeftWrist", thigh_l: "LeftHip", foot_l: "LeftAnkle" }],
    ["smpl", { foot_l: "L_Ankle", toe_l: "L_Foot", hand_l: "L_Wrist" }],
    ["daz", { pelvis: "hip", upperarm_l: "lShldrBend", lowerarm_l: "lForearmBend", calf_l: "lShin", toe_l: "lToe" }],
    ["rigify", { pelvis: "spine", spine1: "spine001", neck: "spine004", head: "spine006", thigh_l: "thighL", calf_l: "shinL", upperarm_r: "upper_armR", index1_l: "f_index01L", thumb1_l: "thumb01L" }],
    ["sketchfab", { pelvis: "mixamorigHips_02", upperarm_l: "mixamorigLeftArm_09", clavicle_l: "mixamorigLeftShoulder_08", index3_l: "mixamorigLeftHandIndex3_014" }],
  ] as const)("tells the names of %s that mean something else elsewhere", (kind, want) => {
    expect(matchParts(rigFrom(SKELETONS[kind])).parts).toMatchObject(want);
  });

  it("knows a body by its shape when the names say nothing", () => {
    const right = partsByName(body);
    const rig = renamed((_, i) => `n${i}`);
    const { how, gaps, parts } = matchParts(rig);
    expect([how, gaps]).toEqual(["shape", []]);
    for (const p of [...NEEDED, "clavicle_l", "toe_r", "thumb1_l", "index2_l", "middle1_r", "pinky3_r"]) expect(parts[p], p).toBe(`n${body.need(right[p]!)}`);
  });

  it("does not claim a body where there is none", () => {
    expect(matchParts(rigFrom("lid>hinge>handle|lid>lock")).gaps.length).toBeGreaterThan(10);
    const oneLeg = body.bones.filter((b) => !/^(thigh|calf|foot|ball)_l/.test(b.name));
    const at = new Map(oneLeg.map((b, i) => [b.name, i]));
    const rig = new Rig(oneLeg.map((b) => ({ ...b, parent: b.parent < 0 ? -1 : at.get(body.bones[b.parent]!.name)! })));
    expect(matchParts(rig).gaps).toEqual(["thigh_l", "calf_l", "foot_l"]);
  });
});

describe("pairing bones by hand", () => {
  it("finds the same bone on the other side by name, and by place where names say nothing", () => {
    const name = (rig: Rig, bone: string) => rig.bones[twinOf(rig, rig.need(bone))]?.name;
    expect(name(body, "upperarm_l")).toBe("upperarm_r");
    expect(name(rigFrom(SKELETONS.sketchfab.replace(/_0\d+/g, "")), "mixamorigLeftArm")).toBe("mixamorigRightArm");
    expect(name(rigFrom(SKELETONS.daz), "rHand")).toBe("lHand");
    expect(name(rigFrom(SKELETONS.blenderMeta), "thighL")).toBe("thighR");
    const plain = renamed((_, i) => `n${i}`);
    for (const part of ["upperarm", "hand", "calf", "index_02"]) expect(name(plain, `n${body.need(`${part}_l`)}`), part).toBe(`n${body.need(`${part}_r`)}`);
    expect(twinOf(plain, body.need("spine_02"))).toBe(-1);
  });

  it("says what keeps a pairing from working", () => {
    const good = partsByName(body);
    expect(wrongWith(body, good)).toBeNull();
    const { hand_l: _, ...less } = good;
    expect(wrongWith(body, less)).toBe("Left hand has no bone yet.");
    expect(wrongWith(body, { ...good, hand_l: good.lowerarm_l! })).toContain("have the same bone");
    expect(wrongWith(body, { ...good, calf_l: good.calf_r!, calf_r: good.calf_l! })).toContain("does not hang from");
  });

  it("fills in the spine, and tells two skeletons apart", () => {
    const parts = Object.fromEntries(Object.entries(partsByName(body)).filter(([p]) => !p.startsWith("spine")));
    expect(withSpineOf(body, parts)).toMatchObject({ spine1: "spine_01", spine3: "spine_03" });
    expect(skeletonKey(body)).toBe(skeletonKey(new Rig(body.bones)));
    expect(skeletonKey(body)).not.toBe(skeletonKey(renamed((n) => `${n}x`)));
    expect(partLabel("upperarm_l")).toBe("Left upper arm");
  });
});

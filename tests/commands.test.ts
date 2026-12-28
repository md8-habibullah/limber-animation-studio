import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { checked, group, int, list, meant, named, need, num, objectOf, one, point, text, yes } from "../src/commands/fields";
import {
  ANIMAL_NAMES, BACKDROP_NAMES, BALLOON_NAMES, COMMANDS, DIRECTION_NAMES, GAIT_NAMES, HAND_NAMES, infoOf, LAYOUT_NAMES, LEVEL_NAMES, LOOK_NAMES, MARK_NAMES, NAMES, PAPER_NAMES, PIECE_NAMES, PROP_NAMES,
  EASE_NAMES, FORMAT_NAMES, GROUP_NAMES, TWEEN_NAMES, schemaOf, simpleSchemaOf, SIZE_NAMES, STYLE_NAMES, STYLE_OF_NAMES, TARGET_NAMES,
} from "../src/commands/list";
import { clashes, commandOf, fits, KEY_GROUPS, keysOf, type Pressed, useKeys } from "../src/commands/keys";
import { TWEENS } from "../src/core/between";
import { standing } from "../src/core/blend";
import { Humanoid } from "../src/core/humanoid";
import { applyLayers, flatten } from "../src/core/layers";
import { type Motion, restMotion, sampleMotion } from "../src/core/motion";
import { NAME_STYLES } from "../src/core/names";
import { GROUPS } from "../src/core/part";
import { Pose } from "../src/core/pose";
import { inPlace, retarget } from "../src/core/retarget";
import { ANIMALS, GAITS } from "../src/labs/animals";
import { BALLOONS, LAYOUTS, PAPERS } from "../src/labs/comic";
import { STYLES } from "../src/labs/ink";
import { MARKS } from "../src/labs/joints";
import { measure } from "../src/labs/measure";
import { PIECES } from "../src/labs/pieces";
import { changePose, poseLayer } from "../src/labs/posing";
import { asItIs, giveWeight, joinAll, MOVES, NO_WEIGHT, reshape, walkPath } from "../src/labs/recipes";
import { DIRECTIONS, LOOKS } from "../src/labs/shape";
import { LEVELS, SIZES } from "../src/labs/shots";
import { FORMATS, TARGET_IDS } from "../src/labs/targets";
import { HAND_SHAPES, handShape, PROPS } from "../src/labs/weapons";
import { BACKDROPS } from "../src/ui/backdrops";
import { EASES } from "../src/core/layers";
import { finds } from "../src/commands/words";
import { loadLibrary } from "./load";

const library = loadLibrary();
const { rig } = library;
const body = new Humanoid(rig);

describe("settings", () => {
  const schema = objectOf({
    speed: need(num("How fast", 0.25, 3)), times: int("How often", 1, 10), on: yes("On"), mood: one("Mood", ["tired", "proud"]),
    names: list("Names", text("A name"), 1, 3), at: point("A place", 2), bones: named("Bones", text("A bone")), keys: list("Keys", group("A key", { frame: need(int("When", 0, 100)) }), 1, 5),
  });
  it("leaves good settings alone and puts right what was clearly meant", () => {
    const good = { speed: 1.5, times: 3, on: false, mood: "tired", names: ["a"], at: [1, 2], bones: { head: "Kopf" }, keys: [{ frame: 4 }] };
    expect(checked(schema, good)).toEqual(good);
    expect(checked(schema, { speed: "2", on: "yes", mood: "Tired", names: "walk", at: "[1, 2]", keys: "[{\"frame\": \"7\"}]", times: null })).toEqual({ speed: 2, on: true, mood: "tired", names: ["walk"], at: [1, 2], keys: [{ frame: 7 }] });
  });
  it("says in plain words what is wrong", () => {
    const said = (v: unknown) => { try { checked(schema, v); return "nothing"; } catch (e) { return (e as Error).message; } };
    expect(said({})).toBe('"speed" is missing. How fast');
    expect(said({ speed: 9 })).toBe('"speed" must be from 0.25 to 3. It was 9.');
    expect(said({ speed: 1, sped: 2 })).toBe('There is no "sped". Did you mean "speed"?');
    expect(said({ speed: 1, mood: "tird" })).toBe('"mood" cannot be "tird". Did you mean "tired"? Choose one of: tired, proud.');
    expect(said({ speed: 1, at: [1] })).toBe('"at" needs 2 numbers.');
    expect(said({ speed: 1, keys: [{ frame: 1 }, { frme: 2 }] })).toBe('There is no "keys[1].frme". Did you mean "frame"?');
    expect(said("walk")).toBe("The settings must be an object with named values.");
    expect(said({ speed: 1, names: [] })).toBe('"names" is empty.');
    expect(said({ speed: Number.NaN })).toBe('"speed" must be a number.');
  });
  it("finds the name that was meant", () => {
    expect(meant("walk loop", ["Walk_Loop", "Jog_Fwd_Loop"])).toBe("Walk_Loop");
    expect(meant("wlak_loop", ["Walk_Loop", "Jog_Fwd_Loop"])).toBe("Walk_Loop");
    expect(meant("swimming", ["Walk_Loop", "Jog_Fwd_Loop"])).toBeNull();
  });
});

describe("the list of commands", () => {
  it("offers what the tools offer, by the same names", () => {
    const same = (a: readonly string[], b: readonly string[]) => expect([...a].sort()).toEqual([...b].sort());
    same(TARGET_NAMES, TARGET_IDS);
    same(FORMAT_NAMES, Object.keys(FORMATS));
    same(STYLE_OF_NAMES, NAME_STYLES);
    same(LOOK_NAMES, Object.keys(LOOKS));
    same(GROUP_NAMES, GROUPS);
    same(TWEEN_NAMES, TWEENS);
    same(EASE_NAMES, EASES.map(([e]) => e));
    same(DIRECTION_NAMES, DIRECTIONS.map(([, n]) => n));
    same(PROP_NAMES, PROPS.map((p) => p.id));
    same(HAND_NAMES, Object.keys(HAND_SHAPES));
    same(ANIMAL_NAMES, Object.keys(ANIMALS));
    same(GAIT_NAMES, Object.keys(GAITS));
    same(PIECE_NAMES, PIECES.map((p) => p.id));
    same(STYLE_NAMES, Object.keys(STYLES));
    same(BACKDROP_NAMES, Object.keys(BACKDROPS));
    same(SIZE_NAMES, Object.keys(SIZES));
    same(LEVEL_NAMES, Object.keys(LEVELS));
    same(PAPER_NAMES, Object.keys(PAPERS));
    same(LAYOUT_NAMES, Object.keys(LAYOUTS));
    same(BALLOON_NAMES, Object.keys(BALLOONS));
    same(MARK_NAMES, MARKS);
    same(COMMANDS.walk_path.settings.path.schema.items!.properties!.then!.enum!, MOVES.map(([n]) => n));
    expect(PROP_NAMES.filter((n) => PROPS.find((p) => p.id === n)!.second)).toEqual(["sword", "axe", "spear", "pistol", "rifle"]);
  });
  it("describes every setting, and gives no key twice", () => {
    const walk = (name: string, s: ReturnType<typeof schemaOf>) => {
      for (const [k, v] of Object.entries(s.properties ?? {})) { expect(v.description, `${name}.${k}`).toBeTruthy(); walk(`${name}.${k}`, v); }
      if (s.items) walk(`${name}[]`, s.items);
    };
    for (const n of NAMES) { walk(n, schemaOf(n)); expect(infoOf(n).about.length).toBeGreaterThan(5); }
    const keys = NAMES.flatMap((n) => infoOf(n).keys ?? []);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("keeps the tools few and their descriptions short enough for an AI to read", () => {
    const tools = NAMES.filter((n) => infoOf(n).tool);
    expect(tools.length).toBeLessThanOrEqual(26);
    const size = tools.reduce((sum, n) => sum + JSON.stringify({ name: n, description: infoOf(n).about, inputSchema: schemaOf(n) }).length, 0);
    // About four letters make a token. More than this crowds out the work itself.
    expect(size / 4).toBeLessThan(11_000);
    const simple = NAMES.filter((n) => infoOf(n).simple);
    expect(simple.length).toBeLessThanOrEqual(15);
    expect(simple.reduce((sum, n) => sum + JSON.stringify({ name: n, description: infoOf(n).about, inputSchema: simpleSchemaOf(n) }).length, 0) / 4).toBeLessThan(2_600);
  });
  it("needs a person for everything that is gone for good", () => {
    expect(NAMES.filter((n) => infoOf(n).effect === "deletes")).toEqual(["delete"]);
    expect(infoOf("delete").tool).toBeUndefined();
  });
});

/** The library's body turned 70 degrees and moved, so that nothing works by luck because it faces along an axis. */
const rests = [["at rest", restMotion(rig, "Rest", 31)], ["in a walk", library.read("Walk_Loop")], ["sitting", library.read("Sitting_Idle_Loop")]] as const;
describe("posing in words", () => {
  const bodyOf = (pose: Pose) => {
    const { place, yaw } = standing(body, pose);
    return (part: string) => pose.getWorldPos(body.need(part)).sub(place).applyAxisAngle(new Vector3(0, 1, 0), -yaw);
  };
  const tried = (motion: Motion, frame: number, parts: Parameters<typeof changePose>[2]) => {
    const was = sampleMotion({ ...motion, loop: false }, frame, new Pose(rig));
    return [bodyOf(was), bodyOf(changePose(body, new Pose(rig).copy(was), parts))] as const;
  };
  for (const [how, motion] of rests) it(`means the same ${how}`, () => {
    for (const s of ["l", "r"] as const) {
      const out = s === "l" ? 1 : -1;
      let [a, b] = tried(motion, 10, { [`upper_arm_${s}`]: { forward: 40 } });
      expect(b(`lowerarm_${s}`).z - a(`lowerarm_${s}`).z, `${s} arm forward`).toBeGreaterThan(0.08);
      [a, b] = tried(motion, 10, { [`upper_leg_${s}`]: { forward: 30 } });
      expect(b(`foot_${s}`).z + b(`foot_${s}`).y - a(`foot_${s}`).z - a(`foot_${s}`).y, `${s} leg forward and up`).toBeGreaterThan(0.1);
      [a, b] = tried(motion, 10, { [`upper_leg_${s}`]: { out: 25 } });
      expect((b(`calf_${s}`).x - a(`calf_${s}`).x) * out, `${s} leg out`).toBeGreaterThan(0.08);
      for (const [part, upper, end] of [["lower_arm", "upperarm", "hand"], ["lower_leg", "thigh", "foot"]] as const) {
        [a, b] = tried(motion, 10, { [`${part}_${s}`]: { bend: 30 } });
        const far = (p: typeof a) => p(`${upper}_${s}`).distanceTo(p(`${end}_${s}`));
        expect(far(b), `${s} ${part} bend`).toBeLessThan(far(a) - 0.005);
      }
    }
    let [a, b] = tried(motion, 10, { back: { forward: 30 } });
    expect(b("head").z - a("head").z, "back forward").toBeGreaterThan(0.12);
    [a, b] = tried(motion, 10, { back: { out: 20 } });
    expect(b("head").x - a("head").x, "back to its left").toBeGreaterThan(0.08);
    [a, b] = tried(motion, 10, { back: { twist: 30 } });
    expect(b("upperarm_r").z - a("upperarm_r").z, "back turned to its left").toBeGreaterThan(0.04);
  });
  it("raises an arm that hangs, and closes an elbow toward the front", () => {
    const idle = library.read("Idle_Loop");
    for (const s of ["l", "r"] as const) {
      const [a, b] = tried(idle, 0, { [`upper_arm_${s}`]: { out: 80 } });
      expect((b(`lowerarm_${s}`).x - a(`lowerarm_${s}`).x) * (s === "l" ? 1 : -1)).toBeGreaterThan(0.1);
      expect(b(`lowerarm_${s}`).y - a(`lowerarm_${s}`).y).toBeGreaterThan(0.1);
      const [c, d] = tried(idle, 0, { [`lower_arm_${s}`]: { bend: 70 } });
      expect(d(`hand_${s}`).z - c(`hand_${s}`).z).toBeGreaterThan(0.1);
      const [e, f] = tried(restMotion(rig, "Rest", 2), 0, { [`lower_leg_${s}`]: { bend: 60 } });
      expect(f(`foot_${s}`).z - e(`foot_${s}`).z, "a knee closes backward").toBeLessThan(-0.2);
    }
  });
  it("puts hands and feet where it is told, and leaves the feet when the hips sink", () => {
    const idle = library.read("Idle_Loop");
    const [, put] = tried(idle, 0, { hand_r: { to: [-0.2, 1.3, 0.35] } });
    expect(put("hand_r").distanceTo(new Vector3(-0.2, 1.3, 0.35))).toBeLessThan(0.02);
    // The wrist keeps its angle, also when the arm goes from hanging to pointing.
    const was = sampleMotion({ ...idle, loop: false }, 0, new Pose(rig));
    const now = changePose(body, new Pose(rig).copy(was), { hand_r: { to: [-0.3, 1.45, 0.6], fingers: "point" } });
    const wrist = (p: Pose) => new Quaternion().fromArray(p.rot, body.need("hand_r") * 4);
    expect(wrist(now).angleTo(wrist(was))).toBeLessThan(0.001);
    const [a, b] = tried(idle, 0, { hand_l: { move: [0, 0.2, 0.1] } });
    expect(b("hand_l").sub(a("hand_l")).distanceTo(new Vector3(0, 0.2, 0.1))).toBeLessThan(0.03);
    const [c, d] = tried(idle, 0, { hips: { move: [0, -0.15, 0], forward: 10 } });
    expect(d("pelvis").y - c("pelvis").y).toBeCloseTo(-0.15, 2);
    for (const s of ["l", "r"]) expect(d(`foot_${s}`).distanceTo(c(`foot_${s}`))).toBeLessThan(0.02);
  });
  it("shapes a hand, also one that the animation keeps closed", () => {
    const tips = (at: (part: string) => Vector3, side: string) => Object.fromEntries(["index", "middle", "pinky", "thumb"].map((f) => [f, at(`${f}3_${side}`).distanceTo(at(`hand_${side}`))]));
    for (const name of ["Idle_Loop", "Punch_Jab"]) for (const s of ["l", "r"] as const) {
      const [, open] = tried(library.read(name), 5, { [`hand_${s}`]: { fingers: "open" } });
      const [, point] = tried(library.read(name), 5, { [`hand_${s}`]: { fingers: "point" } });
      const [, fist] = tried(library.read(name), 5, { [`hand_${s}`]: { fingers: "fist" } });
      const [o, p, f] = [tips(open, s), tips(point, s), tips(fist, s)] as [Record<string, number>, Record<string, number>, Record<string, number>];
      expect(f.index!, `${name} ${s} fist`).toBeLessThan(o.index! * 0.8);
      expect(p.index!, `${name} ${s} index`).toBeCloseTo(o.index!, 4);
      expect(p.middle!, `${name} ${s} middle`).toBeCloseTo(f.middle!, 4);
    }
    // The fingers move by 98 degrees in this one, and the shape has to stand all the same.
    const combo = library.read("Sword_Regular_Combo");
    const set = { name: "Point", ease: "smooth", fade: 4 } as const;
    const turnsOf = (m: Motion, f: number) => handShape(rig, "r", "point").map(([b, want]) => new Quaternion().fromArray(m.rot, (f * m.bones + b) * 4).angleTo(want) * 57.3);
    const layer = poseLayer(rig, combo, [], [{ frame: 10, parts: { hand_r: { fingers: "point" } } }], { ...set, whole: true });
    const held = flatten(rig, combo, [layer]);
    expect(Math.max(...Array.from({ length: combo.frames }, (_, f) => Math.max(...turnsOf(held, f))))).toBeLessThan(4.5);
    const some = poseLayer(rig, combo, [], [{ frame: 10, parts: { hand_r: { fingers: "point" } } }, { frame: 40, parts: { hand_r: { fingers: "point" } } }], { ...set, whole: false });
    const part = flatten(rig, combo, [some]);
    for (let f = 10; f <= 40; f++) expect(Math.max(...turnsOf(part, f)), `frame ${f}`).toBeLessThan(4.5);
    for (const f of [0, 6, 44, combo.frames - 1]) for (const [b] of handShape(rig, "r", "point")) for (let k = 0; k < 4; k++) expect(part.rot[(f * part.bones + b) * 4 + k]).toBeCloseTo(combo.rot[(f * part.bones + b) * 4 + k]!, 4);
    // Where the fingers rest, no keys are added.
    const calm = poseLayer(rig, restMotion(rig, "Rest", 31), [], [{ frame: 5, parts: { hand_r: { fingers: "fist" } } }, { frame: 25, parts: { hand_r: { fingers: "fist" } } }], { ...set, whole: false });
    expect(calm.rot.get(body.need("index1_r"))!.map((k) => k.frame)).toEqual([1, 5, 25, 29]);
    expect(() => tried(library.read("Idle_Loop"), 0, { foot_l: { fingers: "fist" } })).toThrow(/hand_l and hand_r/);
  });
  it("refuses what makes no sense", () => {
    const idle = library.read("Idle_Loop");
    expect(() => tried(idle, 0, { head: { bend: 10 } })).toThrow(/bend.*lower_arm/);
    expect(() => tried(idle, 0, { head: { move: [0, 1, 0] } })).toThrow(/hips, hands and feet/);
    expect(() => tried(idle, 0, { hips: { to: [0, 1, 0] } })).toThrow(/hands and feet/);
  });
  it("fades a change in and out, or holds it to the ends", () => {
    const walk = library.read("Walk_Loop");
    const up = { upper_arm_r: { out: 60 } };
    const set = { name: "Arm up", ease: "smooth", fade: 5 } as const;
    const off = (layer: ReturnType<typeof poseLayer>, f: number) => {
      const was = sampleMotion({ ...walk, loop: false }, f, new Pose(rig));
      return applyLayers([layer], f, new Pose(rig).copy(was)).getWorldPos(body.need("hand_r")).distanceTo(was.getWorldPos(body.need("hand_r")));
    };
    const short = poseLayer(rig, walk, [], [{ frame: 15, parts: up }, { frame: 20, parts: up }], { ...set, whole: false });
    for (const f of [0, 9, 26, walk.frames - 1]) expect(off(short, f), `frame ${f}`).toBeLessThan(1e-4);
    for (const f of [15, 17, 20]) expect(off(short, f), `frame ${f}`).toBeGreaterThan(0.15);
    const whole = poseLayer(rig, walk, [], [{ frame: 15, parts: up }], { ...set, whole: true });
    for (const f of [0, 15, walk.frames - 1]) expect(off(whole, f), `frame ${f}`).toBeGreaterThan(0.1);
    expect(() => poseLayer(rig, walk, [], [{ frame: 999, parts: up }], { ...set, whole: true })).toThrow(/no frame 999/);
    // A key of 0 says from where the change grows. Halfway to the next one, half of it is there.
    const none = { upper_arm_r: { out: 0 } };
    const slow = poseLayer(rig, walk, [], [{ frame: 5, parts: none }, { frame: 25, parts: up }, { frame: 35, parts: none }], { ...set, whole: false });
    for (const f of [0, 5, 35, walk.frames - 1]) expect(off(slow, f), `frame ${f}`).toBeLessThan(1e-4);
    const half = slow.rot.get(body.need("upperarm_r"))!;
    expect(half.map((k) => k.frame)).toEqual([0, 5, 25, 35, 40]);
    expect(off(slow, 15)).toBeGreaterThan(0.1);
    // A part that a key does not name keeps going between its own keys.
    const other = poseLayer(rig, walk, [], [{ frame: 5, parts: up }, { frame: 15, parts: { head: { forward: 10 } } }, { frame: 25, parts: up }], { ...set, whole: false });
    expect(other.rot.get(body.need("upperarm_r"))!.map((k) => k.frame)).toEqual([0, 5, 25, 30]);
    expect(() => poseLayer(rig, walk, [], [{ frame: 1, parts: { head: {} } }], { ...set, whole: true })).toThrow(/Nothing changes/);
  });
});

describe("measuring", () => {
  it("finds a good walk good", () => {
    const m = measure(rig, library.read("Walk_Loop"));
    expect(m.steps.length).toBeGreaterThanOrEqual(2);
    expect(m.jolts).toEqual([]);
    expect(m.seam).toBeLessThan(1);
    expect(m.under).toBeNull();
    expect(Math.max(...m.steps.map((s) => s.slides))).toBeLessThan(6);
    const spot = measure(rig, inPlace(rig, library.read("Walk_Loop")));
    expect(spot.travels).toBeLessThan(0.05);
    expect(spot.treadmill).toBeGreaterThan(0.7);
    expect(spot.treadmill).toBeCloseTo(m.speed, 0);
  });
  it("finds what was broken on purpose", () => {
    const walk = library.read("Walk_Loop");
    const broken = { ...walk, rot: walk.rot.slice(), pos: walk.pos.slice() };
    const arm = body.need("upperarm_l");
    broken.rot.set([0.9, 0, 0, Math.sqrt(1 - 0.81)], (12 * walk.bones + arm) * 4);
    expect(measure(rig, broken).jolts.map((j) => j.frame)).toEqual(expect.arrayContaining([12]));
    const sunk = flatten(rig, walk, [poseLayer(rig, walk, [], [{ frame: 0, parts: { foot_l: { move: [0, -0.08, 0] }, foot_r: { move: [0, -0.08, 0] }, hips: { move: [0, -0.08, 0] } } }], { name: "Sink", fade: 0, whole: true, ease: "linear" })]);
    expect(measure(rig, sunk).under!.cm).toBeGreaterThan(4);
    const cut = reshape(rig, walk, { ...asItIs(walk), to: 17 });
    expect(measure(rig, cut).seam).toBeGreaterThan(15);
    expect(measure(rig, giveWeight(rig, { ...cut, loop: true }, { ...NO_WEIGHT, loop: true })).seam).toBeLessThan(1);
  });
});

describe("tools as they are used", () => {
  it("changes nothing when nothing is asked", () => {
    const walk = library.read("Walk_Loop");
    expect(reshape(rig, walk, asItIs(walk)).rot).toEqual(walk.rot);
    expect(giveWeight(rig, walk, NO_WEIGHT)).toBe(walk);
    expect(joinAll(rig, [])).toBeNull();
  });
  it("walks where the path says", () => {
    const gaits = ["Idle_Loop", "Walk_Loop", "Jog_Fwd_Loop"].map((n) => library.read(n)) as [Motion, Motion, Motion];
    const moves = new Map(MOVES.map(([n, id]) => [n, library.read(id)]));
    const m = walkPath(rig, gaits, moves, [{ to: [0, 2.5] }, { to: [2, 2.5], wait: 1 }, { to: [2, -1], run: true, then: "punch" }], "Patrol");
    const spots = Array.from({ length: m.frames }, (_, f) => standing(body, sampleMotion({ ...m, loop: false }, f, new Pose(rig))).place);
    for (const [x, z] of [[0, 2.5], [2, 2.5], [2, -1]] as const) expect(Math.min(...spots.map((s) => Math.hypot(s.x - x, s.z - z))), `${x}, ${z}`).toBeLessThan(0.75);
    expect(spots.at(-1)!.distanceTo(new Vector3(2, 0, -1))).toBeLessThan(1.2);
    expect(m.name).toBe("Patrol");
  });
  it("moves a pose made on one body onto another", () => {
    const other = loadLibrary().rig;
    const walk = retarget(library.read("Walk_Loop"), rig, other);
    expect(measure(other, walk).jolts).toEqual([]);
  });
});

describe("keys and search", () => {
  const press = (key: string, more: Partial<Pressed> = {}) => commandOf({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...more });
  it("finds the command of a key, on any keyboard", () => {
    expect(press("z", { ctrlKey: true })).toBe("undo");
    expect(press("Z", { metaKey: true, shiftKey: true })).toBe("redo");
    expect(press("y", { ctrlKey: true })).toBe("redo");
    expect(press("K")).toBe("key_joint");
    expect(press("k", { ctrlKey: true })).toBe("search_commands");
    expect(press(" ")).toBe("play");
    expect(press("?", { shiftKey: true })).toBe("show_keys");
    expect(press("?")).toBe("show_keys");
    expect(press("ArrowLeft", { shiftKey: true })).toBe("ten_back");
    expect(press("v", { ctrlKey: true, shiftKey: true })).toBe("paste_flipped");
    expect(press("e", { altKey: true })).toBe("rest_turn");
    expect(press("q", { altKey: true })).toBeNull();
    // Shift makes another sign of a digit, and which one depends on the keyboard.
    expect(press("!", { shiftKey: true, code: "Digit1" })).toBe("space_1");
    expect(press("{", { shiftKey: true })).toBe("toward_before");
    expect(press("+", { code: "NumpadAdd" })).toBe("time_closer");
    expect(press("j")).toBeNull();
  });
  it("gives no key to two commands, and lists every key", () => {
    const keys = NAMES.flatMap((n) => infoOf(n).keys ?? []);
    expect(new Set(keys).size).toBe(keys.length);
    expect(KEY_GROUPS.flatMap(([, names]) => names).sort()).toEqual(NAMES.filter((n) => infoOf(n).keys).sort());
  });
  it("are all on the page of the manual", () => {
    const page = readFileSync(join(import.meta.dirname, "..", "docs", "manual", "keys.md"), "utf8").split("## Mouse on the stage")[0]!;
    const named = page.split("\n").filter((l) => l.startsWith("| ")).flatMap((l) => l.split("|")[1]!.split(/ or /)).map((k) => k.trim());
    const written = (key: string) => key.replace("Arrow", "").replace("PageUp", "Page up").replace("PageDown", "Page down").replace(/Numpad(.)/, "Number pad $1");
    for (const n of NAMES) for (const key of infoOf(n).keys ?? []) expect(named, `${infoOf(n).title}: ${key}`).toContain(written(key));
    const blender = page.split("\n").filter((l) => l.startsWith("| ")).flatMap((l) => l.split("|")[2]!.split(/ or /)).map((k) => k.trim());
    for (const n of NAMES) if (keysOf(n, "blender", {}) !== infoOf(n).keys) for (const key of keysOf(n, "blender", {})) expect(blender, `${infoOf(n).title}: ${key}`).toContain(written(key));
  });
  it("can be chosen as in Blender, and each can be changed", () => {
    try {
      useKeys("blender");
      expect([...clashes()]).toEqual([]);
      expect(press("g")).toBe("move_limbs");
      expect(press("r")).toBe("turn_joints");
      expect(press("i")).toBe("key_joint");
      expect(press("1", { code: "Numpad1" })).toBe("view_front");
      useKeys("standard", { mirror: ["J"], play: [], key_joint: ["E"] });
      expect(press("j")).toBe("mirror");
      expect(press(" ")).toBeNull();
      expect([...clashes()]).toEqual([["E", ["key_joint", "turn_joints"]]]);
    } finally { useKeys("standard"); }
    expect([...clashes()]).toEqual([]);
  });
  it("finds what was typed", () => {
    const best = (typed: string) => NAMES.map((n) => ({ n, by: fits(typed, infoOf(n).title, infoOf(n).about) })).filter((x) => x.by > 0).sort((a, b) => b.by - a.by)[0]?.n;
    expect(best("mirror")).toBe("mirror");
    expect(best("undo")).toBe("undo");
    expect(best("paste flip")).toBe("paste_flipped");
    expect(best("nothing like this")).toBeUndefined();
    expect(fits("walk loop", "Walk_Loop")).toBeGreaterThan(fits("walk", "Walk_Loop"));
  });
  it("finds an animation by the words people use for it", () => {
    const found = (word: string) => library.index.clips.filter((c) => finds(word, `${c.id} ${c.name} ${c.category}`)).map((c) => c.id);
    for (const [word, id] of [["run", "Jog_Fwd_Loop"], ["running", "Sprint_Loop"], ["attack", "Punch_Cross"], ["dying", "Death01"], ["shooting", "Pistol_Shoot"], ["sneak", "Crouch_Fwd_Loop"], ["stand", "Idle_Loop"], ["dodge", "Roll"], ["driving", "Driving_Loop"], ["yes", "Yes"], ["leap", "Jump_Start"], ["sit", "Sitting_Idle_Loop"]] as const) expect(found(word), word).toContain(id);
    expect(found("no")).not.toContain("Hit_Knockback");
    expect(found("run")).not.toContain("Walk_Loop");
    expect(found("banana")).toEqual([]);
    expect(finds("jog", "Jog forward")).toBeGreaterThan(finds("run", "Jog forward"));
  });
});

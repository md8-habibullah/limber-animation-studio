import { button, El, fire, page, settle } from "./fakedom";
import { Group, Mesh, Quaternion, type SkinnedMesh, Vector3 } from "three";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { faceRow } from "../src/core/between";
import { applyLayers, keyBone, type Layer, newLayer, setKey } from "../src/core/layers";
import { restMotion, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { type RigSource, readRig } from "../src/core/rig";
import type { Library } from "../src/core/library";
import { ANIMALS, buildAnimal } from "../src/labs/animals";
import { BEAST_JOINTS } from "../src/labs/beast";
import { makeActs } from "../src/ui/acts";
import { beastAlone, rigBeast } from "../src/ui/beast";
import { comicPanel } from "../src/ui/comic";
import type { Room } from "../src/ui/desk";
import { exportButton, ProjectFile } from "../src/ui/files";
import { fallPanel } from "../src/ui/panels";
import { type Character, EMPTY_HANDS, Studio } from "../src/ui/studio";
import { Timeline } from "../src/ui/timeline";
import { videoPanel } from "../src/ui/video";
import { Viewport } from "../src/ui/viewport";
import "./files";
import { loadCharacter, loadLibrary } from "./load";

/** What the tests steer in the parts that need a real screen, camera or solver. */
const stub = vi.hoisted(() => ({
  fall: null as null | ((m: unknown) => void),
  videos: [] as { closed: boolean; videoWidth: number; videoHeight: number; duration: number }[],
  reads: [] as { video: unknown; signal: AbortSignal; closedUnderIt: boolean }[],
  dots: [] as { id: string; at: { x: number; y: number; z: number } }[],
  view: null as null | { onstart: () => void; onmove: (id: string, to: unknown, by: unknown) => void },
}));

vi.mock("three", async (original) => ({
  ...(await original<typeof import("three")>()),
  WebGLRenderer: class { domElement = document.createElement("canvas"); shadowMap = {}; setPixelRatio() {} setClearColor() {} setSize() {} },
}));
vi.mock("three/addons/controls/OrbitControls.js", async () => {
  const { Vector3 } = await import("three");
  return { OrbitControls: class { target = new Vector3(); update() {} addEventListener() {} dispose() {} } };
});
vi.mock("three/addons/controls/TransformControls.js", async () => {
  const { Object3D } = await import("three");
  return { TransformControls: class { setSize() {} setSpace() {} setMode() {} attach() {} detach() {} addEventListener() {} setRotationSnap() {} setTranslationSnap() {} getHelper() { return new Object3D(); } } };
});
vi.mock("../src/labs/ragdoll", () => ({
  simulateFall: () => new Promise((ok) => { stub.fall = ok; }),
  fallOnto: async () => null,
  lyingOn: () => "front",
  getUp: (_: unknown, m: unknown) => m,
}));
vi.mock("../src/ui/give", async (original) => ({ ...(await original<typeof import("../src/ui/give")>()), openProject: async () => "Your walk stays as it is now." }));
vi.mock("../src/ui/seeing", () => ({
  openVideo: async () => { const v = { closed: false, videoWidth: 640, videoHeight: 360, duration: 5 }; stub.videos.push(v); return v; },
  closeVideo: (v: { closed: boolean }) => { v.closed = true; },
  goTo: async () => {},
  // Reads until it is told to stop, and takes a moment to let go.
  lookAt: (video: { closed: boolean }, { signal }: { signal: AbortSignal }) => new Promise((_, fail) => {
    const read = { video, signal, closedUnderIt: false };
    stub.reads.push(read);
    signal.addEventListener("abort", () => setTimeout(() => { read.closedUnderIt = video.closed; fail(new Error("stopped")); }, 80));
  }),
}));
vi.mock("../src/ui/portrait", () => ({ portraitOf: async () => undefined }));
vi.mock("../src/ui/bodyview", () => ({
  BodyView: class {
    element = document.createElement("div");
    onstart = () => {};
    onname = () => {};
    onmove = () => {};
    constructor() { stub.view = this as never; }
    set(_: unknown, dots: typeof stub.dots) { stub.dots = dots; }
    show() {}
    close() {}
  },
}));

let library: Library;
let source: RigSource;
let model: Character["model"];
beforeAll(async () => {
  library = loadLibrary();
  model = await loadCharacter();
  source = readRig(model);
});
beforeEach(() => { page.body.replaceChildren(); });

const rows = new Map<string, unknown[]>();
const store = {
  all: vi.fn(async (table: string) => [...(rows.get(table) ?? [])]),
  put: async () => {},
  remove: async () => {},
};
const newStudio = () => new Studio(library, store as never, { id: "him", name: "Him", model, source }, "Idle_Loop");
/** A still animation of 21 frames that does not loop. */
const still = (loop = false) => { const studio = newStudio(); studio.startNew("Still", 21, 30, loop, new Pose(studio.rig)); return studio; };
const bone = (studio: Studio, name = "upperarm_l") => studio.body.need(name);
const turned = (pose: Pose, at: number, by = 0.6) => new Quaternion().fromArray(pose.rot, at * 4).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), by)).toArray();
const keyArm = (studio: Studio, frame: number, by = 0.6, name = "upperarm_l") => {
  studio.seek(frame);
  const pose = studio.poseAt(frame, new Pose(studio.rig));
  pose.rot.set(turned(pose, bone(studio, name), by), bone(studio, name) * 4);
  studio.keyPose("Pose", pose);
};
const framesOf = (layer: Layer, at: number) => (layer.rot.get(at) ?? []).map((k) => k.frame);

describe("a key under an additive layer", () => {
  const wanted = (channel: "rot" | "pos" | "face") => (channel === "rot" ? new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.7).toArray() : channel === "pos" ? [0.1, 0.9, 0.2] : [0.6]);
  const added = { rot: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.5).toArray(), pos: [0.05, 0.02, -0.03], face: [0.3] };
  const read = (pose: Pose, channel: "rot" | "pos" | "face", at: number) => [...(channel === "rot" ? pose.rot.subarray(at * 4, at * 4 + 4) : channel === "pos" ? pose.pos.subarray(at * 3, at * 3 + 3) : pose.face.subarray(at, at + 1))];
  for (const channel of ["rot", "pos", "face"] as const) for (const mode of ["additive", "override"] as const) it(`keeps what is seen: ${channel} on an ${mode} layer`, () => {
    const motion = restMotion(source.rig, "", 11);
    const at = channel === "face" ? 3 : 5;
    const over = setKey({ ...newLayer("Above"), weight: 0.5 }, channel, at, { frame: 4, value: added[channel], ease: "smooth" });
    const layers = keyBone([newLayer("Edits", mode), over], 0, motion, source.rig, channel, at, 4, wanted(channel));
    const seen = read(applyLayers(layers, 4, sampleMotion(motion, 4, new Pose(source.rig))), channel, at);
    seen.forEach((v, k) => expect(v).toBeCloseTo(wanted(channel)[k]!, 4));
  });

  it("keeps the pose that was set on the screen", () => {
    const studio = still();
    const at = bone(studio);
    const over = setKey(newLayer("Above"), "rot", at, { frame: 0, value: added.rot, ease: "smooth" });
    studio.setLayers("Add", [studio.layers[0]!, over], 0);
    const pose = studio.poseAt(0, new Pose(studio.rig));
    pose.rot.set(turned(pose, at), at * 4);
    studio.keyPose("Pose", pose);
    const seen = studio.poseAt(0, new Pose(studio.rig));
    expect(Math.abs(new Quaternion().fromArray(seen.rot, at * 4).dot(new Quaternion().fromArray(pose.rot, at * 4)))).toBeCloseTo(1, 5);
  });
});

describe("deleting a key at an end of a loop", () => {
  for (const end of [0, 20]) it(`takes its twin along, picked on frame ${end}`, () => {
    const studio = still(true);
    keyArm(studio, 0);
    expect(framesOf(studio.layers[0]!, bone(studio))).toEqual([0, 20]);
    studio.dropKeys([{ bone: bone(studio), frame: end }]);
    expect(studio.spots).toEqual([]);
  });
  it("takes a face key's twin too", () => {
    const studio = still(true);
    const pose = studio.poseAt(0, new Pose(studio.rig));
    pose.face[2] = 0.5;
    studio.keyPose("Face", pose);
    studio.dropKeys([{ bone: faceRow(2), frame: 0 }]);
    expect(studio.spots).toEqual([]);
  });
  it("leaves the other end when the two differ, or when nothing loops", () => {
    for (const loop of [true, false]) {
      const studio = still(loop);
      const at = bone(studio);
      let layer = setKey(studio.layers[0]!, "rot", at, { frame: 0, value: [0, 0, 0, 1], ease: "smooth" });
      layer = setKey(layer, "rot", at, { frame: 20, value: loop ? [0, 1, 0, 0] : [0, 0, 0, 1], ease: "smooth" });
      studio.setLayers("Keys", [layer], 0);
      studio.dropKeys([{ bone: at, frame: 0 }]);
      expect(framesOf(studio.layers[0]!, at)).toEqual([20]);
    }
  });
});

describe("the stage", () => {
  it("stays on the frame of an animation that has only one", () => {
    const studio = newStudio();
    studio.startNew("Pose", 1, 30, true, new Pose(studio.rig));
    studio.playing = true;
    studio.advance(0.1);
    expect(studio.frame).toBe(0);
    expect(studio.playing).toBe(false);
  });
  it("can still open closed hands after the animation is saved under a new name", async () => {
    const studio = still();
    const before = { motion: restMotion(studio.rig, "Open", 21), closed: studio.motion };
    studio.setHeld("Close", { ...EMPTY_HANDS, before });
    await studio.save("Fists");
    expect(studio.motion.name).toBe("Fists");
    expect(studio.held.before!.closed).toBe(studio.motion);
    expect(studio.held.before!.motion).toBe(before.motion);
  });
});

describe("edit_layer and face keys", () => {
  const faced = () => {
    const studio = still();
    const layer = setKey(newLayer("Smile"), "face", 3, { frame: 5, value: [0.5], ease: "smooth" });
    studio.setLayers("Keys", [layer], 0);
    const acts = makeActs({ studio } as unknown as Room);
    const edit = async (set: object) => acts.edit_layer!(set as never, { by: null });
    return { studio, edit };
  };
  it("counts them, so a layer with only face keys is found, and shifts them", async () => {
    const { studio, edit } = faced();
    await edit({ do: "shift", frames: 4 });
    expect(studio.layers[0]!.face.get(3)!.map((k) => k.frame)).toEqual([9]);
    await expect(edit({ do: "shift", layer: "Smile", frames: 15 })).rejects.toThrow("frames 9 to 9");
  });
  it("shifts them along with bone keys", async () => {
    const { studio, edit } = faced();
    studio.setLayers("Keys", [setKey(studio.layers[0]!, "rot", 5, { frame: 2, value: [0, 0, 0, 1], ease: "smooth" })], 0);
    await edit({ do: "shift", frames: 3 });
    expect(studio.layers[0]!.face.get(3)![0]!.frame).toBe(8);
    expect(studio.layers[0]!.rot.get(5)![0]!.frame).toBe(5);
  });
  it("deletes them with the only layer", async () => {
    const { studio, edit } = faced();
    await edit({ do: "delete" });
    expect(studio.layers[0]!.face.size).toBe(0);
  });
  it("says so when a layer has no keys to shift", async () => {
    const { studio, edit } = faced();
    studio.setLayers("Empty", [newLayer("Edits")], 0);
    await expect(edit({ do: "shift", layer: "Edits", frames: 1 })).rejects.toThrow("has no keys");
  });
});

describe("opening a project", () => {
  it("tells what was left as it is", async () => {
    const studio = still();
    await new ProjectFile(studio, null as never, null as never, null as never).open(new File([], "old.limber"));
    expect(studio.message!.text).toBe("Opened old.limber. Your walk stays as it is now.");
    const answer = await makeActs({ studio } as unknown as Room).open_project!({} as never, { by: null, files: [{ open: async () => new File([], "a") }] } as never);
    expect(answer).toContain("Your walk stays as it is now. On the stage:");
  });
});

describe("the export box", () => {
  it("forgets the chosen frames when another animation is on the stage", () => {
    const studio = still();
    const holder = exportButton(studio, null as never, { muted: true } as never) as unknown as El;
    const where = holder.querySelector("select");
    where.value = "other";
    fire(where, "change");
    const first = () => holder.all("input").find((i) => i.type === "number")!;
    first().valueAsNumber = 5;
    fire(first(), "change");
    expect(first().value).toBe("5");
    studio.startNew("Another", 21, 30, false, new Pose(studio.rig));
    fire(holder.querySelector(".popover"), "beforetoggle");
    expect(first().value).toBe("0");
  });
});

describe("the timeline", () => {
  const sheetOf = (studio: Studio) => {
    const timeline = new Timeline(studio, {} as never);
    const element = timeline.element as unknown as El;
    element.querySelector(".sheet-holder").clientWidth = 356; // 200 pixels for the frames
    return { timeline, sheet: element.querySelector(".sheet") };
  };
  for (const [name, to, expected] of [["on", 344, [12, 20]], ["back", 144, [0, 8]]] as const) it(`stops keys that are pulled ${name} together, so none fall into one`, () => {
    const studio = still();
    const at = bone(studio);
    for (const f of [2, 10]) keyArm(studio, f, f / 20);
    const { timeline, sheet } = sheetOf(studio);
    const inside = timeline as unknown as { picked: Set<string>; drag: object };
    inside.picked = new Set([`${at}:2`, `${at}:10`]);
    inside.drag = { what: "keys", from: to > 200 ? 2 : 10, by: 0, copy: false };
    fire(sheet, "pointerup", { offsetX: to, offsetY: 60, pointerId: 1 });
    expect(framesOf(studio.layers[0]!, at)).toEqual(expected);
  });
  it("forgets copied keys when another character comes on", () => {
    const studio = still();
    keyArm(studio, 2);
    const { timeline } = sheetOf(studio);
    (timeline as unknown as { picked: Set<string> }).picked = new Set([`${bone(studio)}:2`]);
    timeline.copyKeys();
    studio.wear({ id: "other", name: "Other", model, source });
    expect(timeline.pasteKeys()).toBe(false);
  });
});

describe("a turn that is being typed in the view", () => {
  const begin = () => {
    const studio = still();
    const view = new Viewport(new El("div") as unknown as HTMLElement, studio);
    studio.select(bone(studio));
    view.typeAxis(0);
    const type = (...keys: string[]) => { for (const key of keys) fire(globalThis as never, "keydown", { key }); };
    return { studio, type };
  };
  const enter = async (type: (...k: string[]) => void) => { type("Enter"); await settle(); };
  it("is kept on Enter while nothing else happens", async () => {
    const { studio, type } = begin();
    type("4", "5");
    await enter(type);
    expect(studio.spots).toEqual([{ bone: bone(studio), frame: 0 }]);
  });
  it("is dropped when the frame changes", async () => {
    const { studio, type } = begin();
    type("4", "5");
    studio.seek(8);
    await enter(type);
    expect(studio.spots).toEqual([]);
  });
  it("is dropped when the work changes", async () => {
    const { studio, type } = begin();
    type("4", "5");
    studio.startNew("Another", 21, 30, false, new Pose(studio.rig));
    await enter(type);
    expect(studio.spots).toEqual([]);
  });
});

describe("a fall that takes a while to work out", () => {
  const push = async () => {
    stub.fall = null;
    const studio = still();
    const panel = fallPanel(studio, { showPush: () => {} } as never) as unknown as El;
    page.body.append(panel);
    button(panel, "Make him fall").click();
    await settle();
    const done = async () => { stub.fall!(restMotion(studio.rig, "Fall", 5)); await settle(); };
    return { studio, panel, done };
  };
  it("is shown when everything is as it was", async () => {
    const { studio, done } = await push();
    await done();
    expect(studio.preview?.name).toBe("Fall");
  });
  it("is left out when the work changed meanwhile", async () => {
    const { studio, done } = await push();
    studio.startNew("Another", 21, 30, false, new Pose(studio.rig));
    await done();
    expect(studio.preview).toBeNull();
  });
  it("is left out when the panel was closed meanwhile", async () => {
    const { studio, panel, done } = await push();
    panel.remove();
    await done();
    expect(studio.preview).toBeNull();
  });
});

describe("comic pages", () => {
  it("are read again when a project brings others while they are open", async () => {
    const studio = still();
    const tools = comicPanel(studio, new El("div") as unknown as HTMLElement, { shots: [] } as never) as unknown as El;
    const numbers = () => tools.all("button").filter((b) => /^Page \d/.test(b.getAttribute("aria-label") ?? "")).length;
    const { newPage } = await import("../src/labs/comic");
    rows.set("pages", [newPage()]);
    fire(tools, "shown");
    await settle();
    expect(numbers()).toBe(1);
    rows.set("pages", [newPage(), newPage()]);
    studio.emit("pages");
    await settle();
    expect(numbers()).toBe(2);
    rows.delete("pages");
  });
});

describe("another video while one is being read", () => {
  it("stops the reading before the first one is closed", async () => {
    const studio = still();
    const panel = videoPanel(studio, {} as never) as unknown as El;
    const choose = () => fire(panel, "video", { detail: new File([], "walk.mp4") });
    choose();
    await settle();
    button(panel, "Read the movement").click();
    await settle();
    expect(stub.reads).toHaveLength(1);
    choose();
    await new Promise((ok) => setTimeout(ok, 300));
    expect(stub.reads[0]!.signal.aborted).toBe(true);
    expect(stub.reads[0]!.closedUnderIt).toBe(false);
    expect(stub.videos[0]!.closed).toBe(true);
    expect(stub.videos[1]!.closed).toBe(false);
  });
});

describe("the joints of an animal that is made larger", () => {
  /** A dog without its bones. */
  const what = () => {
    const out = new Group();
    buildAnimal(ANIMALS.dog!).traverse((o) => { const m = o as SkinnedMesh; if (m.isSkinnedMesh) { const g = m.geometry.clone(); g.deleteAttribute("skinIndex"); g.deleteAttribute("skinWeight"); out.add(new Mesh(g, m.material)); } });
    out.updateMatrixWorld(true);
    return { model: out, name: "dog", piece: { path: "dog.glb", open: async () => new Blob([]) }, beside: [] } as never;
  };
  const MOVED = "tail_04";

  it("stay where they were put, when it is built again with another height", async () => {
    const first = await beastAlone(what());
    const was = first.character.rigged!.beast!.at;
    const moved = was[MOVED]!.map((v, k) => v + (k === 1 ? 0.05 : 0));
    const put = await beastAlone(what(), { joints: { [MOVED]: moved } }, first.character);
    const height = put.character.rigged!.stand.height;
    const larger = await beastAlone(what(), { height: height * 2 }, put.character);
    for (const name of BEAST_JOINTS) larger.character.rigged!.beast!.at[name]!.forEach((v, k) => expect(v).toBeCloseTo(put.character.rigged!.beast!.at[name]![k]! * 2, 5));
  });

  it("stay where they were put, and can still be undone, when the height slider is moved", async () => {
    void rigBeast(what());
    await vi.waitFor(() => expect(stub.dots.length).toBeGreaterThan(0), { timeout: 10_000 });
    const box = page.body.querySelector("dialog");
    const at = () => new Vector3().copy(stub.dots.find((d) => d.id === MOVED)!.at as Vector3);
    const found = at();
    const by = new Vector3(0, 0.05, 0);
    stub.view!.onstart();
    stub.view!.onmove(MOVED, found.clone().add(by), by);
    const slide = () => box.all("input").find((i) => i.type === "range")!;
    const height = slide().valueAsNumber;
    const old = stub.dots;
    slide().valueAsNumber = height * 2;
    fire(slide(), "change");
    await vi.waitFor(() => expect(stub.dots).not.toBe(old), { timeout: 10_000 });
    const scale = slide().valueAsNumber / height;
    expect(at().distanceTo(found.clone().add(by).multiplyScalar(scale))).toBeLessThan(1e-6);
    button(box, "Undo").click();
    expect(at().distanceTo(found.clone().multiplyScalar(scale))).toBeLessThan(1e-6);
    box.close();
  });
});

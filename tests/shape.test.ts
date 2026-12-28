import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { standing } from "../src/core/blend";
import { Humanoid } from "../src/core/humanoid";
import { easeKeys, moveKeys, newLayer, setKey, valueAt } from "../src/core/layers";
import { type Motion, sampleMotion } from "../src/core/motion";
import { Pose } from "../src/core/pose";
import { packProject, unpackProject } from "../src/core/project";
import { mp4Of } from "../src/core/mp4";
import { webmOf } from "../src/core/webm";
import { findContacts } from "../src/labs/physics";
import { asItIs, reshape } from "../src/labs/recipes";
import { DIRECTIONS, exaggerate, LOOKS, posture, retime, retimePart, steer, UPRIGHT } from "../src/labs/shape";
import { loadLibrary } from "./load";

const library = loadLibrary();
const { rig } = library;
const body = new Humanoid(rig);
const walk = library.read("Walk_Loop");
const at = (m: Motion, f: number) => sampleMotion({ ...m, loop: false }, f, new Pose(rig));
const all = (m: Motion) => Array.from({ length: m.frames }, (_, f) => at(m, f));
const chestYaw = (p: Pose) => {
  const across = p.getWorldPos(body.need("upperarm_l")).sub(p.getWorldPos(body.need("upperarm_r")));
  return Math.atan2(-across.z, across.x);
};
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

describe("timing", () => {
  it("changes the speed of a part, holds a moment, and keeps the rest", () => {
    const apart = (a: Pose, b: Pose) => Math.max(...rig.bones.map((_, i) => a.getWorldPos(i).distanceTo(b.getWorldPos(i))));
    const m = retimePart(rig, walk, { from: 10, to: 20, speed: 0.5, hold: 1 });
    expect(m.frames).toBe(walk.frames + 10 + walk.fps);
    expect(m.loop).toBe(walk.loop);
    const [was, now] = [all(walk), all(m)];
    // Before and after it is the same, frame for frame, and the held pose does not move.
    for (let f = 0; f <= 7; f++) expect(apart(was[f]!, now[f]!)).toBeLessThan(1e-4);
    for (let f = 23; f < walk.frames; f++) expect(apart(was[f]!, now[f + 10 + walk.fps]!)).toBeLessThan(1e-4);
    for (let f = 33; f < 57; f++) expect(apart(was[20]!, now[f]!)).toBeLessThan(1e-4);
    // Nothing jumps: no step is larger than the largest there was.
    const steps = (p: Pose[]) => Math.max(...p.slice(1).map((x, i) => apart(x, p[i]!)));
    expect(steps(now)).toBeLessThan(steps(was) * 1.02);
  });
  it("holds the last frame of what is cut out, or a single frame", () => {
    const cut = reshape(rig, walk, { ...asItIs(walk), from: 5, to: 15, hold: 0.5 });
    expect(cut.frames).toBe(11 + walk.fps / 2);
    expect(reshape(rig, walk, { ...asItIs(walk), from: 12, to: 12, rest: true, hold: 0.5 }).frames).toBe(walk.frames + walk.fps / 2);
    expect(() => reshape(rig, walk, { ...asItIs(walk), from: 5, to: 15, rest: true, reverse: true })).toThrow(/backward/);
  });
  it("cuts, speeds up and turns round", () => {
    const cut = retime(rig, walk, { from: 5, to: 25, speed: 2, reverse: true });
    expect(cut.frames).toBe(11);
    expect(cut.loop).toBe(false);
    const hand = body.need("hand_l");
    expect(at(cut, 0).getWorldPos(hand).distanceTo(at(walk, 25).getWorldPos(hand))).toBeLessThan(1e-5);
    expect(at(cut, 10).getWorldPos(hand).distanceTo(at(walk, 5).getWorldPos(hand))).toBeLessThan(1e-5);
    expect(retime(rig, walk, { from: 0, to: walk.frames - 1, speed: 1, reverse: false }).loop).toBe(true);
  });
});

describe("reshaping", () => {
  const spread = (m: Motion, bone: string) => {
    const hips = body.need("pelvis");
    const z = all(m).map((p) => p.getWorldPos(body.need(bone)).z - p.getWorldPos(hips).z);
    return Math.max(...z) - Math.min(...z);
  };
  it("swings the arms more or less and leaves the rest alone", () => {
    const [more, less] = [1.6, 0.3].map((arms) => exaggerate(rig, walk, { arms, back: 1, head: 1, legs: 1 })) as [Motion, Motion];
    expect(spread(more, "hand_l")).toBeGreaterThan(spread(walk, "hand_l") * 1.2);
    expect(spread(less, "hand_l")).toBeLessThan(spread(walk, "hand_l") * 0.6);
    expect(spread(more, "foot_l")).toBeCloseTo(spread(walk, "foot_l"), 5);
  });
  it("takes longer steps with the feet still on the floor", () => {
    const long = exaggerate(rig, walk, { arms: 1, back: 1, head: 1, legs: 1.3 });
    expect(spread(long, "foot_l")).toBeGreaterThan(spread(walk, "foot_l") * 1.1);
    const low = (m: Motion, f: number) => Math.min(...["toe_l", "toe_r"].map((t) => at(m, f).getWorldPos(body.need(t)).y));
    for (const f of [0, 7, 14, 21]) expect(low(long, f)).toBeCloseTo(low(walk, f), 4);
  });
  it("leans, crouches and stands wider without moving the feet off the floor", () => {
    const held = posture(rig, walk, { ...UPRIGHT, lean: 20, crouch: 12, feet: 10 });
    for (const f of [0, 10, 20]) {
      const [a, b] = [at(walk, f), at(held, f)];
      expect(b.getWorldPos(body.need("pelvis")).y).toBeCloseTo(a.getWorldPos(body.need("pelvis")).y - 0.12, 4);
      expect(b.getWorldPos(body.need("foot_l")).y).toBeCloseTo(a.getWorldPos(body.need("foot_l")).y, 2);
      const chest = body.spine.at(-1)!;
      expect(b.getWorldPos(chest).z - b.getWorldPos(body.need("pelvis")).z).toBeGreaterThan(a.getWorldPos(chest).z - a.getWorldPos(body.need("pelvis")).z + 0.02);
      expect(b.getWorldPos(body.need("foot_l")).x - b.getWorldPos(body.need("foot_r")).x).toBeCloseTo(a.getWorldPos(body.need("foot_l")).x - a.getWorldPos(body.need("foot_r")).x + 0.1, 2);
    }
    expect(Object.values(LOOKS).every((l) => l.name && l.speed > 0)).toBe(true);
  });
  it("walks in eight directions with the chest ahead and no sliding feet", () => {
    const length = (m: Motion) => at(m, m.frames - 1).getWorldPos(body.need("pelvis")).sub(at(m, 0).getWorldPos(body.need("pelvis"))).setY(0);
    const facing = mean(all(walk).map(chestYaw));
    const slide = (m: Motion) => Math.max(0, ...findContacts(rig, m).map((c) => {
      const toe = body.need(`toe_${c.side}`);
      return at(m, c.from).getWorldPos(toe).distanceTo(at(m, c.to).getWorldPos(toe));
    }));
    for (const [degrees, name] of DIRECTIONS) {
      const m = steer(rig, walk, degrees);
      const went = length(m);
      expect(went.length(), name).toBeCloseTo(length(walk).length(), 3);
      const heading = (Math.atan2(went.x, went.z) * 180) / Math.PI;
      expect(Math.abs(((heading - degrees + 540) % 360) - 180), name).toBeLessThan(1);
      expect(Math.abs(mean(all(m).map(chestYaw)) - facing), name).toBeLessThan(0.08);
      expect(slide(m), name).toBeLessThan(slide(walk) + 0.02);
      // A walk on one spot still ends as it began.
      const [first, last] = [at(m, 0), at(m, m.frames - 1)];
      const seam = Math.max(...rig.bones.map((_, b) => first.getWorldPos(b).sub(standing(body, first).place).distanceTo(last.getWorldPos(b).sub(standing(body, last).place))));
      expect(seam, name).toBeLessThan(0.02);
    }
  });
});

describe("keys", () => {
  it("move in time and change how they go on", () => {
    const a = setKey(setKey(newLayer("Edits"), "rot", 2, { frame: 0, value: [0, 0, 0, 1], ease: "smooth" }), "rot", 2, { frame: 10, value: [0, 1, 0, 0], ease: "smooth" });
    const b = moveKeys(a, 2, 10, 20);
    expect(b.rot.get(2)!.map((k) => k.frame)).toEqual([0, 20]);
    expect(moveKeys(a, 2, 10, 0).rot.get(2)).toEqual([{ frame: 0, value: [0, 1, 0, 0], ease: "smooth" }]);
    expect(valueAt(easeKeys(b, 2, 0, "step").rot.get(2)!, 19)).toEqual([0, 0, 0, 1]);
    expect(valueAt(easeKeys(b, 2, 0, "linear").rot.get(2)!, 5)[1]).toBeCloseTo(Math.sin(Math.PI / 8), 5);
  });
});

describe("project files", () => {
  it("bring back animations, layers and pictures exactly", async () => {
    const layer = setKey(newLayer("Edits"), "rot", 4, { frame: 3, value: [0, 0, 0, 1], ease: "step" });
    const picture = new Blob([Uint8Array.from([1, 2, 250])], { type: "image/png" });
    const back = unpackProject(await packProject({ motions: [walk, walk], layers: [layer], picture, note: "ক", none: null })) as { motions: Motion[]; layers: (typeof layer)[]; picture: Blob; note: string; none: null };
    expect(back.motions[1]!.rot).toEqual(walk.rot);
    expect(back.motions[0]!.name).toBe(walk.name);
    expect(back.layers[0]!.rot.get(4)).toEqual(layer.rot.get(4));
    expect([...new Uint8Array(await back.picture.arrayBuffer())]).toEqual([1, 2, 250]);
    expect(back.picture.type).toBe("image/png");
    expect([back.note, back.none]).toEqual(["ক", null]);
  });
  it("refuse files that are something else", () => {
    expect(() => unpackProject(Uint8Array.from([1, 2, 3]))).toThrow("not a Limber project");
  });
});

/** Skipped without FFmpeg, except on GitHub's Linux computer, which must always have it. */
const canCheckVideo = !spawnSync("ffmpeg", ["-version"]).error || (process.env.CI && process.platform === "linux");

describe("video files", () => {
  it.skipIf(!canCheckVideo)("are read by other programs with the right size, length and count", () => {
    const folder = mkdtempSync(join(tmpdir(), "limber-"));
    try {
      const path = join(folder, "a.webm");
      // One real VP8 key picture, 16 by 16, repeated.
      const picture = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=red:s=16x16:d=0.04", "-c:v", "libvpx", "-f", "ivf", "-frames:v", "1", "-"]).subarray(32 + 12);
      writeFileSync(path, webmOf(Array.from({ length: 30 }, (_, i) => ({ data: new Uint8Array(picture), key: true, at: (i * 1000) / 30 })), { width: 16, height: 16, codec: "V_VP8", milliseconds: 1000 }));
      const said = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=codec_name,width,height,nb_read_frames:format=duration", "-of", "json", path]).toString()) as { streams: Record<string, unknown>[]; format: { duration: string } };
      expect(said.streams[0]).toMatchObject({ codec_name: "vp8", width: 16, height: 16, nb_read_frames: "30" });
      expect(Number(said.format.duration)).toBeCloseTo(1, 1);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
  it.skipIf(!canCheckVideo)("carry the sound of the timeline", () => {
    const folder = mkdtempSync(join(tmpdir(), "limber-"));
    const make = (...how: string[]) => new Uint8Array(execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1:sample_rate=48000", "-ac", "2", ...how, "-"]));
    const look = (path: string) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "a", "-count_frames", "-show_entries", "stream=codec_name,sample_rate,channels,nb_read_frames,duration", "-of", "json", path], { stdio: ["ignore", "pipe", "ignore"] }).toString()).streams[0] as Record<string, string>;
    try {
      const picture = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=red:s=16x16:d=0.04", "-c:v", "libvpx", "-f", "ivf", "-frames:v", "1", "-"]).subarray(32 + 12);
      const frames = Array.from({ length: 30 }, (_, i) => ({ data: new Uint8Array(picture), key: i % 15 === 0, at: (i * 1000) / 30 }));
      // AAC as frames that each say how long they are.
      const adts = make("-c:a", "aac", "-f", "adts");
      const aac: Uint8Array[] = [];
      for (let at = 0; at < adts.length;) { const long = ((adts[at + 3]! & 3) << 11) | (adts[at + 4]! << 3) | (adts[at + 5]! >> 5); aac.push(adts.slice(at + 7, at + long)); at += long; }
      writeFileSync(join(folder, "a.mp4"), mp4Of(frames, { width: 16, height: 16, fps: 30, setup: new Uint8Array([1, 0x42, 0, 0x1f, 0xff, 0xe0, 0]) }, { codec: "aac", rate: 48_000, channels: 2, each: 1024, setup: new Uint8Array([0x11, 0x90]), packets: aac.map((data, i) => ({ data, at: (i * 1024) / 48 })) }));
      expect(look(join(folder, "a.mp4"))).toMatchObject({ codec_name: "aac", sample_rate: "48000", channels: 2, nb_read_frames: String(aac.length) });
      // Opus, one packet on each page of an Ogg file after the first two.
      const ogg = make("-c:a", "libopus", "-page_duration", "1", "-f", "ogg");
      const pages: Uint8Array[] = [];
      for (let at = 0; at < ogg.length;) { const n = ogg[at + 26]!; const long = ogg.subarray(at + 27, at + 27 + n).reduce((a, b) => a + b, 0); pages.push(ogg.slice(at + 27 + n, at + 27 + n + long)); at += 27 + n + long; }
      const [setup, , ...packets] = pages;
      const opus = { codec: "opus" as const, rate: 48_000, channels: 2, each: 960, setup: setup!, packets: packets.map((data, i) => ({ data, at: i * 20 })) };
      writeFileSync(join(folder, "b.webm"), webmOf(frames, { width: 16, height: 16, codec: "V_VP8", milliseconds: 1000 }, opus));
      expect(look(join(folder, "b.webm"))).toMatchObject({ codec_name: "opus", sample_rate: "48000", channels: 2, nb_read_frames: String(packets.length) });
      writeFileSync(join(folder, "c.mp4"), mp4Of(frames, { width: 16, height: 16, fps: 30, setup: new Uint8Array([1, 0x42, 0, 0x1f, 0xff, 0xe0, 0]) }, opus));
      expect(look(join(folder, "c.mp4"))).toMatchObject({ codec_name: "opus", sample_rate: "48000", channels: 2, nb_read_frames: String(packets.length) });
      expect(Number(look(join(folder, "a.mp4")).duration)).toBeCloseTo(1, 0);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

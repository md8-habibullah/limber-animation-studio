import { beforeAll, describe, expect, it, vi } from "vitest";
import { evenOut } from "../src/labs/mocap";
import { lookAt } from "../src/ui/seeing";

describe("evening out a line with a gap", () => {
  /** A line that rises evenly, with nonsense where nothing was seen. */
  const gapped = (frames: number, from: number, to: number) => {
    const seen = (f: number) => f < from || f >= to;
    return {
      values: Float32Array.from({ length: frames }, (_, f) => (seen(f) ? f * 0.01 : 99)),
      sure: Float32Array.from({ length: frames }, (_, f) => (seen(f) ? 1 : 0)),
    };
  };
  const onTheLine = (even: Float32Array, from: number, to: number) => { for (let f = from; f < to; f++) expect(Math.abs(even[f]! - f * 0.01), `frame ${f}`).toBeLessThan(0.02); };

  it("bridges it straight and then smooths once", () => {
    const { values, sure } = gapped(60, 20, 32);
    onTheLine(evenOut(values, 1, sure, 1.35), 6, 54);
  });
  it("leaves no hole and no NaN with calm at 0", () => {
    const { values, sure } = gapped(40, 10, 25);
    const even = evenOut(values, 1, sure, 0);
    expect(even.every(Number.isFinite)).toBe(true);
    onTheLine(even, 0, 40);
  });
  it("goes straight across more than 3 seconds", () => {
    const { values, sure } = gapped(200, 40, 150);
    const even = evenOut(values, 1, sure, 1.35);
    onTheLine(even, 6, 194);
    // Away from the edges of the gap it is the straight line itself.
    for (let f = 46; f < 144; f++) expect(even[f]).toBeCloseTo(f * 0.01, 5);
  });
  it("holds the nearest that was seen over a gap at the start or the end", () => {
    for (const [from, to] of [[0, 30], [30, 60]] as const) for (const calm of [0, 1.35]) {
      const sure = Float32Array.from({ length: 60 }, (_, f) => (f >= from && f < to ? 0 : 1));
      const values = Float32Array.from(sure, (s) => (s ? 5 : 99));
      for (const v of evenOut(values, 1, sure, calm)) expect(v).toBeCloseTo(5, 5);
    }
  });
  it("does it for every number of a point", () => {
    const sure = Float32Array.from({ length: 30 }, (_, f) => (f > 9 && f < 20 ? 0 : 1));
    const values = Float32Array.from({ length: 90 }, (_, i) => (sure[Math.floor(i / 3)] ? Math.floor(i / 3) * (i % 3) : 99));
    const even = evenOut(values, 3, sure, 0);
    for (let i = 0; i < 90; i++) expect(even[i]).toBeCloseTo(Math.floor(i / 3) * (i % 3), 4);
  });
});

/** Where the one person of the made-up video stands in each picture, across from 0 to 1, or null when gone. */
let script: readonly (number | null)[] = [];
let now = 0;
vi.mock("@mediapipe/tasks-vision", () => {
  const person = () => {
    const x = script[Math.round(now * 10)];
    const points = x == null ? [] : [Array.from({ length: 33 }, (_, i) => ({ x, y: 0.3 + (i / 32) * 0.4, z: 0, visibility: 1 }))];
    return { landmarks: points, worldLandmarks: points };
  };
  return {
    PoseLandmarker: { createFromOptions: async () => ({ detectForVideo: person }) },
    HandLandmarker: { createFromOptions: async () => ({}) },
    FaceLandmarker: { createFromOptions: async () => ({}) },
  };
});

describe("following one person who leaves the picture", () => {
  beforeAll(() => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(1)));
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => {}, clearRect: () => {} }) }) });
  });
  const follow = async (where: readonly (number | null)[]) => {
    script = where;
    const video = { videoWidth: 100, videoHeight: 100, duration: 100, readyState: 2, get currentTime() { return now; }, set currentTime(t: number) { now = t; queueMicrotask(() => this.seeked()); }, seeked: () => {}, addEventListener(_: string, fn: () => void) { this.seeked = fn; }, removeEventListener: () => {} };
    const [seen] = await lookAt(video as unknown as HTMLVideoElement, { from: 0, to: (where.length - 1) / 10, fps: 10, hands: false, face: false });
    return seen!.frames.map((f) => f.body !== null);
  };
  const gone = (n: number) => Array<null>(n).fill(null);

  it("finds them again far away after more than half a second", async () => {
    const found = await follow([0.2, 0.2, ...gone(7), 0.8, 0.8]);
    expect(found.slice(-2)).toEqual([true, true]);
  });
  it("takes a far jump after a short moment for somebody else", async () => {
    const found = await follow([0.2, 0.2, ...gone(2), 0.8, 0.8]);
    expect(found.slice(-2)).toEqual([false, false]);
  });
});

import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { placeMotion, standing } from "../src/core/blend";
import { Humanoid } from "../src/core/humanoid";
import { sampleMotion } from "../src/core/motion";
import { pdfOf } from "../src/core/pdf";
import { Pose } from "../src/core/pose";
import { inside, LAYOUTS, type LayoutId, newPage, pageHeight, PAPERS, type PaperId, panelCount, panelShapes, relayout, wrap } from "../src/labs/comic";
import { inkPicture } from "../src/labs/ink";
import { frameShot, LEVELS, type ShotLevel, type ShotSize, SIZES, type Subject } from "../src/labs/shots";
import { loadLibrary } from "./load";

const who: Subject = { place: new Vector3(2, 0, -1), head: new Vector3(2, 1.62, -0.95), tall: 1.75, wide: 0.6, yaw: 0.7 };

describe("placing", () => {
  it("moves a whole animation so one frame stands where it is told", () => {
    const library = loadLibrary();
    const { rig } = library;
    const body = new Humanoid(rig);
    const m = library.read("Roll");
    const to = new Vector3(3, 0, -2);
    const moved = placeMotion(rig, m, 12, to, 1.2);
    const [a, b] = [m, moved].map((x) => sampleMotion({ ...x, loop: false }, 12, new Pose(rig))) as [Pose, Pose];
    const now = standing(body, b);
    expect(now.place.distanceTo(to)).toBeLessThan(1e-4);
    expect(now.yaw).toBeCloseTo(1.2, 4);
    // He is moved, not changed: heights and lengths stay.
    for (let i = 1; i < rig.size; i++) expect(b.getWorldPos(i).y).toBeCloseTo(a.getWorldPos(i).y, 4);
  });
});

describe("shots", () => {
  const look = (size: ShotSize, level: ShotLevel, around = 0, fov = 30, ratio = 16 / 9) => {
    const camera = new PerspectiveCamera(fov, ratio, 0.01, 100);
    const { position, target } = frameShot(who, { size, level, around }, fov, ratio);
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return camera;
  };
  it("keep the head in the picture at every size, height and side, whatever the lens", () => {
    for (const size of Object.keys(SIZES) as ShotSize[])
      for (const level of Object.keys(LEVELS) as ShotLevel[])
        for (const around of [0, 45, 90, 180, 270])
          for (const fov of [14, 30, 60]) {
            const p = who.head.clone().project(look(size, level, around, fov));
            expect(Math.max(Math.abs(p.x), Math.abs(p.y)), `${size} ${level} ${around} ${fov}`).toBeLessThan(1);
            expect(p.z).toBeLessThan(1);
          }
  });
  it("show the whole body in a full shot and only the head in a close-up", () => {
    const feet = who.place.clone();
    const crown = who.place.clone().setY(who.tall);
    for (const p of [feet, crown]) expect(Math.abs(p.project(look("full", "eye")).y)).toBeLessThan(1);
    expect(who.place.clone().setY(who.tall * 0.55).project(look("close", "eye")).y).toBeLessThan(-1);
  });
  it("stay above the floor", () => {
    for (const size of Object.keys(SIZES) as ShotSize[]) expect(look(size, "low").position.y).toBeGreaterThan(0.05);
  });
});

describe("ink", () => {
  // A lit square on a clear background, with a crease down its middle.
  const [w, h] = [40, 40];
  const make = (at: (x: number, y: number) => number[]) => Uint8ClampedArray.from(Array.from({ length: w * h }, (_, i) => at(i % w, Math.floor(i / w))).flat());
  const on = (x: number, y: number) => x >= 10 && x < 30 && y >= 10 && y < 30;
  const color = make((x, y) => (on(x, y) ? (y < 20 ? [230, 200, 180, 255] : [60, 50, 45, 255]) : [0, 0, 0, 0]));
  const normals = make((x, y) => (on(x, y) ? (x < 20 ? [40, 128, 200, 255] : [220, 128, 200, 255]) : [0, 0, 0, 255]));
  const depth = make((x, y) => (on(x, y) ? [180, 0, 0, 255] : [0, 0, 0, 255]));
  const at = (p: Uint8ClampedArray, x: number, y: number) => [...p.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
  it("draws lines at outlines and creases, and leaves the background clear", () => {
    const p = inkPicture(color, normals, depth, w, h, { style: "line", line: 1, dot: 6 });
    expect(at(p, 9, 15)[0]).toBeLessThan(40);
    expect(at(p, 19, 15)[0]).toBeLessThan(40);
    expect(at(p, 14, 15)).toEqual([255, 255, 255, 255]);
    expect(at(p, 3, 3)[3]).toBe(0);
  });
  it("shades by light, in greys, dots or color", () => {
    const wash = inkPicture(color, normals, depth, w, h, { style: "wash", line: 1, dot: 6 });
    expect(at(wash, 14, 14)[0]).toBe(255);
    expect(at(wash, 14, 25)[0]).toBeLessThan(170);
    const flat = inkPicture(color, normals, depth, w, h, { style: "flat", line: 1, dot: 6 });
    expect(at(flat, 14, 14)[0]).toBeGreaterThan(at(flat, 14, 14)[2]!);
    const dots = inkPicture(color, normals, depth, w, h, { style: "dots", line: 1, dot: 6 });
    const tones = new Set(Array.from({ length: 8 }, (_, k) => at(dots, 11 + k, 25)[0]));
    expect(tones.size).toBe(2);
  });
});

describe("comic pages", () => {
  it("fit every layout on every paper with no panel over another", () => {
    for (const paper of Object.keys(PAPERS) as PaperId[])
      for (const layout of Object.keys(LAYOUTS) as LayoutId[])
        for (const slant of [0, 1]) {
          const page = { ...newPage(paper, layout), slant };
          const shapes = panelShapes(page);
          expect(shapes).toHaveLength(panelCount(layout));
          expect(page.panels).toHaveLength(shapes.length);
          for (const [i, shape] of shapes.entries()) {
            for (const [x, y] of shape) {
              expect(x, `${paper} ${layout}`).toBeGreaterThan(0.02);
              expect(x).toBeLessThan(0.98);
              expect(y).toBeGreaterThan(0.02);
              expect(y).toBeLessThan(pageHeight(page) - 0.02);
              shapes.forEach((other, k) => { if (k !== i) expect(inside([x, y], other), `${paper} ${layout} ${slant}: ${i} in ${k}`).toBe(false); });
            }
          }
        }
  });
  it("carries the pictures over to a new layout in order", () => {
    const page = newPage("a4", "four");
    const filled = { ...page, panels: page.panels.map((p, i) => ({ ...p, shot: i === 1 ? null : `shot ${i}` })) };
    expect(relayout(filled, "three").panels.map((p) => p.shot)).toEqual(["shot 0", "shot 2", "shot 3"]);
    expect(relayout(filled, "six").panels.map((p) => p.shot)).toEqual(["shot 0", "shot 2", "shot 3", null, null, null]);
  });
  it("breaks lettering between words and keeps the writer's own breaks", () => {
    const measure = (s: string) => s.length;
    expect(wrap("he was never here at all", 9, measure)).toEqual(["he was", "never", "here at", "all"]);
    expect(wrap("No.\nNever", 20, measure)).toEqual(["No.", "Never"]);
    expect(wrap("Unbelievable", 4, measure)).toEqual(["Unbelievable"]);
    expect(wrap("", 4, measure)).toEqual([""]);
  });
});

describe("pdf", () => {
  it("lists every object where it really is", () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const file = pdfOf([{ jpeg, width: 600, height: 900, inches: 6 }, { jpeg, width: 900, height: 600, inches: 9 }]);
    const text = Array.from(file, (b) => String.fromCharCode(b)).join("");
    const table = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(table, table + 4)).toBe("xref");
    const rows = [...text.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(rows).toHaveLength(8);
    rows.forEach((at, i) => expect(text.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
    expect(text).toContain("/MediaBox [0 0 432.00 648.00]");
  });
});

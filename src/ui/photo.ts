import { type Camera, Color, Fog, LinearSRGBColorSpace, MeshBasicMaterial, MeshNormalMaterial, OrthographicCamera, type PerspectiveCamera, SRGBColorSpace, WebGLRenderer } from "three";
import { strToU8, zipSync } from "fflate";
import { standing } from "../core/blend";
import { type Motion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import { inkPicture, type Style } from "../labs/ink";
import { directionAngle, frameAll, sheetJson, type SheetPlan, surfaceOf } from "../labs/sprites";
import { breathe, h } from "./dom";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

/** Draws the stage away from the screen, at any size, and lets its graphics memory go when done. */
export class Photographer {
  private readonly renderer: WebGLRenderer;

  constructor(private readonly view: Viewport, width: number, height: number) {
    this.renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
  }
  shoot(camera: Camera): HTMLCanvasElement {
    this.renderer.render(this.view.scene, camera);
    return this.renderer.domElement;
  }
  /** Which way each surface faces, or how near it is, as a picture. */
  measure(camera: Camera, what: "normals" | "depth", near = 0, far = 1): HTMLCanvasElement {
    const { scene } = this.view;
    const { background, fog, overrideMaterial } = scene;
    scene.background = new Color("black");
    // White that fades to black with distance is a picture of the depth.
    scene.fog = what === "depth" ? new Fog("black", near, far) : null;
    scene.overrideMaterial = what === "depth" ? new MeshBasicMaterial() : new MeshNormalMaterial();
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    try {
      return this.shoot(camera);
    } finally {
      scene.overrideMaterial?.dispose();
      Object.assign(scene, { background, fog, overrideMaterial });
      this.renderer.outputColorSpace = SRGBColorSpace;
    }
  }
  close(): void {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

export async function drawSheet(view: Viewport, studio: Studio, motion: Motion, plan: SheetPlan, pitch: number, progress: (done: number) => void): Promise<HTMLCanvasElement> {
  const sheet = h("canvas", { width: plan.width, height: plan.height });
  const ink = sheet.getContext("2d")!;
  const { rig, source, model } = { rig: studio.rig, ...studio.character };
  const pose = new Pose(rig);
  const centre = standing(studio.body, sampleMotion({ ...motion, loop: false }, 0, pose)).place;
  const put = view.clearStage(centre);
  const lens = new Photographer(view, plan.cell, plan.cell);
  try {
    const surface = surfaceOf(model);
    const seen = plan.frames.flatMap((f) => {
      sampleMotion({ ...motion, loop: false }, f, pose).applyTo(source);
      return surface().map((p) => p.sub(centre));
    });
    const { size, lookAt } = frameAll(seen, pitch, plan.directions);
    const camera = new OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0.01, 60);
    camera.position.set(centre.x, centre.y + lookAt + Math.sin(pitch) * 20, centre.z + Math.cos(pitch) * 20);
    camera.lookAt(centre.x, centre.y + lookAt, centre.z);
    for (let d = 0; d < plan.directions; d++) {
      // He turns and the camera and light stay, so every row is lit from the same side.
      const turn = -directionAngle(d, plan.directions);
      model.rotation.y = turn;
      model.position.copy(centre).applyAxisAngle(model.up, turn).negate().add(centre);
      plan.frames.forEach((f, n) => {
        sampleMotion({ ...motion, loop: false }, f, pose).applyTo(source);
        ink.drawImage(lens.shoot(camera), n * plan.cell, d * plan.cell);
      });
      progress((d + 1) / plan.directions);
      await breathe();
    }
  } finally {
    model.rotation.y = 0;
    model.position.set(0, 0, 0);
    put();
    lens.close();
  }
  return sheet;
}

/** A ZIP with the sheet and the list of its frames. */
export async function sheetFile(sheet: HTMLCanvasElement, plan: SheetPlan, motion: Motion, name: string): Promise<Blob> {
  return zipOf({ [`${name}.png`]: await pngOf(sheet), [`${name}.json`]: strToU8(sheetJson(plan, motion, `${name}.png`)) });
}

/** Photographs the scene as the frame shows it. `behind` paints what is under the clear parts. */
export function takePicture(view: Viewport, camera: PerspectiveCamera, ratio: number, width: number, style: Style, behind: (ink: CanvasRenderingContext2D, w: number, h: number) => void): HTMLCanvasElement {
  const height = Math.round(width / ratio);
  const picture = h("canvas", { width, height });
  const ink = picture.getContext("2d")!;
  view.settle();
  // Drawn larger and shrunk, which smooths the ink lines.
  const times = style === "plain" || width * height > 3_000_000 ? 1 : 2;
  const [w, t] = [width * times, height * times];
  const lens = new Photographer(view, w, t);
  const put = view.clearScene(style === "line");
  try {
    behind(ink, width, height);
    if (style === "plain") { ink.drawImage(lens.shoot(camera), 0, 0); return picture; }
    const sheet = h("canvas", { width: w, height: t });
    const pen = sheet.getContext("2d", { willReadFrequently: true })!;
    const read = (from: HTMLCanvasElement) => { pen.clearRect(0, 0, w, t); pen.drawImage(from, 0, 0); return pen.getImageData(0, 0, w, t).data; };
    const color = read(lens.shoot(camera));
    const bare = view.clearScene(true);
    const [near, far] = view.reach(camera.position);
    const normals = read(lens.measure(camera, "normals"));
    const depth = read(lens.measure(camera, "depth", near, far));
    bare();
    const scale = (width * times) / 1000;
    pen.putImageData(new ImageData(inkPicture(color, normals, depth, w, t, { style, line: Math.max(1, 1.7 * scale), dot: Math.max(3, 6.5 * scale) }), w, t), 0, 0);
    ink.imageSmoothingQuality = "high";
    ink.drawImage(sheet, 0, 0, width, height);
    return picture;
  } finally {
    put();
    lens.close();
  }
}

export const jpegOf = async (canvas: HTMLCanvasElement): Promise<Uint8Array> =>
  new Uint8Array(await (await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("The page could not be made into a picture."))), "image/jpeg", 0.93))).arrayBuffer());

export const pngOf = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("The picture could not be made. It may be too large for this browser."))), "image/png"));

/** Puts files in one ZIP. Pictures are packed already, so only the rest is made smaller. */
export async function zipOf(files: Readonly<Record<string, Blob | Uint8Array>>): Promise<Blob> {
  const all: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  for (const [name, data] of Object.entries(files)) all[name] = data instanceof Blob ? [new Uint8Array(await data.arrayBuffer()), { level: 0 }] : data;
  return new Blob([zipSync(all) as BlobPart], { type: "application/zip" });
}
export function saveFile(data: Blob, name: string): void {
  const url = URL.createObjectURL(data);
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const fileName = (name: string) => name.trim().replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "animation";

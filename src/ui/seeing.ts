import type { FaceLandmarker, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import loader from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import binary from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { Matrix4, Quaternion } from "three";
import { FACE, shapeAt } from "../core/face";
import type { Side } from "../core/humanoid";
import type { Seen, SeenFrame, SeenPerson } from "../labs/mocap";

/*
 * Looks for people in the pictures of a video. Everything happens on this computer: the models lie beside
 * the app, and no picture leaves it.
 */

interface Eyes { readonly body: PoseLandmarker; readonly hand: HandLandmarker; readonly face: FaceLandmarker }
let eyes: Promise<Eyes> | null = null;
const PEOPLE = 4;
const NOBODY: SeenFrame = { body: null, hands: { l: null, r: null }, face: null, head: null };

/** Loads the models once, the first time they are needed. They are about 20 MB. */
export function openEyes(): Promise<Eyes> {
  eyes ??= (async () => {
    const { FaceLandmarker, HandLandmarker, PoseLandmarker } = await import("@mediapipe/tasks-vision");
    const files = { wasmLoaderPath: loader, wasmBinaryPath: binary };
    const model = async (name: string) => {
      const answer = await fetch(`${import.meta.env.BASE_URL}models/${name}.task`);
      if (!answer.ok) throw new Error("The part of Limber that reads videos could not be loaded. Reload the page and try again.");
      return new Uint8Array(await answer.arrayBuffer());
    };
    const make = async <T>(name: string, maker: (delegate: "GPU" | "CPU", data: Uint8Array) => Promise<T>): Promise<T> => {
      const data = await model(name);
      // Some computers have no graphics card it can use. The processor does the same, only slower.
      return maker("GPU", data).catch(() => maker("CPU", data));
    };
    const body = await make("pose_landmarker_full", (delegate, modelAssetBuffer) => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer, delegate }, runningMode: "VIDEO", numPoses: PEOPLE, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 }));
    const hand = await make("hand_landmarker", (delegate, modelAssetBuffer) => HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer, delegate }, runningMode: "IMAGE", numHands: 1, minHandDetectionConfidence: 0.4 }));
    const face = await make("face_landmarker", (delegate, modelAssetBuffer) => FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer, delegate }, runningMode: "IMAGE", numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true }));
    return { body, hand, face };
  })();
  eyes.catch(() => { eyes = null; });
  return eyes;
}

export interface Look {
  /** Seconds in the video. */
  readonly from: number;
  readonly to: number;
  readonly fps: number;
  readonly hands: boolean;
  readonly face: boolean;
  /** Where the person is in the first picture, from 0 to 1 across and down. Otherwise the largest is taken. */
  readonly who?: readonly [number, number] | undefined;
  /** Reads all people of the first picture, up to four, instead of one. */
  readonly everyone?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
  /** Told how far it is, and what was seen, for drawing. */
  readonly progress?: ((part: number, picture: HTMLCanvasElement, people: readonly SeenPerson[]) => void) | undefined;
}

/** Opens a video so that single pictures can be taken from it. */
export async function openVideo(file: Blob): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  Object.assign(video, { muted: true, playsInline: true, preload: "auto", src: URL.createObjectURL(file) });
  await new Promise<void>((ok, fail) => {
    video.onloadeddata = () => ok();
    video.onerror = () => fail(new Error("This video cannot be read here. MP4 with H.264, or WebM, can. Save it as one of those and try again."));
  });
  // Videos recorded in a browser do not say how long they are until their end is looked for.
  if (!Number.isFinite(video.duration)) { video.currentTime = 1e7; await new Promise((ok) => { video.ondurationchange = ok; }); }
  return video;
}
export const closeVideo = (video: HTMLVideoElement): void => { URL.revokeObjectURL(video.src); video.removeAttribute("src"); video.load(); };

export async function goTo(video: HTMLVideoElement, time: number): Promise<void> {
  const to = Math.min(Math.max(0, time), Math.max(0, video.duration - 1e-3));
  if (Math.abs(video.currentTime - to) < 1e-4 && video.readyState >= 2) return;
  await new Promise<void>((ok) => { const done = () => { clearTimeout(late); video.removeEventListener("seeked", done); ok(); }; const late = setTimeout(done, 4000); video.addEventListener("seeked", done); video.currentTime = to; });
}

/** The models tell time by themselves and want it to go on, also from one video to the next. */
let clock = 0;

export async function lookAt(video: HTMLVideoElement, look: Look): Promise<Seen[]> {
  const { body, hand, face } = await openEyes();
  const small = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  const picture = Object.assign(document.createElement("canvas"), { width: Math.round(video.videoWidth * small), height: Math.round(video.videoHeight * small) });
  const pen = picture.getContext("2d", { willReadFrequently: false })!;
  // The model wants a square, or it puts people who lean in the wrong place. It begins with the whole picture.
  // People who are small in a wide one are found when it looks closer.
  const { width, height } = picture;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  type Window = readonly [x: number, y: number, side: number];
  const along = (part: number): Window => [(width - short) * part, (height - short) * part, short];
  const windows: readonly Window[] = [[(width - long) / 2, (height - long) / 2, long], ...(long > short * 1.15 ? [along(0.5), along(0), along(1)] : []), [width / 2 - short * 0.35, height / 2 - short * 0.35, short * 0.7]];
  let window = windows[0]!;
  const square = document.createElement("canvas");
  const squarePen = square.getContext("2d")!;
  const peopleIn = ([x, y, side]: Window): SeenPerson[] => {
    if (square.width !== Math.round(side)) square.width = square.height = Math.round(side);
    else squarePen.clearRect(0, 0, side, side);
    squarePen.drawImage(picture, -x, -y);
    clock += 1000 / look.fps;
    const { landmarks, worldLandmarks } = body.detectForVideo(square, clock);
    return landmarks.map((points, i) => ({
      room: Float32Array.from(worldLandmarks[i]!.flatMap((p) => [p.x, -p.y, -p.z])),
      flat: Float32Array.from(points.flatMap((p) => [(p.x * side + x) / height, 1 - (p.y * side + y) / height])),
      sure: Float32Array.from(points, (p) => p.visibility ?? 1),
    }));
  };
  const part = Object.assign(document.createElement("canvas"), { width: 320, height: 320 });
  const partPen = part.getContext("2d")!;
  const wide = picture.width / picture.height;
  /** Cuts a square out of the picture, so small hands and faces are seen as large as they can be. */
  const closer = (x: number, y: number, size: number) => {
    const s = size * picture.height;
    partPen.fillRect(0, 0, 320, 320);
    partPen.drawImage(picture, x * picture.height - s / 2, (1 - y) * picture.height - s / 2, s, s, 0, 0, 320, 320);
  };
  /** Hands and face of one person, each from a part of the picture around it. */
  const closely = (same: SeenPerson | null): SeenFrame => {
    const seen: { l: Float32Array | null; r: Float32Array | null } = { l: null, r: null };
    let mimic: Float32Array | null = null;
    let head: SeenFrame["head"] = null;
    if (same) {
      const { flat, sure } = same;
      const spot = (i: number) => [flat[i * 2]!, flat[i * 2 + 1]!] as const;
      const apart = (a: number, b: number) => Math.hypot(spot(a)[0] - spot(b)[0], spot(a)[1] - spot(b)[1]);
      const size = Math.max(apart(11, 23), apart(12, 24), apart(11, 12));
      if (look.hands) for (const [side, wrist, elbow, tip] of [["l", 15, 13, 19], ["r", 16, 14, 20]] as readonly (readonly [Side, number, number, number])[]) {
        if (sure[wrist]! < 0.5) continue;
        const [w, t] = [spot(wrist), spot(tip)];
        const reach = Math.max(size * 0.55, apart(wrist, elbow) * 0.8);
        closer(w[0] + (t[0] - w[0]) * 0.8, w[1] + (t[1] - w[1]) * 0.8, reach);
        const found = hand.detect(part);
        const points = found.worldLandmarks[0];
        const on = found.landmarks[0]?.[0];
        // The other hand may be in the same square. Only the one whose wrist lies where this wrist is counts.
        if (!points || !on) continue;
        const x = w[0] + (t[0] - w[0]) * 0.8 + (on.x - 0.5) * reach;
        const y = w[1] + (t[1] - w[1]) * 0.8 - (on.y - 0.5) * reach;
        if (Math.hypot(x - w[0], y - w[1]) > size * 0.16) continue;
        seen[side] = Float32Array.from(points.flatMap((p) => [p.x, -p.y, -p.z]));
      }
      if (look.face && sure[0]! > 0.5) {
        const middle = [(spot(7)[0] + spot(8)[0] + spot(0)[0] * 2) / 4, (spot(7)[1] + spot(8)[1] + spot(0)[1] * 2) / 4] as const;
        closer(middle[0], middle[1], Math.max(size * 0.75, apart(7, 8) * 2.4));
        const found = face.detect(part);
        const shapes = found.faceBlendshapes[0]?.categories;
        if (shapes) {
          mimic = new Float32Array(FACE.length);
          for (const { categoryName, score } of shapes) { const i = (FACE as readonly string[]).indexOf(categoryName); if (i >= 0) mimic[i] = score; }
          mimic[shapeAt("tongueOut")] = 0;
        }
        const lies = found.facialTransformationMatrixes[0]?.data;
        if (lies) head = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(new Matrix4().fromArray(lies))).toArray() as [number, number, number, number];
      }
    }
    return { body: same, hands: seen, face: mimic, head };
  };
  const count = Math.max(2, Math.round((look.to - look.from) * look.fps) + 1);
  /** Everyone who is followed, with where they were last. */
  interface Track { at: readonly [number, number] | null; /** For how many pictures nobody was found. */ lost: number; readonly frames: SeenFrame[] }
  const tracks: Track[] = look.everyone ? [] : [{ at: look.who ? [look.who[0] * wide, 1 - look.who[1]] : null, lost: 0, frames: [] }];
  clock += 1000;
  let alone = 0;
  for (let f = 0; f < count; f++) {
    look.signal?.throwIfAborted();
    await goTo(video, look.from + f / look.fps);
    pen.drawImage(video, 0, 0, picture.width, picture.height);
    let people = peopleIn(window);
    alone = people.length ? 0 : alone + 1;
    // Nobody there, at the start or for a while: somewhere else, or closer.
    if (alone === 1 && !f || alone % 8 === 7) for (const other of windows) {
      if (other === window) continue;
      const there = peopleIn(other);
      if (!there.length) continue;
      [window, people, alone] = [other, there, 0];
      break;
    }
    const hips = (p: SeenPerson) => [(p.flat[46]! + p.flat[48]!) / 2, (p.flat[47]! + p.flat[49]!) / 2] as const;
    const tall = (p: SeenPerson) => { let [low, high] = [9, -9]; for (let i = 1; i < 66; i += 2) { low = Math.min(low, p.flat[i]!); high = Math.max(high, p.flat[i]!); } return high - low; };
    if (look.everyone && !tracks.length) for (const p of people) tracks.push({ at: hips(p), lost: 0, frames: Array.from({ length: f }, () => NOBODY) });
    const free = new Set(people);
    const found: SeenPerson[] = [];
    for (const track of tracks) {
      const { at } = track;
      const off = (p: SeenPerson) => { const [x, y] = hips(p); return at ? Math.hypot(x - at[0], y - at[1]) : -tall(p); };
      const near = [...free].sort((a, b) => off(a) - off(b))[0];
      // Somebody far away from where they were is somebody else, unless one is alone and was out of the picture for a while.
      const back = !look.everyone && people.length === 1 && track.lost > look.fps / 2;
      const same = near && (!at || back || off(near) < Math.max(0.25, tall(near) * 0.6)) ? near : null;
      track.lost = same ? 0 : track.lost + 1;
      if (same) { track.at = hips(same); free.delete(same); found.push(same); }
      track.frames.push(closely(same));
    }
    look.progress?.((f + 1) / count, picture, found);
    // Gives the page a moment for its buttons.
    await new Promise((ok) => setTimeout(ok));
  }
  if (!tracks.length) throw new Error("No person was found in this part of the video. The whole body has to be seen, from head to feet.");
  // From left to right, as they stand in the first picture.
  const first = (t: Track) => t.frames.find((f) => f.body)?.body!.flat[46] ?? 0;
  return tracks.sort((a, b) => first(a) - first(b)).map(({ frames }) => ({ fps: look.fps, wide, frames }));
}

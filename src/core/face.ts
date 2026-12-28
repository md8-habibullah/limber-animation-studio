/*
 * The 52 face shapes that phones, video capture and most face-ready characters agree on. A pose holds
 * a strength from 0 to 1 for each, in this order. Characters name them in many ways, see `labs/faces.ts`.
 */
export const FACE = [
  "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight", "cheekPuff", "cheekSquintLeft", "cheekSquintRight",
  "eyeBlinkLeft", "eyeBlinkRight", "eyeLookDownLeft", "eyeLookDownRight", "eyeLookInLeft", "eyeLookInRight", "eyeLookOutLeft", "eyeLookOutRight", "eyeLookUpLeft", "eyeLookUpRight",
  "eyeSquintLeft", "eyeSquintRight", "eyeWideLeft", "eyeWideRight", "jawForward", "jawLeft", "jawOpen", "jawRight",
  "mouthClose", "mouthDimpleLeft", "mouthDimpleRight", "mouthFrownLeft", "mouthFrownRight", "mouthFunnel", "mouthLeft", "mouthLowerDownLeft", "mouthLowerDownRight",
  "mouthPressLeft", "mouthPressRight", "mouthPucker", "mouthRight", "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper",
  "mouthSmileLeft", "mouthSmileRight", "mouthStretchLeft", "mouthStretchRight", "mouthUpperUpLeft", "mouthUpperUpRight", "noseSneerLeft", "noseSneerRight", "tongueOut",
] as const;
export type FaceShape = (typeof FACE)[number];
/** The face in a set of joints, which has no bone of its own. */
export const FACE_JOINT = -1;
export const shapeAt = (name: FaceShape): number => FACE.indexOf(name);
/** The same shape on the other side of the face. A look inward on one eye is a look outward on the other. */
export const FACE_TWINS: readonly number[] = FACE.map((n, i) => {
  const swap = n.startsWith("eyeLookIn") ? n.replace("In", "Out") : n.startsWith("eyeLookOut") ? n.replace("Out", "In") : n;
  const other = swap === n ? n.replace(/(Left|Right)$/, (s) => (s === "Left" ? "Right" : "Left")) : swap.replace(/(Left|Right)$/, (s) => (s === "Left" ? "Right" : "Left"));
  const at = (FACE as readonly string[]).indexOf(/^(jaw|mouth)(Left|Right)$/.test(n) ? n.replace(/(Left|Right)$/, (s) => (s === "Left" ? "Right" : "Left")) : other);
  return at < 0 ? i : at;
});
/** A pose of the face in numbers, by the names of the shapes. */
export function faceOf(shapes: Partial<Record<FaceShape, number>>): Float32Array {
  const out = new Float32Array(FACE.length);
  for (const [name, v] of Object.entries(shapes)) out[shapeAt(name as FaceShape)] = v;
  return out;
}

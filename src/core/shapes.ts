import { type Mesh, type Object3D, Quaternion, Vector3 } from "three";
import { FACE, type FaceShape, shapeAt } from "./face";
import type { Rig } from "./rig";

/*
 * The faces of characters. Files name their face shapes in many ways, and some characters only have a
 * jaw and eyes that turn. This finds out what each one has and shows the 52 strengths of a pose on it.
 */

const both = (name: string): FaceShape[] => [`${name}Left`, `${name}Right`] as FaceShape[];
/** Names that other programs give, for shapes that go by no standard name. The first that fits a shape is taken. */
const OTHERS: readonly (readonly [RegExp, readonly FaceShape[]])[] = [
  [/^(.*eye)?(blink|close[ds]?)left$|^winkleft$/, ["eyeBlinkLeft"]], [/^(.*eye)?(blink|close[ds]?)right$|^winkright$/, ["eyeBlinkRight"]],
  [/blink$|eyes?close[ds]?$/, both("eyeBlink")],
  [/(mouth|mth)open$|visemeaa$|^aa$|^a$|mtha$|^jaw$|^jawdown$|^ah+$/, ["jawOpen"]],
  [/smileleft$/, ["mouthSmileLeft"]], [/smileright$/, ["mouthSmileRight"]],
  [/smile$|mthfun$|mouthhappy$/, both("mouthSmile")], [/mthjoy$|^happy$|^joy$|allfun$/, both("mouthSmile")],
  [/frown$|mthsorrow$|mouthsad$|^sad$|allsorrow$/, both("mouthFrown")],
  [/visemeou$|visemeuu?$|^ou$|^u$|mthu$|pucker$|kiss$/, ["mouthPucker"]], [/visemeoh?$|^oh$|^o$|mtho$|funnel$/, ["mouthFunnel"]],
  [/visemeih?$|visemee$|^ee$|^ih$|^i$|^e$|mthi$|mouthwide$|stretch$/, both("mouthStretch")],
  [/visemepp$|mthclose$|mouthclosed?$/, ["mouthClose"]], [/visemeff$|rolllower$/, ["mouthRollLower"]],
  [/brwangry$|browangry$|brows?down$|browslower$|^angry$/, both("browDown")], [/brwsorrow$|browsad$|browinnerup$/, ["browInnerUp"]],
  [/brwsurprised$|brows?(up|raise[ds]?)$|^surprised$/, ["browOuterUpLeft", "browOuterUpRight", "browInnerUp"]],
  [/eyesurprised$|eyes?wide$|wideeyes$/, both("eyeWide")], [/eyefun$|squint$|eyes?narrow$/, both("eyeSquint")],
  [/lookup$/, both("eyeLookUp")], [/lookdown$/, both("eyeLookDown")], [/lookleft$/, ["eyeLookOutLeft", "eyeLookInRight"]], [/lookright$/, ["eyeLookInLeft", "eyeLookOutRight"]],
  [/puff(ed)?$/, ["cheekPuff"]], [/tongue(out)?$/, ["tongueOut"]], [/sneer$/, both("noseSneer")],
];
const plainName = (name: string) => name.split(/[.|:]/).pop()!.replace(/([a-z])(L|R)$/, "$1_$2").replace(/[_\s-]+(l|left)$/i, "Left").replace(/[_\s-]+(r|right)$/i, "Right").replace(/[^a-z0-9]/gi, "").toLowerCase();
const STANDARD = FACE.map((n) => n.toLowerCase());

/** Which of the 52 each of a mesh's own shapes stands for. Shapes nobody knows are left out. */
export function matchShapes(names: readonly string[]): ReadonlyMap<number, readonly number[]> {
  const plain = names.map(plainName);
  const found = new Map<number, readonly number[]>();
  const taken = new Set<number>();
  const take = (at: number, shapes: readonly number[]) => { found.set(at, shapes); for (const s of shapes) taken.add(s); };
  for (const same of [(n: string, s: string) => n === s, (n: string, s: string) => n.endsWith(s)])
    plain.forEach((n, at) => { if (found.has(at)) return; const s = STANDARD.findIndex((x, i) => !taken.has(i) && same(n, x)); if (s >= 0) take(at, [s]); });
  for (const [fits, shapes] of OTHERS) {
    const open = shapes.map(shapeAt).filter((s) => !taken.has(s));
    if (!open.length) continue;
    const at = plain.findIndex((n, i) => !found.has(i) && fits.test(n));
    if (at >= 0) take(at, open);
  }
  return found;
}

interface Drive { readonly mesh: Mesh; readonly shapes: ReadonlyMap<number, readonly number[]> }
const DEG = Math.PI / 180;

/** What a loaded model can show of a face. */
export class Face {
  /** The shapes that change something on this character. */
  readonly has: ReadonlySet<number>;
  private readonly turning: { readonly bone: number; readonly up: Quaternion; readonly turn: (face: ArrayLike<number>) => readonly [down: number, left: number] }[] = [];

  constructor(readonly drives: readonly Drive[], rig: Rig) {
    const has = new Set(drives.flatMap((d) => [...d.shapes.values()].flat()));
    const v = (face: ArrayLike<number>, name: FaceShape) => face[shapeAt(name)]!;
    const add = (test: RegExp, shapes: readonly FaceShape[], turn: (face: ArrayLike<number>) => readonly [number, number]) => {
      if (shapes.some((s) => has.has(shapeAt(s)))) return;
      const bone = rig.bones.findIndex((b) => test.test(b.name) && !/end$|leaf|brow|lid|lash|root|target/i.test(b.name));
      if (bone < 0) return;
      const up = new Quaternion();
      for (let i = rig.bones[bone]!.parent; i >= 0; i = rig.bones[i]!.parent) up.premultiply(new Quaternion().fromArray(rig.bones[i]!.restRot));
      this.turning.push({ bone, up, turn });
      for (const s of shapes) has.add(shapeAt(s));
    };
    add(/jaw/i, ["jawOpen"], (f) => [v(f, "jawOpen") * 22, 0]);
    add(/^(.*[_.:\s])?(left_?eye|eye_?left|eye[_.]?l)$|_L_FaceEye$|LeftEye$/i, ["eyeLookUpLeft", "eyeLookDownLeft", "eyeLookInLeft", "eyeLookOutLeft"], (f) => [(v(f, "eyeLookDownLeft") - v(f, "eyeLookUpLeft")) * 22, (v(f, "eyeLookOutLeft") - v(f, "eyeLookInLeft")) * 28]);
    add(/^(.*[_.:\s])?(right_?eye|eye_?right|eye[_.]?r)$|_R_FaceEye$|RightEye$/i, ["eyeLookUpRight", "eyeLookDownRight", "eyeLookInRight", "eyeLookOutRight"], (f) => [(v(f, "eyeLookDownRight") - v(f, "eyeLookUpRight")) * 22, (v(f, "eyeLookInRight") - v(f, "eyeLookOutRight")) * 28]);
    this.has = has;
  }

  /** Whether it has shapes of its own, and not only joints that turn. */
  get shaped(): boolean { return this.drives.length > 0; }

  show(face: ArrayLike<number>): void {
    for (const { mesh, shapes } of this.drives) for (const [at, of] of shapes) mesh.morphTargetInfluences![at] = of.reduce((sum, s) => sum + face[s]!, 0) / of.length;
  }
  /** The joints that turn with the face, with the turn that comes on top of what they do. */
  *turns(face: ArrayLike<number>): Generator<readonly [bone: number, turn: Quaternion]> {
    for (const { bone, up, turn } of this.turning) {
      const [down, left] = turn(face);
      // Worked out as seen from the front, whichever way the joint above lies at rest.
      if (down || left) yield [bone, up.clone().invert().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), left * DEG)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), down * DEG)).multiply(up)];
    }
  }
  turnedBones(): readonly number[] { return this.turning.map((t) => t.bone); }

  /** What a mesh's own strengths mean for the 52. */
  read(mesh: string, at: number, strength: number, into: Float32Array, offset = 0): boolean {
    const of = this.drives.find((d) => d.mesh.name === mesh || d.mesh.uuid === mesh)?.shapes.get(at);
    for (const s of of ?? []) into[offset + s] = Math.max(into[offset + s]!, Math.min(1, Math.max(0, strength)));
    return Boolean(of);
  }
}

/** Finds the face of a loaded model, or null when it has none. */
export function readFace(model: Object3D, rig: Rig): Face | null {
  const drives: Drive[] = [];
  model.traverse((o) => {
    const mesh = o as Mesh;
    const names = mesh.isMesh && !o.userData.held && mesh.morphTargetDictionary;
    if (!names || !mesh.morphTargetInfluences) return;
    const list: string[] = Array.from({ length: mesh.morphTargetInfluences.length }, () => "");
    for (const [name, at] of Object.entries(names)) list[at] = name;
    const shapes = matchShapes(list);
    if (!shapes.size) return;
    // An animation finds its mesh by name.
    mesh.name ||= `Face_${drives.length + 1}`;
    drives.push({ mesh, shapes });
  });
  const face = new Face(drives, rig);
  return face.has.size ? face : null;
}

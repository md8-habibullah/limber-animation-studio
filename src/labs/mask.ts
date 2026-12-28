import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshStandardMaterial, type Object3D, Vector3 } from "three";
import { FACE, type FaceShape } from "../core/face";

/*
 * A face for the mannequin, made of a few drawn pieces that lie on its head: eyes, lids, brows, nose,
 * cheeks, mouth and tongue. Each piece is a sheet of points, and a formula says where a point is at some
 * strengths of the 52 shapes. The shapes of the mesh are what the formula gives with one of them at full strength.
 */
type Strength = (name: FaceShape) => number;
type Place = (u: number, v: number, s: Strength) => readonly [x: number, y: number, out: number];

/** How far forward the front of the mannequin's head is, in metres. */
function front(x: number, y: number): number {
  return 0.1155 - 9.2 * x * x - (y < 1.61 ? 11 * (1.61 - y) ** 2 : 0) - (y > 1.755 ? 8 * (y - 1.755) ** 2 : 0);
}
const EYE = { x: 0.034, y: 1.7, w: 0.0175, h: 0.0125 };
const MOUTH = { y: 1.628, w: 0.0245 };
const sheet = (across: number, along: number) => ({ across, along });

function piece(name: string, color: string, { across, along }: { across: number; along: number }, place: Place, roughness = 0.6): Mesh {
  const points = (across + 1) * (along + 1);
  const at = (s: Strength) => {
    const out = new Float32Array(points * 3);
    let n = 0;
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) { const [x, y, away] = place(i / across, j / along, s); out.set([x, y, front(x, y) + away], 3 * n++); }
    return out;
  };
  const rest = at(() => 0);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(rest, 3));
  geometry.setAttribute("uv", new BufferAttribute(Float32Array.from({ length: points * 2 }, (_, k) => (k % 2 ? Math.floor((k >> 1) / (across + 1)) / along : ((k >> 1) % (across + 1)) / across)), 2));
  const faces: number[] = [];
  for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) { const a = j * (across + 1) + i, b = a + across + 1; faces.push(a, a + 1, b, b, a + 1, b + 1); }
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  const names: string[] = [];
  const shapes: BufferAttribute[] = [];
  for (const shape of FACE) {
    const moved = at((n) => (n === shape ? 1 : 0)).map((v, i) => v - rest[i]!);
    if (!moved.some((v) => Math.abs(v) > 1e-5)) continue;
    names.push(shape);
    shapes.push(Object.assign(new BufferAttribute(moved, 3), { name: shape }));
  }
  if (shapes.length) { geometry.morphAttributes.position = shapes; geometry.morphTargetsRelative = true; }
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ name: `Face ${name.replace(/ (left|right)$/, "")}`, color, roughness, side: DoubleSide }));
  mesh.name = `Face_${name.replaceAll(" ", "_")}`;
  mesh.morphTargetDictionary = Object.fromEntries(names.map((n, i) => [n, i]));
  mesh.morphTargetInfluences = names.map(() => 0);
  return mesh;
}
/** A round patch: `u` goes round, `v` from the middle out. */
const round = (cx: number, cy: number, w: number, h: number, out: (r: number) => number): Place => (u, v) => [cx + w * v * Math.cos(u * 2 * Math.PI), cy + h * v * Math.sin(u * 2 * Math.PI), out(v)];

function eye(side: 1 | -1): Mesh[] {
  const S = side > 0 ? "Left" : "Right";
  const cx = side * EYE.x;
  const half = (u: number) => EYE.h * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
  const across = (u: number) => cx + (2 * u - 1) * EYE.w;
  const bulge = (r: number) => 0.0008 + 0.0045 * Math.sqrt(Math.max(0, 1 - r * r));
  /** How far each lid is over the eye, from -1 at the lower edge to 1 at the upper. */
  const upper = (s: Strength) => 0.6 - 1.4 * s(`eyeBlink${S}`) + 0.45 * s(`eyeWide${S}`) - 0.28 * s(`eyeSquint${S}`) - 0.35 * s(`eyeLookDown${S}`) + 0.25 * s(`eyeLookUp${S}`);
  const lower = (s: Strength) => -0.86 + 0.42 * s(`eyeSquint${S}`) + 0.3 * s(`cheekSquint${S}`) + 0.06 * s(`eyeBlink${S}`) - 0.1 * s(`eyeWide${S}`);
  // Between lids and brow, the inner end of the brow is the one near the nose.
  const inner = (u: number) => (side > 0 ? 1 - u : u);
  return [
    piece(`eye ${S.toLowerCase()}`, "#f4f3ee", sheet(28, 6), round(cx, EYE.y, EYE.w, EYE.h, bulge), 0.25),
    piece(`pupil ${S.toLowerCase()}`, "#20303a", sheet(20, 3), (u, v, s) => {
      const dx = 0.0075 * (side > 0 ? s(`eyeLookOut${S}`) - s(`eyeLookIn${S}`) : s(`eyeLookIn${S}`) - s(`eyeLookOut${S}`));
      const dy = 0.0052 * (s(`eyeLookUp${S}`) - s(`eyeLookDown${S}`));
      const [x, y] = [0.0066 * v * Math.cos(u * 2 * Math.PI) + dx, 0.0066 * v * Math.sin(u * 2 * Math.PI) + dy];
      return [cx + x, EYE.y + y, bulge(Math.min(1, Math.hypot(x / EYE.w, y / EYE.h))) + 0.0007];
    }, 0.15),
    piece(`upper lid ${S.toLowerCase()}`, "#c9cfcf", sheet(20, 6), (u, v, s) => { const h = half(u); const y = 1.06 + (upper(s) - 1.06) * v; return [across(u), EYE.y + h * y + (h ? 0 : 0.0002), 0.0022 + 0.0045 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) * (1 - 0.25 * y * y)]; }),
    piece(`lower lid ${S.toLowerCase()}`, "#c9cfcf", sheet(20, 4), (u, v, s) => { const h = half(u); const y = -1.06 + (lower(s) + 1.06) * v; return [across(u), EYE.y + h * y, 0.0021 + 0.0044 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) * (1 - 0.25 * y * y)]; }),
    piece(`brow ${S.toLowerCase()}`, "#3a4650", sheet(16, 4), (u, v, s) => {
      const near = inner(u);
      const lift = -s(`browDown${S}`) * (0.0025 + 0.0065 * near) + s("browInnerUp") * 0.0095 * near ** 1.5 + s(`browOuterUp${S}`) * 0.0095 * (1 - near * 0.85);
      return [cx + (2 * u - 1) * 0.0195 - side * s(`browDown${S}`) * 0.0025 * near, 1.7225 + 0.0042 * (1 - (2 * u - 1) ** 2) + lift + (v - 0.5) * 0.0052 * (0.45 + 0.55 * Math.sin(Math.PI * (0.12 + 0.76 * u))), 0.0012 + 0.0024 * Math.sin(Math.PI * v)];
    }),
    piece(`cheek ${S.toLowerCase()}`, "#d9ddd9", sheet(20, 5), (u, v, s) => [side * 0.049 + 0.017 * v * Math.cos(u * 2 * Math.PI), 1.657 + 0.004 * s(`cheekSquint${S}`) + 0.015 * v * Math.sin(u * 2 * Math.PI), -0.004 + (1 - v * v) * (0.0045 + 0.012 * s("cheekPuff") + 0.0035 * s(`cheekSquint${S}`) + 0.002 * s(`mouthSmile${S}`))]),
  ];
}

/** Where the upper and the lower edge of the mouth are, for a place from -1 at its right corner to 1 at its left. */
function mouth(t: number, up: boolean, s: Strength): [number, number, number] {
  const S = t >= 0 ? "Left" : "Right";
  const side = Math.abs(t);
  const wide = MOUTH.w + 0.0065 * s(`mouthSmile${S}`) + 0.007 * s(`mouthStretch${S}`) + 0.003 * s(`mouthDimple${S}`) - 0.0125 * s("mouthPucker") - 0.0095 * s("mouthFunnel") - 0.0035 * s("jawOpen") + 0.0015 * s(`mouthFrown${S}`);
  const middle = 1 - t * t;
  const shift = 0.008 * (s("mouthLeft") - s("mouthRight")) + (up ? 0 : 0.0065 * (s("jawLeft") - s("jawRight")) * middle);
  const corner = (0.0105 * s(`mouthSmile${S}`) - 0.0085 * s(`mouthFrown${S}`) + 0.0015 * s(`mouthDimple${S}`) - 0.0025 * s(`mouthStretch${S}`)) * side ** 2;
  const open = up
    ? middle * (0.0007 + 0.0062 * s(`mouthUpperUp${S}`) + 0.0055 * s("mouthFunnel") + 0.0015 * s("mouthPucker") + 0.0022 * s("mouthShrugUpper") + 0.0015 * s("jawOpen") - 0.0008 * s("mouthRollUpper") + 0.001 * s(`noseSneer${S}`))
    : -Math.sqrt(middle) * (0.0007 + 0.0245 * s("jawOpen") + 0.0072 * s(`mouthLowerDown${S}`) + 0.006 * s("mouthFunnel") + 0.0015 * s("mouthPucker") - 0.0022 * s("mouthShrugLower") - 0.0008 * s("mouthRollLower") - 0.0245 * s("mouthClose"));
  const away = 0.0055 * s("mouthPucker") * middle + 0.0035 * s("mouthFunnel") * middle + (up ? 0 : 0.0045 * s("jawForward") * middle);
  return [t * wide + shift, MOUTH.y + corner + open, away];
}
/** A lip lies along one edge. It is thinner when the lips are pressed or rolled in. */
const lip = (up: boolean): Place => (u, v, s) => {
  const t = 2 * u - 1;
  const [x, y, away] = mouth(t, up, s);
  const S = t >= 0 ? "Left" : "Right";
  const thick = (up ? 0.0042 : 0.005) * Math.sqrt(Math.max(0.04, 1 - t * t)) * (1 - 0.45 * s(`mouthPress${S}`) - 0.75 * s(up ? "mouthRollUpper" : "mouthRollLower") + 0.25 * s("mouthPucker") + 0.2 * s(up ? "mouthShrugUpper" : "mouthShrugLower"));
  return [x, y + (up ? 1 : -1) * thick * v, 0.0016 + 0.0032 * Math.sin(Math.PI * (0.15 + 0.7 * v)) + away];
};

/** Puts a face on a mannequin, as shapes that hang from its head. */
export function giveFace(model: Object3D): void {
  model.updateMatrixWorld(true);
  const head = model.getObjectByName("Head");
  if (!head) throw new Error("This mannequin has no head.");
  const parts = [
    ...eye(1), ...eye(-1),
    piece("nose", "#d9ddd9", sheet(20, 6), (u, v, s) => {
      const a = u * 2 * Math.PI;
      const S = Math.cos(a) >= 0 ? "Left" : "Right";
      const low = Math.max(0, -Math.sin(a));
      return [0.0092 * v * Math.cos(a) * (0.65 + 0.5 * low + 0.12 * s(`noseSneer${S}`)), 1.669 + 0.0165 * v * Math.sin(a) + 0.0032 * s(`noseSneer${S}`) * v * Math.abs(Math.cos(a)), 0.0125 * (1 - v ** 1.6) * (0.75 + 0.25 * low) + 0.0004];
    }),
    piece("mouth", "#4a1f24", sheet(24, 6), (u, v, s) => { const t = 2 * u - 1; const a = mouth(t, true, s), b = mouth(t, false, s); return [a[0] * (1 - v) + b[0] * v, a[1] * (1 - v) + b[1] * v, 0.0009 + a[2] * (1 - v) + b[2] * v]; }, 0.8),
    piece("tongue", "#c4666a", sheet(16, 5), (u, v, s) => {
      const t = 2 * u - 1;
      const out = s("tongueOut");
      const y = MOUTH.y - 0.0005 - s("jawOpen") * 0.0245 * (1 - 0.38 * (1 - v)) * Math.sqrt(1 - 0.5 * t * t) - out * 0.017 * v * Math.sqrt(1 - 0.75 * t * t);
      return [t * (0.004 + 0.009 * s("jawOpen") + 0.0075 * out), y, 0.0011 + out * (0.004 + 0.007 * Math.sin(Math.PI * 0.6 * v))];
    }, 0.5),
    piece("upper lip", "#a8686a", sheet(24, 4), lip(true), 0.5),
    piece("lower lip", "#a8686a", sheet(24, 4), lip(false), 0.5),
  ];
  // They are placed as seen on the standing mannequin, and then hang from the head.
  for (const mesh of parts) { model.add(mesh); mesh.updateMatrixWorld(true); head.attach(mesh); mesh.castShadow = false; }
  model.updateMatrixWorld(true);
}
/** Where the middle of the face is on the standing mannequin. */
export const FACE_PLACE = new Vector3(0, 1.675, 0.115);

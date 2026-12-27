import { BoxGeometry, type BufferGeometry, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, type Object3D } from "three";

const part = (geometry: BufferGeometry, color: string, x: number, y: number, z: number) => {
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color, roughness: 0.9 }));
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};
const group = (...parts: Object3D[]) => new Group().add(...parts);
const box = (w: number, h: number, d: number, color: string, x = 0, y = h / 2, z = 0) => part(new BoxGeometry(w, h, d), color, x, y, z);

/** Simple things to build a scene with. Each stands on the floor at its own middle. */
export const PIECES: readonly { readonly id: string; readonly name: string; make(): Group }[] = [
  { id: "crate", name: "Crate", make: () => group(box(0.8, 0.8, 0.8, "#a98a63"), box(0.84, 0.08, 0.84, "#8a6d4a", 0, 0.76), box(0.84, 0.08, 0.84, "#8a6d4a", 0, 0.04)) },
  { id: "wall", name: "Wall", make: () => group(box(4, 2.6, 0.16, "#b9bcb8"), box(4.04, 0.14, 0.2, "#8f938f", 0, 0.07)) },
  { id: "door", name: "Doorway", make: () => group(box(1.3, 2.6, 0.16, "#b9bcb8", -1.15), box(1.3, 2.6, 0.16, "#b9bcb8", 1.15), box(1, 0.5, 0.16, "#b9bcb8", 0, 2.35), box(0.08, 2.1, 0.2, "#7d5f42", -0.46, 1.05), box(0.08, 2.1, 0.2, "#7d5f42", 0.46, 1.05), box(1, 0.08, 0.2, "#7d5f42", 0, 2.1)) },
  { id: "steps", name: "Steps", make: () => group(...[0, 1, 2, 3].map((n) => box(1.6, 0.18 * (n + 1), 0.3, "#a7aaa6", 0, 0.09 * (n + 1), 0.45 - n * 0.3))) },
  { id: "table", name: "Table", make: () => group(box(1.4, 0.06, 0.8, "#94704b", 0, 0.73), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => box(0.07, 0.7, 0.07, "#765638", x! * 0.62, 0.35, z! * 0.32))) },
  { id: "chair", name: "Chair", make: () => group(box(0.46, 0.05, 0.46, "#94704b", 0, 0.45), box(0.46, 0.5, 0.05, "#94704b", 0, 0.72, -0.21), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => box(0.05, 0.44, 0.05, "#765638", x! * 0.2, 0.22, z! * 0.2))) },
  { id: "tree", name: "Tree", make: () => group(part(new CylinderGeometry(0.13, 0.22, 1.7, 9), "#7a5a3f", 0, 0.85, 0), part(new IcosahedronGeometry(1.05, 5), "#6f9160", 0, 2.45, 0), part(new IcosahedronGeometry(0.75, 5), "#7da06b", 0.65, 2, 0.25), part(new IcosahedronGeometry(0.7, 5), "#648556", -0.6, 2.1, -0.2)) },
  { id: "rock", name: "Rock", make: () => { const r = part(new IcosahedronGeometry(0.6, 1), "#8d9290", 0, 0.28, 0); r.scale.set(1.2, 0.7, 0.9); return group(r); } },
  { id: "lamp", name: "Street lamp", make: () => group(part(new CylinderGeometry(0.05, 0.08, 3.4, 12), "#4a4f54", 0, 1.7, 0), part(new ConeGeometry(0.28, 0.22, 16), "#4a4f54", 0, 3.5, 0), part(new IcosahedronGeometry(0.13, 2), "#ffe9b0", 0, 3.36, 0)) },
];

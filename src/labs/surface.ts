import { Color, type Material, type Mesh, type MeshStandardMaterial, type Object3D, SRGBColorSpace, Texture } from "three";

/*
 * What a character's surface looks like: the color, the picture, the shine of each material. The changes
 * are kept apart from the model, so every one of them can be undone and the file stays as it came.
 */

export interface Coat {
  /** Such as #a03020. */
  readonly color?: string;
  /** 0 is a mirror, 1 is chalk. */
  readonly rough?: number;
  /** 0 is not metal, 1 is. */
  readonly metal?: number;
  /** The color it shines in by itself, and how strongly. */
  readonly glow?: string;
  readonly glowing?: number;
  /** 1 is solid, 0 cannot be seen. */
  readonly solid?: number;
  /** A picture laid over it. `null` takes away the one it came with. */
  readonly picture?: Blob | null;
  /** How often the picture repeats across the surface. */
  readonly tiles?: number;
}
/** Changes by the name of the material. */
export type Paint = Readonly<Record<string, Coat>>;
export const PLAIN: Paint = {};

/** The parts of a surface that can be changed. Lambert and Phong materials have no rough and no metal. */
type Skin = Material & Partial<Pick<MeshStandardMaterial, "color" | "roughness" | "metalness" | "emissive" | "emissiveIntensity" | "map" | "opacity" | "transparent">>;
interface Before { readonly color?: Color; readonly roughness?: number; readonly metalness?: number; readonly emissive?: Color; readonly emissiveIntensity?: number; readonly map?: Texture | null; readonly opacity: number; readonly transparent: boolean }

export interface Surface { readonly name: string; readonly materials: readonly Skin[]; readonly before: Before }
const known = new WeakMap<Object3D, readonly Surface[]>();
const nameOf = (m: Material, n: number): string => m.name.replace(/[_.]+/g, " ").trim() || `Surface ${n}`;

/** The surfaces of a model by name, as they came. */
export function surfacesOf(model: Object3D): readonly Surface[] {
  const had = known.get(model);
  if (had) return had;
  const found = new Map<string, Skin[]>();
  model.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of [mesh.material].flat() as Skin[]) {
      const same = [...found.entries()].find(([, all]) => all.includes(m));
      if (same) continue;
      const name = nameOf(m, found.size + 1);
      // Files often repeat a material under the same name. What is done to one is done to all of them.
      found.set(name, [...(found.get(name) ?? []), m]);
    }
  });
  const all = [...found].map(([name, materials]): Surface => {
    const m = materials[0]!;
    return { name, materials, before: { ...(m.color && { color: m.color.clone() }), ...(m.roughness !== undefined && { roughness: m.roughness }), ...(m.metalness !== undefined && { metalness: m.metalness }), ...(m.emissive && { emissive: m.emissive.clone() }), ...(m.emissiveIntensity !== undefined && { emissiveIntensity: m.emissiveIntensity }), ...(m.map !== undefined && { map: m.map }), opacity: m.opacity, transparent: m.transparent } };
  });
  known.set(model, all);
  return all;
}

/** Pictures are read once, however often a slider moves. */
const pictures = new WeakMap<Blob, Texture>();
/** Told when a picture has loaded, so the view draws again. */
export const onPicture = new Set<() => void>();
function textureOf(blob: Blob, like: Texture | null | undefined, tiles: number): Texture {
  let t = pictures.get(blob);
  if (!t) {
    t = new Texture();
    t.colorSpace = SRGBColorSpace;
    // GLB files count a picture's rows from the top, other files from the bottom.
    t.flipY = like ? like.flipY : false;
    pictures.set(blob, t);
    const own = t;
    // An image element, since exporters write those and bitmaps would be upside down for some.
    if (typeof Image !== "undefined") {
      const image = new Image();
      image.onload = () => { own.image = image; own.needsUpdate = true; for (const fn of onPicture) fn(); };
      image.src = URL.createObjectURL(blob);
    }
  }
  t.wrapS = t.wrapT = 1000;
  t.repeat.setScalar(tiles);
  return t;
}
/** Waits until every picture of a paint can be drawn. */
export async function picturesReady(paint: Paint): Promise<void> {
  for (const { picture } of Object.values(paint)) {
    const t = picture && pictures.get(picture);
    for (let n = 0; t && !t.image && n < 100; n++) await new Promise((ok) => setTimeout(ok, 30));
  }
}

/** Makes a model look the way `paint` says. Everything it does not name looks as it came. */
export function showPaint(model: Object3D, paint: Paint): void {
  if (!Object.keys(paint).length && !known.has(model)) return;
  for (const { name, materials, before } of surfacesOf(model)) {
    const coat = paint[name] ?? {};
    for (const m of materials) {
      if (m.color && before.color) coat.color ? m.color.set(coat.color) : m.color.copy(before.color);
      if (m.roughness !== undefined) m.roughness = coat.rough ?? before.roughness!;
      if (m.metalness !== undefined) m.metalness = coat.metal ?? before.metalness!;
      if (m.emissive && before.emissive) coat.glow ? m.emissive.set(coat.glow) : m.emissive.copy(before.emissive);
      if (m.emissiveIntensity !== undefined) m.emissiveIntensity = coat.glow ? coat.glowing ?? 1 : before.emissiveIntensity!;
      if (m.map !== undefined) {
        const map = coat.picture === null ? null : coat.picture ? textureOf(coat.picture, before.map, coat.tiles ?? 1) : before.map ?? null;
        if (m.map !== map) { m.map = map; m.needsUpdate = true; }
      }
      const solid = coat.solid ?? before.opacity;
      const clear = coat.solid !== undefined ? solid < 1 : before.transparent;
      if (m.transparent !== clear) { m.transparent = clear; m.needsUpdate = true; }
      m.opacity = solid;
    }
  }
}
/** What a surface looks like now. */
export function coatOf(model: Object3D, paint: Paint, name: string): Required<Omit<Coat, "picture">> & { readonly picture: boolean; readonly own: boolean } {
  const s = surfacesOf(model).find((x) => x.name === name)!;
  const coat = paint[name] ?? {};
  const hex = (c: Color | undefined) => `#${(c ?? new Color("white")).getHexString()}`;
  return {
    color: coat.color ?? hex(s.before.color), rough: coat.rough ?? s.before.roughness ?? 0.8, metal: coat.metal ?? s.before.metalness ?? 0,
    glow: coat.glow ?? hex(s.before.emissive ?? new Color("black")), glowing: coat.glowing ?? s.before.emissiveIntensity ?? 1, solid: coat.solid ?? s.before.opacity, tiles: coat.tiles ?? 1,
    picture: coat.picture === null ? false : Boolean(coat.picture ?? s.before.map), own: Boolean(paint[name] && Object.keys(paint[name]!).length),
  };
}

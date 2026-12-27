import { type Color, LoadingManager, type Material, type Mesh, type MeshPhongMaterial, MeshStandardMaterial, type Object3D, SRGBColorSpace, type Texture, TextureLoader } from "three";
import { baseOf, endingOf, findBeside, isPicture, type Piece, stemOf } from "./bundle";

export const WHITE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mP4DwABAQEAHLCMmQAAAABJRU5ErkJggg==";
const inside = (url: string) => /^(blob|data):/i.test(url);
/** The app's own unpacker for KTX2 pictures, which three.js fetches the same way as a model's pictures. */
const ownHelper = (url: string) => /\/basis_transcoder[\w-]*\.(js|wasm)$/.test(url) && inBrowser && new URL(url, location.href).origin === location.origin;
export const inBrowser = typeof document !== "undefined";

/** The names of files that a model's own bytes mention. */
export function namesIn(data: ArrayBuffer): Set<string> {
  const bytes = new Uint8Array(data);
  const out = new Set<string>();
  const latin = new TextDecoder("latin1");
  const STEP = 1 << 22;
  for (let from = 0; from < bytes.length; from += STEP) {
    const start = Math.max(0, from - 300);
    const text = latin.decode(bytes.subarray(start, from + STEP));
    for (const m of text.matchAll(/\.(?:png|jpe?g|webp|avif|bmp|gif|tga|dds|ktx2|tiff?|psd|exr|bin|mtl)(?![a-z0-9])/gi)) {
      let a = m.index;
      while (a > 0 && m.index - a < 260 && !/[\u0000-\u001f"<>|*?]/.test(text[a - 1]!)) a--;
      const name = new TextDecoder().decode(bytes.subarray(start + a, start + m.index + m[0].length));
      out.add(name);
      // In a list of settings the name follows other words on its line.
      for (const rest of name.split(/\s+/).map((_, n, all) => all.slice(n).join(" "))) out.add(rest);
    }
  }
  return out;
}

/** Hands a model the pictures that came with it, and nothing from anywhere else. */
export class Pictures {
  readonly manager = new LoadingManager();
  readonly used = new Set<Piece>();
  readonly missing = new Set<string>();
  private readonly ready = new Map<Piece, string>();
  private busy = false;
  private waiting: (() => void)[] = [];

  private constructor(private readonly model: string, private readonly beside: readonly Piece[]) {
    this.manager.onStart = () => { this.busy = true; };
    this.manager.onLoad = () => { this.busy = false; for (const go of this.waiting.splice(0)) go(); };
    this.manager.setURLModifier((url) => this.find(url) ?? WHITE);
  }

  /** Makes ready the files beside a model that it asks for by name. */
  static async for(model: string, names: Iterable<string>, beside: readonly Piece[]): Promise<Pictures> {
    const out = new Pictures(model, beside);
    const wanted = new Set<Piece>();
    if (beside.length) for (const name of names) { const p = findBeside(model, name, beside); if (p) wanted.add(p); }
    for (const p of wanted) await out.prepare(p);
    // These kinds were made into plain pictures above, so the usual loader reads them.
    if (inBrowser) out.manager.addHandler(/\.(tga|dds|tiff?|psd|exr)$/i, new TextureLoader(out.manager));
    return out;
  }

  private find(url: string): string | null {
    if (inside(url) || ownHelper(url)) return url;
    const piece = findBeside(this.model, url, this.beside);
    const found = piece && this.ready.get(piece);
    if (found) { this.used.add(piece); return found; }
    if (url) this.missing.add(baseOf(url.replaceAll("\\", "/")));
    return null;
  }

  private async prepare(piece: Piece): Promise<string | null> {
    try {
      const url = URL.createObjectURL(await plainPicture(piece));
      this.ready.set(piece, url);
      return url;
    } catch (error) {
      console.warn(`${piece.path} could not be read.`, error);
      return null;
    }
  }

  async texture(piece: Piece, color: boolean): Promise<Texture | null> {
    const url = this.ready.get(piece) ?? (await this.prepare(piece));
    if (!url || !inBrowser) return null;
    const texture = await new TextureLoader().loadAsync(url);
    if (color) texture.colorSpace = SRGBColorSpace;
    texture.name = stemOf(piece.path);
    this.used.add(piece);
    return texture;
  }

  /** Waits until every picture is in, then lets go of the files. */
  async finish(): Promise<void> {
    if (this.busy) await new Promise<void>((ok) => this.waiting.push(ok));
  }
  close(): void {
    for (const url of this.ready.values()) URL.revokeObjectURL(url);
    this.ready.clear();
  }
}

/** A picture in a form every browser shows. Kinds made for games and print are drawn again as PNG. */
async function plainPicture(piece: Piece): Promise<Blob> {
  const file = await piece.open();
  if (!inBrowser || !isPicture(piece.path)) return file;
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const starts = (...b: number[]) => b.every((x, i) => head[i] === x);
  const asPng = async (width: number, height: number, draw: (c: OffscreenCanvasRenderingContext2D) => void) => {
    const canvas = new OffscreenCanvas(width, height);
    draw(canvas.getContext("2d")!);
    return canvas.convertToBlob({ type: "image/png" });
  };
  const rows = ({ data, width, height }: { data?: unknown; width?: number; height?: number }) => asPng(width!, height!, (c) => c.putImageData(new ImageData(new Uint8ClampedArray(data as Uint8Array), width!, height!), 0, 0));
  if (starts(0x49, 0x49, 0x2a, 0) || starts(0x4d, 0x4d, 0, 0x2a)) return rows(new (await import("three/addons/loaders/TIFFLoader.js")).TIFFLoader().parse(await file.arrayBuffer()));
  if (starts(0x44, 0x44, 0x53, 0x20)) {
    const [{ DDSLoader }, { decompress }, { CompressedTexture }] = await Promise.all([import("three/addons/loaders/DDSLoader.js"), import("three/addons/utils/WebGLTextureUtils.js"), import("three")]);
    const d = new DDSLoader().parse(await file.arrayBuffer(), false);
    const packed = new CompressedTexture(d.mipmaps.slice(0, 1) as never, d.width, d.height, d.format as never);
    packed.minFilter = 1006;
    packed.needsUpdate = true;
    const canvas = decompress(packed).image as HTMLCanvasElement;
    return asPng(d.width, d.height, (c) => { c.scale(1, -1); c.drawImage(canvas, 0, -d.height); });
  }
  const known = starts(0x89, 0x50) || starts(0xff, 0xd8) || starts(0x47, 0x49) || starts(0x42, 0x4d) || starts(0x52, 0x49) || starts(0xab, 0x4b) || endingOf(piece.path) === "avif";
  if (!known && endingOf(piece.path) === "tga") return rows(new (await import("three/addons/loaders/TGALoader.js")).TGALoader().parse(await file.arrayBuffer()));
  return file;
}

const SLOTS = ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap", "alphaMap", "bumpMap", "specularMap"] as const;
type Slot = (typeof SLOTS)[number];
export const materialsOf = (model: Object3D): Set<Material> => {
  const all = new Set<Material>();
  model.traverse((o) => { if ((o as Mesh).isMesh) for (const m of [(o as Mesh).material].flat()) if (m) all.add(m); });
  return all;
};
const slots = (m: Material) => m as unknown as Partial<Record<Slot, Texture | null>>;

/** The older kinds of material that OBJ, FBX and DAE files bring, as the kind that GLB files can hold. */
export function standard(from: Material): Material {
  if ((from as MeshStandardMaterial).isMeshStandardMaterial || (from as unknown as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) return from;
  const old = from as MeshPhongMaterial;
  // Old programs measure how tight a highlight is, new ones how rough the surface is.
  const roughness = Number.isFinite(old.shininess) ? Math.min(Math.max(1 - Math.sqrt(Math.max(old.shininess, 0)) / 10, 0.45), 1) : 0.85;
  const to = new MeshStandardMaterial({ name: from.name, roughness, side: from.side, transparent: from.transparent, opacity: from.opacity, alphaTest: from.alphaTest, vertexColors: from.vertexColors });
  for (const k of ["color", "emissive"] as const) if (old[k]) to[k].copy(old[k] as Color);
  if (Number.isFinite(old.emissiveIntensity)) to.emissiveIntensity = old.emissiveIntensity;
  if (old.normalScale) to.normalScale.copy(old.normalScale);
  if (Number.isFinite(old.bumpScale)) to.bumpScale = old.bumpScale;
  for (const k of ["map", "normalMap", "emissiveMap", "alphaMap", "aoMap", "bumpMap"] as const) to[k] = old[k] ?? null;
  return to;
}

/** Puts right what files often get wrong about materials. Gives back how many surfaces could not be seen. */
export function mendMaterials(model: Object3D): number {
  let unseen = 0;
  const made = new Map<Material, Material>();
  for (const m of materialsOf(model)) {
    const to = standard(m);
    made.set(m, to);
    const s = slots(to);
    for (const k of SLOTS) {
      const image = s[k]?.image as { width?: number; data?: unknown } | undefined;
      // A picture that was not found is a single white dot, or nothing at all.
      if (s[k] && inBrowser && !(s[k] as { isCompressedTexture?: boolean }).isCompressedTexture && (!image || !(image.width! > 1))) s[k] = null;
    }
    if (to.opacity < 0.02) { to.opacity = 1; to.transparent = Boolean(s.alphaMap); unseen++; }
  }
  model.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => made.get(m)!) : made.get(mesh.material)!;
  });
  return unseen;
}

/** Textures packed for a graphics card, drawn out again so that every tool and file can use them. */
export async function unpackTextures(model: Object3D): Promise<void> {
  const done = new Map<Texture, Texture>();
  for (const m of materialsOf(model)) for (const [key, t] of Object.entries(m) as [string, Texture | null][]) {
    if (!(t as { isCompressedTexture?: boolean } | null)?.isCompressedTexture) continue;
    if (!done.has(t!)) {
      const { decompress } = await import("three/addons/utils/WebGLTextureUtils.js");
      const plain = decompress(t as never);
      plain.channel = t!.channel;
      plain.repeat.copy(t!.repeat);
      plain.offset.copy(t!.offset);
      plain.rotation = t!.rotation;
      done.set(t!, plain);
      t!.dispose();
    }
    (m as unknown as Record<string, Texture>)[key] = done.get(t!)!;
  }
}

const KINDS: readonly (readonly [Slot, RegExp])[] = [
  ["map", /(?:^|[_\-. ])(?:base ?_?colou?r|basemap|albedo(?:transparency)?|diffuse(?:map)?|diff|dif|colou?r|col|bc|d)$/i],
  ["normalMap", /(?:^|[_\-. ])(?:normals?(?:map)?(?:[_\-. ]?(?:gl|dx|opengl|directx))?|nrm|nor|nmap|n)$/i],
  ["roughnessMap", /(?:^|[_\-. ])(?:roughness|rough|rgh|r)$/i],
  ["metalnessMap", /(?:^|[_\-. ])(?:metallic|metalness|metal|m)$/i],
  ["aoMap", /(?:^|[_\-. ])(?:ao|ambient ?_?occlusion|occlusion|mixed ?_?ao)$/i],
  ["emissiveMap", /(?:^|[_\-. ])(?:emissive|emission|emit|e)$/i],
];
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** What a picture's name says it is for, and the name of the thing it belongs to. */
export function pictureKind(path: string): { slot: Slot; of: string } | null {
  const stem = stemOf(path).replace(/[_\-. ](?:[1248]k|1001|512|1024|2048|4096)$/i, "");
  for (const [slot, ends] of KINDS) if (ends.test(stem)) return { slot, of: plain(stem.replace(ends, "")) };
  return null;
}

/**
 * Gives bare surfaces the pictures that came with the model, going by their names, since many
 * downloads lose the link between the two. Gives back the names of the surfaces that got one.
 */
export async function dressByName(model: Object3D, pictures: Pictures, beside: readonly Piece[]): Promise<string[]> {
  const found = beside.filter((p) => isPicture(p.path));
  if (!found.length) return [];
  const bare = [...materialsOf(model)].filter((m) => !slots(m).map && (m as MeshStandardMaterial).isMeshStandardMaterial);
  const meshes = new Map<Material, string>();
  model.traverse((o) => { if ((o as Mesh).isMesh) for (const m of [(o as Mesh).material].flat()) meshes.set(m, plain(o.name)); });
  const kinds = found.map((p) => ({ p, kind: pictureKind(p.path), name: plain(stemOf(p.path)) }));
  const sets = new Set(kinds.filter((k) => k.kind?.slot === "map").map((k) => k.kind!.of));
  const dressed: string[] = [];
  for (const m of bare) {
    const own = [plain(m.name), meshes.get(m) ?? ""].filter((n) => n.length > 2);
    const fits = (of: string) => own.some((n) => n === of) ? 3 : own.some((n) => of.length > 2 && (n.includes(of) || of.includes(n))) ? 2 : bare.length === 1 && sets.size <= 1 ? 1 : 0;
    let got = false;
    for (const [slot] of KINDS) {
      if (slots(m)[slot]) continue;
      const best = kinds.filter((k) => (k.kind ? k.kind.slot === slot : slot === "map")).map((k) => ({ k, fit: k.kind ? fits(k.kind.of) : own.includes(k.name) ? 3 : found.length === 1 && bare.length === 1 ? 1 : 0 })).filter((x) => x.fit).sort((a, b) => b.fit - a.fit)[0];
      if (!best) continue;
      const texture = await pictures.texture(best.k.p, slot === "map" || slot === "emissiveMap");
      if (!texture) continue;
      const to = m as MeshStandardMaterial;
      to[slot as "map"] = texture;
      if (slot === "map") to.color.set("white");
      if (slot === "emissiveMap") to.emissive.set("white");
      if (slot === "metalnessMap") to.metalness = 1;
      if (slot === "roughnessMap") to.roughness = 1;
      to.needsUpdate = true;
      got = true;
    }
    if (got) dressed.push(m.name || "the body");
  }
  return dressed;
}

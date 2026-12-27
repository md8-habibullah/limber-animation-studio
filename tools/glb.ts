/* Small edits to GLB files without decoding their contents. */

interface View { buffer: number; byteOffset?: number; byteLength: number; [k: string]: unknown }
interface Json {
  accessors?: { bufferView?: number; [k: string]: unknown }[];
  bufferViews?: View[];
  buffers?: { byteLength: number }[];
  animations?: { samplers: { input: number; output: number }[] }[];
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number; targets?: Record<string, number>[] }[] }[];
  skins?: { inverseBindMatrices?: number }[];
  images?: { bufferView?: number }[];
  nodes?: { mesh?: number; skin?: number }[];
  [k: string]: unknown;
}

export function splitGlb(file: Uint8Array): { json: Json; bin: Uint8Array } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error("This is not a GLB file.");
  const length = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + length))) as Json;
  const at = 20 + length;
  const bin = at < file.byteLength ? file.subarray(at + 8, at + 8 + view.getUint32(at, true)) : new Uint8Array();
  return { json, bin };
}

/** Writes a GLB back with only the data something still points at. */
export function joinGlb(json: Json, bin: Uint8Array): Uint8Array {
  const out = structuredClone(json);
  const accessorMap = new Map<number, number>();
  const viewMap = new Map<number, number>();
  const accessor = (i: number) => accessorMap.get(i) ?? accessorMap.set(i, accessorMap.size).get(i)!;
  const bufferView = (i: number) => viewMap.get(i) ?? viewMap.set(i, viewMap.size).get(i)!;
  const each = (o: Record<string, number>) => { for (const k of Object.keys(o)) o[k] = accessor(o[k]!); };
  for (const p of out.meshes?.flatMap((m) => m.primitives) ?? []) {
    each(p.attributes);
    if (p.indices !== undefined) p.indices = accessor(p.indices);
    p.targets?.forEach(each);
  }
  for (const s of out.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = accessor(s.inverseBindMatrices);
  for (const s of out.animations?.flatMap((a) => a.samplers) ?? []) {
    s.input = accessor(s.input);
    s.output = accessor(s.output);
  }
  out.accessors = [...accessorMap.keys()].map((i) => {
    const a = structuredClone(json.accessors![i]!);
    if (a["sparse"]) throw new Error("Sparse accessors are not supported here.");
    if (a.bufferView !== undefined) a.bufferView = bufferView(a.bufferView);
    return a;
  });
  for (const i of out.images ?? []) if (i.bufferView !== undefined) i.bufferView = bufferView(i.bufferView);

  const pieces: Uint8Array[] = [];
  let size = 0;
  out.bufferViews = [...viewMap.keys()].map((i) => {
    const v = json.bufferViews![i]!;
    const piece = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const placed = { ...v, buffer: 0, byteOffset: size };
    pieces.push(piece);
    size = Math.ceil((size + piece.length) / 4) * 4;
    return placed;
  });
  out.buffers = [{ byteLength: size }];

  const text = new TextEncoder().encode(JSON.stringify(out));
  const textSize = Math.ceil(text.length / 4) * 4;
  const file = new Uint8Array(28 + textSize + size);
  const view = new DataView(file.buffer);
  [0x46546c67, 2, file.length, textSize, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  file.fill(0x20, 20, 20 + textSize);
  file.set(text, 20);
  view.setUint32(20 + textSize, size, true);
  view.setUint32(24 + textSize, 0x004e4942, true);
  pieces.forEach((p, i) => file.set(p, 28 + textSize + (out.bufferViews![i]!.byteOffset ?? 0)));
  return file;
}

/** The character alone. */
export function withoutAnimations(file: Uint8Array): Uint8Array {
  const { json, bin } = splitGlb(file);
  delete json.animations;
  return joinGlb(json, bin);
}

/** Skeleton and animations alone, which can be read without a browser. */
export function withoutMeshes(file: Uint8Array): Uint8Array {
  const { json, bin } = splitGlb(file);
  for (const k of ["meshes", "materials", "textures", "images", "samplers"]) delete json[k];
  for (const n of json.nodes ?? []) {
    delete n.mesh;
    delete n.skin;
  }
  return joinGlb(json, bin);
}

/** Everything but the pictures, for reading a model where there is no canvas. */
export function withoutImages(file: Uint8Array): Uint8Array {
  const { json, bin } = splitGlb(file);
  for (const k of ["materials", "textures", "images", "samplers"]) delete json[k];
  for (const m of json.meshes ?? []) for (const p of m.primitives) delete (p as { material?: number }).material;
  return joinGlb(json, bin);
}

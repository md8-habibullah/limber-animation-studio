import { isZip, type Packed, readZip, safePath } from "./zip";

/** A file someone brought in, from a folder, a ZIP or on its own. */
export type Piece = Packed;

export const pieceOf = (path: string, blob: Blob): Piece => ({ path: safePath(path) || "file", size: blob.size, open: async () => blob });
export const baseOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
export const endingOf = (path: string): string => /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
/** A file's name without its folders and ending, for showing. */
export const stemOf = (path: string): string => baseOf(path).replace(/\.[^.]+$/, "");

const MODELS = ["glb", "gltf", "fbx", "obj", "dae", "vrm", "usdz", "usda", "usdc", "usd"];
const MOTIONS = ["bvh", "vrma"];
const PICTURES = ["png", "jpg", "jpeg", "webp", "avif", "bmp", "gif", "tga", "dds", "ktx2", "tif", "tiff"];
const PARTS = ["bin", "mtl"];

/** What to do about well-known files that cannot be read here. */
const ELSEWHERE: Record<string, string> = {
  blend: "Open it in Blender and use File, Export, glTF 2.0. The installed app opens it directly when Blender is on the computer.",
  max: "Open it in 3ds Max and export it as FBX.",
  ma: "Open it in Maya and export it as FBX.",
  mb: "Open it in Maya and export it as FBX.",
  c4d: "Open it in Cinema 4D and export it as FBX.",
  uasset: "In Unreal, right-click the asset and use Asset Actions, Export, FBX.",
  unitypackage: "Import it in Unity, then bring in the FBX file it holds.",
  rar: "Unpack it first, then bring in the files or the folder.",
  "7z": "Unpack it first, then bring in the files or the folder.",
  gz: "Unpack it first, then bring in the files or the folder.",
  tar: "Unpack it first, then bring in the files or the folder.",
  stl: "It has a shape but no colors. Save it as OBJ or GLB in a 3D program.",
  ply: "Save it as OBJ or GLB in a 3D program.",
  psd: "Save the picture as PNG.",
  exr: "Save the picture as PNG.",
};

export interface Shelf {
  /** Characters, props, and files that hold animations. Which one shows only when they are opened. */
  readonly models: Piece[];
  readonly motions: Piece[];
  readonly projects: Piece[];
  /** Pictures and data that models point to. */
  readonly beside: Piece[];
  readonly left: { readonly path: string; readonly why: string }[];
}

export const canOpen = [...MODELS, ...MOTIONS, ...PICTURES, ...PARTS, "zip", "limber"].map((e) => `.${e}`).join(",");

/** Unpacks ZIPs, also one inside another, and sorts everything by what it is. `blend` turns Blender's own files into GLB, where that can be done. */
export async function sortFiles(files: readonly Piece[], blend?: (piece: Piece) => Promise<Piece>): Promise<Shelf> {
  const shelf: Shelf = { models: [], motions: [], projects: [], beside: [], left: [] };
  const put = async (piece: Piece, deep: number): Promise<void> => {
    const { path } = piece;
    if (/(^|\/)(__MACOSX\/|\.|Thumbs\.db$|desktop\.ini$)/i.test(path)) return;
    const ending = endingOf(path);
    if (MODELS.includes(ending)) shelf.models.push(piece);
    else if (MOTIONS.includes(ending)) shelf.motions.push(piece);
    else if (PICTURES.includes(ending) || PARTS.includes(ending)) shelf.beside.push(piece);
    else if (ending === "limber") shelf.projects.push(piece);
    else if (ending === "blend" && blend) try { shelf.models.push(await blend(piece)); } catch (error) { shelf.left.push({ path, why: error instanceof Error ? error.message : String(error) }); }
    else if (ELSEWHERE[ending]) shelf.left.push({ path, why: ELSEWHERE[ending]! });
    else if (ending === "zip" || (!ending && (await isZip(await piece.open())))) {
      if (deep > 2) { shelf.left.push({ path, why: "It is a ZIP inside too many other ZIPs. Unpack it first." }); return; }
      try {
        const folder = path.replace(/\.zip$/i, "");
        for (const inner of await readZip(await piece.open())) await put({ ...inner, path: `${folder}/${inner.path}` }, deep + 1);
      } catch (error) {
        shelf.left.push({ path, why: error instanceof Error ? error.message : String(error) });
      }
    } else if (!/^(txt|md|pdf|html?|url|json|meta|rtf|docx?|license|import|py|cs)?$/.test(ending)) shelf.left.push({ path, why: "This kind of file is not known here." });
  };
  for (const f of files) await put(f, 0);
  return shelf;
}

/** A name as it is written in ZIPs here. A Mac writes "é" as two signs. */
const plain = (path: string) => { try { return decodeURIComponent(path).normalize("NFC"); } catch { return path.normalize("NFC"); } };

/** Finds the file a model means. Makers' own folders are rarely kept, so the name decides when the path does not. */
export function findBeside(model: string, wanted: string, beside: readonly Piece[]): Piece | null {
  const folder = model.includes("/") ? model.slice(0, model.lastIndexOf("/") + 1) : "";
  const asked = plain(wanted.replace(/[?#].*$/, "")).replaceAll("\\", "/");
  const steps: string[] = [];
  for (const s of `${folder}${asked}`.split("/")) if (s === "..") steps.pop(); else if (s && s !== ".") steps.push(s);
  const exact = steps.join("/").toLowerCase();
  const name = baseOf(asked).toLowerCase();
  const stem = stemOf(name);
  if (!name) return null;
  const low = beside.map((p) => ({ p, path: p.path.normalize("NFC").toLowerCase() }));
  const nearest = (found: typeof low) => {
    const shared = (path: string) => { let n = 0; while (n < path.length && path[n] === exact[n]) n++; return n; };
    return found.sort((a, b) => shared(b.path) - shared(a.path))[0]?.p ?? null;
  };
  return low.find((x) => x.path === exact)?.p
    ?? nearest(low.filter((x) => baseOf(x.path) === name))
    // Pictures are often saved again as another kind.
    ?? (PICTURES.includes(endingOf(name)) || !endingOf(name) ? nearest(low.filter((x) => stemOf(x.path) === stem && PICTURES.includes(endingOf(x.path)))) : null);
}

export const isPicture = (path: string): boolean => PICTURES.includes(endingOf(path));

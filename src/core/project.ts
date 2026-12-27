import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

/*
 * A project file is a zip: `project.json`, and the large lists of numbers and pictures beside it as
 * plain files. Anything made of values, arrays, maps, number lists and blobs can go in.
 */
const FORMAT = "limber-project-1";

export async function packProject(content: unknown): Promise<Uint8Array> {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  let n = 0;
  const put = (data: Uint8Array, packed = false) => { const name = `data/${n++}`; files[name] = packed ? [data, { level: 0 }] : data; return name; };
  const seen = new Map<object, string>();
  const walk = async (v: unknown): Promise<unknown> => {
    if (v instanceof Float32Array) {
      // Lists shared by several rows, such as an undo step's, are written once.
      if (!seen.has(v)) seen.set(v, put(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()));
      return { $floats: seen.get(v) };
    }
    if (v instanceof Blob) return { $file: put(new Uint8Array(await v.arrayBuffer()), true), type: v.type };
    if (v instanceof Map) return { $map: await walk([...v]) };
    if (Array.isArray(v)) return Promise.all(v.map(walk));
    if (v && typeof v === "object") return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await walk(x)] as const)));
    return v;
  };
  const body = await walk(content);
  return zipSync({ "project.json": strToU8(JSON.stringify({ format: FORMAT, content: body })), ...files });
}

export function unpackProject(file: Uint8Array): unknown {
  const bad = (cause?: unknown) => new Error("This is not a Limber project file, or it is damaged.", { cause });
  let files: Record<string, Uint8Array>;
  let project: { format?: string; content?: unknown };
  try {
    files = unzipSync(file);
    project = JSON.parse(strFromU8(files["project.json"]!)) as typeof project;
  } catch (cause) { throw bad(cause); }
  if (project.format !== FORMAT) throw bad();
  const need = (name: unknown) => { const f = files[String(name)]; if (!f) throw bad(); return f; };
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const o = v as Record<string, unknown>;
    if ("$floats" in o) { const bytes = need(o.$floats).slice(); if (bytes.byteLength % 4) throw bad(); return new Float32Array(bytes.buffer); }
    if ("$file" in o) return new Blob([need(o.$file).slice()], { type: String(o.type ?? "") });
    if ("$map" in o) return new Map(walk(o.$map) as [unknown, unknown][]);
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, walk(x)]));
  };
  return walk(project.content);
}

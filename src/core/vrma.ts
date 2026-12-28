import { Quaternion } from "three";
import type { Written } from "./bvh";
import { packGlb } from "./glb";
import { Humanoid } from "./humanoid";
import { type Motion, sampleMotion } from "./motion";
import { namesFor } from "./names";
import { Pose } from "./pose";
import type { Rig } from "./rig";
import { tPose } from "./tpose";

/**
 * A VRM animation file, for VRM avatars. It holds the parts of a person only, counted from a
 * T-pose, and no body. Each program fits it to the avatar it is used on.
 */
export function vrmaOf(rig: Rig, motions: readonly Motion[]): Written {
  const body = new Humanoid(rig);
  if (body.missing().length || body.fourLegged) throw new Error("A VRMA file holds the movement of a person, and this skeleton is not one. Export a GLB or FBX instead.");
  const all = namesFor(rig, "vrm");
  const known = new Set([...["root", ...Humanoid.order].map((p) => body.find(p)), ...body.spine]);
  known.delete(-1);
  known.delete(body.find("root"));
  const parts = new Set(["spine", "chest", "upperChest"]);
  const bones = rig.bones.flatMap((_, i) => (known.has(i) && (!body.spine.includes(i) || parts.has(all[i]!)) ? [i] : []));
  const node = new Map(bones.map((b, n) => [b, n]));
  const above = bones.map((b) => { let up = rig.bones[b]!.parent; while (up >= 0 && !node.has(up)) up = rig.bones[up]!.parent; return up; });
  const rest = tPose(rig);
  const back = bones.map((b) => rest.getWorldRot(b).invert());

  const chunks: Float32Array[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  let at = 0;
  const put = (data: Float32Array, type: "SCALAR" | "VEC3" | "VEC4", size: number, ends?: object) => {
    views.push({ buffer: 0, byteOffset: at, byteLength: data.byteLength });
    chunks.push(data);
    at += data.byteLength;
    return accessors.push({ bufferView: views.length - 1, componentType: 5126, count: data.length / size, type, ...ends }) - 1;
  };
  const animations = motions.map((m) => {
    const turns = bones.map(() => new Float32Array(m.frames * 4));
    const places = new Float32Array(m.frames * 3);
    const pose = new Pose(rig);
    const turned = bones.map(() => new Quaternion());
    const before = bones.map(() => new Quaternion());
    for (let f = 0; f < m.frames; f++) {
      sampleMotion({ ...m, loop: false }, f, pose);
      bones.forEach((b, n) => {
        pose.getWorldRot(b, turned[n]!).multiply(back[n]!);
        const local = above[n]! < 0 ? turned[n]!.clone() : turned[node.get(above[n]!)!]!.clone().invert().multiply(turned[n]!);
        // The short way round, for programs that fill in between by plain numbers.
        if (f && local.dot(before[n]!) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
        before[n]!.copy(local).toArray(turns[n]!, f * 4);
      });
      pose.getWorldPos(body.need("pelvis")).toArray(places, f * 3);
    }
    const times = put(Float32Array.from({ length: m.frames }, (_, f) => f / m.fps), "SCALAR", 1, { min: [0], max: [Math.fround((m.frames - 1) / m.fps)] });
    const samplers = [...turns.map((t) => ({ input: times, output: put(t, "VEC4", 4), interpolation: "LINEAR" })), { input: times, output: put(places, "VEC3", 3), interpolation: "LINEAR" }];
    const channels = samplers.map((_, n) => (n < bones.length ? { sampler: n, target: { node: n, path: "rotation" } } : { sampler: n, target: { node: node.get(body.need("pelvis"))!, path: "translation" } }));
    return { name: m.name, samplers, channels };
  });
  const bin = new Uint8Array(at);
  let to = 0;
  for (const c of chunks) { bin.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), to); to += c.byteLength; }
  const nodes = bones.map((b, n) => {
    const children = bones.flatMap((_, k) => (above[k] === b ? [k] : []));
    const place = rest.getWorldPos(b);
    if (above[n]! >= 0) place.sub(rest.getWorldPos(above[n]!));
    return { name: all[b]!, translation: place.toArray(), ...(children.length && { children }) };
  });
  const names = rig.bones.map((_, i) => (node.has(i) ? all[i]! : null));
  const data = packGlb({
    asset: { version: "2.0", generator: "Limber" }, scene: 0, scenes: [{ nodes: bones.flatMap((_, n) => (above[n]! < 0 ? [n] : [])) }], nodes, animations, accessors, bufferViews: views, buffers: [{ byteLength: bin.length }],
    extensionsUsed: ["VRMC_vrm_animation"],
    extensions: { VRMC_vrm_animation: { specVersion: "1.0", humanoid: { humanBones: Object.fromEntries(bones.map((b, n) => [all[b]!, { node: n }])) } } },
  }, bin);
  return { data, names };
}

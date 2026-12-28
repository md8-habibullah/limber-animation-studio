import { type AnimationClip, AnimationMixer, Bone, LoopOnce, type Mesh, type Object3D, Quaternion, QuaternionKeyframeTrack, type Skeleton, type SkinnedMesh, Vector3, VectorKeyframeTrack } from "three";
import { Pose } from "./pose";
import { readRig } from "./rig";

const FPS = 30;

/** How many points of a model's skin follow each bone. */
function skinOn(scene: Object3D): Map<Object3D, number> {
  const on = new Map<Object3D, number>();
  scene.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!(o as Mesh).isMesh) return;
    if (!mesh.isSkinnedMesh || !mesh.skeleton) { if (o.parent) on.set(o.parent, (on.get(o.parent) ?? 0) + 1); return; }
    const [index, weight] = [mesh.geometry.getAttribute("skinIndex"), mesh.geometry.getAttribute("skinWeight")];
    if (!index || !weight) return;
    const count = new Array<number>(mesh.skeleton.bones.length).fill(0);
    for (let v = 0; v < index.count; v++) for (let k = 0; k < 4; k++) if (weight.getComponent(v, k) > 0.05) count[index.getComponent(v, k)]!++;
    count.forEach((n, i) => { const bone = mesh.skeleton.bones[i]; if (n && bone) on.set(bone, (on.get(bone) ?? 0) + n); });
  });
  return on;
}

/** Takes out what the clips say about these bones. A file names a bone by its name or its id. */
function forget(clips: readonly AnimationClip[], bones: readonly Object3D[]): void {
  const names = new Set(bones.flatMap((b) => [b.name, b.uuid]));
  for (const clip of clips) clip.tracks = clip.tracks.filter((t) => !names.has(t.name.slice(0, t.name.lastIndexOf(".")).split("/").pop()!));
}

/**
 * Hangs feet from the legs they belong to. Many characters are made with feet that hang from nothing
 * and are only held at the leg's end by their maker's program, so a file holds them as loose bones.
 * Their animations are written anew to match, so everything still moves as it did.
 */
export function joinLooseFeet(scene: Object3D, clips: readonly AnimationClip[]): number {
  const { rig, objects } = readRig(scene);
  const rest = new Pose(rig);
  const at = rig.bones.map((_, i) => rest.getWorldPos(i));
  const skin = skinOn(scene);
  const bare = !skin.size;
  const all = rig.bones.map((_, i) => i);
  const under = (i: number) => all.filter((k) => rig.isUnder(k, i));
  const dressed = all.map((i) => (bare ? !/pole|target|ctrl|_end$/i.test(rig.bones[i]!.name) : skin.has(objects[i]!)));
  const worn = all.filter((i) => dressed[i]);
  if (worn.length < 6) return 0;
  const low = Math.min(...worn.map((i) => at[i]!.y));
  const tall = Math.max(...worn.map((i) => at[i]!.y)) - low;
  const top = (i: number) => { for (let up = rig.bones[i]!.parent; up >= 0; up = rig.bones[up]!.parent) if (dressed[up]) return false; return true; };
  const feet = all.filter((i) => dressed[i] && top(i) && under(i).length <= 8 && under(i).every((k) => at[k]!.y - low < tall * 0.25));
  if (feet.length !== 2 && feet.length !== 4) return 0;
  const legs = worn.filter((i) => !feet.some((f) => rig.isUnder(i, f)) && !under(i).some((k) => k !== i && dressed[k]) && dressed[rig.bones[i]!.parent]);
  const end = (i: number) => { const kid = objects[i]!.children.find((o) => !(o as Mesh).isMesh); return kid ? scene.worldToLocal(kid.getWorldPosition(new Vector3())) : at[i]!; };
  const ends = new Map(legs.map((i) => [i, end(i)]));
  const pairs = feet.flatMap((foot) => legs.map((leg) => {
    const way = at[foot]!.clone().sub(ends.get(leg)!);
    return { foot, leg, far: way.length(), cost: Math.hypot(way.x, way.z) + 0.3 * Math.abs(way.y) };
  })).filter((p) => p.far < tall * 0.4).sort((a, b) => a.cost - b.cost);
  const joined = new Map<number, number>();
  for (const { foot, leg } of pairs) if (!joined.has(foot) && ![...joined.values()].includes(leg)) joined.set(foot, leg);
  if (joined.size !== feet.length) return 0;

  const both = [...joined].map(([foot, leg]) => ({ foot: objects[foot]!, leg: objects[leg]! }));
  const were: [Object3D, Vector3, Quaternion, Vector3][] = [];
  scene.traverse((o) => { were.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  const back = () => { for (const [o, p, q, s] of were) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); } scene.updateMatrixWorld(true); };
  const [p, q, s] = [new Vector3(), new Quaternion(), new Vector3()];
  for (const clip of clips) {
    // The mixer writes only what has changed since its last step, so the pose is put back once for each clip.
    back();
    const mixer = new AnimationMixer(scene);
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
    action.clampWhenFinished = true;
    const steps = Math.max(1, Math.ceil(clip.duration * FPS - 1e-3));
    const times = Array.from({ length: steps + 1 }, (_, n) => (clip.duration * n) / steps);
    const made = both.map(() => ({ places: [] as number[], turns: [] as number[] }));
    for (const t of times) {
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      both.forEach(({ foot, leg }, n) => {
        leg.matrixWorld.clone().invert().multiply(foot.matrixWorld).decompose(p, q, s);
        made[n]!.places.push(...p.toArray());
        made[n]!.turns.push(...q.toArray());
      });
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    forget([clip], both.map((b) => b.foot));
    both.forEach(({ foot }, n) => clip.tracks.push(new VectorKeyframeTrack(`${foot.uuid}.position`, times, made[n]!.places), new QuaternionKeyframeTrack(`${foot.uuid}.quaternion`, times, made[n]!.turns)));
  }
  back();
  for (const { foot, leg } of both) leg.attach(foot);
  scene.updateMatrixWorld(true);
  return both.length;
}

/**
 * Gives a knee and a foot to animals whose legs are one bone each, as blocky ones have. Their skin
 * follows that one bone, so the legs swing without bending, and the animations stay as they are.
 */
export function jointStiffLegs(scene: Object3D, clips: readonly AnimationClip[]): number {
  const { rig, objects } = readRig(scene);
  const skin = skinOn(scene);
  const at = new Map(objects.map((o) => [o as Object3D, o.getWorldPosition(new Vector3())]));
  const worn = objects.filter((o) => skin.has(o));
  if (worn.length < 5) return 0;
  const ends = worn.map((leg) => ({ leg, end: leg.children.find((o) => !(o as Mesh).isMesh && !skin.has(o)) }));
  const low = Math.min(...ends.map(({ leg, end }) => Math.min(at.get(leg)!.y, end?.getWorldPosition(new Vector3()).y ?? Infinity)));
  const tall = Math.max(...worn.map((o) => at.get(o)!.y)) - low;
  const legs = ends.flatMap(({ leg, end }) => {
    const i = objects.indexOf(leg);
    if (!end || objects.some((o, k) => k !== i && skin.has(o) && rig.isUnder(k, i))) return [];
    const to = end.getWorldPosition(new Vector3());
    return to.y - low < tall * 0.15 && at.get(leg)!.y - low > tall * 0.2 ? [{ leg, end, to }] : [];
  });
  if (legs.length !== 4) return 0;
  const skeletons = new Set<Skeleton>();
  scene.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) skeletons.add((o as SkinnedMesh).skeleton); });
  for (const { leg, end, to } of legs) {
    forget(clips, [end, ...end.children]);
    let knee = end as Bone;
    if (!knee.isBone) { knee = new Bone(); knee.name = end.name; leg.add(knee); end.removeFromParent(); }
    let foot = knee.children.find((o) => (o as Bone).isBone) as Bone | undefined;
    if (!foot) { foot = new Bone(); foot.name = `${leg.name}_foot`; knee.clear(); knee.add(foot); }
    knee.quaternion.identity();
    foot.quaternion.identity();
    knee.position.copy(leg.worldToLocal(at.get(leg)!.clone().add(to).multiplyScalar(0.5)));
    leg.updateMatrixWorld(true);
    foot.position.copy(knee.worldToLocal(to.clone()));
    leg.updateMatrixWorld(true);
    // The skin does not follow these two, but its list of bones has to agree with where they are.
    for (const { bones, boneInverses } of skeletons) for (const b of [knee, foot]) {
      const [mine, its] = [bones.indexOf(b), bones.indexOf(leg as Bone)];
      if (mine >= 0 && its >= 0) boneInverses[mine]!.copy(b.matrixWorld).invert().multiply(leg.matrixWorld).multiply(boneInverses[its]!);
    }
  }
  return legs.length;
}

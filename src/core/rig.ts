import { type Bone, Matrix4, type Object3D, Quaternion, Vector3 } from "three";
import type { Parts } from "./match";
import { type Face, readFace } from "./shapes";

export interface RigBone {
  readonly name: string;
  /** Index of the parent bone, or -1. Parents always come before their children. */
  readonly parent: number;
  /** Rest place and turn relative to the parent bone, in metres, with any scale baked out. */
  readonly restPos: readonly [number, number, number];
  readonly restRot: readonly [number, number, number, number];
}

export class Rig {
  private readonly byName = new Map<string, number>();

  /** `parts` says which bone is which part of the body, for a skeleton whose names alone do not. */
  constructor(readonly bones: readonly RigBone[], readonly parts?: Parts) {
    bones.forEach((bone, i) => {
      if (bone.parent >= i) throw new Error(`Bone "${bone.name}" is listed before its parent.`);
      if (this.byName.has(bone.name)) throw new Error(`Two bones are named "${bone.name}".`);
      this.byName.set(bone.name, i);
    });
  }

  get size(): number {
    return this.bones.length;
  }

  /** The bone's index, or -1 when the rig has no bone of that name. */
  find(name: string): number {
    return this.byName.get(name) ?? -1;
  }

  need(name: string): number {
    const i = this.find(name);
    if (i < 0) throw new Error(`This rig has no bone named "${name}".`);
    return i;
  }

  isUnder(bone: number, ancestor: number): boolean {
    for (let i = bone; i >= 0; i = this.bones[i]!.parent) if (i === ancestor) return true;
    return false;
  }
}

/**
 * A rig read from a loaded model, with what is needed to go between the model's own bone values
 * and the rig's. Files differ in units and may put scaled or turned nodes above or between bones;
 * `lead` holds that difference for each bone, so everything after this works in metres.
 */
export class RigSource {
  /** What the model can show of a face, or null when it has nothing for one. */
  face: Face | null = null;
  private readonly leadRot: Quaternion[];
  private readonly unlead: Matrix4[];
  private readonly unleadRot: Quaternion[];

  constructor(
    readonly rig: Rig,
    readonly objects: readonly Bone[],
    readonly lead: readonly Matrix4[],
  ) {
    this.leadRot = lead.map((m) => {
      const q = new Quaternion();
      m.decompose(new Vector3(), q, new Vector3());
      return q;
    });
    this.unlead = lead.map((m) => m.clone().invert());
    this.unleadRot = this.leadRot.map((q) => q.clone().invert());
  }

  toRigPos(bone: number, v: Vector3): Vector3 {
    return v.applyMatrix4(this.lead[bone]!);
  }
  toRigRot(bone: number, q: Quaternion): Quaternion {
    return q.premultiply(this.leadRot[bone]!).normalize();
  }
  toFilePos(bone: number, v: Vector3): Vector3 {
    return v.applyMatrix4(this.unlead[bone]!);
  }
  toFileRot(bone: number, q: Quaternion): Quaternion {
    return q.premultiply(this.unleadRot[bone]!).normalize();
  }
}

export function readRig(model: Object3D, parts?: Parts): RigSource {
  model.updateMatrixWorld(true);
  const objects: Bone[] = [];
  model.traverse((o) => {
    // three.js's FBX reader puts an unmoving copy inside any bone that two meshes share.
    const copy = (o.parent as Bone | null)?.isBone && o.parent!.name === o.name;
    if ((o as Bone).isBone && !copy) objects.push(o as Bone);
  });
  if (objects.length === 0) throw new Error("This model has no skeleton.");

  const indexOf = new Map<Object3D, number>(objects.map((o, i) => [o, i]));
  const fromModel = model.matrixWorld.clone().invert();
  const one = new Vector3(1, 1, 1);
  const rigid = objects.map((o) => {
    const p = new Vector3();
    const q = new Quaternion();
    fromModel.clone().multiply(o.matrixWorld).decompose(p, q, new Vector3());
    return new Matrix4().compose(p, q, one);
  });

  const lead: Matrix4[] = [];
  const bones = objects.map((o, i): RigBone => {
    let up = o.parent;
    while (up && !indexOf.has(up) && up !== model) up = up.parent;
    const parent = up ? (indexOf.get(up) ?? -1) : -1;
    const base = parent >= 0 ? rigid[parent]!.clone().invert() : new Matrix4();
    lead.push(
      base.clone().multiply(fromModel).multiply(o.parent ? o.parent.matrixWorld : new Matrix4()),
    );
    const p = new Vector3();
    const q = new Quaternion();
    base.multiply(rigid[i]!).decompose(p, q, new Vector3());
    return { name: o.name, parent, restPos: [p.x, p.y, p.z], restRot: [q.x, q.y, q.z, q.w] };
  });
  const source = new RigSource(new Rig(bones, parts), objects, lead);
  source.face = readFace(model, source.rig);
  return source;
}

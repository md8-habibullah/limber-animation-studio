import { Quaternion, Vector3 } from "three";
import { FACE } from "./face";
import type { Rig, RigSource } from "./rig";

const q1 = new Quaternion();
const q2 = new Quaternion();
const v1 = new Vector3();

/** One frame of a rig: each bone's local place and turn, and where that puts it in the world. */
export class Pose {
  readonly pos: Float32Array;
  readonly rot: Float32Array;
  readonly worldPos: Float32Array;
  readonly worldRot: Float32Array;
  /** How strong each face shape is, from 0 to 1. */
  readonly face = new Float32Array(FACE.length);

  constructor(readonly rig: Rig) {
    this.pos = new Float32Array(rig.size * 3);
    this.rot = new Float32Array(rig.size * 4);
    this.worldPos = new Float32Array(rig.size * 3);
    this.worldRot = new Float32Array(rig.size * 4);
    this.reset();
  }

  reset(): this {
    this.rig.bones.forEach((b, i) => {
      this.pos.set(b.restPos, i * 3);
      this.rot.set(b.restRot, i * 4);
    });
    this.face.fill(0);
    return this.update();
  }

  copy(from: Pose): this {
    this.pos.set(from.pos);
    this.rot.set(from.rot);
    this.worldPos.set(from.worldPos);
    this.worldRot.set(from.worldRot);
    this.face.set(from.face);
    return this;
  }

  /** Works out world places and turns, for every bone or only for `from` and the bones under it. */
  update(from = 0): this {
    const { bones } = this.rig;
    for (let i = from; i < bones.length; i++) {
      if (from > 0 && !this.rig.isUnder(i, from)) continue;
      const parent = bones[i]!.parent;
      q1.fromArray(this.rot, i * 4);
      v1.fromArray(this.pos, i * 3);
      if (parent >= 0) {
        q2.fromArray(this.worldRot, parent * 4);
        v1.applyQuaternion(q2);
        const p = parent * 3;
        v1.x += this.worldPos[p]!;
        v1.y += this.worldPos[p + 1]!;
        v1.z += this.worldPos[p + 2]!;
        q1.premultiply(q2);
      }
      q1.normalize().toArray(this.worldRot, i * 4);
      v1.toArray(this.worldPos, i * 3);
    }
    return this;
  }

  getWorldPos(bone: number, out = new Vector3()): Vector3 {
    return out.fromArray(this.worldPos, bone * 3);
  }
  getWorldRot(bone: number, out = new Quaternion()): Quaternion {
    return out.fromArray(this.worldRot, bone * 4);
  }

  /** Turns a bone to a world rotation and carries the bones under it along. */
  setWorldRot(bone: number, world: Quaternion): this {
    const parent = this.rig.bones[bone]!.parent;
    q1.copy(world);
    if (parent >= 0) q1.premultiply(q2.fromArray(this.worldRot, parent * 4).invert());
    q1.normalize().toArray(this.rot, bone * 4);
    return this.update(bone);
  }

  /** Moves a bone to a world place and carries the bones under it along. */
  setWorldPos(bone: number, world: Vector3): this {
    const parent = this.rig.bones[bone]!.parent;
    v1.copy(world);
    if (parent >= 0) {
      const p = parent * 3;
      v1.x -= this.worldPos[p]!;
      v1.y -= this.worldPos[p + 1]!;
      v1.z -= this.worldPos[p + 2]!;
      v1.applyQuaternion(q2.fromArray(this.worldRot, parent * 4).invert());
    }
    v1.toArray(this.pos, bone * 3);
    return this.update(bone);
  }

  /** Puts the pose on the loaded model this rig was read from. */
  applyTo(source: RigSource): void {
    source.objects.forEach((o, i) => {
      source.toFilePos(i, o.position.fromArray(this.pos, i * 3));
      source.toFileRot(i, o.quaternion.fromArray(this.rot, i * 4));
    });
    const { face } = source;
    if (!face) return;
    face.show(this.face);
    for (const [bone, turn] of face.turns(this.face)) source.toFileRot(bone, source.objects[bone]!.quaternion.fromArray(this.rot, bone * 4).premultiply(turn));
  }
}

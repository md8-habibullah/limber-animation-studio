import {
  BoxGeometry, type BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial,
  type Object3D, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from "three";
import { standing } from "../core/blend";
import { Humanoid, type Side } from "../core/humanoid";
import { solveLimb } from "../core/ik";
import { type Motion, sampleMotion, writeFrame } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig, RigSource } from "../core/rig";

/*
 * A held thing is built round its grip: the grip is at 0, +Y leaves the fist on the thumb's side
 * (a blade), and +Z leaves it along the forearm (a barrel).
 */
export interface PropKind {
  readonly id: string;
  readonly name: string;
  /** Where the other hand holds it, or null when it is made for one hand. */
  readonly second: Vector3 | null;
  readonly make: () => Group;
}

const paint = (color: string, metal = 0) => new MeshStandardMaterial({ color, roughness: metal ? 0.35 : 0.75, metalness: metal });
const STEEL = () => paint("#c9d0d4", 0.7);
const DARK = () => paint("#33383d", 0.3);
const WOOD = () => paint("#8a5f3c");
type Piece = [BufferGeometry, MeshStandardMaterial, [number, number, number], [number, number, number]?];
const build = (name: string, pieces: Piece[]): Group => {
  const group = new Group();
  group.name = name;
  pieces.forEach(([shape, material, at, turn], i) => {
    const mesh = new Mesh(shape, material);
    mesh.name = `${name}_${i}`;
    mesh.position.set(...at);
    if (turn) mesh.rotation.set(...turn);
    mesh.castShadow = true;
    group.add(mesh);
  });
  return group;
};
const LYING: [number, number, number] = [Math.PI / 2, 0, 0];

export const PROPS: readonly PropKind[] = [
  { id: "sword", name: "Sword", second: new Vector3(0, -0.09, 0), make: () => build("Sword", [
    [new CylinderGeometry(0.014, 0.014, 0.2, 12), DARK(), [0, -0.03, 0]], [new BoxGeometry(0.03, 0.022, 0.19), STEEL(), [0, 0.075, 0]],
    [new BoxGeometry(0.009, 0.74, 0.045), STEEL(), [0, 0.455, 0]], [new ConeGeometry(0.032, 0.08, 4).scale(0.2, 1, 1), STEEL(), [0, 0.865, 0]],
    [new SphereGeometry(0.023, 12, 8), STEEL(), [0, -0.14, 0]]]) },
  { id: "axe", name: "Axe", second: new Vector3(0, -0.24, 0), make: () => build("Axe", [
    [new CylinderGeometry(0.015, 0.017, 0.95, 10), WOOD(), [0, 0.12, 0]], [new BoxGeometry(0.028, 0.1, 0.16), STEEL(), [0, 0.53, 0.07]],
    [new CylinderGeometry(0.13, 0.13, 0.01, 20, 1, false, -0.75, 1.5), STEEL(), [0, 0.53, 0.05], [0, 0, Math.PI / 2]]]) },
  { id: "spear", name: "Spear", second: new Vector3(0, -0.5, 0), make: () => build("Spear", [
    [new CylinderGeometry(0.014, 0.014, 1.9, 10), WOOD(), [0, 0.1, 0]], [new ConeGeometry(0.035, 0.24, 4).scale(0.35, 1, 1), STEEL(), [0, 1.17, 0]]]) },
  { id: "pistol", name: "Pistol", second: new Vector3(0, -0.02, 0.015), make: () => build("Pistol", [
    [new BoxGeometry(0.026, 0.11, 0.045), DARK(), [0, -0.01, -0.005], [-0.18, 0, 0]], [new BoxGeometry(0.028, 0.034, 0.19), STEEL(), [0, 0.062, 0.05]],
    [new CylinderGeometry(0.008, 0.008, 0.03, 10), DARK(), [0, 0.066, 0.155], LYING], [new TorusGeometry(0.02, 0.0035, 6, 14), DARK(), [0, 0.028, 0.045], [0, Math.PI / 2, 0]]]) },
  { id: "rifle", name: "Rifle", second: new Vector3(0, 0.055, 0.36), make: () => build("Rifle", [
    [new BoxGeometry(0.03, 0.1, 0.04), DARK(), [0, -0.01, 0], [-0.25, 0, 0]], [new BoxGeometry(0.042, 0.07, 0.34), DARK(), [0, 0.075, 0.1]],
    [new BoxGeometry(0.05, 0.05, 0.24), WOOD(), [0, 0.07, 0.38]], [new CylinderGeometry(0.01, 0.01, 0.3, 10), STEEL(), [0, 0.08, 0.62], LYING],
    [new BoxGeometry(0.036, 0.1, 0.26), WOOD(), [0, 0.05, -0.2]], [new BoxGeometry(0.026, 0.15, 0.055), DARK(), [0, -0.02, 0.16], [0.2, 0, 0]]]) },
  { id: "shield", name: "Shield", second: null, make: () => build("Shield", [
    [new CylinderGeometry(0.33, 0.33, 0.025, 32), WOOD(), [0, 0, 0.06], LYING], [new TorusGeometry(0.33, 0.016, 8, 40), STEEL(), [0, 0, 0.06]],
    [new SphereGeometry(0.075, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), STEEL(), [0, 0, 0.07], LYING]]) },
  { id: "torch", name: "Torch", second: null, make: () => build("Torch", [
    [new CylinderGeometry(0.02, 0.014, 0.46, 10), WOOD(), [0, 0.1, 0]], [new CapsuleGeometry(0.036, 0.05, 4, 10), paint("#e9a23b"), [0, 0.36, 0]]]) },
];

export interface Offset {
  /** Metres along the thing's own axes. */
  readonly move: readonly [number, number, number];
  /** Degrees about them. */
  readonly turn: readonly [number, number, number];
  /** 1 is as it was made, and so is a missing one. */
  readonly size?: number;
}
export const NO_OFFSET: Offset = { move: [0, 0, 0], turn: [0, 0, 0] };

/** Where a held thing sits, relative to the hand bone, worked out from the skeleton's rest pose. */
export function gripOf(rig: Rig, side: Side, offset: Offset = NO_OFFSET): Matrix4 {
  const body = new Humanoid(rig);
  const rest = new Pose(rig);
  const hand = body.need(`hand_${side}`);
  const at = rest.getWorldPos(hand);
  const knuckle = body.find(`middle1_${side}`);
  const out = (knuckle >= 0 ? rest.getWorldPos(knuckle).sub(at) : at.clone().sub(rest.getWorldPos(body.need(`lowerarm_${side}`)))).normalize();
  const front = new Vector3(0, 0, 1).applyAxisAngle(new Vector3(0, 1, 0), standing(body, rest).yaw);
  const thumb = front.addScaledVector(out, -front.dot(out)).normalize();
  const across = thumb.clone().cross(out);
  // At rest the palm faces down or toward the body, which is this way for either hand.
  const palm = across.clone().multiplyScalar(across.y > 0 ? -1 : 1);
  const size = rest.getWorldPos(body.need("pelvis")).y / 0.917;
  at.addScaledVector(out, 0.085 * size).addScaledVector(palm, 0.03 * size);
  const [x, y, z] = offset.turn.map((d) => (d * Math.PI) / 180) as [number, number, number];
  return new Matrix4().compose(rest.getWorldPos(hand), rest.getWorldRot(hand), new Vector3(1, 1, 1)).invert()
    .multiply(new Matrix4().makeBasis(across, thumb, out).setPosition(at))
    .multiply(new Matrix4().makeTranslation(...offset.move))
    .multiply(new Matrix4().makeRotationX(x)).multiply(new Matrix4().makeRotationY(y)).multiply(new Matrix4().makeRotationZ(z));
}

/** Hangs a thing on the model's hand bone, at its true size whatever units the model's file uses. */
export function attach(source: RigSource, side: Side, thing: Object3D, offset: Offset = NO_OFFSET): void {
  const bone = source.objects[new Humanoid(source.rig).need(`hand_${side}`)]!;
  bone.updateWorldMatrix(true, false);
  const scale = bone.getWorldScale(new Vector3()).x;
  gripOf(source.rig, side, offset).decompose(thing.position, thing.quaternion, new Vector3());
  thing.position.divideScalar(scale);
  thing.scale.setScalar((offset.size ?? 1) / scale);
  bone.add(thing);
}

const FINGERS = ["thumb", "index", "middle", "ring", "pinky"] as const;
/** How far each finger is closed in a shape: 0 is as the character rests, 1 is a fist. Thumb first. */
export const HAND_SHAPES = {
  open: [0, 0, 0, 0, 0], relaxed: [0.2, 0.1, 0.13, 0.17, 0.2], fist: [1, 1, 1, 1, 1],
  point: [1, 0, 1, 1, 1], thumb_up: [-0.5, 1, 1, 1, 1], peace: [1, 0, 0, 1, 1],
} as const;
export type HandShape = keyof typeof HAND_SHAPES;

/** The finger joints of a hand, each with the turn it has when it is closed by some amount. */
export function fingersOf(rig: Rig, side: Side): { finger: number; bone: number; at: (amount: number) => Quaternion }[] {
  const body = new Humanoid(rig);
  const rest = new Pose(rig);
  const hand = body.need(`hand_${side}`);
  const grip = new Matrix4().compose(rest.getWorldPos(hand), rest.getWorldRot(hand), new Vector3(1, 1, 1)).multiply(gripOf(rig, side));
  const [across, thumb, along] = [0, 1, 2].map((k) => new Vector3().setFromMatrixColumn(grip, k)) as [Vector3, Vector3, Vector3];
  const palm = across.multiplyScalar(across.y > 0 ? -1 : 1);
  const curl = along.clone().cross(palm).normalize();
  const fold = thumb.clone().cross(palm).normalize();
  return FINGERS.flatMap((name, finger) => (name === "thumb" ? [[2, 0.45], [3, 0.5]] : [[1, 1.25], [2, 1.45], [3, 0.8]]).flatMap(([joint, angle]) => {
    const bone = body.find(`${name}${joint}_${side}`);
    if (bone < 0) return [];
    const out = rest.getWorldRot(rig.bones[bone]!.parent).invert();
    return [{ finger, bone, at: (amount: number) => out.clone().multiply(new Quaternion().setFromAxisAngle(finger ? curl : fold, angle! * amount)).multiply(rest.getWorldRot(bone)).normalize() }];
  }));
}

/** The turn of every finger joint, next to the bone it hangs on, for a shape of the hand. */
export const handShape = (rig: Rig, side: Side, shape: HandShape): [bone: number, turn: Quaternion][] =>
  fingersOf(rig, side).map(({ finger, bone, at }) => [bone, at(HAND_SHAPES[shape][finger]!)]);

/** Closes a hand round its grip on every frame. 0 leaves the fingers as animated, 1 makes a fist. */
export function closeHand(rig: Rig, motion: Motion, side: Side, amount: number): Motion {
  const out = { ...motion, rot: motion.rot.slice(), ...(motion.face && { face: motion.face.slice() }) };
  const now = new Quaternion();
  for (const { bone, at } of fingersOf(rig, side)) {
    const closed = at(1);
    for (let f = 0; f < motion.frames; f++) {
      const from = (f * motion.bones + bone) * 4;
      now.fromArray(motion.rot, from).slerp(closed, amount).normalize().toArray(out.rot, from);
    }
  }
  return out;
}

/**
 * Brings the free hand to a second grip on the thing the other hand holds. Where that is out of the
 * free arm's reach, the holding hand is drawn in just far enough for the two to meet.
 */
export function holdWithBoth(rig: Rig, motion: Motion, main: Side, second: Vector3, offset: Offset, strength = 1): Motion {
  const other: Side = main === "r" ? "l" : "r";
  const body = new Humanoid(rig);
  const [holder, free] = [body.arm(main), body.arm(other)];
  const holding = holder.end;
  const rest = new Pose(rig);
  const span = (a: number, b: number) => rest.getWorldPos(a).distanceTo(rest.getWorldPos(b));
  const reach = 0.985 * (span(free.upper, free.lower) + span(free.lower, free.end));
  const spot = second.clone().multiplyScalar(offset.size ?? 1).applyMatrix4(gripOf(rig, main, offset));
  const palm = new Vector3().setFromMatrixPosition(gripOf(rig, other));
  const out = { ...motion, pos: motion.pos.slice(), rot: motion.rot.slice(), ...(motion.face && { face: motion.face.slice() }) };
  const pose = new Pose(rig);
  for (let f = 0; f < motion.frames; f++) {
    sampleMotion({ ...motion, loop: false }, f, pose);
    const target = spot.clone().applyQuaternion(pose.getWorldRot(holding)).add(pose.getWorldPos(holding))
      .sub(palm.clone().applyQuaternion(pose.getWorldRot(free.end)));
    const shoulder = pose.getWorldPos(free.upper);
    const short = target.distanceTo(shoulder) - reach;
    if (short > 0) {
      const draw = shoulder.sub(target).normalize().multiplyScalar(short * strength);
      solveLimb(pose, holder, pose.getWorldPos(holding).add(draw));
      target.add(draw);
    }
    solveLimb(pose, free, pose.getWorldPos(free.end).lerp(target, strength));
    writeFrame(out, f, pose);
  }
  return out;
}

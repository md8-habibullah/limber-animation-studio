import RAPIER from "@dimforge/rapier3d-compat";
import { Matrix4, Quaternion, Vector3 } from "three";
import { playAfter, standing } from "../core/blend";
import { Humanoid, type Side } from "../core/humanoid";
import { type Motion, sampleMotion, withFrames } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";

export interface Push {
  /** Body part pushed: "chest", "head", "pelvis", or a limb such as "hand_l". */
  readonly part: string;
  /** Way of the push in the world. */
  readonly direction: Vector3;
  /** Speed the push would give the whole body, in metres a second. */
  readonly speed: number;
}

export interface FallOptions {
  /** Frame he goes limp on. */
  readonly from: number;
  /** Frames worked out after that. */
  readonly length: number;
  /** How hard his muscles hold a pose: 0 limp, 1 stiff. */
  readonly keepPose: number;
  /** On: the pose held is the animation's, still playing. Off: the pose he went limp in. */
  readonly follow: boolean;
  readonly push?: Push;
  readonly kilograms?: number;
}

const STEPS_PER_SECOND = 240;
const TORSO = 1;
const ARM = 2;
const LEG = 4;
const FLOOR = 8;
const touches = (is: number, hits: number) => (is << 16) | hits;

interface PartPlan {
  readonly part: string;
  readonly bone: number;
  readonly parent: string | null;
  /** Bone the shape reaches to, or a fixed length along the rest direction. */
  readonly toward: number | Vector3;
  readonly radius: number;
  /** Share of body mass. */
  readonly mass: number;
  readonly group: number;
  readonly hits: number;
  /** Ball joints: furthest turn from the middle of their range, in radians. Hinges bend one way, up to this. */
  readonly limit: number;
  /** Ball joints: how far forward of rest that middle is. A hip bends far forward, and hardly back. */
  readonly ahead?: number;
  readonly hinge?: "knee" | "elbow";
}

function planBody(rig: Rig, body: Humanoid, size: number): PartPlan[] {
  const torso = { group: TORSO, hits: ARM | FLOOR };
  const arm = { group: ARM, hits: TORSO | LEG | FLOOR };
  const leg = { group: LEG, hits: LEG | ARM | FLOOR };
  const [first, ...others] = body.spine;
  const chest = others.at(-1) ?? first;
  const neck = body.find("neck") >= 0 ? body.find("neck") : body.need("head");
  const plan: PartPlan[] = [
    { part: "pelvis", bone: body.need("pelvis"), parent: null, toward: new Vector3(0, 0.06 * size, 0), radius: 0.11 * size, mass: 0.15, limit: 0, ...torso },
  ];
  let trunk = "pelvis";
  if (first !== undefined && chest !== undefined && first !== chest) {
    plan.push({ part: "belly", bone: first, parent: trunk, toward: chest, radius: 0.1 * size, mass: 0.13, limit: 0.42, ahead: 0.16, ...torso });
    trunk = "belly";
  }
  if (chest !== undefined) {
    plan.push({ part: "chest", bone: chest, parent: trunk, toward: neck, radius: 0.12 * size, mass: 0.21, limit: 0.4, ahead: 0.16, ...torso });
    trunk = "chest";
  }
  plan.push({ part: "head", bone: body.need("head"), parent: trunk, toward: new Vector3(0, 0.1 * size, 0.01 * size), radius: 0.09 * size, mass: 0.08, limit: 0.7, ...torso });
  for (const s of ["l", "r"] as const satisfies readonly Side[]) {
    const out = s === "l" ? 1 : -1;
    const toe = body.find(`toe_${s}`);
    plan.push(
      { part: `upperarm_${s}`, bone: body.need(`upperarm_${s}`), parent: trunk, toward: body.need(`lowerarm_${s}`), radius: 0.045 * size, mass: 0.028, limit: 1.9, ...arm },
      { part: `lowerarm_${s}`, bone: body.need(`lowerarm_${s}`), parent: `upperarm_${s}`, toward: body.need(`hand_${s}`), radius: 0.037 * size, mass: 0.018, limit: 2.5, hinge: "elbow", ...arm },
      { part: `hand_${s}`, bone: body.need(`hand_${s}`), parent: `lowerarm_${s}`, toward: new Vector3(0.09 * size * out, 0, 0), radius: 0.035 * size, mass: 0.009, limit: 0.9, ...arm },
      { part: `thigh_${s}`, bone: body.need(`thigh_${s}`), parent: "pelvis", toward: body.need(`calf_${s}`), radius: 0.07 * size, mass: 0.1, limit: 1.4, ahead: 0.95, ...leg },
      { part: `calf_${s}`, bone: body.need(`calf_${s}`), parent: `thigh_${s}`, toward: body.need(`foot_${s}`), radius: 0.05 * size, mass: 0.047, limit: 2.4, hinge: "knee", ...leg },
      { part: `foot_${s}`, bone: body.need(`foot_${s}`), parent: `calf_${s}`, toward: toe >= 0 ? toe : new Vector3(0, -0.06 * size, 0.14 * size), radius: 0.04 * size, mass: 0.014, limit: 0.7, ...leg },
    );
  }
  return plan.sort((a, b) => a.bone - b.bone || 0).filter((p) => rig.bones[p.bone]);
}

const turnVector = (q: Quaternion): Vector3 => {
  const s = q.w < 0 ? -1 : 1;
  const v = new Vector3(q.x, q.y, q.z).multiplyScalar(s);
  const len = v.length();
  return len < 1e-9 ? v.multiplyScalar(2) : v.multiplyScalar((2 * Math.atan2(len, q.w * s)) / len);
};

/**
 * Drops the character from one frame of an animation and returns the fall as a motion. What came
 * before that frame is kept. Every run of the same settings gives the same fall.
 */
export async function simulateFall(rig: Rig, motion: Motion, options: FallOptions): Promise<Motion> {
  await RAPIER.init();
  const body = new Humanoid(rig);
  const gaps = body.missing();
  if (gaps.length) throw new Error(`A ragdoll needs these parts, which this skeleton lacks: ${gaps.join(", ")}.`);
  const from = Math.min(Math.max(Math.round(options.from), 0), motion.frames - 1);
  const still = { ...motion, loop: false };
  const kilograms = options.kilograms ?? 75;

  // Each body's turn is measured from the pose he goes limp in, so the pose to hold is no turn at
  // all at every joint. That is what the engine's own joint motors, which stay steady however strong
  // they are, can aim for. Limits are measured from the rest pose.
  const rest = new Pose(rig);
  const restBack = rig.bones.map((_, i) => rest.getWorldRot(i).invert());
  const size = rest.getWorldPos(body.need("pelvis")).y / 0.917;
  const toFront = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), standing(body, rest).yaw);
  const front = new Vector3(0, 0, 1).applyQuaternion(toFront);
  const plan = planBody(rig, body, size);

  const start = sampleMotion(still, from, new Pose(rig));
  const near = from > 0 ? from - 1 : Math.min(1, motion.frames - 1);
  const beside = sampleMotion(still, near, new Pose(rig));
  const dt = (from - near) / motion.fps;
  const fromRest = (pose: Pose, bone: number) => pose.getWorldRot(bone).multiply(restBack[bone]!);
  const bent = new Map(plan.map((p) => [p.bone, fromRest(start, p.bone)]));
  const fromStart = (pose: Pose, bone: number) => pose.getWorldRot(bone).multiply(start.getWorldRot(bone).invert());

  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.timestep = 1 / STEPS_PER_SECOND;
    world.numSolverIterations = 8;
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0).setFriction(0.9)
      .setCollisionGroups(touches(FLOOR, TORSO | ARM | LEG)));

    const joints: { child: number; parent: number; hinge?: RAPIER.RevoluteImpulseJoint; axis?: Vector3; ball?: RAPIER.SphericalImpulseJoint }[] = [];
    const parts = new Map<string, { plan: PartPlan; rb: RAPIER.RigidBody; inertia: number }>();
    for (const p of plan) {
      const at = start.getWorldPos(p.bone);
      const reach = (typeof p.toward === "number"
        ? rest.getWorldPos(p.toward).sub(rest.getWorldPos(p.bone))
        : p.toward.clone().applyQuaternion(toFront)).applyQuaternion(bent.get(p.bone)!);
      const length = Math.max(reach.length(), 1e-3);
      const along = reach.clone().normalize();
      const rb = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x, at.y, at.z).setCanSleep(false).setLinearDamping(0.05).setAngularDamping(0.6));
      const half = Math.max(length / 2 - p.radius * 0.5, 0.005);
      const mid = along.clone().multiplyScalar(length / 2);
      world.createCollider(RAPIER.ColliderDesc.capsule(half, p.radius).setTranslation(mid.x, mid.y, mid.z)
        .setRotation(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along))
        .setMass(p.mass * kilograms).setFriction(0.8).setRestitution(0.02)
        .setCollisionGroups(touches(p.group, p.hits)), rb);
      if (dt !== 0) {
        const spin = turnVector(fromStart(beside, p.bone).invert()).divideScalar(dt);
        const com = new Vector3().copy(rb.worldCom() as Vector3).sub(at);
        rb.setLinvel(at.clone().sub(beside.getWorldPos(p.bone)).divideScalar(dt).add(spin.clone().cross(com)), true);
        rb.setAngvel(spin, true);
      }
      parts.set(p.part, { plan: p, rb, inertia: (p.mass * kilograms * (length ** 2 + 3 * p.radius ** 2)) / 3 });

      const parent = p.parent ? parts.get(p.parent) : undefined;
      if (!parent) continue;
      const anchor = at.clone().sub(parent.rb.translation() as Vector3);
      const none = { x: 0, y: 0, z: 0 };
      if (p.hinge) {
        const upper = bent.get(parent.plan.bone)!;
        const lower = bent.get(p.bone)!;
        const straight = along.clone().applyQuaternion(lower.clone().invert());
        const axis = straight.cross(p.hinge === "knee" ? front.clone().negate() : front).normalize();
        const already = turnVector(upper.clone().invert().multiply(lower)).dot(axis);
        const joint = world.createImpulseJoint(RAPIER.JointData.revolute(anchor, none, axis.applyQuaternion(upper)), parent.rb, rb, true) as RAPIER.RevoluteImpulseJoint;
        joint.setLimits(Math.min(-0.05 - already, 0), Math.max(p.limit - already, 0));
        joint.setContactsEnabled(false);
        joints.push({ child: p.bone, parent: parent.plan.bone, hinge: joint, axis });
      } else {
        // The engine hands ball joints back as a plain kind without motor calls, so name it here.
        const made = world.createImpulseJoint(RAPIER.JointData.spherical(anchor, none), parent.rb, rb, true);
        const joint = new RAPIER.SphericalImpulseJoint(world.impulseJoints.raw, world.bodies, made.handle);
        joint.setContactsEnabled(false);
        joints.push({ child: p.bone, parent: parent.plan.bone, ball: joint });
      }
    }

    const { push } = options;
    if (push && push.speed > 0 && push.direction.lengthSq() > 0) {
      const hit = parts.get(push.part);
      if (!hit) throw new Error(`There is no body part called "${push.part}" to push.`);
      hit.rb.applyImpulse(push.direction.clone().normalize().multiplyScalar(push.speed * kilograms), true);
    }

    // Strength is how many times a second a joint would swing back to its pose, so it does not
    // depend on how heavy the limb is.
    const hold = 2 * Math.PI * 6 * Math.min(Math.max(options.keepPose, 0), 1);
    const [stiffness, damping] = [hold ** 2, 1.5 + 1.8 * hold];
    const { AngX, AngY, AngZ } = RAPIER.JointAxis;
    /** Has every joint hold a pose, or the pose he went limp in when there is none. */
    const aimAt = (pose?: Pose) => {
      for (const j of joints) {
        const goal = pose
          ? turnVector(fromStart(pose, j.parent).invert().multiply(fromStart(pose, j.child)))
          : new Vector3();
        j.hinge?.configureMotor(goal.dot(j.axis!), 0, stiffness, damping);
        if (j.ball) ([[AngX, goal.x], [AngY, goal.y], [AngZ, goal.z]] as const).forEach(([axis, to]) => j.ball!.configureMotor(axis, to, 0, stiffness, damping));
      }
    };
    aimAt();

    const toLeft = new Vector3(0, 1, 0).cross(front).normalize();
    // Forward is up from below for a leg, and down from above for the back.
    const balls = [...parts.values()].filter((p) => p.plan.parent && !p.plan.hinge).map((p) => ({
      ...p, parent: parts.get(p.plan.parent!)!, fromMiddle: new Quaternion().setFromAxisAngle(toLeft, p.plan.group === LEG ? p.plan.ahead ?? 0 : -(p.plan.ahead ?? 0)),
    }));
    const qa = new Quaternion();
    const qb = new Quaternion();
    const wa = new Vector3();
    const wb = new Vector3();
    /** Pushes back on a ball joint turned past its limit. The engine has limits for hinges only. */
    const guardLimits = () => {
      for (const j of balls) {
        qa.copy(j.parent.rb.rotation() as Quaternion).multiply(bent.get(j.parent.plan.bone)!);
        qb.copy(j.rb.rotation() as Quaternion).multiply(bent.get(j.plan.bone)!);
        const turn = turnVector(qa.clone().invert().multiply(qb).multiply(j.fromMiddle));
        const over = turn.length() - j.plan.limit;
        if (over <= 0) continue;
        const out = turn.normalize().applyQuaternion(qa);
        const spin = wb.copy(j.rb.angvel() as Vector3).sub(wa.copy(j.parent.rb.angvel() as Vector3)).dot(out);
        const torque = out.multiplyScalar(((-900 * over - 30 * Math.max(0, spin)) * j.inertia) / STEPS_PER_SECOND);
        j.rb.applyTorqueImpulse(torque, true);
        j.parent.rb.applyTorqueImpulse(torque.negate(), true);
      }
    };

    const poses: Pose[] = [];
    for (let f = 0; f <= from; f++) poses.push(sampleMotion(still, f, new Pose(rig)));
    const guide = new Pose(rig);
    let done = 0;
    for (let f = 1; f <= options.length; f++) {
      if (options.follow) aimAt(sampleMotion(motion, from + f, guide));
      const until = Math.round((f * STEPS_PER_SECOND) / motion.fps);
      for (; done < until; done++) {
        guardLimits();
        world.step();
      }
      const pose = new Pose(rig).copy(start);
      for (const { plan: p, rb } of parts.values()) {
        pose.setWorldRot(p.bone, qb.copy(rb.rotation() as Quaternion).multiply(start.getWorldRot(p.bone)));
        if (p.part === "pelvis") pose.setWorldPos(p.bone, new Vector3().copy(rb.translation() as Vector3));
      }
      poses.push(pose);
    }
    return withFrames(motion, poses, { name: `${motion.name} fall`, loop: false });
  } finally {
    world.free();
  }
}

/** Whether a fallen body ended on its back, its front or a side. */
export function lyingOn(rig: Rig, motion: Motion): "back" | "front" | "side" {
  const body = new Humanoid(rig);
  const pose = sampleMotion({ ...motion, loop: false }, motion.frames - 1, new Pose(rig));
  const left = pose.getWorldPos(body.need("thigh_l")).sub(pose.getWorldPos(body.need("thigh_r"))).normalize();
  const up = pose.getWorldPos(body.need("head")).sub(pose.getWorldPos(body.need("pelvis"))).normalize();
  const chest = new Vector3().setFromMatrixColumn(new Matrix4().makeBasis(left, up, left.clone().cross(up)), 2);
  if (Math.abs(chest.y) < 0.4) return "side";
  return chest.y > 0 ? "back" : "front";
}

export type Landing = ReturnType<typeof lyingOn>;
/** Small changes to a push, the nearest to it first. A body falls another way after each. */
const CLOSE_BY: readonly (readonly [harder: number, stiffer: number, turned: number])[] = [
  [1, 0, 0], [1.12, 0, 0], [0.88, 0, 0], [1, 0.1, 0], [1, 0, 20], [1, 0, -20], [1.25, 0, 0], [0.76, 0, 0], [1.12, 0.1, 0], [0.88, 0.1, 0], [1.25, 0, 40], [1.25, 0, -40],
  [1.45, 0, 0], [1, 0.25, 0], [0.6, 0, 0], [1.25, 0.2, 0], [1, 0.1, 60], [1, 0.1, -60], [1.7, 0, 0], [0.76, 0.25, 0], [2.1, 0.1, 0], [1.45, 0.3, 0],
];
/** Tries pushes close to the one asked for until the body lands as wanted. */
export async function fallOnto(rig: Rig, motion: Motion, options: FallOptions, land: Landing, between?: () => Promise<void> | void): Promise<{ readonly motion: Motion; readonly tries: number; readonly push: number; readonly stiffness: number } | null> {
  const asked = options.push && options.push.speed > 0 ? options.push : null;
  for (const [n, [harder, stiffer, turned]] of CLOSE_BY.entries()) {
    if (!asked && (harder !== 1 || turned)) continue;
    await between?.();
    const push = asked ? Math.min(asked.speed * harder, 6) : 0;
    const stiffness = Math.min(options.keepPose + stiffer, 1);
    const made = await simulateFall(rig, motion, { ...options, keepPose: stiffness, ...(asked && { push: { ...asked, speed: push, direction: asked.direction.clone().applyAxisAngle(new Vector3(0, 1, 0), (turned * Math.PI) / 180) } }) });
    if (lyingOn(rig, made) === land) return { motion: made, tries: n + 1, push, stiffness };
  }
  return null;
}

/** Adds a get-up animation to a fall, from where and how he landed. */
export const getUp = (rig: Rig, fall: Motion, rise: Motion, overlap = 14): Motion =>
  playAfter(rig, fall, rise, overlap);

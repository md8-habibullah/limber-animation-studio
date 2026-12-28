import { Quaternion, Vector3 } from "three";
import { Humanoid } from "./humanoid";
import { solveLimb } from "./ik";
import { type Motion, restMotion, sampleMotion, writeFrame } from "./motion";
import { Pose } from "./pose";
import type { Rig } from "./rig";

const UP = new Vector3(0, 1, 0);

/** The turn about the vertical that a body faces, from its hips. */
function facing(rest: Pose, body: Humanoid): Quaternion {
  const left = rest.getWorldPos(body.need("thigh_l")).sub(rest.getWorldPos(body.need("thigh_r")));
  left.y = 0;
  return new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), left.normalize());
}

/**
 * Moves a motion from one body to another. Each part turns in the world as the first body's part
 * does, measured from a shared rest pose, so A-pose and T-pose skeletons agree. Travel is scaled by
 * hip height so that long and short legs both keep their feet near the ground. Animals differ much
 * more in how their legs are built, so their feet are also put where the first one's were.
 */
export function retarget(motion: Motion, from: Rig, to: Rig): Motion {
  const a = new Humanoid(from);
  const b = new Humanoid(to);
  for (const [who, body] of [["first", a], ["second", b]] as const) {
    const gaps = body.missing();
    if (gaps.length) throw new Error(`The ${who} skeleton is missing: ${gaps.join(", ")}.`);
  }
  const restA = new Pose(from);
  const restB = new Pose(to);
  const yaw = facing(restB, b).multiply(facing(restA, a).invert());
  const yawBack = yaw.clone().invert();

  const pairs: { from: number; to: number; restBack: Quaternion; rest: Quaternion }[] = [];
  const pair = (i: number, j: number, part?: string) => {
    const rest = restB.getWorldRot(j);
    const aim = part ? Humanoid.aimOf(part) : null;
    let ai = aim ? a.find(aim) : -1;
    let bi = aim ? b.find(aim) : -1;
    const [hand, side] = part?.split("_") ?? [];
    // A hand without fingers rests in line with its forearm.
    if (hand === "hand" && (ai < 0 || bi < 0)) {
      const [fa, fb] = [a.need(`lowerarm_${side}`), b.need(`lowerarm_${side}`)];
      const wanted = restA.getWorldPos(i).sub(restA.getWorldPos(fa)).applyQuaternion(yaw).normalize();
      rest.premultiply(new Quaternion().setFromUnitVectors(restB.getWorldPos(j).sub(restB.getWorldPos(fb)).normalize(), wanted));
      ai = bi = -1;
    }
    if (ai >= 0 && bi >= 0) {
      const wanted = restA.getWorldPos(ai).sub(restA.getWorldPos(i)).applyQuaternion(yaw);
      const now = restB.getWorldPos(bi).sub(restB.getWorldPos(j));
      if (wanted.length() > 1e-5 && now.length() > 1e-5)
        rest.premultiply(new Quaternion().setFromUnitVectors(now.normalize(), wanted.normalize()));
    }
    pairs.push({ from: i, to: j, restBack: restA.getWorldRot(i).invert(), rest });
  };
  for (const part of Humanoid.order) if (a.find(part) >= 0 && b.find(part) >= 0) pair(a.find(part), b.find(part), part);
  b.spine.forEach((j, n) => {
    if (!a.spine.length) return;
    const at = b.spine.length === 1 ? a.spine.length - 1 : Math.round((n * (a.spine.length - 1)) / (b.spine.length - 1));
    pair(a.spine[at]!, j);
  });
  const rootA = a.find("root");
  const rootB = b.find("root");
  if (rootA >= 0 && rootB >= 0) pair(rootA, rootB);
  pairs.sort((x, y) => x.to - y.to);

  const hipA = a.need("pelvis");
  const hipB = b.need("pelvis");
  const scale = restB.getWorldPos(hipB).y / restA.getWorldPos(hipA).y;
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("The hips must stand above the floor at rest.");
  const moved = (pose: Pose, i: number, j: number) =>
    pose.getWorldPos(i).sub(restA.getWorldPos(i)).multiplyScalar(scale).applyQuaternion(yaw).add(restB.getWorldPos(j));

  const [feetA, feetB] = b.fourLegged ? [a.stands(), b.stands()] : [[], []];
  const plant = (seen: Pose, made: Pose): void => {
    for (let n = 0; n < 3; n++) {
      let short = 0;
      feetB.forEach(({ limb, toe }, i) => {
        const goal = moved(seen, feetA[i]!.toe, toe);
        solveLimb(made, limb, made.getWorldPos(limb.end).sub(made.getWorldPos(toe)).add(goal));
        // Only a foot on the floor pulls the body down to it.
        if (seen.getWorldPos(feetA[i]!.toe).y - restA.getWorldPos(feetA[i]!.toe).y < 0.05 * restA.getWorldPos(hipA).y) short = Math.max(short, made.getWorldPos(toe).y - goal.y);
      });
      if (short < 1e-3) return;
      made.setWorldPos(hipB, made.getWorldPos(hipB).add(new Vector3(0, -short, 0)));
    }
  };

  const out = { ...restMotion(to, motion.name, motion.frames, motion.fps), loop: motion.loop };
  const seen = new Pose(from);
  const made = new Pose(to);
  for (let f = 0; f < motion.frames; f++) {
    sampleMotion({ ...motion, loop: false }, f, seen);
    made.reset();
    made.face.set(seen.face);
    if (rootA >= 0 && rootB >= 0) made.setWorldPos(rootB, moved(seen, rootA, rootB));
    for (const p of pairs) {
      const turn = seen.getWorldRot(p.from).multiply(p.restBack);
      made.setWorldRot(p.to, yaw.clone().multiply(turn).multiply(yawBack).multiply(p.rest));
      if (p.to === hipB) made.setWorldPos(hipB, moved(seen, hipA, hipB));
    }
    if (feetB.length) plant(seen, made);
    writeFrame(out, f, made);
  }
  return out;
}

/** How far the hips end from where they began, over the floor. */
export function travelOf(rig: Rig, motion: Motion): number {
  const hip = new Humanoid(rig).find("pelvis");
  if (hip < 0) return 0;
  const pose = new Pose(rig);
  const still = { ...motion, loop: false };
  const start = sampleMotion(still, 0, pose).getWorldPos(hip);
  return sampleMotion(still, motion.frames - 1, pose).getWorldPos(hip).sub(start).projectOnPlane(UP).length();
}

/** Takes the travel out of a motion, so it plays on the spot. Height is kept. */
export function inPlace(rig: Rig, motion: Motion): Motion {
  const body = new Humanoid(rig);
  const hip = body.need("pelvis");
  const root = body.find("root");
  const out = { ...motion, pos: motion.pos.slice(), face: undefined };
  const pose = new Pose(rig);
  const still = { ...motion, loop: false };
  const start = sampleMotion(still, 0, pose).getWorldPos(hip);
  const drift = sampleMotion(still, motion.frames - 1, pose).getWorldPos(hip).sub(start).projectOnPlane(UP);
  for (let f = 0; f < motion.frames; f++) {
    sampleMotion(still, f, pose);
    const back = drift.clone().multiplyScalar(-f / Math.max(1, motion.frames - 1));
    const move = root >= 0 ? root : hip;
    pose.setWorldPos(move, pose.getWorldPos(move).add(back));
    writeFrame(out as Motion, f, pose);
  }
  return { ...out, rot: motion.rot, face: motion.face };
}

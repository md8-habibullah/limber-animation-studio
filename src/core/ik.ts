import { Quaternion, Vector3 } from "three";
import type { Pose } from "./pose";

export interface Limb {
  readonly upper: number;
  readonly lower: number;
  readonly end: number;
  /** Which way the elbow or knee bends, in the world, when the limb is straight and has no pole. */
  readonly bend: Vector3;
}

const EPS = 1e-6;

/** The part of `v` at right angles to the unit vector `axis`, as a unit vector; null if there is none. */
function across(v: Vector3, axis: Vector3): Vector3 | null {
  const out = v.clone().addScaledVector(axis, -v.dot(axis));
  const length = out.length();
  return length < 1e-4 ? null : out.divideScalar(length);
}

/**
 * Bends a two-bone limb so its end reaches `target`. The joint in the middle points at `pole`, or
 * keeps the way it bends now. The hand or foot keeps its world turn unless `turn` is given.
 * A target out of reach is approached with the limb straight.
 */
export function solveLimb(pose: Pose, limb: Limb, target: Vector3, pole?: Vector3, turn?: Quaternion): void {
  const { upper, lower, end } = limb;
  const a = pose.getWorldPos(upper);
  const b = pose.getWorldPos(lower);
  const c = pose.getWorldPos(end);
  const endTurn = turn?.clone() ?? pose.getWorldRot(end);

  const upperLength = a.distanceTo(b);
  const lowerLength = b.distanceTo(c);
  const toTarget = target.clone().sub(a);
  const far = toTarget.length();
  if (far < EPS || upperLength < EPS || lowerLength < EPS) return;
  const aim = toTarget.divideScalar(far);
  const reach = Math.min(
    Math.max(far, Math.abs(upperLength - lowerLength) + 1e-5),
    upperLength + lowerLength - 1e-5,
  );

  const oldAim = c.clone().sub(a).normalize();
  const oldSide = across(b.clone().sub(a), oldAim);
  const carry = new Quaternion().setFromUnitVectors(oldAim, aim);
  const side =
    (pole && across(pole.clone().sub(a), aim)) ??
    (oldSide && across(oldSide.clone().applyQuaternion(carry), aim)) ??
    across(limb.bend, aim) ??
    across(new Vector3(0, 0, 1), aim) ??
    across(new Vector3(0, 1, 0), aim)!;

  const cos = (upperLength ** 2 + reach ** 2 - lowerLength ** 2) / (2 * upperLength * reach);
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const newUpper = aim.clone().multiplyScalar(cos).addScaledVector(side, sin).normalize();
  const newB = a.clone().addScaledVector(newUpper, upperLength);
  const newC = a.clone().addScaledVector(aim, reach);

  const oldUpper = b.clone().sub(a).normalize();
  const upperTurn = new Quaternion().setFromUnitVectors(oldUpper, newUpper);
  if (oldSide) {
    // Roll the upper bone about itself so the hinge stays square to the new bend.
    const oldHinge = oldAim.clone().cross(oldSide).applyQuaternion(upperTurn);
    const newHinge = aim.clone().cross(side);
    const roll = Math.atan2(oldHinge.clone().cross(newHinge).dot(newUpper), oldHinge.dot(newHinge));
    upperTurn.premultiply(new Quaternion().setFromAxisAngle(newUpper, roll));
  }
  pose.setWorldRot(upper, pose.getWorldRot(upper).premultiply(upperTurn));

  const oldLower = pose.getWorldPos(end).sub(pose.getWorldPos(lower)).normalize();
  const lowerTurn = new Quaternion().setFromUnitVectors(oldLower, newC.sub(newB).normalize());
  pose.setWorldRot(lower, pose.getWorldRot(lower).premultiply(lowerTurn));
  pose.setWorldRot(end, endTurn);
}

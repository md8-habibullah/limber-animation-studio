import { Matrix4, Quaternion, Vector3 } from "three";
import { FACE } from "../core/face";
import { Humanoid, type Side } from "../core/humanoid";
import { type Motion, restMotion, withFrames } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";
import { fingersOf } from "./weapons";
import { pinFeet } from "./physics";

/*
 * Turns what was seen in a video into movement. What comes in are points on a person for each picture:
 * 33 on the body, 21 on each hand, and the strengths of face shapes. What goes out is an animation on a
 * skeleton. Everything here is measured in metres, with the person's left as +X, up as +Y and toward the camera as +Z.
 */

export interface SeenPerson {
  /** The 33 body points around the middle of the hips, as they lie in the room. */
  readonly room: Float32Array;
  /** The same points in the picture: across and up, both in heights of the picture, from its lower left corner. */
  readonly flat: Float32Array;
  /** How sure it is that each point can be seen, from 0 to 1. */
  readonly sure: Float32Array;
}
export interface SeenFrame {
  readonly body: SeenPerson | null;
  readonly hands: Readonly<Record<Side, Float32Array | null>>;
  readonly face: Float32Array | null;
  /** How the head is turned, when the face could be seen. */
  readonly head: readonly [number, number, number, number] | null;
}
export interface Seen { readonly fps: number; /** Width of the picture in heights. */ readonly wide: number; readonly frames: readonly SeenFrame[] }

export interface ReadSet {
  /** How much trembling is taken out. 1 is usual, 0 leaves everything in. */
  readonly calm: number;
  readonly hands: boolean;
  readonly face: boolean;
  /** Holds planted feet in place. */
  readonly feet: boolean;
  /** Stays on the spot instead of travelling as in the video. */
  readonly spot: boolean;
  /** Turns the whole so that it begins facing forward. */
  readonly front: boolean;
  /** Degrees the camera looked down. */
  readonly tilt: number;
}
export const READ_SET: ReadSet = { calm: 1, hands: true, face: true, feet: true, spot: false, front: true, tilt: 0 };
export interface Doubt { readonly from: number; readonly to: number; readonly what: string }

/** The places of the body points in the list. */
const P = { nose: 0, eye: [2, 5], ear: [7, 8], shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16], pinky: [17, 18], index: [19, 20], hip: [23, 24], knee: [25, 26], ankle: [27, 28], heel: [29, 30], toe: [31, 32] } as const;
const SIDES: readonly Side[] = ["l", "r"];
const at = (list: Float32Array, i: number) => new Vector3().fromArray(list, i * 3);
const middle = (a: Vector3, b: Vector3) => a.clone().add(b).multiplyScalar(0.5);

/** Evens out a line of values: single jumps go first, then trembling. What was not sure counts less, and gaps are bridged. */
export function evenOut(values: Float32Array, wide: number, sure: Float32Array, sigma: number): Float32Array {
  const frames = values.length / wide;
  const calm = new Float32Array(values);
  const near: number[] = [];
  for (let k = 0; k < wide; k++) for (let f = 0; f < frames; f++) {
    near.length = 0;
    for (let g = Math.max(0, f - 2); g <= Math.min(frames - 1, f + 2); g++) if (sure[g]! > 0) near.push(values[g * wide + k]!);
    if (near.length < 3 || !(sure[f]! > 0)) continue;
    near.sort((a, b) => a - b);
    const mid = near[near.length >> 1]!;
    const spread = near.map((v) => Math.abs(v - mid)).sort((a, b) => a - b)[near.length >> 1]!;
    if (Math.abs(values[f * wide + k]! - mid) > 4 * spread + 0.015) calm[f * wide + k] = mid;
  }
  // Where nothing was seen, it goes straight from what was seen before to what was seen after.
  let last = -1;
  for (let f = 0; f <= frames; f++) {
    if (f < frames && !(sure[f]! > 0)) continue;
    for (let g = last + 1; g < f; g++) for (let k = 0; k < wide; k++) {
      const [before, after] = [last < 0 ? f : last, f < frames ? f : last];
      if (after < 0 || before >= frames) continue;
      const [a, b] = [calm[before * wide + k]!, calm[after * wide + k]!];
      calm[g * wide + k] = a + (b - a) * ((g - last) / (f - last));
    }
    last = f;
  }
  const out = new Float32Array(values.length);
  const reach = Math.max(1, Math.ceil(sigma * 3));
  const s = sigma || 1e-3;
  for (let f = 0; f < frames; f++) {
    let all = 0;
    for (let g = Math.max(0, f - reach); g <= Math.min(frames - 1, f + reach); g++) {
      const w = Math.exp(-((g - f) ** 2) / (2 * s * s)) * (sure[g]! > 0 ? sure[g]! ** 2 : 0.04);
      all += w;
      for (let k = 0; k < wide; k++) out[f * wide + k]! += w * calm[g * wide + k]!;
    }
    if (all > 0) for (let k = 0; k < wide; k++) out[f * wide + k]! /= all;
  }
  return out;
}

/** The same for a line that goes on past its ends, such as a way someone walks, so that its ends are not drawn in. */
function evenLine(values: Float32Array, sure: Float32Array, sigma: number): Float32Array {
  const n = values.length;
  const pad = Math.min(n - 1, Math.ceil(sigma * 3));
  const at = (i: number) => i < 0 ? 2 * values[0]! - values[-i]! : i >= n ? 2 * values[n - 1]! - values[2 * n - 2 - i]! : values[i]!;
  const near = (i: number) => sure[i < 0 ? -i : i >= n ? 2 * n - 2 - i : i]!;
  const long = Float32Array.from({ length: n + 2 * pad }, (_, i) => at(i - pad));
  return evenOut(long, 1, Float32Array.from(long, (_, i) => near(i - pad)), sigma).slice(pad, pad + n);
}

const basis = (along: Vector3, across: Vector3): Quaternion => {
  const x = along.clone().normalize();
  const z = x.clone().cross(across);
  if (z.lengthSq() < 1e-9) z.set(-x.y, x.x, 0.01).cross(x).negate();
  z.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x).normalize(), z));
};
/** The turn that brings one pair of directions onto another. */
const turnOf = (along: Vector3, across: Vector3, was: Quaternion) => basis(along, across).multiply(was);
const smooth = (v: number, low: number, high: number) => { const t = Math.min(1, Math.max(0, (v - low) / (high - low))); return t * t * (3 - 2 * t); };
const part = (q: Quaternion, axis: Vector3) => 2 * Math.atan2(new Vector3(q.x, q.y, q.z).dot(axis), q.w);

/** Makes the movement of one person for a skeleton with a person's proportions, such as that of the library. */
export function moveLike(rig: Rig, seen: Seen, set: ReadSet, name: string): { motion: Motion; doubts: Doubt[] } {
  const { fps, frames: raw } = seen;
  const frames = raw.length;
  if (raw.filter((f) => f.body).length < Math.min(3, frames)) throw new Error("No person was found in this part of the video. The whole body has to be seen, from head to feet.");
  const sigma = set.calm * fps * 0.045;

  // Every point becomes one even line through time.
  const room = Array.from({ length: 33 }, () => new Float32Array(frames * 3));
  const flat = Array.from({ length: 33 }, () => new Float32Array(frames * 2));
  const sure = Array.from({ length: 33 }, () => new Float32Array(frames));
  raw.forEach(({ body }, f) => {
    if (!body) return;
    for (let i = 0; i < 33; i++) {
      room[i]!.set(body.room.subarray(i * 3, i * 3 + 3), f * 3);
      flat[i]!.set(body.flat.subarray(i * 2, i * 2 + 2), f * 2);
      sure[i]![f] = 0.05 + 0.95 * body.sure[i]!;
    }
  });
  const points = room.map((r, i) => evenOut(r, 3, sure[i]!, sigma));
  const spots = flat.map((r, i) => evenOut(r, 2, sure[i]!, Math.max(sigma, 0.5)));
  const hands = Object.fromEntries(SIDES.map((s) => {
    const there = new Float32Array(frames);
    const all = new Float32Array(frames * 63);
    raw.forEach((r, f) => { const h = set.hands ? r.hands[s] : null; if (h) { there[f] = 1; all.set(h, f * 63); } });
    return [s, there.some(Boolean) ? { there: evenOut(there.slice(), 1, new Float32Array(frames).fill(1), fps * 0.08), points: evenOut(all, 63, there, Math.max(sigma, 0.5)) } : null];
  })) as Record<Side, { there: Float32Array; points: Float32Array } | null>;
  const headSure = new Float32Array(frames);
  const headTurns = new Float32Array(frames * 4);
  let before: Quaternion | null = null;
  raw.forEach(({ head }, f) => {
    if (!head) return;
    const q = new Quaternion(...head);
    if (before && before.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    before = q;
    headSure[f] = 1;
    q.toArray(headTurns, f * 4);
  });
  const headNear = headSure.some(Boolean) ? { there: evenOut(headSure.slice(), 1, new Float32Array(frames).fill(1), fps * 0.1), turns: evenOut(headTurns, 4, headSure, Math.max(sigma, 0.5)) } : null;

  // The skeleton at rest, seen through the same points.
  const body = new Humanoid(rig);
  const rest = new Pose(rig);
  const where = (part: string) => rest.getWorldPos(body.need(part));
  const restTurn = (bone: number) => rest.getWorldRot(bone);
  const bones = (["l", "r"] as const).map((s) => ({ s, thigh: body.need(`thigh_${s}`), calf: body.need(`calf_${s}`), foot: body.need(`foot_${s}`), toe: body.find(`toe_${s}`), upper: body.need(`upperarm_${s}`), lower: body.need(`lowerarm_${s}`), hand: body.need(`hand_${s}`), fingers: fingersOf(rig, s), middle1: body.find(`middle1_${s}`), index1: body.find(`index1_${s}`), pinky1: body.find(`pinky1_${s}`) }));
  const hipsMid = middle(where("thigh_l"), where("thigh_r"));
  const chestMid = middle(where("upperarm_l"), where("upperarm_r"));
  const torso = chestMid.clone().sub(hipsMid);
  const hipsRest = basis(torso, where("thigh_l").sub(where("thigh_r"))).invert();
  const chestRest = basis(torso, where("upperarm_l").sub(where("upperarm_r"))).invert();
  const pelvis = body.need("pelvis");
  const neck = body.find("neck");
  const head = body.need("head");
  const limbRest = (a: number, b: number, c: number, bend: Vector3) => {
    const [upper, lower] = [rest.getWorldPos(b).sub(rest.getWorldPos(a)), rest.getWorldPos(c).sub(rest.getWorldPos(b))];
    return { upper: basis(upper, upper.clone().cross(bend)).invert(), lower: basis(lower, lower.clone().cross(bend)).invert(), along: upper.normalize(), hinge: upper.clone().cross(bend).normalize() };
  };
  // A bent elbow brings the hand forward, a bent knee takes the foot back.
  const arms = bones.map((b) => limbRest(b.upper, b.lower, b.hand, new Vector3(0, 0, 1)));
  const legs = bones.map((b) => limbRest(b.thigh, b.calf, b.foot, new Vector3(0, 0, -1)));
  const palms = bones.map((b) => (b.middle1 < 0 || b.index1 < 0 || b.pinky1 < 0 ? null : basis(rest.getWorldPos(b.middle1).sub(rest.getWorldPos(b.hand)), rest.getWorldPos(b.index1).sub(rest.getWorldPos(b.pinky1))).invert()));
  const soles = bones.map((b) => { const ahead = b.toe < 0 ? new Vector3(0, 0, 1) : rest.getWorldPos(b.toe).sub(rest.getWorldPos(b.foot)).setY(0); return basis(ahead, new Vector3(1, 0, 0)).invert(); });

  // How much larger the skeleton is than the person as seen.
  const lengths = [[P.hip, P.knee], [P.knee, P.ankle], [P.shoulder, P.elbow]] as const;
  const own = [where("thigh_l").distanceTo(where("calf_l")), where("calf_l").distanceTo(where("foot_l")), where("upperarm_l").distanceTo(where("lowerarm_l"))];
  const ratios = Array.from({ length: frames }, (_, f) => own.reduce((a, b) => a + b, 0) / lengths.reduce((sum, [a, b]) => sum + (at(points[a[0]]!, f).distanceTo(at(points[b[0]]!, f)) + at(points[a[1]]!, f).distanceTo(at(points[b[1]]!, f))) / 2, 0)).filter(Number.isFinite).sort((a, b) => a - b);
  const size = ratios[ratios.length >> 1] ?? 1;

  const level = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (-set.tilt * Math.PI) / 180);
  const look = (i: number, f: number) => at(points[i]!, f).applyQuaternion(level);
  const held: Record<string, Vector3> = {};
  /** The axis an elbow or knee turns about. A straight limb has none of its own, so it keeps the one it had. */
  const hingeOf = (key: string, upper: Vector3, lower: Vector3, usual: Vector3): Vector3 => {
    const cross = upper.clone().normalize().cross(lower.clone().normalize());
    const bent = cross.length();
    const kept = (held[key] ?? usual).clone().multiplyScalar(0.92).addScaledVector(usual, 0.08);
    const out = cross.normalize().multiplyScalar(smooth(bent, 0.12, 0.45)).addScaledVector(kept.normalize(), 1 - smooth(bent, 0.12, 0.45));
    out.addScaledVector(upper, -out.dot(upper) / upper.lengthSq());
    held[key] = (out.lengthSq() < 1e-6 ? usual.clone() : out).normalize();
    return held[key]!;
  };

  const poses: Pose[] = [];
  const low: number[] = [];
  for (let f = 0; f < frames; f++) {
    const pose = new Pose(rig);
    const [hipL, hipR, shoulderL, shoulderR] = [look(P.hip[0], f), look(P.hip[1], f), look(P.shoulder[0], f), look(P.shoulder[1], f)];
    const up = middle(shoulderL, shoulderR).sub(middle(hipL, hipR));
    const hips = turnOf(up, hipL.clone().sub(hipR), hipsRest);
    const chest = turnOf(up, shoulderL.clone().sub(shoulderR), chestRest);
    pose.setWorldRot(pelvis, hips.clone().multiply(restTurn(pelvis)));
    body.spine.forEach((b, i) => pose.setWorldRot(b, hips.clone().slerp(chest, (i + 1) / body.spine.length).multiply(restTurn(b))));
    // The ears and eyes say how the head lies. The face knows it better, when it can be seen.
    const [earL, earR] = [look(P.ear[0], f), look(P.ear[1], f)];
    const ahead = middle(look(P.eye[0], f), look(P.eye[1], f)).sub(middle(earL, earR));
    const side = earL.clone().sub(earR);
    let turned = side.lengthSq() < 1e-6 || ahead.lengthSq() < 1e-6 ? chest.clone() : basis(ahead, side).multiply(basis(new Vector3(0, 0.02, 1), new Vector3(1, 0, 0)).invert());
    if (headNear && headNear.there[f]! > 0.01) turned = turned.slerp(level.clone().multiply(new Quaternion().fromArray(headNear.turns, f * 4).normalize()), Math.min(1, headNear.there[f]! * 1.2));
    // A neck turns no further than this.
    const far = chest.angleTo(turned);
    if (far > 1.35) turned = chest.clone().slerp(turned, 1.35 / far);
    if (neck >= 0) pose.setWorldRot(neck, chest.clone().slerp(turned, 0.4).multiply(restTurn(neck)));
    pose.setWorldRot(head, turned.clone().multiply(restTurn(head)));

    bones.forEach((b, n) => {
      const [arm, leg] = [arms[n]!, legs[n]!];
      const [elbow, wrist] = [look(P.elbow[n]!, f), look(P.wrist[n]!, f)];
      const upper = elbow.clone().sub(n ? shoulderR : shoulderL);
      const lower = wrist.clone().sub(elbow);
      const carry = new Quaternion().setFromUnitVectors(arm.along.clone().applyQuaternion(chest), upper.clone().normalize());
      const hinge = hingeOf(`arm ${b.s}`, upper, lower, arm.hinge.clone().applyQuaternion(chest).applyQuaternion(carry));
      const upperTurn = turnOf(upper, hinge, arm.upper);
      let lowerTurn = turnOf(lower, hinge, arm.lower);
      // The hand turns the forearm with it, half as far.
      const seenHand = hands[b.s];
      const close = seenHand ? Math.min(1, seenHand.there[f]! * 1.15) : 0;
      let palm = lowerTurn.clone();
      const rough = turnOf(middle(look(P.pinky[n]!, f), look(P.index[n]!, f)).sub(wrist), look(P.index[n]!, f).sub(look(P.pinky[n]!, f)), palms[n] ?? new Quaternion());
      if (palms[n]) {
        palm.slerp(rough, 0.45);
        if (close > 0.01) {
          const p = (i: number) => new Vector3().fromArray(seenHand!.points, f * 63 + i * 3).applyQuaternion(level);
          palm.slerp(turnOf(p(9).sub(p(0)), p(5).sub(p(17)), palms[n]!), close);
        }
        const axis = lower.clone().normalize();
        const twist = part(palm.clone().multiply(lowerTurn.clone().invert()), axis);
        const wrap = twist > Math.PI ? twist - 2 * Math.PI : twist < -Math.PI ? twist + 2 * Math.PI : twist;
        lowerTurn = new Quaternion().setFromAxisAngle(axis, Math.min(1.4, Math.max(-1.4, wrap)) * 0.55).multiply(lowerTurn);
        const bent = lowerTurn.angleTo(palm);
        if (bent > 1.3) palm = lowerTurn.clone().slerp(palm, 1.3 / bent);
      }
      pose.setWorldRot(b.upper, upperTurn.multiply(restTurn(b.upper)));
      pose.setWorldRot(b.lower, lowerTurn.multiply(restTurn(b.lower)));
      pose.setWorldRot(b.hand, palm.multiply(restTurn(b.hand)));
      if (close > 0.01) {
        const p = (i: number) => new Vector3().fromArray(seenHand!.points, f * 63 + i * 3);
        const bend = (i: number, j: number, k: number) => p(j).sub(p(i)).angleTo(p(k).sub(p(j)));
        const FULL = [1.25, 1.45, 0.8];
        const count: Record<number, number> = {};
        for (const { finger, bone, at: closed } of b.fingers) {
          const joint = (count[finger] = (count[finger] ?? -1) + 1);
          const base = 1 + finger * 4;
          const amount = finger === 0 ? bend(1 + joint, 2 + joint, 3 + joint) / 0.9 : joint === 0 ? (bend(0, base, base + 1) - 0.12) / FULL[0]! : bend(base + joint - 1, base + joint, base + joint + 1) / FULL[joint]!;
          closed(Math.min(1.1, Math.max(-0.1, amount)) * close + 0.12 * (1 - close)).toArray(pose.rot, bone * 4);
        }
      } else for (const { bone, at: closed } of b.fingers) closed(0.12).toArray(pose.rot, bone * 4);

      const [knee, ankle] = [look(P.knee[n]!, f), look(P.ankle[n]!, f)];
      const thigh = knee.clone().sub(n ? hipR : hipL);
      const shin = ankle.clone().sub(knee);
      const sole = look(P.toe[n]!, f).sub(look(P.heel[n]!, f));
      const byFoot = sole.clone().cross(shin);
      const swing = new Quaternion().setFromUnitVectors(leg.along.clone().applyQuaternion(hips), thigh.clone().normalize());
      const byHips = leg.hinge.clone().applyQuaternion(hips).applyQuaternion(swing);
      const usual = byFoot.lengthSq() > 1e-6 ? byHips.clone().addScaledVector(byFoot.normalize(), 0.6).normalize() : byHips;
      const bendAxis = hingeOf(`leg ${b.s}`, thigh, shin, usual);
      const shinTurn = turnOf(shin, bendAxis, leg.lower);
      pose.setWorldRot(b.thigh, turnOf(thigh, bendAxis, leg.upper).multiply(restTurn(b.thigh)));
      pose.setWorldRot(b.calf, shinTurn.clone().multiply(restTurn(b.calf)));
      let foot = sole.lengthSq() > 1e-6 ? turnOf(sole, bendAxis, soles[n]!) : shinTurn.clone();
      const off = shinTurn.angleTo(foot);
      if (off > 1.2) foot = shinTurn.clone().slerp(foot, 1.2 / off);
      pose.setWorldRot(b.foot, foot.multiply(restTurn(b.foot)));
    });
    pose.update();
    // How far the lowest sole is under the hips, so that it can stand on the floor.
    const height = (bone: number) => pose.getWorldPos(bone).y - rest.getWorldPos(bone).y;
    low.push(Math.min(...bones.flatMap((b) => [height(b.foot), ...(b.toe < 0 ? [] : [height(b.toe)])])));
    if (set.face && raw[f]!.face) pose.face.set(raw[f]!.face!);
    poses.push(pose);
  }

  // Where the person goes in the room, from where they are in the picture and how large they seem.
  const scale = new Float32Array(frames);
  const place = new Float32Array(frames * 2);
  const steady = [...P.shoulder, ...P.hip, ...P.knee, ...P.ankle];
  for (let f = 0; f < frames; f++) {
    let [mx, my, ix, iy] = [0, 0, 0, 0];
    for (const i of steady) { mx += points[i]![f * 3]!; my += points[i]![f * 3 + 1]!; ix += spots[i]![f * 2]!; iy += spots[i]![f * 2 + 1]!; }
    [mx, my, ix, iy] = [mx, my, ix, iy].map((v) => v / steady.length) as [number, number, number, number];
    let [with_, all] = [0, 1e-9];
    for (const i of steady) {
      const [x, y] = [points[i]![f * 3]! - mx, points[i]![f * 3 + 1]! - my];
      with_ += x * (spots[i]![f * 2]! - ix) + y * (spots[i]![f * 2 + 1]! - iy);
      all += x * x + y * y;
    }
    scale[f] = Math.max(0.02, with_ / all);
    place.set([ix - scale[f]! * mx, iy - scale[f]! * my], f * 2);
  }
  const seenAt = Float32Array.from(raw, (r) => (r.body ? 1 : 0));
  const calmScale = evenLine(scale, seenAt, fps * 0.3);
  const across = Float32Array.from({ length: frames }, (_, f) => ((place[f * 2]! - seen.wide / 2) / calmScale[f]!) * size);
  const upward = Float32Array.from({ length: frames }, (_, f) => (place[f * 2 + 1]! / calmScale[f]!) * size);
  // A lens like that of a phone. Another one only changes how far they come nearer.
  const away = Float32Array.from({ length: frames }, (_, f) => (1.2 / calmScale[f]!) * size);
  const all = new Float32Array(frames).fill(1);
  const [x, z] = [evenLine(across, all, Math.max(sigma, 0.8)), evenLine(away, all, fps * 0.25)];
  // Both feet off the floor: the soles seem higher in the picture than they are around that moment.
  const soleSeen = upward.map((v, f) => v + low[f]!);
  const reach = Math.round(fps * 0.8);
  const floor = soleSeen.map((_, f) => { const near = [...soleSeen.subarray(Math.max(0, f - reach), f + reach + 1)].sort((a, b) => a - b); return near[Math.floor(near.length * 0.2)]!; });
  const evenFloor = evenOut(Float32Array.from(floor), 1, all, fps * 0.2);
  const air = evenOut(Float32Array.from(soleSeen, (v, f) => { const h = v - evenFloor[f]!; return h > 0.09 ? h : 0; }), 1, all, 1);

  const heading = (pose: Pose) => { const q = pose.getWorldRot(pelvis).multiply(restTurn(pelvis).invert()); const v = new Vector3(0, 0, 1).applyQuaternion(q); return Math.atan2(v.x, v.z); };
  let turn = 0;
  if (set.front) {
    const first = poses.slice(0, Math.max(1, Math.round(fps * 0.4))).map(heading);
    turn = -Math.atan2(first.reduce((s, a) => s + Math.sin(a), 0), first.reduce((s, a) => s + Math.cos(a), 0));
  }
  const spin = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn);
  poses.forEach((pose, f) => {
    pose.setWorldRot(pelvis, pose.getWorldRot(pelvis).premultiply(spin));
    const go = set.spot ? new Vector3() : new Vector3(x[f]! - x[0]!, 0, -(z[f]! - z[0]!)).applyQuaternion(spin);
    const standing = rest.getWorldPos(pelvis);
    pose.setWorldPos(pelvis, new Vector3(standing.x + go.x, pose.getWorldPos(pelvis).y - low[f]! + air[f]!, standing.z + go.z));
    pose.update();
  });

  let motion = withFrames(restMotion(rig, name, frames, fps), poses);
  if (motion.face) (motion as { face?: Float32Array }).face = evenOut(motion.face, FACE.length, Float32Array.from(raw, (r) => (r.face ? 1 : 0)), Math.max(0.4, sigma * 0.5)).map((v) => Math.min(1, Math.max(0, v)));
  if (set.feet) motion = pinFeet(rig, motion);
  return { motion, doubts: doubtsOf(raw, fps) };
}

const LIMBS = [["The left arm", [13, 15]], ["The right arm", [14, 16]], ["The left leg", [25, 27]], ["The right leg", [26, 28]]] as const;
/** The stretches where something could not be seen well, so a person knows where to look. */
export function doubtsOf(frames: readonly SeenFrame[], fps: number): Doubt[] {
  const out: Doubt[] = [];
  const add = (what: string, bad: (f: SeenFrame) => boolean) => {
    let from = -1;
    for (let f = 0; f <= frames.length; f++) {
      const now = f < frames.length && bad(frames[f]!);
      if (now && from < 0) from = f;
      // A moment or two is bridged without anyone noticing.
      if (!now && from >= 0) { if (f - from >= Math.max(3, fps * 0.12)) out.push({ from, to: f - 1, what }); from = -1; }
    }
  };
  add("Nobody was found", (f) => !f.body);
  for (const [name, points] of LIMBS) add(`${name} was hidden`, (f) => Boolean(f.body) && points.some((i) => f.body!.sure[i]! < 0.45));
  return out.sort((a, b) => a.from - b.from);
}

/** What was not sure in an animation that came from a video. The timeline shows it. */
export const doubtsIn = new WeakMap<Motion, readonly Doubt[]>();

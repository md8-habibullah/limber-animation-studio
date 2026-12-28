import { Quaternion, Vector3 } from "three";
import { standing } from "../core/blend";
import { Humanoid, type Side } from "../core/humanoid";
import { type Limb, solveLimb } from "../core/ik";
import { type Motion, sampleMotion, writeFrame } from "../core/motion";
import { Pose } from "../core/pose";
import type { Rig } from "../core/rig";

/*
 * Passes that give a finished animation weight. Each takes a motion and returns a new one, changes
 * nothing at strength 0, and keeps a looping motion joined at its ends.
 */

type Standing = ReturnType<typeof standing>;
const UP = new Vector3(0, 1, 0);
const GRAVITY = 9.81;
const SIDES: readonly Side[] = ["l", "r"];
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

const copyOf = (m: Motion): Motion => ({ ...m, pos: m.pos.slice(), rot: m.rot.slice(), ...(m.face && { face: m.face.slice() }) });
const readFrame = (m: Motion, f: number, pose: Pose) => sampleMotion({ ...m, loop: false }, f, pose);

/** For a loop the last frame repeats the first, so neighbours wrap over `frames - 1`. */
function neighbour(m: Motion, f: number): number {
  const last = m.frames - 1;
  if (m.loop && last > 0) return ((f % last) + last) % last;
  return clamp(f, 0, last);
}

function bell(sigma: number): number[] {
  const reach = Math.ceil(sigma * 3);
  const raw = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / sigma) ** 2));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((v) => v / sum);
}

function smoothValues(m: Motion, values: ArrayLike<number>, sigma: number): number[] {
  if (sigma <= 0.05) return Array.from(values);
  const w = bell(sigma);
  const reach = (w.length - 1) / 2;
  return Array.from({ length: m.frames }, (_, f) => w.reduce((sum, k, i) => sum + k * values[neighbour(m, f + i - reach)]!, 0));
}

/** Spreads the gap between a loop's last and first frames over its whole length. Travel is left alone. */
export function closeLoop(rig: Rig, motion: Motion): Motion {
  const out = { ...copyOf(motion), loop: true };
  const last = motion.frames - 1;
  if (last < 1) return out;
  const root = new Humanoid(rig).find("root");
  const a = new Quaternion();
  const none = new Quaternion();
  for (let b = 0; b < motion.bones; b++) {
    if (b === root) continue;
    const gap = new Quaternion().fromArray(motion.rot, (last * motion.bones + b) * 4).invert()
      .multiply(a.fromArray(motion.rot, b * 4));
    for (let f = 1; f <= last; f++) {
      const at = f * motion.bones + b;
      a.fromArray(motion.rot, at * 4).multiply(none.identity().slerp(gap, f / last)).normalize().toArray(out.rot, at * 4);
      for (let k = 0; k < 3; k++)
        out.pos[at * 3 + k]! += ((motion.pos[b * 3 + k]! - motion.pos[(last * motion.bones + b) * 3 + k]!) * f) / last;
    }
  }
  return out;
}

/** Evens out jitter in how the joints turn. */
export function smoothTurns(motion: Motion, strength: number): Motion {
  const sigma = clamp(strength, 0, 1) * 3;
  if (sigma <= 0.05) return copyOf(motion);
  const out = copyOf(motion);
  const w = bell(sigma);
  const reach = (w.length - 1) / 2;
  const q = new Quaternion();
  for (let b = 0; b < motion.bones; b++)
    for (let f = 0; f < motion.frames; f++) {
      const mid = (f * motion.bones + b) * 4;
      const sum = [0, 0, 0, 0];
      w.forEach((k, i) => {
        const at = (neighbour(motion, f + i - reach) * motion.bones + b) * 4;
        let dot = 0;
        for (let c = 0; c < 4; c++) dot += motion.rot[mid + c]! * motion.rot[at + c]!;
        for (let c = 0; c < 4; c++) sum[c]! += k * (dot < 0 ? -1 : 1) * motion.rot[at + c]!;
      });
      q.fromArray(sum).normalize().toArray(out.rot, mid);
    }
  return out;
}

function toTurnVector(q: Quaternion): Vector3 {
  const s = q.w < 0 ? -1 : 1;
  const v = new Vector3(q.x * s, q.y * s, q.z * s);
  const len = v.length();
  return len < 1e-9 ? v.multiplyScalar(2) : v.multiplyScalar((2 * Math.atan2(len, q.w * s)) / len);
}

/** Lets the upper body drag behind the hips and swing past before it settles. */
export function followThrough(rig: Rig, motion: Motion, strength: number): Motion {
  const amount = clamp(strength, 0, 1);
  const out = copyOf(motion);
  if (amount === 0 || motion.frames < 2) return out;
  const body = new Humanoid(rig);
  const bones = [
    ...body.spine, body.find("neck"), body.find("head"),
    ...SIDES.flatMap((s) => ["clavicle", "upperarm", "lowerarm", "hand"].map((p) => body.find(`${p}_${s}`))),
  ].filter((b) => b >= 0).sort((a, b) => a - b);

  const hertz = 12 * (2.5 / 12) ** amount;
  const pull = (2 * Math.PI * hertz) ** 2;
  const drag = 2 * 0.55 * Math.sqrt(pull);
  const mix = Math.min(1, amount * 3);
  const steps = 8;
  const dt = 1 / motion.fps / steps;

  const pose = new Pose(rig);
  readFrame(motion, 0, pose);
  const now = bones.map((b) => pose.getWorldRot(b));
  const spin = bones.map(() => new Vector3());
  const before = now.map((q) => q.clone());
  const last = motion.frames - 1;
  // A loop is run round until its swing repeats, and the final time round is kept.
  const start = motion.loop ? -last * Math.max(2, Math.ceil(motion.fps / last)) : 0;
  for (let f = start; f <= last; f++) {
    readFrame(motion, neighbour(motion, f), pose);
    const goals = bones.map((b) => pose.getWorldRot(b));
    if (f > start)
      for (let s = 1; s <= steps; s++)
        goals.forEach((goal, i) => {
          const aim = before[i]!.clone().slerp(goal, s / steps);
          const gap = toTurnVector(aim.multiply(now[i]!.clone().invert()));
          spin[i]!.addScaledVector(gap, pull * dt).multiplyScalar(1 / (1 + drag * dt));
          const angle = spin[i]!.length() * dt;
          if (angle > 1e-12)
            now[i]!.premultiply(new Quaternion().setFromAxisAngle(spin[i]!.clone().normalize(), angle)).normalize();
        });
    goals.forEach((g, i) => before[i]!.copy(g));
    if (f < 0) continue;
    bones.forEach((b, i) => pose.setWorldRot(b, goals[i]!.clone().slerp(now[i]!, mix)));
    writeFrame(out, f, pose);
  }
  return out;
}

export interface Contact {
  readonly side: Side;
  /** A front foot of an animal. */
  readonly front: boolean;
  readonly from: number;
  readonly to: number;
}

/** Height a foot may rise from its rest height and still count as on the floor, as a part of hip height. */
const ON_FLOOR = 0.047;

/** With the hips lower than this part of their height, someone lies or sits on the floor. The feet carry nothing then. */
export const LYING = 0.4;

/** The limbs a body stands on: two legs, or four. */
function standsOn(body: Humanoid): { side: Side; front: boolean; limb: Limb; toe: number }[] {
  const { rig } = body;
  const under = (bone: number) => rig.bones.findIndex((b) => b.parent === bone);
  return (body.fourLegged ? [false, true] : [false]).flatMap((front) => SIDES.map((side) => {
    const limb = front ? body.arm(side) : body.leg(side);
    const toe = front ? under(limb.end) : body.find(`toe_${side}`);
    return { side, front, limb, toe: toe >= 0 ? toe : limb.end };
  }));
}

function footTracks(rig: Rig, motion: Motion) {
  const body = new Humanoid(rig);
  const pose = new Pose(rig);
  const feet = standsOn(body);
  const tall = pose.getWorldPos(body.need("pelvis")).y;
  const [near, wide] = [ON_FLOOR * tall, SAME_PLACE * tall];
  const rest = feet.map((f) => pose.getWorldPos(f.toe).y);
  const paths = feet.map(() => [] as Vector3[]);
  const lift = feet.map(() => [] as number[]);
  const lying: boolean[] = [];
  for (let f = 0; f < motion.frames; f++) {
    readFrame(motion, f, pose);
    lying.push(pose.getWorldPos(body.need("pelvis")).y < LYING * tall);
    feet.forEach((foot, i) => {
      paths[i]!.push(pose.getWorldPos(foot.toe));
      lift[i]!.push(pose.getWorldPos(foot.toe).y - rest[i]!);
    });
  }
  return { feet, paths, lift, lying, near, wide };
}

const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;

/** A foot that is still, then moves for this long, then is still again without leaving the floor or its place has not taken a step. */
const ONE_STEP = 0.1;
/** Further than this it has: the quick low step of a lunge. A part of hip height. */
const SAME_PLACE = 0.12;
/** A foot that goes this little way in this many seconds, flat on the floor, has slipped. A step lifts it. */
const SLIP = { way: 0.16, time: 0.25, lift: 0.5 };

function readContacts(rig: Rig, motion: Motion, treadmill: boolean) {
  const tracks = footTracks(rig, motion);
  const { feet, paths, lift, lying, near, wide } = tracks;
  const hip = new Humanoid(rig).need("pelvis");
  const [first, last] = [0, motion.frames - 1].map((f) => readFrame(motion, f, new Pose(rig)).getWorldPos(hip).setY(0)) as [Vector3, Vector3];
  const travel = motion.frames > 1 ? (first.distanceTo(last) * motion.fps) / (motion.frames - 1) : 0;
  /** Speed of each foot from one frame to the next, and whether it was down at both. */
  const steps = paths.map((path, i) => path.slice(1).map((p, f) => ({
    speed: p.clone().sub(path[f]!).multiplyScalar(motion.fps), low: Math.max(lift[i]![f]!, lift[i]![f + 1]!),
  })));
  const floor = new Vector3();
  if (treadmill && motion.loop && travel < 0.1) {
    const low = steps.flatMap((s) => s.filter((k) => k.low < near / 4).map((k) => k.speed));
    floor.set(middle(low.map((v) => v.x)), 0, middle(low.map((v) => v.z)));
    if (floor.length() < 0.25) floor.set(0, 0, 0);
  }
  const slowerThan = 0.25 + 0.25 * Math.max(travel, floor.length());
  const gap = Math.max(1, Math.round(ONE_STEP * motion.fps));
  const contacts = feet.flatMap(({ side, front }, i) => {
    const holds = steps[i]!.map((k, f) => k.low < near && k.speed.distanceTo(floor) < slowerThan && !lying[f] && !lying[f + 1]);
    const still = paths[i]!.map((_, f) => Boolean(holds[f] || holds[f - 1]) || (motion.frames === 1 && lift[i]![f]! < near && !lying[f]));
    const spans: Contact[] = [];
    let from = -1;
    const apart = (a: number, b: number) => paths[i]![b]!.clone().sub(paths[i]![a]!).addScaledVector(floor, -(b - a) / motion.fps).setY(0).length();
    for (let f = 0; f <= still.length; f++) {
      // It can stand on one frame and stand elsewhere on the next.
      if (from >= 0 && (!still[f] || (!holds[f - 1] && f - 1 > from && apart(f - 1, f) >= wide))) {
        if (f - from >= Math.min(3, Math.max(2, Math.floor(motion.frames / 6)))) {
          const before = spans.at(-1);
          const same = before && from - before.to - 1 <= gap && lift[i]!.slice(before.to, from).every((v) => v < near)
            && apart(before.to, from) < wide;
          if (same) spans[spans.length - 1] = { ...before, to: f - 1 };
          else spans.push({ side, front, from, to: f - 1 });
        }
        from = -1;
      }
      if (still[f] && from < 0) from = f;
    }
    return spans;
  });
  return { ...tracks, contacts, floor, gap };
}

/**
 * The stretches where a foot is on the floor and still. A planted foot rolls faster the faster the
 * body travels, so a run is allowed more movement than a walk. With `treadmill`, a loop that plays
 * on the spot is read as if the floor moved under it.
 */
export function findContacts(rig: Rig, motion: Motion, treadmill = false): Contact[] {
  return readContacts(rig, motion, treadmill).contacts;
}

/**
 * Holds each planted foot in one place, easing in and out, and lifts feet that sink into the floor.
 * A loop is treated as if it went on for ever, so a step that runs over its end keeps one place too,
 * and in a walk on the spot the feet go back evenly with the floor.
 */
export function pinFeet(rig: Rig, motion: Motion, ease = 4): Motion {
  const { feet, paths, lift, contacts, floor, gap, near } = readContacts(rig, motion, true);
  const last = motion.frames - 1;
  const body = new Humanoid(rig);
  const tall = new Pose(rig).getWorldPos(body.need("pelvis")).y;
  const round = motion.loop && last > 1 ? [0, last].map((f) => standing(body, readFrame(motion, f, new Pose(rig)))) as [Standing, Standing] : null;
  /** Where a point of this time round is some times round later, or earlier. */
  const moved = (p: Vector3, later: number) => {
    const out = p.clone();
    if (!round) return out;
    const [a, b] = later > 0 ? round : [round[1], round[0]];
    for (let n = Math.abs(later); n > 0; n--) out.sub(a.place).applyAxisAngle(UP, b.yaw - a.yaw).add(b.place);
    return out;
  };
  const shift = feet.map(() => Array.from({ length: motion.frames }, () => new Vector3()));
  feet.forEach(({ side, front }, i) => {
    const at = (f: number) => {
      const times = f >= 0 && f <= last ? 0 : Math.floor(f / last);
      return moved(paths[i]![f - times * last]!, times).addScaledVector(floor, -f / motion.fps);
    };
    const middleOf = (from: number, to: number) => {
      const spot = new Vector3();
      for (let f = from; f <= to; f++) spot.add(at(f));
      return spot.divideScalar(to - from + 1);
    };
    let spans: (readonly [from: number, to: number])[] = [];
    let first: Vector3 | null = null;
    for (const { from, to } of contacts.filter((c) => c.side === side && c.front === front)) {
      const [before, spot] = [spans.at(-1), middleOf(from, to)];
      const slipped = before && first && from - before[1] <= SLIP.time * motion.fps && spot.clone().sub(first).setY(0).length() < SLIP.way * tall
        && lift[i]!.slice(before[1], from).every((v) => v < SLIP.lift * near);
      if (slipped) spans[spans.length - 1] = [before[0], to];
      else { spans.push([from, to]); first = spot; }
    }
    if (round && spans.length) {
      const [head, tail] = [spans[0]!, spans.at(-1)!];
      const over = last - tail[1] + head[0] <= gap;
      if (head !== tail && over) spans = [...spans.slice(1, -1), [tail[0], last + head[1]]];
      if (head !== tail || !over) spans = spans.flatMap(([a, b]) => [-last, 0, last].map((by) => [a + by, b + by] as const));
    }
    const heaviest = new Float64Array(motion.frames);
    for (const [n, [from, to]] of spans.entries()) {
      if (to + ease < 0 || from - ease > last) continue;
      const spot = middleOf(from, to);
      // A short hop between two stands keeps its height: easing over all of it would drag the foot along the floor.
      const room = (free: number | undefined) => Math.min(ease, Math.max(0, Math.floor(((free ?? Infinity) - 2) / 2)));
      const [before, after] = [room(n ? from - spans[n - 1]![1] : undefined), room(spans[n + 1] && spans[n + 1]![0] - to)];
      for (let f = Math.max(0, from - before); f <= Math.min(last, to + after); f++) {
        const away = f < from ? from - f : f > to ? f - to : 0;
        const t = 1 - away / ((f < from ? before : after) + 1);
        const w = t * t * (3 - 2 * t);
        if (w <= heaviest[f]!) continue;
        heaviest[f] = w;
        shift[i]![f]!.copy(spot).sub(at(f)).multiplyScalar(w);
      }
    }
    // Someone who swims has the floor somewhere above the feet.
    if (Math.min(...lift[i]!) > -tall / 2) for (let f = 0; f < motion.frames; f++) shift[i]![f]!.y = Math.max(shift[i]![f]!.y, -lift[i]![f]!);
  });
  const out = copyOf(motion);
  const pose = new Pose(rig);
  for (let f = 0; f < motion.frames; f++) {
    readFrame(motion, f, pose);
    feet.forEach(({ limb }, i) => {
      if (shift[i]![f]!.lengthSq() > 1e-12) solveLimb(pose, limb, pose.getWorldPos(limb.end).add(shift[i]![f]!));
    });
    writeFrame(out, f, pose);
  }
  return out;
}

/** Moves the hips and bends the legs so both feet stay where they were. */
function moveHips(rig: Rig, motion: Motion, rise: readonly number[], keepFeet: (f: number) => boolean): Motion {
  const body = new Humanoid(rig);
  const hip = body.need("pelvis");
  const stands = standsOn(body);
  const out = copyOf(motion);
  const pose = new Pose(rig);
  for (let f = 0; f < motion.frames; f++) {
    readFrame(motion, f, pose);
    const feet = stands.map((s) => pose.getWorldPos(s.limb.end));
    pose.setWorldPos(hip, pose.getWorldPos(hip).add(new Vector3(0, rise[f]!, 0)));
    if (keepFeet(f)) stands.forEach((s, i) => solveLimb(pose, s.limb, feet[i]!));
    writeFrame(out, f, pose);
  }
  return out;
}

const hipHeights = (rig: Rig, motion: Motion): number[] => {
  const hip = new Humanoid(rig).need("pelvis");
  const pose = new Pose(rig);
  return Array.from({ length: motion.frames }, (_, f) => readFrame(motion, f, pose).getWorldPos(hip).y);
};

/** How much each frame is held up by the floor: 1 standing, 0 in the air, eased between. */
function grounded(rig: Rig, motion: Motion): number[] {
  const { lift, near } = footTracks(rig, motion);
  return lift[0]!.map((_, f) => (Math.min(...lift.map((l) => l[f]!)) < near ? 1 : 0));
}

/** Makes a body heavier or lighter than the 75 kg it was animated at, through the hips and knees. */
export function setWeight(rig: Rig, motion: Motion, kilograms: number): Motion {
  const heavy = clamp((kilograms - 75) / 75, -0.6, 1);
  if (heavy === 0) return copyOf(motion);
  const y = hipHeights(rig, motion);
  const mean = y.reduce((a, b) => a + b, 0) / y.length;
  const slow = smoothValues(motion, y, Math.max(0, heavy) * 1.5);
  const floor = smoothValues(motion, grounded(rig, motion), 1.5);
  const sink = 0.035 * mean * heavy;
  const rise = y.map((v, f) => (mean + (slow[f]! - mean) * (1 + 0.35 * heavy) - Math.max(sink, 0) - v) * floor[f]!);
  return moveHips(rig, motion, rise, () => true);
}

/** Gives jumps the path gravity would: the time in the air is kept and sets the height. */
export function fitJumps(rig: Rig, motion: Motion, strength: number): Motion {
  const amount = clamp(strength, 0, 1);
  const y = hipHeights(rig, motion);
  const floor = grounded(rig, motion);
  const rise = y.map(() => 0);
  for (let f = 1; f < motion.frames; f++) {
    if (floor[f] || !floor[f - 1]) continue;
    const from = f - 1;
    let to = f;
    while (to < motion.frames && !floor[to]) to++;
    if (to >= motion.frames) break;
    const time = (to - from) / motion.fps;
    for (let k = from + 1; k < to; k++) {
      const t = (k - from) / motion.fps;
      const arc = y[from]! + ((y[to]! - y[from]!) * t) / time + 0.5 * GRAVITY * t * (time - t);
      rise[k] = (arc - y[k]!) * amount;
    }
    f = to;
  }
  return moveHips(rig, motion, rise, (f) => floor[f] === 1);
}

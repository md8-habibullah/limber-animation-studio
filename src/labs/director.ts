import { Vector3 } from "three";
import { mixPoses, moveBody, standing } from "../core/blend";
import { Humanoid } from "../core/humanoid";
import { type Motion, sampleMotion, secondsOf } from "../core/motion";
import { Pose } from "../core/pose";
import { inPlace } from "../core/retarget";
import type { Rig } from "../core/rig";

export interface Steer {
  /** Way to go over the floor, in the world. Zero stands still. */
  readonly x: number;
  readonly z: number;
  readonly run: boolean;
}
interface Gait {
  readonly motion: Motion;
  readonly seconds: number;
  /** Speed the animation was made for, in metres a second. */
  readonly speed: number;
  /** Where in the animation the left foot is furthest forward, 0 to 1. Lines the steps of two gaits up. */
  readonly start: number;
}

const TURN_SPEED = 7;
const SPEED_UP = 5;
const SLOW_DOWN = 7;
const ELBOW_ROOM = 0.6;
const near = (from: number, to: number, by: number) => (Math.abs(to - from) <= by ? to : from + Math.sign(to - from) * by);
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

function gaitOf(rig: Rig, motion: Motion): Gait {
  const body = new Humanoid(rig);
  const pose = new Pose(rig);
  const spot = inPlace(rig, motion);
  const [first, last] = [0, motion.frames - 1].map((f) => standing(body, sampleMotion({ ...motion, loop: false }, f, pose)).place);
  let [best, start] = [-Infinity, 0];
  for (let f = 0; f < motion.frames - 1; f++) {
    sampleMotion(spot, f, pose);
    const ahead = pose.getWorldPos(body.need("foot_l")).z - pose.getWorldPos(body.need("pelvis")).z;
    if (ahead > best) [best, start] = [ahead, f / (motion.frames - 1)];
  }
  return { motion: spot, seconds: secondsOf(motion), speed: first!.distanceTo(last!) / secondsOf(motion), start };
}

/** Walks a character about live, one frame at a time, from which way the player steers. */
export class Director {
  readonly pose: Pose;
  readonly place = new Vector3();
  yaw = 0;
  private speed = 0;
  private stride = 0;
  private breath = 0;
  private readonly body: Humanoid;
  private readonly gaits: readonly Gait[];
  private act: { motion: Motion; frame: number; from: { place: Vector3; yaw: number }; begin: { place: Vector3; yaw: number }; enter: Pose } | null = null;

  constructor(private readonly rig: Rig, private readonly idle: Motion, walk: Motion, run: Motion, readonly fps = 30) {
    this.body = new Humanoid(rig);
    this.pose = new Pose(rig);
    this.gaits = [walk, run].map((m) => gaitOf(rig, m));
    this.step({ x: 0, z: 0, run: false });
  }

  get acting(): boolean { return this.act !== null; }
  get topSpeed(): number { return this.gaits[1]!.speed; }

  /** Starts a one-off move, such as a jump, from where he stands. It is ignored while one is playing. */
  perform(motion: Motion): void {
    if (this.act) return;
    const begin = standing(this.body, sampleMotion({ ...motion, loop: false }, 0, new Pose(this.rig)));
    this.act = { motion, frame: 0, from: { place: this.place.clone(), yaw: this.yaw }, begin, enter: new Pose(this.rig).copy(this.pose) };
  }

  /** Moves on one frame. `others` are places he may not walk through. */
  step(steer: Steer, others: readonly Vector3[] = []): Pose {
    const dt = 1 / this.fps;
    const wanted = Math.hypot(steer.x, steer.z) > 0.1;
    const goal = wanted && !this.act ? this.gaits[steer.run ? 1 : 0]!.speed : 0;
    this.speed = near(this.speed, goal, (goal > this.speed ? SPEED_UP : SLOW_DOWN) * dt);
    if (wanted && !this.act) this.yaw += near(0, turnTo(this.yaw, Math.atan2(steer.x, steer.z)), TURN_SPEED * dt);
    if (!this.act) {
      this.place.x += Math.sin(this.yaw) * this.speed * dt;
      this.place.z += Math.cos(this.yaw) * this.speed * dt;
      this.keepClear(others);
    }
    this.walk(this.pose, dt);
    if (this.act) this.playAct();
    return this.pose;
  }

  private keepClear(others: readonly Vector3[]): void {
    for (const other of others) {
      const away = this.place.clone().sub(other).setY(0);
      const gap = away.length();
      if (gap >= ELBOW_ROOM) continue;
      if (gap < 1e-4) away.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).negate();
      this.place.copy(other).setY(0).addScaledVector(away.normalize(), ELBOW_ROOM);
    }
  }

  private walk(out: Pose, dt: number): void {
    const [slow, fast] = this.gaits as [Gait, Gait];
    const mix = Math.min(Math.max((this.speed - slow.speed) / (fast.speed - slow.speed), 0), 1);
    const moving = Math.min(this.speed / slow.speed, 1);
    this.stride = (this.stride + (dt * Math.max(moving, 0.4)) / (slow.seconds + (fast.seconds - slow.seconds) * mix)) % 1;
    this.breath += dt;
    const at = (g: Gait, to: Pose) => sampleMotion(g.motion, (this.stride + g.start) * (g.motion.frames - 1), to);
    const step = mixPoses(at(slow, new Pose(this.rig)), at(fast, new Pose(this.rig)), mix, new Pose(this.rig));
    const rest = sampleMotion(this.idle, this.breath * this.idle.fps, new Pose(this.rig));
    mixPoses(rest, step, moving * moving * (3 - 2 * moving), out);
    moveBody(this.body, out, new Vector3(), this.yaw, this.place);
  }

  private playAct(): void {
    const act = this.act!;
    const { motion, from, begin } = act;
    act.frame += motion.fps / this.fps;
    const last = motion.frames - 1;
    const shown = sampleMotion({ ...motion, loop: false }, act.frame, new Pose(this.rig));
    moveBody(this.body, shown, begin.place, from.yaw - begin.yaw, from.place);
    // The hips lead: he stands, and walks on, wherever the move has carried him.
    const now = standing(this.body, shown);
    this.place.copy(now.place);
    const leave = Math.min(10, last / 2);
    const enter = Math.min(6, last / 2);
    if (act.frame >= last - leave) this.yaw += turnTo(this.yaw, now.yaw) * 0.35;
    const settle = new Pose(this.rig);
    const [keep, breath] = [this.stride, this.breath];
    this.walk(settle, 0);
    [this.stride, this.breath] = [keep, breath];
    const goingOut = Math.min(Math.max((act.frame - (last - leave)) / leave, 0), 1);
    const comingIn = Math.min(act.frame / enter, 1);
    mixPoses(act.enter, shown, comingIn, this.pose);
    if (goingOut > 0) mixPoses(shown, settle, goingOut * goingOut * (3 - 2 * goingOut), this.pose);
    if (act.frame >= last) this.act = null;
  }
}

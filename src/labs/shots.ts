import { Vector3 } from "three";

/** What a camera is pointed at: someone, or the whole group. */
export interface Subject {
  /** The spot on the floor under the middle of the body. */
  readonly place: Vector3;
  readonly head: Vector3;
  /** Height from the floor to the crown. */
  readonly tall: number;
  /** Width of what has to fit, when it is more than one body. */
  readonly wide: number;
  readonly yaw: number;
}

/** How much of the body fills the height of the picture, and where on the body the middle of it is. */
export const SIZES = {
  wide: { name: "Wide", shows: 2.1, at: 0.62 },
  full: { name: "Full body", shows: 1.22, at: 0.5 },
  medium: { name: "Waist up", shows: 0.62, at: 0.76 },
  close: { name: "Close-up", shows: 0.3, at: 0.92 },
  detail: { name: "Eyes", shows: 0.13, at: 0.95 },
} as const;
export const LEVELS = { eye: "Eye level", low: "From below", high: "From above", top: "Straight down", shoulder: "Over the shoulder" } as const;
export type ShotSize = keyof typeof SIZES;
export type ShotLevel = keyof typeof LEVELS;

export interface ShotPlan {
  readonly size: ShotSize;
  readonly level: ShotLevel;
  /** Degrees round the subject: 0 looks him in the face, 90 at his left side, 180 at his back. */
  readonly around: number;
}

/** Where to stand and where to look for a shot. `fov` is the height of the picture in degrees. */
export function frameShot(who: Subject, plan: ShotPlan, fov: number, ratio: number): { position: Vector3; target: Vector3 } {
  const half = Math.tan((fov * Math.PI) / 360);
  const facing = (degrees: number) => {
    const a = who.yaw + (degrees * Math.PI) / 180;
    return new Vector3(Math.sin(a), 0, Math.cos(a));
  };
  if (plan.level === "shoulder") {
    // Behind him and a little to the side, with what he looks at in the middle. A longer lens stands
    // further back, so his head stays a little over half way to the edge.
    const back = facing(180);
    const side = facing(-90);
    const far = (Math.sqrt(1.6 ** 2 + (4 * 0.24 * 1.6) / (0.55 * half * ratio)) - 1.6) / 2;
    const position = who.head.clone().addScaledVector(back, who.tall * Math.max(far, 0.45)).addScaledVector(side, who.tall * 0.24).add(new Vector3(0, who.tall * 0.08, 0));
    return { position, target: who.head.clone().addScaledVector(back, -who.tall * 1.6) };
  }
  const size = SIZES[plan.size];
  // Close shots follow the head, which may be far from where it is when he stands up straight.
  const target = plan.size === "wide" || plan.size === "full"
    ? who.place.clone().setY(who.tall * size.at)
    : who.head.clone().setY(who.head.y + who.tall * (size.at - 0.93));
  const shows = Math.max(size.shows * who.tall, plan.size === "wide" || plan.size === "full" ? (who.wide * 1.15) / ratio : 0);
  const far = shows / 2 / half;
  const rise = { eye: 0, low: -16, high: 38, top: 89 }[plan.level] * (Math.PI / 180);
  const position = target.clone().addScaledVector(facing(plan.around), far * Math.cos(rise));
  position.y += far * Math.sin(rise);
  // The camera cannot go under the floor.
  position.y = Math.max(position.y, 0.06 * who.tall);
  return { position, target };
}

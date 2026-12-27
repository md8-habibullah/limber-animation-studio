import { Box3, type Matrix4, type Object3D, Vector3 } from "three";
import { likelyScale } from "../core/import";
import { fitBody, glanceAt, type Fit, Middle } from "./fit";
import { type Look, lookAt } from "./joints";
import { apartFrom, carriedBy, type Shell, shellOf, type Skin, skinsOf, solidOf, type Stand, turnOf } from "./skins";
import { Solid } from "./solid";

/** Enough cells to see arms and legs, and few enough to try several ways up. */
const COARSE = 80;
/** A body that fits this well needs no second look. */
export const CLEAR = 1;
/** Every way up a file may have, with how much better the unusual ones must look to be believed. */
const WAYS: readonly (readonly [way: Omit<Stand, "height" | "round">, doubt: number])[] = [[{ tip: 0 }, 1], [{ tip: 3 }, 1.1], [{ tip: 1 }, 1.25], [{ tip: 0, roll: 1 }, 1.25], [{ tip: 0, roll: 3 }, 1.25], [{ tip: 2 }, 1.6]];

function turned({ places }: Shell, turn: Matrix4): { places: Float32Array; tall: number; wide: number; cell: number } {
  const out = new Float32Array(places.length);
  const v = new Vector3();
  const box = new Box3();
  for (let i = 0; i < places.length; i += 3) { v.fromArray(places, i).applyMatrix4(turn).toArray(out, i); box.expandByPoint(v); }
  const [low, high] = [box.min.y, box.max.y];
  const by = 1 / Math.max(high - low, 1e-9);
  for (let i = 0; i < out.length; i += 3) { out[i]! *= by; out[i + 1] = (out[i + 1]! - low) * by; out[i + 2]! *= by; }
  return { places: out, tall: high - low, wide: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * by, cell: Math.max(1 / COARSE, Math.cbrt(((box.max.x - box.min.x) * (box.max.z - box.min.z) * by * by) / 6e5)) };
}

/** The angle about the vertical at which a body is widest, from which way its surface spreads. */
function widest(places: Float32Array): number {
  let [x, z, n] = [0, 0, 0];
  for (let i = 0; i < places.length; i += 3) { x += places[i]!; z += places[i + 2]!; n++; }
  [x, z] = [x / n, z / n];
  let [xx, xz, zz] = [0, 0, 0];
  for (let i = 0; i < places.length; i += 3) { const [a, b] = [places[i]! - x, places[i + 2]! - z]; xx += a * a; xz += a * b; zz += b * b; }
  return Math.atan2(2 * xz, xx - zz) / 2;
}

/** How far the middle of the feet lies in front of the shins above them, for a body that stands 1 tall. */
function toesAhead(solid: Solid, fit: Fit): number {
  const v = new Vector3();
  const [foot, shin] = [[0, 0], [0, 0]];
  for (let i = 0; i < solid.inside.length; i++) if (solid.inside[i] && solid.centre(i, v).y < 0.16) {
    if (Math.min(Math.abs(v.x - fit.at.ankle_l.x), Math.abs(v.x - fit.at.ankle_r.x)) > 0.07) continue;
    const part = v.y < 0.035 ? foot : v.y > 0.08 ? shin : null;
    if (part) { part[0]! += v.z; part[1]!++; }
  }
  return foot[1] && shin[1] ? foot[0]! / foot[1] - shin[0]! / shin[1] : 0;
}

export interface Stood extends Stand {
  /** How well a body was seen in it. Around 1 or less is good. */
  readonly cost: number;
}

/**
 * Finds how to stand a model up: which way is up, which way it faces and how tall it is. What it
 * carries is left out when a body is seen without it.
 */
export async function findStand(model: Object3D, breathe: () => Promise<void> = async () => {}): Promise<Stood> {
  const shell = shellOf(model);
  if (!shell.places.length) throw new Error("There is no surface in this file to give a skeleton to.");
  const thing = carriedBy(model, shell);
  await breathe();
  if (!thing) return seek(shell, breathe);
  const bare = { ...(await seek(bodyOf(shell, thing), breathe)), carries: true };
  if (bare.cost < CLEAR) return bare;
  const whole = await seek(shell, breathe);
  return whole.cost < bare.cost * 0.55 ? whole : bare;
}

export interface Body { readonly stand: Stand; readonly skins: readonly Skin[]; readonly solid: Solid; readonly look: Look }
/** Stands a model up and looks for its joints. When a body is not seen clearly, it looks again without its hat. */
export async function bodyIn(model: Object3D, stand: Stand, breathe: () => Promise<void> = async () => {}): Promise<Body> {
  const seen = (s: Stand): Body => {
    const skins = skinsOf(model, s);
    const solid = solidOf(skins, s.height);
    return { stand: s, skins, solid, look: lookAt(solid) };
  };
  const first = seen(stand);
  if (first.look.cost < CLEAR || stand.hat) return first;
  await breathe();
  const bare = hatOff(model, stand);
  const second = bare && seen(bare);
  return second && second.look.cost < first.look.cost * 0.95 ? second : first;
}
const topOf = (skins: readonly Skin[]) => Math.max(...skins.map((s) => { s.geometry.computeBoundingBox(); return s.geometry.boundingBox!.max.y; }));
/** The same way to stand with its hat kept apart, or null when it has none. The whole stays as tall as it was. */
export function hatOff(model: Object3D, stand: Stand): Stand | null {
  const bare = { ...stand, hat: true };
  if (!apartFrom(model, { ...bare, carries: false })) return null;
  const hat = skinsOf(model, bare).filter((s) => s.held);
  return { ...bare, height: (stand.height * stand.height) / Math.max(topOf(hat), stand.height) };
}
/** Counts the hat to the body again. */
export function hatOn(model: Object3D, stand: Stand): Stand {
  return { ...stand, hat: false, height: Math.max(stand.height, topOf(skinsOf(model, { ...stand, carries: false }).filter((s) => s.held))) };
}

/** The shell without the things it carries. */
function bodyOf({ places, corners }: Shell, thing: Uint16Array): Shell {
  const kept = corners.filter((_, i) => !thing[Math.floor(i / 3)]);
  const to = new Int32Array(places.length / 3).fill(-1);
  const out: number[] = [];
  const own = kept.map((c) => { if (to[c]! < 0) { to[c] = out.length / 3; out.push(places[c * 3]!, places[c * 3 + 1]!, places[c * 3 + 2]!); } return to[c]!; });
  return { places: Float32Array.from(out), corners: own };
}

/** The model is put together from cells in each likely way, and the one in which a body is seen best is taken. */
async function seek(shell: Shell, breathe: () => Promise<void>): Promise<Stood> {
  type Way = Omit<Stand, "height" | "round">;
  interface Seen { readonly way: Way; readonly round: number; readonly tall: number; readonly ahead: number; readonly cost: number }
  const look = (way: Way, round: number, well = false): Seen => {
    const { places, tall, cell } = turned(shell, turnOf({ ...way, round }));
    const solid = new Solid(places, shell.corners, cell);
    const fit = (well ? fitBody : glanceAt)(new Middle(solid));
    return { way, round: ((round % 4) + 4) % 4, tall, ahead: toesAhead(solid, fit), cost: fit.cost };
  };
  const found: (Seen & { doubt: number })[] = [];
  // Nobody is much wider than tall, so a way up in which the model is must be lying down.
  for (const most of [1.8, 3]) {
    for (const [way, doubt] of WAYS) {
      const flat = turned(shell, turnOf({ ...way, round: 0 }));
      if (flat.wide > most) continue;
      let round = widest(flat.places) / (Math.PI / 2);
      // Nearly straight is straight: hair and bags make a body look a little turned.
      if (Math.abs(round - Math.round(round)) < 0.13) round = Math.round(round);
      let seen = look(way, round);
      await breathe();
      if (seen.cost > 1.5) {
        // A body with its arms forward, or a deep one with its arms down, is widest from the side.
        const side = look(way, round + 1);
        if (side.cost < seen.cost * 0.8) seen = side;
        await breathe();
      }
      if (seen.ahead < -0.003) {
        const back = look(way, seen.round + 2);
        if (back.cost < seen.cost * 1.3) seen = back;
        await breathe();
      }
      found.push({ ...seen, doubt });
      // A body seen clearly needs no other tries.
      if (seen.cost * doubt < 0.5) break;
    }
    if (found.length) break;
  }
  const rank = (all: typeof found) => all.sort((a, b) => a.cost * a.doubt - b.cost * b.doubt);
  let best = rank(found)[0];
  const close = found.filter((f) => f.cost * f.doubt < best!.cost * best!.doubt * 1.6);
  if (close.length > 1) {
    const again: typeof found = [];
    for (const f of close.slice(0, 3)) { again.push({ ...f, cost: look(f.way, f.round, true).cost }); await breathe(); }
    best = rank(again)[0];
  }
  const { way, round, tall, cost } = best ?? { way: { tip: 0 }, round: 0, tall: Math.max(turned(shell, turnOf({ tip: 0, round: 0 })).tall, 1e-9), cost: Infinity };
  return { ...way, round, height: tall * likelyScale(tall), cost };
}

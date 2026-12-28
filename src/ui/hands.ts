import { Box3, type Object3D, Vector3 } from "three";
import { type Piece, sortFiles, stemOf } from "../core/bundle";
import type { Side } from "../core/humanoid";
import { has, openModel } from "../core/import";
import type { Motion } from "../core/motion";
import type { HeldRef } from "../core/store";
import { attach, closeHand, holdWithBoth, NO_OFFSET, PROPS } from "../labs/weapons";
import type { Viewport } from "./viewport";
import { type Character, EMPTY_HANDS, type Grip, type Held, type Studio } from "./studio";

const SIDES = ["r", "l"] as const satisfies readonly Side[];
const other = (side: Side): Side => (side === "r" ? "l" : "r");

/** Keeps the things in the character's hands as the stage says, and closes the fingers round them. */
export class Hands {
  private readonly own = new Map<string, { name: string; make: () => Object3D }>();
  private shown: Object3D[] = [];

  constructor(private readonly studio: Studio) {
    studio.on(["held", "character"], () => this.put(studio.held));
  }

  /** Puts handles on what is held that make it bigger and smaller. Says whether there is something. */
  size(view: Viewport): boolean {
    const [thing] = this.shown;
    if (!thing) return false;
    const { side } = (thing.userData as { held: HeldRef }).held;
    const was = thing.scale.x;
    view.setMover({ object: thing, turn: false, size: true, done: () => {
      const { held } = this.studio;
      const now = held[side]!;
      view.setMover(null);
      this.studio.setHeld("Size of a thing", { ...held, [side]: { ...now, offset: { ...now.offset, size: (now.offset.size ?? 1) * (thing.scale.x / was) } } });
    } });
    return true;
  }
  /** Everything that can be held, by its id. */
  get kinds(): readonly (readonly [id: string, name: string])[] {
    return [...PROPS.map((p) => [p.id, p.name] as const), ...[...this.own].map(([id, o]) => [id, o.name] as const)];
  }
  /** Where a second hand would go, or null for a thing made for one. */
  second(kind: string): Vector3 | null { return PROPS.find((p) => p.id === kind)?.second ?? null; }
  make(kind: string): Object3D | null { return PROPS.find((p) => p.id === kind)?.make() ?? this.own.get(kind)?.make() ?? null; }

  /** Hangs things on the hands without changing the stage, as while a slider is dragged. */
  put(grip: Grip): void {
    for (const thing of this.shown) thing.removeFromParent();
    this.shown = [];
    if (this.studio.body.fourLegged) return;
    for (const side of SIDES) {
      const held = grip[side];
      const thing = held && this.make(held.kind);
      if (!thing) continue;
      thing.userData = { held: { prop: held.kind, side, offset: held.offset } satisfies HeldRef };
      attach(this.studio.character.source, side, thing, held.offset);
      this.shown.push(thing);
    }
    this.studio.emit("frame");
  }
  /** What the hands hold with `kind` in this one, or with nothing in it. */
  with(side: Side, kind: string | null, more: Partial<Held> = {}): Grip {
    const { held } = this.studio;
    const now = held[side];
    const next: Held | null = kind ? { ...(now?.kind === kind ? now : { kind, offset: NO_OFFSET, closed: 1 }), ...more } : null;
    const main = held.both;
    const keeps = main === side ? kind !== null && this.second(kind) !== null : kind === null;
    return { ...held, [side]: next, both: keeps ? main : null };
  }

  /** The animation to close the fingers on: the one from before they closed, as long as nothing was done to it since. */
  open(): Motion {
    const { held: { before }, motion, layers } = this.studio;
    return before && before.closed === motion && !this.studio.preview && layers.every((l) => !l.rot.size && !l.pos.size) ? before.motion : this.studio.baked();
  }
  /** Closes the hands round what they hold. Without anything to hold it gives back the same animation. */
  close(motion: Motion, grip: Grip): Motion {
    const { rig } = this.studio;
    let m = motion;
    for (const side of SIDES) { const held = grip[side]; if (held?.closed) m = closeHand(rig, m, side, held.closed); }
    const main = grip.both;
    const thing = main && grip[main];
    const second = thing && this.second(thing.kind);
    if (!main || !thing || !second || grip[other(main)]) return m;
    return closeHand(rig, holdWithBoth(rig, m, main, second, thing.offset), other(main), thing.closed);
  }
  /** Puts things in the hands and closes them, as one step. */
  hold(label: string, grip: Grip): void {
    const from = this.open();
    const closed = this.close(from, grip);
    this.studio.open(closed, label, { ...grip, before: closed === from ? null : { motion: from, closed } });
  }
  /** The same things as a shot remembers them. Imported ones are left out once they are gone. */
  from(refs: readonly HeldRef[]): Grip {
    return refs.reduce<Grip>((grip, { prop, side, offset }) => (this.make(prop) ? { ...grip, [side]: { kind: prop, offset, closed: 1 } } : grip), EMPTY_HANDS);
  }

  /** Runs something while a character's model holds these things and no others, such as making a frozen copy of it. */
  lend<T>(who: Character, refs: readonly HeldRef[], job: () => T): T {
    const own: [Object3D, Object3D][] = [];
    who.model.traverse((o) => { if (o.userData.held && o.parent) own.push([o, o.parent]); });
    for (const [o] of own) o.removeFromParent();
    const things = refs.flatMap((held) => { const thing = this.make(held.prop); return thing ? [{ thing, held }] : []; });
    for (const { thing, held } of things) { thing.userData = { held }; attach(who.source, held.side, thing, held.offset); }
    try { return job(); } finally {
      for (const { thing } of things) thing.removeFromParent();
      for (const [o, home] of own) home.add(o);
    }
  }

  /** Brings in models to hold, and gives back their ids. */
  async bring(files: readonly Piece[]): Promise<string[]> {
    const { models, beside, left } = await sortFiles(files);
    if (!models.length) throw new Error(left[0] ? `"${left[0].path}" cannot be opened here. ${left[0].why}` : "There is no model in this. Bring in a GLB, FBX or OBJ file, or a ZIP that holds one.");
    const ids: string[] = [];
    for (const piece of models) {
      const { model, unit, name } = await openModel(piece, beside);
      if (!has(model, "isMesh")) throw new Error(`"${name}" has no shape to hold.`);
      const long = new Box3().setFromObject(model).getSize(new Vector3());
      const most = Math.max(long.x, long.y, long.z);
      // Many files say metres and mean centimetres. Nothing held in a hand is as long as a house.
      model.children[0]!.scale.multiplyScalar([unit, 0.01, 0.0254, 0.001].find((s) => most * s > 0.02 && most * s < 5) ?? 1 / most);
      const id = crypto.randomUUID();
      this.own.set(id, { name: stemOf(piece.path), make: () => model.clone(true) });
      ids.push(id);
    }
    this.studio.emit("held");
    return ids;
  }
}

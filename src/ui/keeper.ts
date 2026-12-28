import type { KeptStage } from "../core/store";
import { characterOf } from "./characters";
import { putStage, stageOf } from "./give";
import type { Hands } from "./hands";
import type { Grip, Studio } from "./studio";

/*
 * Stores the stage a moment after every change, so that a crash, a closed window or an empty battery
 * costs a few seconds and no more. What is saved by name is stored at once, elsewhere.
 */

/** Milliseconds without a change before it is stored, and the most it waits while changes keep coming. */
const PAUSE = 600;
const MOST = 5000;

export class Keeper {
  private last: unknown;
  /** On its way to the disk. */
  private sent: unknown;
  private timer = 0;
  private since = 0;
  private failed = false;
  constructor(private readonly studio: Studio, private readonly hands: Hands) {
    this.last = studio.now;
    studio.on(["motion", "held", "character", "history", "paint"], () => this.soon());
  }

  private soon(): void {
    if (this.studio.now === this.last) return;
    const now = performance.now();
    this.since ||= now;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.now(), Math.max(0, Math.min(PAUSE, this.since + MOST - now)));
  }
  /** Stores the stage now, if it changed. */
  async now(): Promise<void> {
    const { studio } = this;
    clearTimeout(this.timer);
    this.since = 0;
    const work = studio.now;
    if (work === this.last || work === this.sent) return;
    this.sent = work;
    try {
      await studio.store.keepStage({ at: Date.now(), ...stageOf(studio), frame: Math.round(studio.frame) });
      this.last = work;
      this.failed = false;
    } catch (error) {
      console.warn(error);
      // Once is enough. It is tried again with the next change.
      if (!this.failed) studio.say(`Limber could not store your work by itself. ${error instanceof Error ? error.message : ""} Save it as a project file.`, true);
      this.failed = true;
    } finally { if (this.sent === work) this.sent = null; }
  }

  /** Puts back what was on the stage last time. Says whether there was anything. */
  async back(): Promise<boolean> {
    const { studio, hands } = this;
    let kept: KeptStage | undefined;
    try {
      kept = await studio.store.stage();
      if (!kept) return false;
      const character = await characterOf(studio.store, kept.character);
      putStage(studio, hands, character, { ...kept, held: kept.held as Grip });
    } catch (error) {
      // Its character may have been deleted in another window. The stage is as on the first day then.
      console.warn(error);
      return false;
    }
    studio.seek(kept.frame);
    studio.startAnew();
    this.last = studio.now;
    return true;
  }
}

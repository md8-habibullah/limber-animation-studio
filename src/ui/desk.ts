import type { Piece } from "../core/bundle";
import { checked, hint } from "../commands/fields";
import { type CommandName, infoOf, NAMES, schemaOf, type Settings } from "../commands/list";
import { makeActs } from "./acts";
import { ask } from "./dom";
import type { Hands } from "./hands";
import type { Importer } from "./importer";
import { saveFile } from "./computer";
import type { Media } from "./media";
import type { Board, Scene } from "./scene";
import type { Studio } from "./studio";
import type { Viewport } from "./viewport";

/** A file that a command made. */
export interface Made { readonly name: string; readonly data: Blob }
export interface Answer {
  readonly text: string;
  readonly pictures?: readonly Blob[];
  readonly files?: readonly Made[];
}
export interface Asked {
  /** The AI app that asks, or null for the person. */
  readonly by: string | null;
  /** The files behind the paths in the settings. */
  readonly files?: readonly Piece[];
  readonly signal?: AbortSignal;
  readonly progress?: (done: number, text: string) => void;
}
export interface Room {
  readonly studio: Studio;
  readonly view: Viewport;
  readonly board: Board;
  readonly scene: Scene;
  readonly hands: Hands;
  readonly importer: Importer;
  readonly media: Media;
  /** Set when nobody is at the screen, because the app runs hidden for an AI. */
  readonly hidden: boolean;
}
export type Act<N extends CommandName> = (set: Settings<N>, asked: Asked) => Answer | string | Promise<Answer | string>;
export type Acts = { readonly [N in CommandName]?: Act<N> };

/** Runs any command by its name, for a person at the screen or for an AI. */
export class Desk {
  /** What the screen does for a person instead, such as asking for a name first. */
  readonly byHand = new Map<CommandName, () => void>();
  private readonly acts: Acts;

  constructor(private readonly room: Room) {
    this.acts = makeActs(room);
  }

  /** A person pressed the command's key or button. */
  press(name: CommandName): void {
    const own = this.byHand.get(name);
    if (own) own();
    else void this.room.studio.attempt(async () => {
      const { text, files = [] } = await this.run(name, {}, { by: null });
      const saved: string[] = [];
      for (const f of files) { const as = await saveFile(f.data, f.name); if (as) saved.push(as); }
      if (saved.length) this.room.studio.say(`Saved ${saved.join(", ")}.`);
      else if (files.length) return;
      else if (infoOf(name).effect !== "looks") this.room.studio.say(text);
    });
  }

  async run(word: string, settings: unknown, asked: Asked): Promise<Answer> {
    const { studio, hidden } = this.room;
    if (!(NAMES as readonly string[]).includes(word)) {
      throw new Error(`There is no command "${word}".${hint(word, NAMES.filter((n) => !infoOf(n).screen))}`);
    }
    const name = word as CommandName;
    const info = infoOf(name);
    const act = this.acts[name] as Act<CommandName> | undefined;
    if (!act || (asked.by && info.screen)) throw new Error(`"${info.title}" is for the person at the screen.`);
    const set = checked(schemaOf(name), settings ?? {}) as Settings<CommandName>;
    if (asked.by && info.effect !== "looks") {
      if (document.querySelector("dialog[open]")) throw new Error("A box is open in Limber that waits for the user. Ask them to answer or close it, then try again.");
      if (info.effect === "changes" && studio.preview) throw new Error("The user is trying something out in Limber and has not kept it yet. Ask them to keep or discard it, then try again.");
    }
    if (info.effect === "deletes" && asked.by) {
      if (hidden) throw new Error("Nothing is deleted while Limber is closed. Ask the user to open Limber, where they can agree to it.");
      const what = Object.values(set as Record<string, unknown>).join(" ");
      if ((await ask(`${asked.by} wants to delete something`, `It asks to delete the ${what}. This cannot be undone.`, [["yes", "Delete it"]], { no: "Keep it", signal: asked.signal })) !== "yes" && !asked.signal?.aborted) return { text: "The user said no. Nothing was deleted." };
    }
    asked.signal?.throwIfAborted();
    const answer = await act(set, asked);
    return typeof answer === "string" ? { text: answer } : answer;
  }
}

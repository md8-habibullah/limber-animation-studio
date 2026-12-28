import { twins } from "../core/mirror";
import { Pose } from "../core/pose";
import { check, h, pick, showBox } from "./dom";
import type { Studio } from "./studio";

/** Fingers, and bones that move nothing people would pose: the ends of others, and what a maker's program aims a limb by. */
const SMALL = /^(thumb|index|middle|ring|pinky|mixamorig(Left|Right)Hand.)|leaf|_end$|^ik_|^socket|pole.?target/i;
/** The joints that can be picked in the view and the panel. Those that are a part of the body always can. */
export function posable({ rig, body }: Studio): number[] {
  const parts = new Set([...body.pairs()].filter(([part]) => !/\d/.test(part)).map(([, bone]) => bone));
  return rig.bones.flatMap((b, i) => (SMALL.test(b.name) && !parts.has(i) ? [] : [i]));
}

/** The joints on the other side of the body from the picked ones. */
export function mirrorOf(studio: Studio): number[] {
  const twin = twins(studio.rig);
  return [...studio.picked].map((b) => twin[b] ?? b);
}
/** Puts the picked joints, or all of them, where they are at rest or turns them as they are at rest. */
export function restOf(studio: Studio, what: "rot" | "pos"): void {
  const pose = studio.poseAt(Math.round(studio.frame), new Pose(studio.rig));
  const rest = new Pose(studio.rig);
  const size = what === "rot" ? 4 : 3;
  const joints = studio.picked.size ? studio.picked : studio.mask?.joints ?? new Set(studio.rig.bones.keys());
  for (const b of joints) if (b >= 0) pose[what].set(rest[what].subarray(b * size, (b + 1) * size), b * size);
  studio.keyPose(what === "rot" ? "Back to the resting turn" : "Back to the resting place", pose.update());
}

export type FirstPose = "standing" | "resting" | "this_pose";
export function firstPose(studio: Studio, start: FirstPose): Pose {
  if (start === "resting") return new Pose(studio.rig);
  if (start === "this_pose" || studio.body.fourLegged) return studio.poseAt(Math.round(studio.frame), new Pose(studio.rig));
  const idle = studio.libraryMotion("Idle_Loop");
  const pose = new Pose(studio.rig);
  pose.pos.set(idle.pos.subarray(0, studio.rig.size * 3));
  pose.rot.set(idle.rot.subarray(0, studio.rig.size * 4));
  return pose.update();
}
/** Asks what the new animation is like, and begins it. */
export function newAnimation(studio: Studio, fps: number): Promise<void> {
  return new Promise((ok) => {
    let start: FirstPose = "standing";
    let loop = true;
    const name = h("input", { type: "text", value: "My animation", "aria-label": "Its name", maxLength: 200 });
    const frames = h("input", { type: "number", value: "31", min: "2", max: "20000", "aria-label": "Frames" });
    const rate = h("input", { type: "number", value: String(fps), min: "6", max: "120", "aria-label": "Frames a second" });
    const long = h("p", { class: "hint" });
    const show = () => { long.textContent = `${((Math.max(2, frames.valueAsNumber || 2) - 1) / (rate.valueAsNumber || 30)).toFixed(2)} seconds.${loop ? " The last frame of a loop is a copy of its first, so both get the same keys." : ""}`; };
    frames.oninput = rate.oninput = show;
    show();
    const box: HTMLDialogElement = showBox({ class: "box", "aria-label": "New animation", onclose: () => ok() },
      h("form", { class: "tool-part", onsubmit: (e: Event) => {
        e.preventDefault();
        void studio.attempt(() => {
          const [n, f] = [Math.round(frames.valueAsNumber), Math.round(rate.valueAsNumber)];
          if (!(n >= 2 && n <= 20_000)) throw new Error("It needs between 2 and 20,000 frames.");
          if (!(f >= 6 && f <= 120)) throw new Error("Between 6 and 120 frames a second work.");
          studio.setPreview(null);
          studio.startNew(name.value.trim() || "My animation", n, f, loop, firstPose(studio, start));
          box.close();
          studio.say("Every frame is the same pose now. Turn a joint to make the first key.");
        });
      } }, h("h2", {}, "New animation"), h("label", { class: "pick" }, h("span", {}, "Name"), name),
      h("div", { class: "numbers two" }, h("label", { class: "pick" }, h("span", {}, "Frames"), frames), h("label", { class: "pick" }, h("span", {}, "Frames a second"), rate)), long,
      check("It repeats", true, (on) => { loop = on; show(); }),
      pick("Begins in", [["standing", "Standing"], ["resting", "The resting pose"], ["this_pose", "The pose on the stage now"]] as const, "standing", (v) => { start = v; }),
      h("div", { class: "buttons end" }, h("button", { class: "primary", type: "submit" }, "Begin"), h("button", { class: "quiet-button", type: "button", onclick: () => box.close() }, "Cancel"))));
    name.select();
  });
}

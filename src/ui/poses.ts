import { clone as cloneModel } from "three/addons/utils/SkeletonUtils.js";
import { moveBody, standing } from "../core/blend";
import { mirrorPose } from "../core/mirror";
import { restMotion, sampleMotion, writeFrame } from "../core/motion";
import { jointsOf } from "../core/part";
import { FACE_JOINT } from "../core/face";
import { Pose } from "../core/pose";
import { readRig } from "../core/rig";
import { rigOf, type SavedPose } from "../core/store";
import { askName, askToDelete, h, pick } from "./dom";
import { showMenu } from "./menu";
import { portraitOf } from "./portrait";
import { fitMotion, type Studio } from "./studio";

/* Poses kept under a name: of the whole body, or of one hand, which then fits the other too. */

export type PoseKind = SavedPose["kind"];
/** The joints a kind of pose is about. A hand is its fingers, so the wrist stays as it is. */
export function jointsFor(studio: Studio, kind: PoseKind): Set<number> {
  if (kind === "face") return new Set([FACE_JOINT]);
  if (kind === "body") return new Set([FACE_JOINT, ...studio.rig.bones.keys()]);
  const all = jointsOf(studio.body, kind);
  all.delete(studio.body.find(kind));
  return all;
}

async function pictureOf(studio: Studio, pose: Pose): Promise<Blob | null> {
  const twin = cloneModel(studio.character.model);
  pose.applyTo(readRig(twin));
  return portraitOf(twin);
}

export async function savePose(studio: Studio, name: string, kind: PoseKind = "body", frame = Math.round(studio.frame)): Promise<SavedPose> {
  if (kind.startsWith("hand") && jointsFor(studio, kind).size < 3) throw new Error("This character has no fingers to keep a hand pose of.");
  const pose = studio.poseAt(frame, new Pose(studio.rig));
  const motion = restMotion(studio.rig, name, 1);
  writeFrame(motion, 0, pose);
  const { rig } = studio;
  const picture = await pictureOf(studio, pose);
  const saved: SavedPose = { id: crypto.randomUUID(), savedAt: Date.now(), name, kind, motion, bones: rig.bones, ...(rig.parts && { parts: rig.parts }), ...(picture && { picture }) };
  await studio.store.put("poses", saved);
  studio.emit("poses");
  return saved;
}

export function usePose(studio: Studio, saved: SavedPose, how: { readonly flip?: boolean; readonly hand?: "l" | "r" } = {}): void {
  const { rig, body } = studio;
  let pose = sampleMotion(fitMotion(saved.motion, rigOf(saved), rig), 0, new Pose(rig));
  let { kind } = saved;
  let { flip = false } = how;
  if (kind.startsWith("hand") && how.hand && !kind.endsWith(how.hand)) flip = true;
  if (flip) {
    pose = mirrorPose(rig, pose);
    if (kind.startsWith("hand")) kind = kind === "hand_l" ? "hand_r" : "hand_l";
  }
  if (kind === "body" && !studio.mask) {
    // He takes it where he stands, facing the way he faces.
    const now = standing(body, studio.poseAt(Math.round(studio.frame), new Pose(rig)));
    const was = standing(body, pose);
    pose = moveBody(body, pose, was.place, now.yaw - was.yaw, now.place);
  }
  const all = jointsFor(studio, kind);
  studio.keyPose(`Pose ${saved.name}`, pose, studio.mask ? new Set([...all].filter((j) => studio.mask!.joints.has(j))) : all, true);
}

/** The tab of the library with the saved poses. */
export function posesPanel(studio: Studio): HTMLElement {
  const { store } = studio;
  const grid = h("ul", { class: "tiles" });
  let urls: string[] = [];
  let kind: PoseKind = "body";
  const NAMES: Readonly<Record<PoseKind, string>> = { body: "Whole body", hand_l: "Left hand", hand_r: "Right hand", face: "Face" };
  const save = () => void studio.attempt(async () => {
    const name = await askName("Name for this pose", kind === "body" ? "My pose" : "My hand");
    if (name) { await savePose(studio, name, kind); studio.say(`Kept the pose "${name}".`); }
  });
  const load = () => void studio.attempt(async () => {
    const all = (await store.all("poses")).filter((p) => p.kind !== "face");
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    grid.replaceChildren(...all.map((p) => {
      const url = p.picture ? URL.createObjectURL(p.picture) : "";
      if (url) urls.push(url);
      const use = (how: Parameters<typeof usePose>[2]) => () => void studio.attempt(() => usePose(studio, p, how));
      const more = (e: MouseEvent) => {
        e.preventDefault();
        showMenu(e, [
          { name: "Use", run: use({}) },
          p.kind === "body" ? { name: "Use flipped", run: use({ flip: true }) } : { name: `Use on the ${p.kind === "hand_l" ? "right" : "left"} hand`, run: use({ hand: p.kind === "hand_l" ? "r" : "l" }) },
          "line",
          { name: "Rename", run: () => void studio.attempt(async () => { const name = await askName("Name for this pose", p.name); if (name) { await store.put("poses", { ...p, name }); studio.emit("poses"); } }) },
          { name: "Delete", run: () => void studio.attempt(async () => { if (await askToDelete(`Delete "${p.name}"?`, "The pose is deleted for good. Animations made with it stay.")) { await store.remove("poses", p.id); studio.emit("poses"); } }) },
        ]);
      };
      return h("li", {}, h("button", { class: "tile", title: "Puts it on this frame. Right-click for more", onclick: use({}), oncontextmenu: more },
        h("span", { class: "face" }, url ? h("img", { src: url, alt: "" }) : null), h("span", { class: "tile-name" }, p.name), h("small", {}, NAMES[p.kind])));
    }));
    if (!all.length) grid.append(h("li", { class: "empty" }, "No poses yet. Pose the character, then keep the pose here to use it again on any character."));
  });
  studio.on("poses", load);
  const panel = h("div", { class: "cast-panel", "data-help": "library#poses" },
    h("div", { class: "door-more" }, pick("Keep", [["body", NAMES.body], ["hand_l", NAMES.hand_l], ["hand_r", NAMES.hand_r]] as const, "body", (v) => { kind = v; }), h("button", { onclick: save }, "Keep this pose")), grid);
  load();
  return panel;
}

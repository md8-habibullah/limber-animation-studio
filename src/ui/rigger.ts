import { AmbientLight, Color, DirectionalLight, GridHelper, type Group, Mesh, type Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Piece } from "../core/bundle";
import { exportGlb } from "../core/export";
import { type Motion, sampleMotion } from "../core/motion";
import { Pose } from "../core/pose";
import { retarget } from "../core/retarget";
import { readRig } from "../core/rig";
import type { SavedCharacter } from "../core/store";
import { giveSkeleton } from "../labs/autorig";
import type { Joints } from "../labs/bind";
import { jointsFrom, lookAt, type Look, type Mark, MARKS, type Marks, type Moved, type Place, withOldMarks } from "../labs/joints";
import { carriedBy, type Skin, skinsOf, solidOf, type Stand, type Surface, surfaceOf } from "../labs/skins";
import type { Solid } from "../labs/solid";
import { bodyIn, CLEAR, findStand, hatOff, hatOn } from "../labs/stand";
import { stretchAt, stretches } from "../labs/tryout";
import { BodyView, type Dot } from "./bodyview";
import { fileOf, shownName } from "./characters";
import { check, h, percent, slider } from "./dom";
import { portraitOf } from "./portrait";
import type { Studio } from "./studio";

const NAMES: Record<string, string> = {
  head: "Top of the neck", shoulder: "Shoulder", elbow: "Elbow", wrist: "Wrist", tip: "Fingertips", hip: "Hip", knee: "Knee", ankle: "Ankle", toe: "Toes",
  pelvis: "Hips", neck_01: "Bottom of the neck", spine_01: "Lower back", spine_02: "Middle back", spine_03: "Upper back", clavicle: "Collarbone", ball: "Ball of the foot",
};
const nameOf = (id: string) => {
  const [, part, n, side] = /^(.+?)(?:_0(\d))?(?:_([lr]))?$/.exec(id)!;
  const text = NAMES[id] ?? NAMES[part!] ?? `${part![0]!.toUpperCase()}${part!.slice(1)} joint ${n}`;
  return text + (side ? `, its ${side === "l" ? "left" : "right"}` : "");
};
/** The joint each mark is, for the ones that are joints. */
const JOINT: Record<string, string> = { head: "Head", shoulder: "upperarm", elbow: "lowerarm", wrist: "hand", hip: "thigh", knee: "calf", ankle: "foot" };
const MARKED = new Set(["root", ...MARKS.map((m) => { const [part, side] = m.split("_"); return JOINT[part!] ? JOINT[part!]! + (side ? `_${side}` : "") : m; })]);
const otherSide = (id: string) => id.replace(/_([lr])$/, (_, s: string) => (s === "l" ? "_r" : "_l"));
const breathe = () => new Promise<void>((ok) => setTimeout(ok));

/** The bones as chains of points, for drawing. */
function chainsOf({ at, fingers, fingertip, toe, crown }: Joints, hand: "l" | "r" | null): Vector3[][] {
  const line = (...names: string[]) => names.map((n) => at.get(n)!);
  const handOf = (s: "l" | "r") => [line(`lowerarm_${s}`, `hand_${s}`),
    ...(fingers[s].length ? fingers[s].map((f) => [...line(`hand_${s}`, `${f.name}_01_${s}`, `${f.name}_02_${s}`, `${f.name}_03_${s}`), f.tip]) : [[...line(`hand_${s}`, `middle_01_${s}`, `middle_02_${s}`, `middle_03_${s}`), fingertip[s]]])];
  if (hand) return handOf(hand);
  return [
    [...line("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head"), crown],
    ...(["l", "r"] as const).flatMap((s) => [
      line("spine_03", `clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`),
      [...line("pelvis", `thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`), toe[s]],
      ...handOf(s),
    ]),
  ];
}

export interface Unrigged {
  readonly name: string;
  readonly piece: Piece;
  readonly beside: readonly Piece[];
  readonly model: Object3D;
  readonly why: string;
}

/**
 * Finds where the joints of a model are, lets a person put them right and try the result, and builds
 * the skeleton. Gives back the finished character to keep, or null when they change their mind.
 */
export function rigCharacter(studio: Studio, original: Unrigged, before?: SavedCharacter): Promise<SavedCharacter | null> {
  let stand: Stand = before?.rigged?.stand ?? { tip: 0, round: 0, height: 1.75 };
  let skins: readonly Skin[] = [];
  let skin!: Surface;
  let solid!: Solid;
  let look: Look | null = null;
  let marks!: Marks;
  let moved: Moved = {};
  let joints!: Joints;
  let both = true;
  let every = false;
  /** The hand that is looked at closely. */
  let hand: "l" | "r" | null = null;
  let touched = new Set<string>();
  const past: { marks: Marks; moved: Moved }[] = [];

  const view = new BodyView(["front", "side"], true);
  const said = h("p", { class: "hint", role: "status" });
  const first = h("p", { class: "doubt-list" });
  const apart = h("div", { class: "tool-part" });
  const steps = h("ol", { class: "steps" });
  const side = h("div", { class: "tool" });
  const stage = h("div", { class: "rig-stage" }, view.element);
  const go = h("button", { class: "primary" }, "Give it a skeleton");
  const back = h("button", { title: "Ctrl Z", onclick: () => undo() }, "Undo");
  let closeTry: (() => void) | null = null;

  /** Says what went wrong here, since the page behind is covered. */
  const attempt = async (job: () => Promise<void>) => {
    said.classList.remove("wrong");
    try {
      await job();
    } catch (error) {
      console.error(error);
      said.classList.add("wrong");
      said.textContent = error instanceof Error ? error.message : String(error);
    }
  };

  const refresh = () => {
    joints = jointsFrom(solid, skin, marks, moved);
    const unsure = MARKS.filter((m) => !touched.has(m) && (look?.doubt[m] ?? 0) > 0.03);
    const fine = [...joints.at.keys()].filter((n) => !MARKED.has(n) && (/^(thumb|index|middle|ring|pinky)/.test(n) ? hand && n.endsWith(`_${hand}`) : every && !hand));
    const dots: Dot[] = [
      ...fine.map((id) => ({ id, label: nameOf(id), at: joints.at.get(id)!, look: "small" })),
      ...MARKS.filter((m) => !hand || m === `wrist_${hand}` || m === `tip_${hand}`).map((id) => ({ id, label: nameOf(id), at: new Vector3(...marks[id]), look: `${/^(tip|toe)/.test(id) ? "small" : ""}${unsure.includes(id) ? " doubt" : ""}`.trim() })),
    ];
    view.set(chainsOf(joints, hand), dots);
    first.hidden = !unsure.length;
    const parts = [...new Set(unsure.map((m) => nameOf(m).replace(/, its.*/, "").toLowerCase()))];
    first.textContent = `Look at the yellow dots first: ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}. Two answers fitted almost as well there.`;
    back.disabled = !past.length;
  };
  const remember = () => { past.push({ marks, moved }); if (past.length > 100) past.shift(); };
  const undo = () => { const was = past.pop(); if (was) { ({ marks, moved } = was); refresh(); } };

  view.onstart = remember;
  view.onname = (dot) => { said.classList.remove("wrong"); said.textContent = dot.label; };
  view.onmove = (id, to, by, axis) => {
    const put = (name: string, at: Vector3, from: Vector3) => {
      touched.add(name);
      if ((MARKS as readonly string[]).includes(name)) {
        // Seen from the front, a joint keeps to the same depth inside the body as it moves over it.
        if (axis === "front") at.z += solid.depthAt(at.x, at.y) - solid.depthAt(from.x, from.y);
        at.y = Math.min(Math.max(at.y, 0), stand.height);
        marks = { ...marks, [name]: at.toArray() as Place };
      } else moved = { ...moved, [name]: at.toArray() as Place };
    };
    const placeOf = (name: string) => (name in marks ? new Vector3(...marks[name as Mark]) : joints.at.get(name)!.clone());
    const other = otherSide(id);
    const from = placeOf(id);
    put(id, to, from);
    if (both && other !== id && (other in marks || joints.at.has(other))) { const was = placeOf(other); put(other, was.clone().add(new Vector3(-by.x, by.y, by.z)), was); }
    refresh();
  };

  const closer = (where: "whole" | "l" | "r") => {
    hand = where === "whole" ? null : where;
    if (where === "whole") view.whole();
    else {
      const [wrist, tip] = [joints.at.get(`hand_${where}`)!, joints.fingertip[where]];
      const across = joints.fingers[where].length > 2 ? joints.at.get(`${joints.fingers[where][1]!.name}_01_${where}`)!.clone().sub(joints.at.get(`${joints.fingers[where].at(-1)!.name}_01_${where}`)!) : new Vector3(0, 0, 1);
      view.closer(wrist.clone().lerp(tip, 0.6), wrist.distanceTo(tip) * 2, tip.clone().sub(wrist).cross(across).normalize(), where === "l" ? "side" : "right");
    }
    refresh();
  };

  /** Stands the model up, fills it, and puts the marks back or finds them. */
  const stood = async (keep: { marks: Marks | null; moved: Moved } | null) => {
    said.textContent = "Looking for the body in it…";
    go.disabled = true;
    await breathe();
    const old = keep?.marks as Readonly<Record<string, readonly number[]>> | null | undefined;
    const complete = old && MARKS.every((m) => old[m]?.length === 3);
    if (old) {
      skins = skinsOf(original.model, stand);
      solid = solidOf(skins, stand.height);
      look = complete ? null : lookAt(solid);
    } else ({ stand, skins, solid, look } = await bodyIn(original.model, stand, breathe));
    skin = surfaceOf(skins);
    await breathe();
    showApart();
    marks = complete ? (old as unknown as Marks) : old ? withOldMarks(old, look!.marks, solid) : look!.marks;
    moved = keep?.moved ?? {};
    touched = new Set(old ? MARKS : []);
    past.length = 0;
    hand = null;
    view.show(skins.map((s) => new Mesh(s.geometry, s.material)), stand.height);
    refresh();
    const lost = !old && look && !look.sure;
    said.textContent = lost ? "This does not look much like a body with two arms and two legs. Turn it until it stands facing you, or put the dots in place yourself."
      : old && !complete ? "An earlier version kept these dots without fingertips, toes and depth. Those are new, so look at them from both sides."
      : "Drag a dot if it is not on its joint. Zoom with the wheel.";
    said.classList.toggle("wrong", Boolean(lost));
    go.disabled = false;
  };
  /** Lets a person say that what was kept apart belongs to the body after all, or the other way round. */
  const showApart = () => {
    const { model } = original;
    const bare = stand.hat || (look && look.cost >= CLEAR && hatOff(model, stand));
    apart.replaceChildren(...[
      !carriedBy(model) ? null : check("Keep what it carries apart", Boolean(stand.carries), (on) => again({ carries: on }), "A sword or a bag stays stiff and is fixed to the part of the body that holds it"),
      !bare ? null : check("Keep its hat apart", Boolean(stand.hat), (on) => { stand = on ? hatOff(model, stand) ?? stand : hatOn(model, stand); again({}); }, "The hat stays stiff and is not taken for the head"),
    ].filter((c) => c !== null));
  };
  const again = (change: Partial<Stand>) => { stand = { ...stand, ...change }; void attempt(() => stood(null)); };
  const find = async () => {
    said.textContent = "Finding which way is up…";
    go.disabled = true;
    await breathe();
    const { cost: _, ...found } = await findStand(original.model, breathe);
    stand = found;
    await stood(null);
  };

  return new Promise((finish) => {
    let made: SavedCharacter | null = null;
    const showSteps = (now: number) => steps.replaceChildren(...["Place the joints", "Try it"].map((t, i) => h("li", { "aria-current": i === now ? "step" : undefined }, t)));

    const place = () => {
      closeTry?.();
      closeTry = null;
      showSteps(0);
      stage.replaceChildren(view.element);
      const tall = slider({ label: "Height", min: 0.3, max: 3.5, step: 0.01, value: stand.height, show: (v) => `${v.toFixed(2)} m`, onset: (v) => {
        const by = v / stand.height;
        const grown = <T extends Readonly<Record<string, Place>>>(all: T) => Object.fromEntries(Object.entries(all).map(([k, p]) => [k, p.map((n) => n * by)])) as unknown as T;
        stand = { ...stand, height: v };
        void attempt(() => stood({ marks: grown(marks), moved: grown(moved) }));
      } });
      side.replaceChildren(steps,
        h("p", { class: "hint" }, original.why), said, first,
        h("div", { class: "buttons" },
          h("button", { onclick: () => closer("whole") }, "Whole body"),
          h("button", { title: "Its left hand, close up with the finger joints", onclick: () => closer("l") }, "Left hand"),
          h("button", { title: "Its right hand, close up with the finger joints", onclick: () => closer("r") }, "Right hand")),
        check("Move both sides together", both, (on) => { both = on; }),
        check("Show every joint", every, (on) => { every = on; refresh(); }, "Also the back, neck, collarbones and feet"),
        apart,
        h("div", { class: "buttons" }, back, h("button", { onclick: () => { remember(); moved = {}; void attempt(() => stood(null)); } }, "Find them again")),
        h("details", {}, h("summary", {}, "It stands the wrong way or has the wrong size"), h("div", { class: "tool-part" },
          h("div", { class: "buttons" },
            h("button", { onclick: () => again({ round: (stand.round + 1) % 4 }) }, "Turn it round"),
            h("button", { onclick: () => again({ tip: (stand.tip + 1) % 4 }) }, "Tip it forward"),
            h("button", { onclick: () => again({ roll: ((stand.roll ?? 0) + 1) % 4 }) }, "Roll it over"),
            h("button", { onclick: () => void attempt(find) }, "Find it for me")),
          tall)),
        h("div", { class: "buttons end" }, go, h("button", { onclick: () => box.close() }, "Cancel")));
    };

    const tryIt = (model: Group) => {
      showSteps(1);
      const caption = h("p", { class: "caption", role: "status" });
      const canvas = h("canvas", { "aria-label": "The character moving" });
      const shown = h("div", { class: "try-stage" }, canvas, caption);
      stage.replaceChildren(shown);
      const source = readRig(model);
      const pose = new Pose(source.rig);
      const renderer = new WebGLRenderer({ canvas, antialias: true });
      const scene = new Scene();
      scene.background = new Color("#4b5259");
      const sun = new DirectionalLight("white", 2);
      sun.position.set(2, 4, 5);
      scene.add(new AmbientLight("white", 1), sun, model, new GridHelper(12, 24, "#98a2a9", "#727c84"));
      const camera = new PerspectiveCamera(30, 1, 0.01, 200);
      camera.position.set(stand.height * 0.9, stand.height * 0.75, stand.height * 2.7);
      const orbit = new OrbitControls(camera, canvas);
      orbit.target.set(0, stand.height * 0.55, 0);
      const stretch = stretches(source.rig);
      const clips = [["Stretching", null], ["Walking", "Walk_Loop"], ["Running", "Sprint_Loop"], ["Dancing", "Dance_Loop"]] as const;
      let motion: Motion = stretch;
      let frame = 0;
      let playing = true;
      let then = performance.now();
      const time = slider({ label: "Time", min: 0, max: 1, step: 0.001, value: 0, show: () => "", onmove: (v) => { playing = false; showPlay(); frame = v * (motion.frames - 1); } });
      const play = h("button", { onclick: () => { playing = !playing; showPlay(); } });
      const showPlay = () => { play.textContent = playing ? "Pause" : "Play"; };
      const tabs = h("div", { class: "tabs wrap" });
      const choose = (n: number) => {
        const id = clips[n]![1];
        const known = id && studio.library.index.clips.some((c) => c.id === id);
        motion = id && known ? retarget(studio.library.read(id), studio.library.rig, source.rig) : stretch;
        frame = 0;
        playing = true;
        showPlay();
        tabs.replaceChildren(...clips.map(([name, clip], i) => (clip && !studio.library.index.clips.some((c) => c.id === clip) ? null : h("button", { "aria-selected": String(i === n), onclick: () => choose(i) }, name))).filter((b) => b !== null));
      };
      choose(0);
      const tick = (now: number) => {
        id = requestAnimationFrame(tick);
        const { clientWidth: w, clientHeight: t } = shown;
        if (!w || !t) return;
        if (playing) { frame = (frame + Math.min((now - then) / 1000, 0.1) * motion.fps) % (motion.frames - 1); time.value = frame / (motion.frames - 1); }
        then = now;
        const sharp = Math.min(devicePixelRatio, 2);
        if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(t * sharp)) { renderer.setPixelRatio(sharp); renderer.setSize(w, t, false); camera.aspect = w / t; camera.updateProjectionMatrix(); }
        caption.textContent = motion === stretch ? stretchAt(frame) : motion.name;
        sampleMotion({ ...motion, loop: false }, frame, pose).applyTo(source);
        orbit.update();
        renderer.render(scene, camera);
      };
      let id = requestAnimationFrame(tick);
      closeTry = () => { cancelAnimationFrame(id); orbit.dispose(); renderer.dispose(); renderer.forceContextLoss(); model.removeFromParent(); new Pose(source.rig).applyTo(source); };
      const use = h("button", { class: "primary", onclick: () => void attempt(async () => {
        use.disabled = true;
        use.textContent = "Saving it…";
        await breathe();
        try {
          closeTry?.();
          closeTry = null;
          const picture = await portraitOf(model);
          const name = before ? shownName(before) : original.name;
          made = {
            id: before?.id ?? crypto.randomUUID(), savedAt: before?.savedAt ?? Date.now(), name, path: `${name}.glb`, ...(picture && { picture }),
            file: new Blob([(await exportGlb(model, readRig(model), [], { mesh: true })) as BlobPart]),
            rigged: { name: original.piece.path, file: await original.piece.open(), beside: await Promise.all(original.beside.map(fileOf)), stand, marks, moved },
          };
          box.close();
        } finally {
          use.disabled = false;
          use.textContent = "Use this character";
        }
      }) }, "Use this character");
      const fingers = joints.fingers.l.length + joints.fingers.r.length;
      said.classList.remove("wrong");
      said.textContent = "Watch the shoulders, hips and hands. Turn it with the mouse.";
      side.replaceChildren(steps, said, tabs, h("div", { class: "inline" }, play), time,
        h("p", { class: "hint" }, fingers ? `It has ${fingers} fingers that bend on their own.` : "Its hands close as mittens, since no separate fingers were found."),
        h("p", { class: "hint" }, "If the skin tears or folds somewhere, go back and move the dot nearest to it towards the middle of the limb."),
        h("div", { class: "buttons end" }, use, h("button", { onclick: () => { place(); refresh(); view.redraw(); } }, "Back to the joints")));
    };

    go.onclick = () => void attempt(async () => {
      go.disabled = true;
      try {
        const model = await giveSkeleton(skins, skin, solid, joints, studio.library.rig, async (done) => { go.textContent = `Binding the skin, ${percent(done)}`; await breathe(); });
        tryIt(model);
      } finally {
        go.textContent = "Give it a skeleton";
        go.disabled = false;
      }
    });
    const box = h("dialog", { class: "rigger", "aria-label": "Give it a skeleton", onclose: () => { closeTry?.(); view.close(); box.remove(); finish(made); } }, stage, side);
    box.addEventListener("keydown", (e) => {
      // The page behind has keys of its own, which must not act now.
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    });
    document.body.append(box);
    box.showModal();
    place();
    void attempt(() => (before?.rigged ? stood({ marks: before.rigged.marks, moved: before.rigged.moved ?? {} }) : find()));
  });
}

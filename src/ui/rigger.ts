import { AmbientLight, Box3, Color, DirectionalLight, Mesh, OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";
import type { Object3D } from "three";
import { exportGlb } from "../core/export";
import { readRig } from "../core/rig";
import type { SavedCharacter } from "../core/store";
import { facesBack, giveSkeleton, guessMarks, guessStand, type Joints, jointsFrom, type Mark, MARKS, type Marks, type Skin, skinsOf, solidOf, type Stand } from "../labs/autorig";
import type { Solid } from "../labs/solid";
import { check, h, percent, slider } from "./dom";
import type { Studio } from "./studio";

const NAMES: Record<string, string> = { neck: "Top of the neck", groin: "Groin", shoulder: "Shoulder", elbow: "Elbow", wrist: "Wrist", knee: "Knee", ankle: "Ankle" };
const nameOf = (m: Mark) => {
  const [part, side] = m.split("_") as [string, string?];
  return NAMES[part]! + (side ? `, its ${side === "l" ? "left" : "right"}` : "");
};
/** Chains of joints drawn as lines over the pictures. */
const LINES = [
  ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head"],
  ...["l", "r"].flatMap((s) => [["spine_03", `clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, `middle_01_${s}`, `middle_03_${s}`], ["pelvis", `thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`]]),
];
const SVG = "http://www.w3.org/2000/svg";
const draw = (tag: string, props: Record<string, string | number>) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, String(v));
  return el;
};
const breathe = () => new Promise<void>((ok) => setTimeout(ok));

/** Photographs the bare body from the front and from its left side, to put marks on. */
function photograph(skins: readonly Skin[], width: number, height: number, tall: number): { front: string; side: string } {
  const scene = new Scene();
  scene.background = new Color("#4b5259");
  const lamp = new DirectionalLight("white", 1.7);
  scene.add(new AmbientLight("white", 0.7), lamp, ...skins.map((s) => new Mesh(s.geometry, s.material)));
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  const shoot = (wide: number, at: [number, number, number], light: [number, number, number]) => {
    renderer.setSize(Math.round((tall * wide) / height), tall, false);
    const camera = new OrthographicCamera(-wide / 2, wide / 2, height / 2, -height / 2, 0.01, 100);
    const middle = height / 2 / (1 + 2 * AIR);
    camera.position.set(at[0], middle, at[2]);
    camera.lookAt(0, middle, 0);
    lamp.position.set(...light);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  };
  try {
    return { front: shoot(width, [0, 0, 20], [2, 4, 6]), side: shoot(height * SIDE, [20, 0, 0], [6, 4, 2]) };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
/** The side picture's width as a part of its height. */
const SIDE = 0.42;
/** Air above the head and under the feet, as a part of the body's height. */
const AIR = 0.04;

/**
 * Asks where the joints of a model are and builds it a skeleton. Gives back the finished character
 * to keep, or null when the person changes their mind.
 */
export function rigCharacter(studio: Studio, original: { name: string; file: Blob; model: Object3D; why: string }, before?: SavedCharacter): Promise<SavedCharacter | null> {
  let stand: Stand = before?.rigged?.stand ?? guessStand(original.model);
  let skins: Skin[] = [];
  let solid!: Solid;
  let marks!: Marks;
  let joints!: Joints;
  let both = true;
  let wide = 1;
  let high = 1;
  /** Height above the floor to distance down the picture, and back. */
  const down = (y: number) => high * (1 + AIR) - y;

  const front = h("div", { class: "rig-picture" });
  const side = h("div", { class: "rig-picture side" });
  const dots = new Map<Mark, SVGElement>();
  const frontLines = draw("g", { class: "rig-bones" });
  const sideLines = draw("g", { class: "rig-bones" });
  const named = h("p", { class: "hint", role: "status" });
  const go = h("button", { class: "primary" }, "Give it a skeleton");
  /** Says what went wrong here, since the page behind is covered. */
  const attempt = async (job: () => Promise<void>) => {
    named.classList.remove("wrong");
    try {
      await job();
    } catch (error) {
      console.error(error);
      named.classList.add("wrong");
      named.textContent = error instanceof Error ? error.message : String(error);
    }
  };

  const showJoints = () => {
    joints = jointsFrom(solid, marks);
    const at = (n: string) => joints.at.get(n)!;
    const lines = (across: (v: Vector3) => number) => LINES.map((l) => draw("polyline", { points: l.map((n) => `${across(at(n))},${down(at(n).y)}`).join(" ") }));
    frontLines.replaceChildren(...lines((v) => v.x));
    sideLines.replaceChildren(...lines((v) => -v.z));
    for (const [m, dot] of dots) { dot.setAttribute("cx", String(marks[m][0])); dot.setAttribute("cy", String(down(marks[m][1]))); }
  };
  const move = (m: Mark, x: number, y: number) => {
    const middle = marks.neck[0];
    const next = { ...marks, [m]: [x, Math.min(Math.max(y, 0), high)] as const };
    const other = m.endsWith("_l") ? m.replace("_l", "_r") : m.replace("_r", "_l");
    if (both && other !== m) next[other as Mark] = [2 * middle - x, next[m][1]];
    marks = next;
    showJoints();
  };
  const dotFor = (m: Mark, map: SVGSVGElement) => {
    const dot = draw("circle", { r: high * 0.013, tabindex: 0, role: "button", "aria-label": nameOf(m) });
    const place = (e: PointerEvent) => {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(map.getScreenCTM()!.inverse());
      move(m, p.x, down(p.y));
    };
    dot.addEventListener("pointerdown", (e) => { e.preventDefault(); dot.focus(); dot.setPointerCapture(e.pointerId); });
    dot.addEventListener("pointermove", (e) => { if (dot.hasPointerCapture(e.pointerId)) place(e); });
    dot.addEventListener("keydown", (e) => {
      const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key] ?? [0, 0];
      if (!dx && !dy) return;
      e.preventDefault();
      const step = high * (e.shiftKey ? 0.02 : 0.004);
      move(m, marks[m][0] + dx * step, marks[m][1] + dy * step);
    });
    for (const on of ["pointerenter", "focus"]) dot.addEventListener(on, () => { named.textContent = nameOf(m); });
    dots.set(m, dot);
    return dot;
  };

  /** Stands the model up, fills it, and puts the marks back or guesses them. */
  const stood = async (keep: Marks | null, look = false) => {
    named.textContent = "Looking at the body…";
    go.disabled = true;
    await breathe();
    skins = skinsOf(original.model, stand);
    solid = solidOf(skins, stand.height);
    marks = keep ?? guessMarks(solid);
    if (look && facesBack(solid, marks)) {
      stand = { ...stand, round: (stand.round + 2) % 4 };
      return stood(null);
    }
    high = stand.height;
    const box = new Box3();
    for (const s of skins) box.union(s.geometry.boundingBox!);
    wide = Math.max(high * 0.6, Math.max(-box.min.x, box.max.x) * 2.12);
    const tall = high * (1 + 2 * AIR);
    const pictures = photograph(skins, wide, tall, Math.round(560 * Math.min(devicePixelRatio, 2)));
    const map = (left: number, w: number) => draw("svg", { viewBox: `${left} 0 ${w} ${tall}` }) as SVGSVGElement;
    const faceOn = map(-wide / 2, wide);
    faceOn.append(frontLines, ...MARKS.map((m) => dotFor(m, faceOn)));
    const sideOn = map((-tall * SIDE) / 2, tall * SIDE);
    sideOn.append(sideLines);
    front.style.aspectRatio = String(wide / tall);
    front.replaceChildren(h("img", { src: pictures.front, alt: "The model from the front", draggable: false }), faceOn);
    side.replaceChildren(h("img", { src: pictures.side, alt: "The model from its left side", draggable: false }), sideOn);
    showJoints();
    named.textContent = "Drag a dot to where that joint is.";
    go.disabled = false;
  };
  const again = (change: Partial<Stand>) => { stand = { ...stand, ...change }; void attempt(() => stood(null)); };

  return new Promise((finish) => {
    let made: SavedCharacter | null = null;
    go.onclick = () => void attempt(async () => {
      go.disabled = true;
      try {
        const model = await giveSkeleton(skins, solid, joints, studio.library.rig, async (done) => { go.textContent = `Binding the skin, ${percent(done)}`; await breathe(); });
        const file = new Blob([(await exportGlb(model, readRig(model), [], { mesh: true })) as BlobPart]);
        made = {
          id: before?.id ?? crypto.randomUUID(), savedAt: before?.savedAt ?? Date.now(), name: `${original.name.replace(/\.[^.]+$/, "")}.glb`, file,
          rigged: { name: original.name, file: original.file, stand, marks },
        };
        box.close();
      } finally {
        go.textContent = "Give it a skeleton";
        go.disabled = false;
      }
    });
    const box = h("dialog", { class: "rigger", "aria-label": "Place the joints", onclose: () => { box.remove(); finish(made); } },
      h("div", { class: "rig-pictures" }, front, side),
      h("div", { class: "tool" },
        h("h2", {}, "Place the joints"),
        h("p", { class: "hint" }, original.why),
        named,
        check("Move both sides together", both, (on) => { both = on; }),
        slider({ label: "Height", min: 0.3, max: 3.5, step: 0.01, value: stand.height, show: (v) => `${v.toFixed(2)} m`, onset: (v) => {
          const by = v / stand.height;
          stand = { ...stand, height: v };
          void attempt(() => stood(Object.fromEntries(MARKS.map((m) => [m, [marks[m][0] * by, marks[m][1] * by]])) as unknown as Marks));
        } }),
        h("div", { class: "buttons" },
          h("button", { onclick: () => again({ round: (stand.round + 1) % 4 }) }, "Turn it round"),
          h("button", { onclick: () => again({ tip: (stand.tip + 1) % 4 }) }, "Tip it over"),
          h("button", { onclick: () => again({}) }, "Guess again")),
        h("p", { class: "hint" }, "It should face you in the left picture and face left in the right one, with its arms away from its body. Made for bodies with two arms and two legs. The fingers close together, as in a mitten."),
        h("div", { class: "buttons" }, go, h("button", { onclick: () => box.close() }, "Cancel"))));
    document.body.append(box);
    box.showModal();
    void attempt(() => stood(before?.rigged?.marks ?? null, !before));
  });
}

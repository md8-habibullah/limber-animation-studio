/* Sample files for the walkthrough and for the pictures of the manual, all made from the app's own CC0 mannequins. */
import { readFileSync } from "node:fs";

/** The app's own mannequin as a file, changed by hand. */
export const mannequin = (change = () => {}, which = "mannequin") => changed(readFileSync(new URL(`../public/library/characters/${which}.glb`, import.meta.url)), change);
/** A GLB file whose description was changed. */
export function changed(b, change) {
  const long = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + long).toString());
  change(json);
  const text = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const head = Buffer.from(b.subarray(0, 20));
  head.writeUInt32LE(b.length - long + padded.length, 8);
  head.writeUInt32LE(padded.length, 12);
  return Buffer.concat([head, padded, b.subarray(20 + long)]);
}
export const withoutBones = (json) => { delete json.skins; for (const n of json.nodes) delete n.skin; for (const m of json.meshes) for (const p of m.primitives) { delete p.attributes.JOINTS_0; delete p.attributes.WEIGHTS_0; } };
const unnamed = (json) => { for (const [k, b] of json.skins[0].joints.entries()) json.nodes[b].name = `piece${k}`; };
/** Names that say nothing, and one leg too long, so that only a person can tell which bone is which. */
export const nameless = (json) => {
  const shin = json.nodes.find((n) => n.name === "foot_l");
  shin.translation = shin.translation.map((v) => v * 1.8);
  unnamed(json);
};
/** The same question for a body that looks as it should: the last bone of one foot lies in its heel, and that of the other in its ball. */
export const heeled = (json) => {
  for (const [name, by] of [["ball_leaf_l", -0.2], ["ball_leaf_r", 0]]) {
    const tip = json.nodes.find((n) => n.name === name);
    const long = Math.hypot(...tip.translation);
    tip.translation = tip.translation.map((v) => (v / long) * by);
  }
  unnamed(json);
};

/** Runs in the page. Gives whoever is on the stage as an OBJ file without a skeleton, in centimetres, looking aside, with a stick in the left hand. */
export const statue = `const lines = ["o Body"]; let first = 1;
  limber.studio.character.model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const p = o.geometry.getAttribute("position"), v = o.position.clone(), n = o.geometry.index;
    for (let i = 0; i < p.count; i++) { o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld); lines.push("v " + [v.z, v.y, -v.x].map((c) => (c * 100).toFixed(3)).join(" ")); }
    for (let t = 0; t < n.count; t += 3) lines.push("f " + [0, 1, 2].map((k) => n.getX(t + k) + first).join(" "));
    first += p.count;
  });
  // A stick through its left hand, which has no twin in the other one.
  const hand = limber.view.pose.getWorldPos(limber.studio.rig.need("hand_l"));
  lines.push("o Stick");
  for (const [x, y, z] of [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]) lines.push("v " + [hand.z + 0.3 + z * 0.55, hand.y - 0.01 + y * 0.012, -(hand.x + 0.08 + x * 0.012)].map((c) => (c * 100).toFixed(3)).join(" "));
  for (const f of [[1, 4, 3, 2], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]]) lines.push("f " + f.map((k) => k + first - 1).join(" "));
  return lines.join("\\n");`;

/** Runs in the page. Gives one of the animals as an OBJ file without a skeleton, in centimetres, looking aside. */
export const beast = (id) => `const { ANIMALS, buildAnimal } = await import("/src/labs/animals.ts"); const lines = ["o Body"]; let first = 1;
  buildAnimal(ANIMALS[${JSON.stringify(id)}]).traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const p = o.geometry.getAttribute("position"), n = o.geometry.index;
    for (let i = 0; i < p.count; i++) lines.push("v " + [p.getZ(i), p.getY(i), -p.getX(i)].map((c) => (c * 100).toFixed(3)).join(" "));
    for (let t = 0; t < n.count; t += 3) lines.push("f " + [0, 1, 2].map((k) => n.getX(t + k) + first).join(" "));
    first += p.count;
  });
  return lines.join("\\n");`;

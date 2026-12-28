import { Vector3 } from "three";
import { fourLegs } from "./fourlegs";
import { Pose } from "./pose";
import type { Rig } from "./rig";

/**
 * Which bone is which part of a body: a part's name to its bone's name. The spine is `spine1`,
 * `spine2` and so on, from the hips up.
 */
export type Parts = Readonly<Record<string, string>>;
type Found = Map<string, number>;

export const FINGERS = ["thumb", "index", "middle", "ring", "pinky"] as const;
const SIDES = ["l", "r"] as const;
/** The parts a body needs before motion can be moved onto or off it. */
export const NEEDED: readonly string[] = ["pelvis", "head", ...["upperarm", "lowerarm", "hand", "thigh", "calf", "foot"].flatMap((p) => [`${p}_l`, `${p}_r`])];

/** What programs put before a bone's own name. */
const FRONT = /^(?:mixamorig\d*[_ ]?|CC_Base_|ValveBiped[_. ]?|Bip\d+[_ ]?|J_Bip_|DEF[-_]|ORG[-_]|Genesis\d*(?:Male|Female)?[_ ]|SK_|Character\d+_|(?:bn|jnt|joint|bone|rig|b)[_-])/i;
const SIDE: Record<string, "l" | "r"> = { l: "l", left: "l", lf: "l", lft: "l", r: "r", right: "r", rt: "r", rgt: "r" };
/** Words that say nothing about which part a bone is. */
const FILLER = new Set(["c", "m", "x", "bind", "jnt", "joint", "bone", "def", "skin", "sk", "jt", "bn", "stretch", "bend", "main", "deform"]);
/** Bones that help others along, which must not be taken for the part they sit beside. */
const HELPER = /^(?:twist|roll|ik|fk|pole|target|ctrl|control|helper|end|nub|corrective|metacarpal|tip|top|socket|weapon|prop|adj|sec|mch|eye|jaw|hair|site|dummy|null|vb)$/;

const WORDS: Record<string, readonly string[]> = {
  upperarm: ["upperarm", "uparm", "shldr", "humerus", "armupper", "bicep"],
  lowerarm: ["lowerarm", "forearm", "loarm", "lowarm", "elbow", "armlower", "radius"],
  clavicle: ["clavicle", "collar", "collarbone", "clav", "scapula"],
  thigh: ["thigh", "upleg", "upperleg", "legupper", "femur"],
  calf: ["calf", "shin", "lowerleg", "loleg", "lowleg", "leglower", "knee", "tibia"],
  toe: ["ball", "toebase", "toe", "toes"],
};
const KNOWN = new Set([...Object.values(WORDS).flat(), "arm", "leg", "hip", "shoulder", "hand", "wrist", "palm", "foot", "ankle"]);

interface Word { readonly side: "" | "l" | "r"; readonly word: string; readonly n: number }

function wordOf(name: string): Word | null {
  let rest = name.replace(/^.*[:|]/, "");
  for (let before = ""; before !== rest;) { before = rest; rest = rest.replace(FRONT, ""); }
  const biped = /^([LR])[_ ]?Finger(\d)(\d)?$/i.exec(rest);
  if (biped) return { side: SIDE[biped[1]!.toLowerCase()]!, word: FINGERS[Number(biped[2])] ?? "", n: Number(biped[3] ?? 0) + 1 };
  const bits = rest.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/([a-z])(\d)/gi, "$1 $2").replace(/(\d)([a-z])/gi, "$1 $2")
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let side: Word["side"] = "";
  let n = -1;
  const words: string[] = [];
  for (const bit of bits) {
    if (/^\d+$/.test(bit)) n = Number(bit);
    else if (SIDE[bit]) side = SIDE[bit]!;
    else if (!FILLER.has(bit)) words.push(bit);
  }
  if (words[0] === "neck") return { side, word: "neck", n: Math.max(n, 0) };
  // Only a thumb has no other bone before its first one.
  if (words.some((w) => HELPER.test(w) && !(w === "metacarpal" && words.includes("thumb")))) return null;
  let word = words.join("");
  // Some join the side to the name with nothing between them, as in "rhand".
  if (!side && !KNOWN.has(word)) {
    if (/^[lr]/.test(word) && KNOWN.has(word.slice(1))) [side, word] = [word[0] as "l" | "r", word.slice(1)];
    else if (/[lr]$/.test(word) && KNOWN.has(word.slice(0, -1))) [side, word] = [word.at(-1) as "l" | "r", word.slice(0, -1)];
  }
  return { side, word, n };
}

const FINGER = /^(?:hand)?(?:f|finger)?(thumb|index|middle|mid|ring|pinky|pinkie|little|small)(?:finger)?(metacarpal|proximal|intermediate|distal)?$/;
const SAME: Record<string, string> = { mid: "middle", little: "pinky", pinkie: "pinky", small: "pinky" };

/** Sketchfab ends every bone's name in a running number, which would read as part of it. */
function plainNames(rig: Rig): string[] {
  const names = rig.bones.map((b) => b.name);
  const ends = names.map((n) => /_(\d{1,4})$/.exec(n)?.[1]);
  const numbered = ends.filter((e) => e !== undefined);
  return numbered.length > names.length * 0.8 && new Set(numbered.map(Number)).size > numbered.length * 0.95 && names.length > 12 ? names.map((n) => n.replace(/_\d{1,4}$/, "")) : names;
}

function byName(rig: Rig): Found {
  const out: Found = new Map();
  const seen = new Map<string, { bone: number; n: number }>();
  const fingers = new Map<string, { bone: number; n: number }[]>();
  const spine: { bone: number; n: number }[] = [];
  plainNames(rig).forEach((name, bone) => {
    const w = wordOf(name);
    if (!w) return;
    const finger = FINGER.exec(w.word);
    if (finger && w.side) {
      const key = `${SAME[finger[1]!] ?? finger[1]!}_${w.side}`;
      const n = finger[2] ? ["metacarpal", "proximal", "intermediate", "distal"].indexOf(finger[2]) : Math.max(w.n, 0);
      fingers.set(key, [...(fingers.get(key) ?? []), { bone, n }]);
      return;
    }
    const key = w.side ? `${w.word}_${w.side}` : w.word;
    if (key === "spine") spine.push({ bone, n: w.n });
    // Later pieces of a bone that was cut in two carry a number.
    const was = seen.get(key);
    if (!was || w.n < was.n) seen.set(key, { bone, n: w.n });
  });
  const has = (...words: string[]) => { for (const w of words) { const s = seen.get(w); if (s) return s.bone; } return -1; };
  const put = (part: string, bone: number) => { if (bone >= 0 && !out.has(part)) out.set(part, bone); };

  put("root", has("root"));
  put("pelvis", has("pelvis", "hips", "hip"));
  put("neck", has("neck"));
  put("head", has("head", "skull"));
  // Where a file has both, the one the other hangs from carries the whole body.
  const [hip, pelvis] = [has("hips", "hip"), has("pelvis")];
  if (hip >= 0 && pelvis >= 0 && rig.isUnder(pelvis, hip)) out.set("pelvis", hip);
  for (const s of SIDES) {
    const of = (part: string) => has(...WORDS[part]!.map((w) => `${w}_${s}`));
    const [arm, shoulder, leg] = [has(`arm_${s}`), has(`shoulder_${s}`), has(`leg_${s}`)];
    // "Shoulder" is the collarbone in some skeletons and the upper arm in others.
    const upper = of("upperarm") >= 0 ? of("upperarm") : arm >= 0 && of("lowerarm") >= 0 ? arm : shoulder;
    put(`upperarm_${s}`, upper);
    put(`clavicle_${s}`, of("clavicle") >= 0 ? of("clavicle") : shoulder === upper ? -1 : shoulder);
    put(`lowerarm_${s}`, of("lowerarm"));
    const [hand, wrist] = [has(`hand_${s}`, `palm_${s}`), has(`wrist_${s}`)];
    put(`hand_${s}`, wrist >= 0 && (hand < 0 || rig.isUnder(hand, wrist)) ? wrist : hand);
    const lower = of("calf");
    put(`thigh_${s}`, of("thigh") >= 0 ? of("thigh") : lower >= 0 && leg >= 0 ? leg : has(`hip_${s}`));
    put(`calf_${s}`, lower >= 0 ? lower : leg === out.get(`thigh_${s}`) ? -1 : leg);
    const [foot, ankle] = [has(`foot_${s}`), has(`ankle_${s}`)];
    const above = ankle >= 0 && (foot < 0 || rig.isUnder(foot, ankle));
    put(`foot_${s}`, above ? ankle : foot);
    put(`toe_${s}`, of("toe") >= 0 ? of("toe") : above ? foot : -1);
    for (const f of FINGERS) {
      const all = (fingers.get(`${f}_${s}`) ?? []).sort((a, b) => a.n - b.n);
      // Four that start from 0 begin with the bone inside the palm.
      const from = all.length > 3 && all[0]!.n === 0 ? 1 : 0;
      all.slice(from, from + 3).forEach(({ bone }, i) => put(`${f}${i + 1}_${s}`, bone));
    }
  }
  // Blender's Rigify calls everything from the hips to the head the spine. What goes on above the shoulders is neck and head.
  const collar = out.get("clavicle_l") ?? out.get("upperarm_l");
  if (!out.has("head") && collar !== undefined) {
    const above = spine.sort((a, b) => a.n - b.n).filter(({ bone }) => bone !== rig.bones[collar]!.parent && rig.isUnder(bone, rig.bones[collar]!.parent));
    if (above.length) put("head", above.at(-1)!.bone);
    if (above.length > 1) put("neck", above[0]!.bone);
  }
  return out;
}

const chainUp = (rig: Rig, bone: number): number[] => { const out: number[] = []; for (let i = bone; i >= 0; i = rig.bones[i]!.parent) out.push(i); return out; };
const shared = (rig: Rig, a: number, b: number): number => { const up = new Set(chainUp(rig, a)); return chainUp(rig, b).find((i) => up.has(i)) ?? -1; };

/** Puts the bones between hips and neck in as the spine, and makes sure the hips carry both halves of the body. */
function withSpine(rig: Rig, found: Found): Found {
  const out: Found = new Map([...found].filter(([p]) => !/^spine\d/.test(p)));
  const top = out.get("neck") ?? out.get("head") ?? out.get("clavicle_l") ?? out.get("upperarm_l");
  let hips = out.get("pelvis");
  const [l, r] = [out.get("thigh_l"), out.get("thigh_r")];
  if (top === undefined) return out;
  if (l !== undefined && r !== undefined) {
    const fork = shared(rig, shared(rig, l, r), top);
    if (hips === undefined || (fork >= 0 && !rig.isUnder(top, hips))) {
      const rest = new Pose(rig);
      const middle = rest.getWorldPos(l).add(rest.getWorldPos(r)).multiplyScalar(0.5);
      const tall = rest.getWorldPos(top).distanceTo(middle);
      if (fork >= 0 && (hips === undefined || rest.getWorldPos(fork).distanceTo(middle) < tall * 0.5)) out.set("pelvis", (hips = fork));
    }
  }
  if (hips === undefined) return out;
  // Some call the hips the root. A root of its own lies on the floor under them.
  if (out.get("root") === hips) out.delete("root");
  const way = chainUp(rig, top);
  const end = way.findIndex((i) => rig.isUnder(hips!, i));
  const taken = new Set(out.values());
  way.slice(1, end < 0 ? way.length : end).filter((i) => !taken.has(i)).reverse().forEach((i, n) => out.set(`spine${n + 1}`, i));
  return out;
}

/** Whether each limb hangs together the way a body does. */
function sound(rig: Rig, found: Found): boolean {
  if (NEEDED.some((p) => !found.has(p)) || new Set(found.values()).size !== found.size) return false;
  return SIDES.every((s) => ([["upperarm", "lowerarm"], ["lowerarm", "hand"], ["thigh", "calf"], ["calf", "foot"]] as const).every(([a, b]) => rig.isUnder(found.get(`${b}_${s}`)!, found.get(`${a}_${s}`)!)));
}

/** Two matching branches of a skeleton, such as both legs. */
interface Twins { readonly from: number; readonly a: number[]; readonly b: number[]; readonly long: number; readonly size: number; readonly low: number }

/** Finds a body in a skeleton from its shape alone: which branches come in pairs, where they end and how long they are. */
function byShape(rig: Rig): Found | null {
  const rest = new Pose(rig);
  const at = rig.bones.map((_, i) => rest.getWorldPos(i));
  const kids: number[][] = rig.bones.map(() => []);
  rig.bones.forEach((b, i) => { if (b.parent >= 0) kids[b.parent]!.push(i); });
  const far = (a: number, b: number) => at[a]!.distanceTo(at[b]!);
  /** The longest way down from each bone, and how many bones hang from it. */
  const way: number[][] = [];
  const long: number[] = [];
  const size: number[] = [];
  for (let i = rig.size - 1; i >= 0; i--) {
    [way[i], long[i], size[i]] = [[i], 0, 1];
    for (const k of kids[i]!) {
      size[i]! += size[k]!;
      const l = far(i, k) + long[k]!;
      if (l > long[i]!) { long[i] = l; way[i] = [i, ...way[k]!]; }
    }
  }
  const low = Math.min(...at.map((p) => p.y));
  const tall = Math.max(...at.map((p) => p.y)) - low;
  if (!(tall > 0)) return null;
  const alike = (a: number, b: number) => Math.min(long[a]!, long[b]!) > Math.max(long[a]!, long[b]!) * 0.88 && Math.abs(size[a]! - size[b]!) <= Math.max(2, size[a]! * 0.2) && Math.abs(at[way[a]!.at(-1)!]!.y - at[way[b]!.at(-1)!]!.y) < tall * 0.1;
  const twins: Twins[] = [];
  for (let from = 0; from < rig.size; from++) {
    const mine = kids[from]!;
    for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
      const [a, b] = [mine[i]!, mine[j]!];
      if (long[a]! > tall * 0.15 && alike(a, b)) twins.push({ from, a: way[a]!, b: way[b]!, long: long[a]!, size: size[a]!, low: Math.min(...way[a]!.map((k) => at[k]!.y)) - low });
    }
  }
  const legs = twins.filter((t) => t.low < tall * 0.08 && at[t.a[0]!]!.y - low > tall * 0.3).sort((x, y) => x.low - y.low || y.long - x.long)[0];
  if (!legs) return null;
  const arms = twins.filter((t) => t.from !== legs.from && t.size >= 3 && !rig.isUnder(t.from, legs.a[0]!) && !rig.isUnder(t.from, legs.b[0]!) && at[t.a[0]!]!.y > at[legs.from]!.y + tall * 0.08)
    .sort((x, y) => y.long / tall + Math.min(y.size, 20) * 0.02 - (x.long / tall + Math.min(x.size, 20) * 0.02))[0];
  // Front legs also come in pairs. An animal with names we do not know is better matched by hand.
  if (!arms || arms.low < tall * 0.12) return null;

  const found: Found = new Map();
  const leg = (path: readonly number[]): Record<string, number> | null => {
    const [top, bottom] = [at[path[0]!]!.y, Math.min(...path.map((i) => at[i]!.y))];
    const ankle = path.findIndex((i) => at[i]!.y - bottom < (top - bottom) * 0.3);
    if (ankle < 2) return null;
    const half = (top + at[path[ankle]!]!.y) / 2;
    let knee = -1;
    for (let k = 1; k < ankle; k++) if (knee < 0 || Math.abs(at[path[k]!]!.y - half) < Math.abs(at[path[knee]!]!.y - half)) knee = k;
    if (Math.abs(at[path[knee]!]!.y - half) > (top - bottom) * 0.25) return null;
    // Some skeletons have a buttock or hip bone first. The leg itself starts at the last joint up there.
    let thigh = 0;
    for (let k = 1; k < knee; k++) if (top - at[path[k]!]!.y < (top - bottom) * 0.18) thigh = k;
    return { thigh: path[thigh]!, calf: path[knee]!, foot: path[ankle]!, ...(path[ankle + 1] !== undefined && { toe: path[ankle + 1]! }) };
  };
  const arm = (path: readonly number[]): Record<string, number> | null => {
    const fan = path.findIndex((i, n) => n > 1 && kids[i]!.filter((k) => long[k]! > 0 || kids[i]!.length > 3).length >= 3);
    let best: { cost: number; u: number; e: number; h: number } | null = null;
    for (let u = 0; u < path.length; u++) for (let e = u + 1; e < path.length; e++) for (let h = e + 1; h < path.length; h++) {
      if (fan >= 0 && h !== fan) continue;
      const [upper, lower] = [far(path[u]!, path[e]!), far(path[e]!, path[h]!)];
      if (upper < tall * 0.03 || lower < tall * 0.03) continue;
      const cost = Math.abs(Math.log(upper / lower)) + 0.5 * Math.abs(Math.log((upper + lower) / (tall * 0.34)));
      if (!best || cost < best.cost) best = { cost, u, e, h };
    }
    if (!best || best.cost > 1.2) return null;
    return { upperarm: path[best.u]!, lowerarm: path[best.e]!, hand: path[best.h]!, ...(best.u > 0 && { clavicle: path[best.u - 1]! }) };
  };
  const parts = [legs.a, legs.b].map(leg);
  const upper = [arms.a, arms.b].map(arm);
  if ([...parts, ...upper].some((p) => !p)) return null;

  // The feet point forward, and a body that faces forward has its left where up and forward say.
  const up = new Vector3(0, 1, 0);
  const across = at[legs.a[0]!]!.clone().sub(at[legs.b[0]!]!).setY(0).add(at[parts[0]!.foot!]!.clone().sub(at[parts[1]!.foot!]!).setY(0)).normalize();
  const ahead = new Vector3();
  for (const p of parts) if (p!.toe !== undefined) ahead.add(at[p!.toe]!).sub(at[p!.foot!]!);
  // Without toes, the elbows and knees still tell: an arm rests bent forward, a leg backward.
  if (ahead.setY(0).length() < tall * 0.01) for (const p of parts) ahead.add(at[p!.calf!]!).sub(at[p!.thigh!]!.clone().lerp(at[p!.foot!]!, 0.5).setY(at[p!.calf!]!.y));
  if (ahead.setY(0).length() < tall * 0.002) ahead.set(0, 0, 1);
  const aIsLeft = across.dot(up.clone().cross(ahead)) > 0;
  const armIsLeft = across.dot(at[upper[0]!.hand!]!.clone().sub(at[upper[1]!.hand!]!)) > 0 === aIsLeft;
  for (const [n, limb] of parts.entries()) for (const [k, v] of Object.entries(limb!)) found.set(`${k}_${(n === 0) === aIsLeft ? "l" : "r"}`, v);
  for (const [n, limb] of upper.entries()) {
    const s = (n === 0) === armIsLeft ? "l" : "r";
    for (const [k, v] of Object.entries(limb!)) found.set(`${k}_${s}`, v);
    fingersOf(limb!.hand!, s);
  }

  function fingersOf(hand: number, s: "l" | "r"): void {
    const chains = kids[hand]!.map((k) => way[k]!).filter((c) => c.length >= 2).map((c) => (c.length > 3 && far(hand, c[0]!) < far(hand, c[1]!) * 0.4 ? c.slice(1) : c)).sort((a, b) => long[b[0]!]! - long[a[0]!]!).slice(0, 5);
    if (!chains.length) return;
    const put = (f: string, c: readonly number[]) => c.slice(0, 3).forEach((b, i) => found.set(`${f}${i + 1}_${s}`, b));
    if (chains.length === 1) { put("middle", chains[0]!); return; }
    const aim = (c: readonly number[]) => at[c.at(-1)!]!.clone().sub(at[c[0]!]!).normalize();
    const mean = chains.reduce((v, c) => v.add(aim(c)), new Vector3()).normalize();
    // The thumb starts nearest the wrist and points away from the rest.
    const reach = Math.max(...chains.map((c) => far(hand, c[0]!)));
    const odd = (c: readonly number[]) => aim(c).dot(mean) + 2 * (far(hand, c[0]!) / reach);
    const thumb = chains.reduce((a, b) => (odd(b) < odd(a) ? b : a));
    const others = chains.filter((c) => c !== thumb).sort((a, b) => far(thumb[1]!, a[0]!) - far(thumb[1]!, b[0]!));
    put("thumb", thumb);
    others.forEach((c, i) => put((others.length === 1 ? ["middle"] : ["index", "middle", others.length === 3 ? "pinky" : "ring", "pinky"])[i]!, c));
  }

  // The head is up from where the arms begin, near the middle of the body.
  const chest = arms.from;
  const middle = at[legs.from]!;
  const side = (i: number) => Math.abs(at[i]!.clone().sub(middle).setY(0).dot(across));
  const higher = (i: number): number[] => {
    const next = kids[i]!.filter((k) => side(k) < tall * 0.04 && k !== arms.a[0] && k !== arms.b[0] && at[k]!.y > at[chest]!.y).sort((a, b) => Math.max(...way[b]!.map((x) => at[x]!.y)) - Math.max(...way[a]!.map((x) => at[x]!.y)))[0];
    return next === undefined ? [] : [next, ...higher(next)];
  };
  let neck = higher(chest);
  if (!neck.length) return null;
  const busy = neck.findIndex((i, n) => n > 0 && kids[i]!.length > 1);
  if (busy > 0) neck = neck.slice(0, busy + 1);
  else if (neck.length > 2 && !kids[neck.at(-1)!]!.length) neck = neck.slice(0, -1);
  found.set("head", neck.at(-1)!);
  if (neck.length > 1) found.set("neck", neck[0]!);
  const hips = shared(rig, legs.from, chest);
  if (hips < 0) return null;
  found.set("pelvis", hips);
  return found;
}

const named = (rig: Rig, found: Found): Parts => Object.fromEntries([...found].map(([p, i]) => [p, rig.bones[i]!.name]));

/** What a skeleton's names say, for one that is known to be named well, such as the library's own. */
export function partsByName(rig: Rig): Parts {
  let parts = known.get(rig);
  if (!parts) known.set(rig, (parts = named(rig, withSpine(rig, byName(rig)))));
  return parts;
}
const known = new WeakMap<Rig, Parts>();

export interface Matched {
  readonly parts: Parts;
  readonly how: "names" | "shape";
  /** Parts a body needs that were not found. */
  readonly gaps: readonly string[];
}

/** Finds the parts of a body in any skeleton: by name first, and by its shape where the names say too little. */
export function matchParts(rig: Rig): Matched {
  const names = withSpine(rig, byName(rig));
  if (sound(rig, names)) return { parts: named(rig, names), how: "names", gaps: [] };
  const shape = byShape(rig);
  if (shape) {
    const both = withSpine(rig, new Map([...shape, ...names]));
    // Names that fit the shape are better than a guess; names that break it are not.
    const best = sound(rig, both) && fits(rig, both, shape) ? both : withSpine(rig, shape);
    if (sound(rig, best)) return { parts: named(rig, best), how: "shape", gaps: [] };
  }
  const animal = byLegs(rig, names);
  if (animal) return { parts: named(rig, animal), how: "shape", gaps: [] };
  return { parts: named(rig, names), how: "names", gaps: NEEDED.filter((p) => !names.has(p)) };
}
/** An animal, from its head's name and its four legs. */
function byLegs(rig: Rig, names: Found): Found | null {
  const plain = plainNames(rig);
  const called = (word: RegExp) => plain.findIndex((n) => word.test(n) && !/(?:end|nub|tip|top|ik|ctrl|target)$/i.test(n));
  let head = names.get("head") ?? called(/head|skull/i);
  if (head < 0) head = called(/neck/i);
  const neck = names.get("neck");
  const made = (h: number): Found | null => {
    const legs = fourLegs(rig, h);
    const found = legs && withSpine(rig, new Map([...legs, ["head", h], ...(neck !== undefined && neck !== h && rig.isUnder(h, neck) ? [["neck", neck] as const] : [])]));
    return found && sound(rig, found) ? found : null;
  };
  if (head >= 0) return made(head);
  // Without a name, the head is up from where the front legs begin. Skeletons start at the hips, so the tail is not.
  const rest = new Pose(rig);
  const ends = rig.bones.map((_, i) => i).filter((i) => !rig.bones.some((b) => b.parent === i)).map((i) => (/_end$|nub$/i.test(rig.bones[i]!.name) ? rig.bones[i]!.parent : i)).filter((i) => i >= 0);
  for (const h of [...new Set(ends)].sort((a, b) => rest.getWorldPos(b).y - rest.getWorldPos(a).y)) {
    const found = made(h);
    if (!found) continue;
    const [front, hind] = [shared(rig, found.get("upperarm_l")!, found.get("upperarm_r")!), shared(rig, found.get("thigh_l")!, found.get("thigh_r")!)];
    if (front !== hind && rig.isUnder(front, hind) && rig.isUnder(h, front)) return found;
  }
  return null;
}
/** Whether the names put each needed part on the same limb as the shape does. */
const fits = (rig: Rig, a: Found, b: Found) => NEEDED.every((p) => rig.isUnder(a.get(p)!, b.get(p)!) || rig.isUnder(b.get(p)!, a.get(p)!));

/** The same for every file with this skeleton, so an answer given once is kept for the next file. */
export const skeletonKey = (rig: Rig): string => rig.bones.map((b) => `${b.parent}:${b.name}`).join("\n");

const LABELS: Record<string, string> = {
  root: "Root", pelvis: "Hips", neck: "Neck", head: "Head", clavicle: "Collarbone", upperarm: "Upper arm", lowerarm: "Lower arm", hand: "Hand",
  thigh: "Upper leg", calf: "Lower leg", foot: "Foot", toe: "Toes", thumb: "Thumb", index: "Index finger", middle: "Middle finger", ring: "Ring finger", pinky: "Little finger", spine: "Spine",
};
/** A part's name for people, such as "left upper arm" for `upperarm_l`. */
export function partLabel(part: string): string {
  const [, name, n, side] = /^([a-z]+)(\d)?(?:_([lr]))?$/.exec(part)!;
  const text = `${LABELS[name!] ?? name}${n ? ` ${n}` : ""}`;
  return side ? `${side === "l" ? "Left" : "Right"} ${text.toLowerCase()}` : text;
}

const foundIn = (rig: Rig, parts: Parts): Found => new Map(Object.entries(parts).map(([p, name]) => [p, rig.find(name)] as const).filter(([, bone]) => bone >= 0));

/** Fills in the spine between the hips and the neck of a pairing that a person made. */
export const withSpineOf = (rig: Rig, parts: Parts): Parts => named(rig, withSpine(rig, foundIn(rig, parts)));

/** What keeps a body from moving by this pairing, in words, or null when nothing does. */
export function wrongWith(rig: Rig, parts: Parts): string | null {
  const found = foundIn(rig, parts);
  const gaps = NEEDED.filter((p) => !found.has(p));
  if (gaps.length) return gaps.length === 1 ? `${partLabel(gaps[0]!)} has no bone yet.` : `${gaps.length} parts have no bone yet.`;
  const by = new Map<number, string>();
  for (const [p, bone] of found) {
    if (by.has(bone)) return `${partLabel(by.get(bone)!)} and ${partLabel(p).toLowerCase()} have the same bone.`;
    by.set(bone, p);
  }
  for (const s of SIDES) for (const [a, b] of [["upperarm", "lowerarm"], ["lowerarm", "hand"], ["thigh", "calf"], ["calf", "foot"]] as const)
    if (!rig.isUnder(found.get(`${b}_${s}`)!, found.get(`${a}_${s}`)!)) return `${partLabel(`${b}_${s}`)} does not hang from ${partLabel(`${a}_${s}`).toLowerCase()}.`;
  return null;
}

const SWAPS: readonly (readonly [RegExp, (m: string) => string])[] = [
  [/left|right/i, (m) => ({ left: "right", Left: "Right", LEFT: "RIGHT", right: "left", Right: "Left", RIGHT: "LEFT" })[m] ?? m],
  [/(?<=^|[^A-Za-z])[LRlr](?=$|[^A-Za-z])/, (m) => ({ L: "R", R: "L", l: "r", r: "l" })[m]!],
  [/(?<=[a-z0-9])[LR]$/, (m) => (m === "L" ? "R" : "L")],
  [/^[LRlr](?=[A-Z])/, (m) => ({ L: "R", R: "L", l: "r", r: "l" })[m]!],
  [/^[lr]/, (m) => (m === "l" ? "r" : "l")],
];
/** The bone with the other side's name, or -1. */
export function twinByName(rig: Rig, bone: number): number {
  const { name } = rig.bones[bone]!;
  for (const [find, swap] of SWAPS) {
    const other = find.test(name) ? rig.find(name.replace(find, swap)) : -1;
    if (other >= 0 && other !== bone) return other;
  }
  return -1;
}
/** The same bone on the other side of the body, by its name or else by its place, or -1. */
export function twinOf(rig: Rig, bone: number): number {
  const called = twinByName(rig, bone);
  if (called >= 0) return called;
  const rest = new Pose(rig);
  const at = rig.bones.map((_, i) => rest.getWorldPos(i));
  const size = Math.max(...(["x", "y", "z"] as const).map((k) => Math.max(...at.map((p) => p[k])) - Math.min(...at.map((p) => p[k]))));
  const deep = (i: number) => chainUp(rig, i).length;
  let best = { bone: -1, off: size * 0.03 };
  for (const k of ["x", "z"] as const) {
    const values = at.map((p) => p[k]).sort((a, b) => a - b);
    // Most bones of a body lie on its middle or in pairs about it.
    const middle = (values[0]! + values.at(-1)!) / 2;
    const want = at[bone]!.clone();
    if (Math.abs(want[k] - middle) < size * 0.02) continue;
    want[k] = 2 * middle - want[k];
    at.forEach((p, i) => { const off = p.distanceTo(want); if (i !== bone && deep(i) === deep(bone) && off < best.off) best = { bone: i, off }; });
  }
  return best.bone;
}

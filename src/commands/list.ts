import { type Field, group, int, list, named, need, num, one, point, type Schema, objectOf, some, type SettingsOf, text, yes } from "./fields";

/*
 * Everything Limber can do, by name. The buttons, the keys, the help and the AI tools all read this
 * list, so none of them can fall behind. It holds descriptions only, and no code of the app, because
 * the program that AI apps start reads it too. What each command does is in `ui/acts.ts`.
 */

/** What may happen when it runs. */
export type Effect =
  /** Nothing changes. */
  | "looks"
  /** The stage changes, as one step of undo. */
  | "changes"
  /** Something is kept in the app, or a file is written. */
  | "keeps"
  /** Something is lost for good, so a person has to agree. */
  | "deletes";

interface Info<S> {
  readonly title: string;
  readonly about: string;
  readonly settings: S;
  readonly effect: Effect;
  /** It is a tool of its own for AI apps. The others are reached through `run_command`. */
  readonly tool?: true;
  /** For small AI models: the settings they get. Commands without this are left out for them. */
  readonly simple?: readonly string[];
  /** For people only: it is about the screen, and says nothing to an AI. */
  readonly screen?: true;
  /** Its keys, the first of which is shown. */
  readonly keys?: readonly string[];
  /** It needs no settings from a person, so it can be run from the search box. */
  readonly quick?: true;
}
const command = <const S extends Readonly<Record<string, Field<unknown>>>>(info: Info<S>): Info<S> => info;

// Names ------------------------------------------------------------------------------------------
// They repeat what the tools in `labs` offer. `tests/commands.test.ts` fails when the two differ.
export const LOOK_NAMES = ["tired", "proud", "sneaky", "heavy", "lively", "stiff"] as const;
export const DIRECTION_NAMES = ["forward", "forward left", "left", "back left", "back", "back right", "right", "forward right"] as const;
export const PROP_NAMES = ["sword", "axe", "spear", "pistol", "rifle", "shield", "torch"] as const;
export const HAND_NAMES = ["open", "relaxed", "fist", "point", "thumb_up", "peace"] as const;
export const ANIMAL_NAMES = ["horse", "deer", "dog", "cat", "bear"] as const;
export const GAIT_NAMES = ["stand", "walk", "pace", "trot", "canter", "gallop", "bound"] as const;
export const PIECE_NAMES = ["crate", "wall", "door", "steps", "table", "chair", "tree", "rock", "lamp"] as const;
export const STYLE_NAMES = ["plain", "wash", "dots", "flat", "line"] as const;
export const BACKDROP_NAMES = ["desk", "white", "day", "dusk", "night", "clear"] as const;
export const SIZE_NAMES = ["wide", "full", "medium", "close", "detail"] as const;
export const LEVEL_NAMES = ["eye", "low", "high", "top", "shoulder"] as const;
export const RATIO_NAMES = ["16:9", "4:3", "1:1", "3:4", "9:16", "2.39:1"] as const;
export const PAPER_NAMES = ["comic", "a4", "square", "screen", "scroll"] as const;
export const LAYOUT_NAMES = ["one", "two", "three", "four", "open", "close", "five", "six", "seven", "nine", "strip"] as const;
export const BALLOON_NAMES = ["speech", "thought", "shout", "caption", "sound"] as const;
const SIDED = ["shoulder", "upper_arm", "lower_arm", "hand", "upper_leg", "lower_leg", "foot", "toes"] as const;
export const BODY_PARTS = ["hips", "back", "neck", "head", ...SIDED.flatMap((p) => [`${p}_l`, `${p}_r`] as const)] as const;
export type BodyPart = (typeof BODY_PARTS)[number];
export const VIEW_NAMES = ["front", "back", "left", "right", "three_quarter", "back_three_quarter", "top", "screen"] as const;
export const CLOSE_NAMES = ["whole", "upper_body", "head", "hand_l", "hand_r", "legs", "feet"] as const;
export const MARK_NAMES = ["head", ...["l", "r"].flatMap((s) => ["shoulder", "elbow", "wrist", "tip", "hip", "knee", "ankle", "toe"].map((p) => `${p}_${s}`))] as const;

const animation = "A library id such as \"Walk_Loop\", or the name of one of My animations";
const partial = (what: string) => num(`${what}, as a share: 1 leaves it alone`, 0, 2);
const frames = { from: int("First frame to keep", 0, 100_000), to: int("Last frame to keep", 0, 100_000) };

const change = group("One part, and how it changes from what it does on that frame. Angles in degrees, left and right are the character's own", {
  part: need(one("Which part", BODY_PARTS)),
  forward: num("Hips, back, neck, head: tips forward and down. Arms and legs: the far end swings forward and up. Hand and foot: the tip goes up", -180, 180),
  out: num("Arms and legs: away from the body, sideways. Hips, back, neck, head: leans toward its left", -180, 180),
  twist: num("Hips, back, neck, head: turns toward its left. Arms and legs: rolls inward about its own length", -180, 180),
  bend: num("lower_arm and lower_leg only: bends the elbow or knee more. Less than 0 straightens it", -170, 170),
  move: point("Hips, hands and feet only: moves it by [to its left, up, forward] in metres. The arm or leg follows, the hand stays in line with its forearm, and moving the hips leaves the feet where they are", 3),
  to: point("Hands and feet only: puts it at [to its left, up from the floor, forward] in metres, measured from the floor under its hips", 3),
  fingers: one("Hands only: the shape the fingers make, whatever they did before", HAND_NAMES),
});

// The list ---------------------------------------------------------------------------------------
export const COMMANDS = {
  // Know
  get_state: command({
    title: "What is open", effect: "looks", tool: true, simple: [],
    about: "Says what is on the stage: the character, the animation with its length and layers, what it holds, what can be undone, and what is waiting for the user. Call it first, and again when the user may have changed something.",
    settings: {},
  }),
  search: command({
    title: "Search", effect: "looks", tool: true, simple: ["words", "kind"],
    about: "Finds animations, characters, things to hold, set pieces and animals by words. Gives the ids that other tools take. The library has 85 animations: walking, running, jumping, fighting, climbing, working, sitting, talking and dancing. Leave the words out to list everything of a kind.",
    settings: {
      words: text("Words to look for, such as \"walk\" or \"sword attack\""),
      kind: one("What to look for. Animations if left out, those of the library and your own", ["animations", "my_animations", "characters", "props", "set_pieces", "animals"]),
    },
  }),

  // Bring in
  import_files: command({
    title: "Import files", effect: "keeps", tool: true, simple: ["files"], keys: ["Ctrl+I"], quick: true,
    about: "Brings in characters and animations from files, folders or ZIPs: GLB, glTF, FBX, OBJ, DAE, VRM, USDZ, BVH, VRMA. A character with a skeleton keeps it. A model without one is given a skeleton here, with fingers. The first character goes on the stage. The answer says what was found, put right or missing, and shows a picture of a new skeleton: look at it.",
    settings: {
      files: need(list("Paths of files or folders in the allowed folders", text("A path, whole or from the first allowed folder"), 1, 50)),
      as: one("What they are. Limber decides if left out", ["rigged_character", "unrigged_model", "animations", "prop"]),
      only: list("For a ZIP or folder with much in it: bring in only files whose name holds one of these words", text("Part of a file name"), 1, 50),
    },
  }),
  pair_bones: command({
    title: "Pair bones", effect: "keeps", tool: true,
    about: "Says which bone is which part of the body, for a character whose bones Limber did not understand. `import_files` lists its bones. Once is enough for each kind of skeleton. The right side is filled in from the left where it can be.",
    settings: {
      character: text("Its name. The one waiting for this if left out"),
      bones: need(named("Body part to bone name. Needed: pelvis, head, and for l and r: upperarm, lowerarm, hand, thigh, calf, foot. Also: neck, clavicle_l, toe_l, thumb1_l, index1_l, middle1_l, ring1_l, pinky1_l", text("Name of the bone"))),
    },
  }),
  move_joints: command({
    title: "Move joints", effect: "keeps", tool: true,
    about: "Makes the skeleton of a model that was rigged here again, with joints put elsewhere. Use it when the picture after `import_files` or a test animation shows a joint in the wrong place. Without joints it finds them all again.",
    settings: {
      character: text("Its name. The one on the stage if left out"),
      joints: some("New places in metres: [to its left, up from the floor, forward], measured from the floor under its middle", MARK_NAMES, point("[to its left, up, forward]", 3)),
      both_sides: yes("Moves the same joint on the other side too. On if left out"),
      quarter_turns: int("Turns it round by quarters, if it does not face forward", 0, 3),
      height: num("Its height in metres", 0.1, 10),
    },
  }),

  // See
  take_picture: command({
    title: "Take a picture", effect: "looks", tool: true, simple: ["count", "from"],
    about: "Shows the character on several frames side by side, each with its frame number, so you can judge the movement. Do this after every change that matters. It does not change anything.",
    settings: {
      frames: list("Frames to show. The one on the screen if neither this nor `count` is given", int("A frame", 0, 100_000), 1, 24),
      count: int("Or: this many frames, spread evenly over the animation", 1, 24),
      from: one("Where the camera is, as seen from the character. `screen` is what the user sees now. three_quarter if left out", VIEW_NAMES),
      close: one("What to look at closely. The whole body if left out", CLOSE_NAMES),
      size: int("Pixels each picture is high. 360 if left out", 160, 1024),
    },
  }),
  measure: command({
    title: "Measure the animation", effect: "looks", tool: true, simple: [],
    about: "Measures what a picture does not show: when each foot is on the floor and how far it slides, feet under the floor, sudden jumps between frames, whether a loop closes, height and speed. Says which tool puts each problem right.",
    settings: {},
  }),

  // Change
  open_animation: command({
    title: "Open an animation", effect: "changes", tool: true, simple: ["animation"],
    about: "Puts an animation on the character on the stage, moved onto its own body. It takes the place of the one that is there, which undo brings back.",
    settings: { animation: need(text(animation)) },
  }),
  use_character: command({
    title: "Use a character", effect: "changes", tool: true, simple: ["character"],
    about: "Puts another character on the stage. It takes over the animation that is there.",
    settings: { character: need(text("Its name or id, from `search`")) },
  }),
  pose: command({
    title: "Pose", effect: "changes", tool: true,
    about: "Changes how parts of the body are held, on one frame or on several, as a new layer over the animation. Each key says how a part changes from what the animation does there. In between, the change is blended, and it fades in before the first key and out after the last. To hold a change through the whole animation, give one key and `whole: true`. Work in small steps and take a picture after each.",
    settings: {
      name: text("What it does, in a few words. The layer gets this name"),
      keys: need(list("Moments, in order", group("One moment", {
        frame: need(int("The frame it is reached on", 0, 100_000)),
        parts: need(list("The parts that change", change, 1, 40)),
      }), 1, 120)),
      fade: int("Frames it takes to fade in before the first key and out after the last. 6 if left out", 0, 1000),
      whole: yes("Holds the first key before it and the last key after it, instead of fading"),
      ease: one("How it goes from key to key. smooth if left out", ["smooth", "linear", "step"]),
    },
  }),
  edit_layer: command({
    title: "Change a layer", effect: "changes", tool: true,
    about: "Works on the layers of changes over the animation: makes one weaker or stronger, mutes or deletes it, moves its keys in time, or folds all of them into the animation.",
    settings: {
      layer: text("Its name. The newest if left out"),
      do: need(one("What to do", ["strength", "mute", "unmute", "delete", "shift", "merge_all"])),
      strength: num("For strength: 1 is full", 0, 1),
      frames: int("For shift: frames later, or earlier if less than 0", -100_000, 100_000),
    },
  }),
  reshape: command({
    title: "Reshape", effect: "changes", tool: true, simple: ["manner", "speed", "direction"],
    about: "Changes the timing, mood and bearing of the whole animation: cut it, speed it or a part of it up, hold a moment, play it backward, make it tired, proud, sneaky, heavy, lively or stiff, let each part of the body move more or less, lean, crouch, or walk in another direction. Settings can be given together.",
    settings: {
      manner: one("A ready mood. The other settings change it further", LOOK_NAMES),
      ...frames,
      speed: num("1 is as it is, 2 twice as fast", 0.25, 3),
      keep_rest: yes("Changes the speed from `from` to `to` only, and keeps what comes before and after"),
      hold: num("Seconds the last of these frames is held still. With `keep_rest` it goes on after that", 0, 10),
      reverse: yes("Plays it backward"),
      arms: partial("How much the arms move"), back: partial("How much the back moves"), head: partial("How much the head moves"), legs: partial("How much the legs move"),
      lean: num("Degrees leaned forward", -30, 45),
      head_down: num("Degrees the head is lowered", -40, 45),
      arms_out: num("Degrees the arms are held away from the body", -20, 60),
      crouch: num("Centimetres lower", 0, 35),
      feet_apart: num("Centimetres the feet are wider apart", -10, 40),
      direction: one("Which way it goes, for a walk or run that goes forward. The chest keeps facing ahead", DIRECTION_NAMES),
    },
  }),
  add_weight: command({
    title: "Give it weight", effect: "changes", tool: true, simple: ["stop_sliding", "close_loop", "in_place"],
    about: "Puts physical faults right and adds weight: stops planted feet from sliding, closes a loop, smooths jitter, makes jumps as high as their time in the air asks for, lets the upper body drag behind, and shows a heavier or lighter body.",
    settings: {
      stop_sliding: yes("Keeps planted feet where they are"),
      close_loop: yes("Makes the end meet the start"),
      in_place: yes("Takes the travel over the floor out, as most games expect"),
      smooth: num("Smooths jitter. 0.3 is gentle", 0, 1),
      real_jumps: num("Fits the height of jumps to gravity", 0, 1),
      follow_through: num("The upper body drags behind the hips and swings past", 0, 1),
      kilograms: num("Weight of the body. 75 leaves it alone, more sinks lower", 35, 150),
    },
  }),
  join: command({
    title: "Join animations", effect: "changes", tool: true, simple: ["animations"],
    about: "Plays several animations one after another as one. Each starts where the last one ends, facing the same way.",
    settings: {
      animations: need(list("In order", group("One of them", {
        animation: need(text(`${animation}, or "stage" for what is on the stage now`)),
        overlap: int("Frames it blends with the one before it. 8 if left out", 0, 60),
        times: int("How often it plays. Once if left out", 1, 20),
      }), 1, 30)),
      name: text("Name of the result"),
    },
  }),
  fall: command({
    title: "Make it fall", effect: "changes", tool: true,
    about: "Lets the character go limp on a frame and fall by physics, pushed or not, and get up again if it lands on its back. For people, not animals.",
    settings: {
      frame: int("The frame it goes limp on. The one on the screen if left out", 0, 100_000),
      pushed_from: one("The side the push comes from. front if left out", ["front", "front left", "left", "back left", "back", "back right", "right", "front right"]),
      push: num("How hard, in metres a second. 0 only drops it. 1.6 if left out", 0, 5),
      land: one("How it should end up lying. Pushes close to this one are tried until it does", ["back", "front", "side"]),
      part: one("What is pushed. chest if left out", ["chest", "head", "hips", "upper_arm_l", "upper_arm_r", "upper_leg_l", "upper_leg_r"]),
      stiffness: num("How much it holds its pose: 0 is limp. 0.15 if left out", 0, 1),
      seconds: num("How long the fall is worked out. 3 if left out", 1, 8),
      get_up: yes("Gets up afterwards. On if left out"),
      kilograms: num("Weight of the body. 75 if left out", 30, 150),
    },
  }),
  hold: command({
    title: "Hold something", effect: "changes", tool: true, simple: ["thing", "hand"],
    about: "Puts something in a hand and closes the fingers around it, or takes it away with `nothing`. What is held is part of files exported with the character. For people, not animals.",
    settings: {
      thing: need(text(`One of: nothing, ${PROP_NAMES.join(", ")}, or the name of an imported prop`)),
      hand: one("right if left out", ["right", "left"]),
      both_hands: yes("The free hand takes a second grip, as far as the arm allows. For sword, axe, spear, pistol and rifle"),
      closed: num("How far the fingers close. 1 if left out", 0, 1),
      move: point("Moves it in the hand by [sideways, along the grip, forward] in metres", 3),
      turn: point("Turns it in the hand by [tip, twist, roll] in degrees", 3),
    },
  }),
  make_animal: command({
    title: "Make an animal", effect: "changes", tool: true,
    about: "Builds a four-legged animal, puts it on the stage and lets it stand, walk, pace, trot, canter, gallop or bound. If the same animal is there already, only what is given changes.",
    settings: {
      animal: need(one("Which one", ANIMAL_NAMES)),
      gait: one("How it moves. walk if left out", GAIT_NAMES),
      stride: num("Length of a stride: 1 is natural", 0.4, 1.4), tempo: num("1 is natural", 0.5, 1.6), lift: num("Height of the step: 1 is natural", 0.2, 2.5),
      bounce: num("1 is natural", 0, 2), sway: num("1 is natural", 0, 2.5), creep: num("Lowers body and head, as if stalking", 0, 1),
      head: num("Degrees the head is raised", -45, 30), tail: num("Degrees the tail is raised", -40, 70),
      strides: int("Strides in the animation", 1, 8), travel: yes("Moves forward over the floor instead of on the spot"),
      size: num("Its size: 1 is natural", 0.5, 2.5), color: text("Color of its coat, such as #8a5a3b"),
    },
  }),

  // Make
  make_sprites: command({
    title: "Make sprites", effect: "keeps", tool: true,
    about: "Draws the animation as a sprite sheet with a clear background, one row for each direction, and writes a ZIP with the PNG and a JSON list of the frames.",
    settings: {
      directions: int("How many: 1, 4, 8 or 16. 8 if left out", 1, 16),
      camera: num("Degrees the camera looks down: 0 from the side, 30 three-quarter, 75 from above. 30 if left out", 0, 89),
      size: int("Pixels each picture is wide and high. 128 if left out", 16, 1024),
      every: int("Takes a picture every so many frames. 3 if left out", 1, 30),
      file: text("Name or path of the file"),
    },
  }),
  make_shot: command({
    title: "Make a shot", effect: "keeps", tool: true,
    about: "Sets up a scene, frames it and adds its picture to the storyboard. Give who is in it, or leave `people` out to keep the scene as it is and only move the camera. Shots become storyboards and comic pages.",
    settings: {
      people: list("Who is in the scene. The first one goes on the stage", group("Someone", {
        character: text("Its name. The one on the stage if left out"),
        animation: text(`${animation}. What is on the stage if left out`),
        frame: int("The frame of it that is shown. The middle one if left out", 0, 100_000),
        place: point("Where it stands on the floor: [to the right of the picture's middle, toward the camera], in metres, for a camera at `around: 0`", 2),
        facing: num("Degrees: 0 faces the camera at `around: 0`, 90 faces the right of that picture", -360, 360),
        holds: one("In the right hand", PROP_NAMES),
        color: text("Color of its body, such as #7a8fb0"),
      }), 1, 12),
      pieces: list("Things in the scene", group("A thing", {
        piece: need(one("Which one", PIECE_NAMES)), place: need(point("Where it stands, as for people", 2)), facing: num("Degrees", -360, 360), size: num("1 is natural", 0.3, 3), color: text("Such as #a98a63"),
      }), 0, 40),
      shows: one("How much of them. full if left out", SIZE_NAMES),
      level: one("Height of the camera. eye if left out", LEVEL_NAMES),
      around: num("Degrees the camera stands round the scene: 0 is the side that places are given from, 90 its right, 180 behind. 30 if left out", -180, 180),
      at: int("Number of the person it looks at, for medium, close and detail. 1 if left out", 1, 12),
      lens: one("Length of the lens in millimetres. 40 if left out", ["18", "28", "40", "60", "100"]),
      tip: num("Degrees the picture is tipped", -30, 30),
      ratio: one("Shape of the picture. 16:9 if left out", RATIO_NAMES),
      style: one("How it is drawn: plain as on the stage, wash grey ink wash, dots ink and dots, flat flat color, line lines only. plain if left out", STYLE_NAMES),
      backdrop: one("What is behind them. desk if left out", BACKDROP_NAMES),
      note: text("What happens here, for the storyboard"),
      replaces: int("Number of a shot of yours that this one takes the place of, when it did not come out well", 1, 10_000),
    },
  }),
  make_comic: command({
    title: "Make a comic", effect: "keeps", tool: true,
    about: "Makes comic pages from shots of the storyboard, with balloons, and writes them as one PDF. Places on a page are from [0, 0] at the top left to [1, 1] at the bottom right.",
    settings: {
      paper: one("comic if left out", PAPER_NAMES),
      pages: need(list("The pages, in order", group("A page", {
        layout: need(one("Panels: one, two (rows), three (rows), four (2 by 2), open (wide, then 2), close (2, then wide), five, six, seven, nine (3 by 3), strip (3 beside each other)", LAYOUT_NAMES)),
        shots: need(list("Numbers of the shots, a panel each. 0 leaves one empty", int("A shot", 0, 10_000), 1, 9)),
        balloons: list("What is said", group("A balloon", {
          kind: need(one("Which kind", BALLOON_NAMES)), text: need(text("The words")), at: need(point("Its middle on the page", 2)), tail: point("Where its tail points, such as a mouth", 2), size: num("1 is normal", 0.5, 3),
        }), 0, 40),
        slant: num("How far the panels lean", 0, 1),
      }), 1, 40)),
      file: text("Name or path of the PDF"),
    },
  }),

  // Give out
  export: command({
    title: "Export", effect: "keeps", tool: true, simple: ["format", "file"], keys: ["Ctrl+E"], quick: true,
    about: "Writes a file of what is on the stage. fbx for Unreal, Unity, Blender and Maya; glb for Godot, Blender and the web; webm a video; png one picture a frame in a ZIP. An FBX or GLB is opened again and compared before it is handed over. An existing file is never written over: a number is added to the name.",
    settings: {
      format: need(one("Kind of file", ["fbx", "glb", "webm", "png"])),
      file: text("Name or path. Taken from the animation if left out"),
      what: one("stage: what is there now. my_animations: all of them in one file. stage if left out", ["stage", "my_animations"]),
      animations: list("Or these, all in one file", text(animation), 1, 100),
      character: yes("Includes the character. Off: only the skeleton and the animation. On if left out"),
      in_place: yes("Takes the travel over the floor out"),
      width: int("For webm and png: pixels wide. 1280 if left out", 160, 3840),
      from: one("For webm and png: where the camera is. three_quarter if left out", VIEW_NAMES),
      times: int("For webm: how often it plays. Once if left out", 1, 10),
    },
  }),
  save: command({
    title: "Save to My animations", effect: "keeps", tool: true, simple: ["name"], keys: ["Ctrl+S"], quick: true,
    about: "Keeps the animation on the stage under a name in My animations, inside Limber. Save before you go on to another animation. This is not a file: use `export` for that.",
    settings: { name: need(text("Its name")) },
  }),
  undo: command({
    title: "Undo", effect: "changes", tool: true, simple: [], keys: ["Ctrl+Z"], quick: true,
    about: "Takes back the last changes on the stage.",
    settings: { steps: int("How many. 1 if left out", 1, 200) },
  }),

  // By name, through `run_command`
  redo: command({ title: "Redo", effect: "changes", keys: ["Ctrl+Shift+Z", "Ctrl+Y"], quick: true, about: "Does again what was undone.", settings: { steps: int("How many. 1 if left out", 1, 200) } }),
  walk_path: command({
    title: "Walk a path", effect: "changes",
    about: "Walks or runs the character over the floor from place to place, standing still where you say, and doing moves on the way. The result is one animation. For people, not animals.",
    settings: {
      path: need(list("Places in order. It starts at [0, 0], facing [0, 1]", group("The next place", {
        to: need(point("[to its left, forward] at the start, in metres", 2)), run: yes("Runs there"), wait: num("Seconds it stands still there", 0, 30),
        then: one("What it does on arriving", ["jump", "roll", "punch", "swing", "reach"]),
      }), 1, 60)),
      name: text("Name of the result"),
    },
  }),
  mirror: command({ title: "Mirror", effect: "changes", quick: true, about: "Swaps left and right through the whole animation.", settings: {} }),
  save_directions: command({ title: "Save eight directions", effect: "keeps", about: "Saves a walk or run that goes forward in all eight directions to My animations, as games need.", settings: { name: text("The name each one starts with") } }),
  take_animations: command({ title: "Take a character's animations", effect: "keeps", about: "Copies all animations in a character's own file to My animations.", settings: { character: text("Its name. The one on the stage if left out") } }),
  show_pieces: command({
    title: "Show or hide pieces", effect: "keeps", about: "Puts away pieces of the character on the stage, such as a helmet or a second weapon, or takes them out again. Without settings it lists them.",
    settings: { hide: list("Names of pieces", text("A piece"), 1, 200), show: list("Names of pieces", text("A piece"), 1, 200) },
  }),
  rename: command({ title: "Rename", effect: "keeps", about: "Gives a character or one of My animations another name.", settings: { kind: need(one("Which kind", ["character", "animation"])), from: need(text("Its name now")), to: need(text("Its new name")) } }),
  save_project: command({ title: "Save a project file", effect: "keeps", quick: true, about: "Writes everything in Limber to one file: the stage, My animations, characters, shots and comic pages.", settings: { file: text("Name or path") } }),
  open_project: command({ title: "Open a project file", effect: "keeps", keys: ["Ctrl+O"], quick: true, about: "Opens a .limber file. What is in Limber already stays.", settings: { files: need(list("The file", text("A path"), 1, 1)) } }),
  save_storyboard: command({ title: "Save the storyboard", effect: "keeps", about: "Writes the storyboard as a PDF with six shots and their notes on a page.", settings: { file: text("Name or path") } }),
  delete: command({
    title: "Delete", effect: "deletes", about: "Deletes a character, one of My animations or a shot for good. The user has to agree in Limber.",
    settings: { kind: need(one("Which kind", ["character", "animation", "shot"])), name: need(text("Its name, or the number of the shot")) },
  }),
  play: command({ title: "Play or pause", effect: "looks", keys: ["Space"], quick: true, about: "Plays the animation on the user's screen, or stops it.", settings: { on: yes("Plays if true, stops if false. Switches over if left out") } }),
  go_to_frame: command({ title: "Go to a frame", effect: "looks", about: "Shows a frame on the user's screen.", settings: { frame: need(int("The frame", 0, 100_000)) } }),

  // For people
  search_commands: command({ title: "Search all commands", effect: "looks", screen: true, keys: ["Ctrl+K"], about: "Finds a command by typing part of its name", settings: {} }),
  show_keys: command({ title: "Show all keys", effect: "looks", screen: true, quick: true, keys: ["?"], about: "Lists every key", settings: {} }),
  open_manual: command({ title: "Open the manual", effect: "looks", screen: true, quick: true, keys: ["F1"], about: "Opens the manual on the project's page", settings: {} }),
  connect_ai: command({ title: "Connect an AI", effect: "looks", screen: true, quick: true, about: "Lets an AI app work in Limber", settings: {} }),
  frame_back: command({ title: "One frame back", effect: "looks", screen: true, quick: true, keys: ["ArrowLeft"], about: "Goes one frame back", settings: {} }),
  frame_on: command({ title: "One frame on", effect: "looks", screen: true, quick: true, keys: ["ArrowRight"], about: "Goes one frame on", settings: {} }),
  ten_back: command({ title: "Ten frames back", effect: "looks", screen: true, quick: true, keys: ["Shift+ArrowLeft"], about: "Goes ten frames back", settings: {} }),
  ten_on: command({ title: "Ten frames on", effect: "looks", screen: true, quick: true, keys: ["Shift+ArrowRight"], about: "Goes ten frames on", settings: {} }),
  key_before: command({ title: "Key before", effect: "looks", screen: true, quick: true, keys: ["ArrowUp"], about: "Goes to the key before this frame, on the picked joint or on any", settings: {} }),
  key_after: command({ title: "Key after", effect: "looks", screen: true, quick: true, keys: ["ArrowDown"], about: "Goes to the next key, on the picked joint or on any", settings: {} }),
  first_frame: command({ title: "First frame", effect: "looks", screen: true, quick: true, keys: ["Home"], about: "Goes to the start", settings: {} }),
  last_frame: command({ title: "Last frame", effect: "looks", screen: true, quick: true, keys: ["End"], about: "Goes to the end", settings: {} }),
  key_joint: command({ title: "Key joint", effect: "changes", screen: true, quick: true, keys: ["K"], about: "Keys the picked joint on this frame", settings: {} }),
  delete_key: command({ title: "Delete key", effect: "changes", screen: true, quick: true, keys: ["Delete"], about: "Deletes the picked joint's keys on this frame", settings: {} }),
  turn_joints: command({ title: "Turn joints", effect: "looks", screen: true, quick: true, keys: ["E"], about: "Dragging turns the picked joint", settings: {} }),
  move_limbs: command({ title: "Move hands, feet and hips", effect: "looks", screen: true, quick: true, keys: ["W"], about: "Dragging moves hands, feet, hips and the whole body", settings: {} }),
  view_front: command({ title: "View from the front", effect: "looks", screen: true, quick: true, keys: ["1"], about: "Looks at the character from the front. Again: from behind", settings: {} }),
  view_side: command({ title: "View from the side", effect: "looks", screen: true, quick: true, keys: ["2"], about: "Looks at the character's left side. Again: at the right", settings: {} }),
  view_top: command({ title: "View from above", effect: "looks", screen: true, quick: true, keys: ["3"], about: "Looks down on the character", settings: {} }),
  look_at_it: command({ title: "Bring the whole body into view", effect: "looks", screen: true, quick: true, keys: ["F"], about: "Moves the camera to where the whole body is in sight", settings: {} }),
  let_go: command({ title: "Let go of the joint", effect: "looks", screen: true, quick: true, keys: ["Escape"], about: "Picks no joint", settings: {} }),
  copy_pose: command({ title: "Copy pose", effect: "looks", screen: true, quick: true, keys: ["Ctrl+C"], about: "Copies the pose on this frame", settings: {} }),
  paste_pose: command({ title: "Paste pose", effect: "changes", screen: true, quick: true, keys: ["Ctrl+V"], about: "Pastes the copied pose on this frame", settings: {} }),
  paste_flipped: command({ title: "Paste flipped", effect: "changes", screen: true, quick: true, keys: ["Ctrl+Shift+V"], about: "Pastes the copied pose with left and right swapped", settings: {} }),
  add_layer: command({ title: "Add layer", effect: "changes", screen: true, quick: true, about: "Adds an empty layer for new keys", settings: {} }),
  merge_layers: command({ title: "Merge all layers", effect: "changes", screen: true, quick: true, about: "Folds every layer into the animation", settings: {} }),
} as const satisfies Record<string, Info<Readonly<Record<string, Field<unknown>>>>>;

export type CommandName = keyof typeof COMMANDS;
export type Settings<N extends CommandName> = SettingsOf<(typeof COMMANDS)[N]["settings"]>;
export const NAMES = Object.keys(COMMANDS) as CommandName[];
export const infoOf = (name: CommandName): Info<Readonly<Record<string, Field<unknown>>>> => COMMANDS[name];
export const schemaOf = (name: CommandName): Schema => objectOf(infoOf(name).settings);
/** The settings of a command that a small AI model gets. */
export function simpleSchemaOf(name: CommandName): Schema {
  const { settings, simple = [] } = infoOf(name);
  return objectOf(Object.fromEntries(Object.entries(settings).filter(([k]) => simple.includes(k))));
}
/** A key as it is written on a keyboard. */
export const keyText = (key: string): string => key.replace("ArrowLeft", "←").replace("ArrowRight", "→").replace("ArrowUp", "↑").replace("ArrowDown", "↓").replace("Escape", "Esc");
/** The first key of a command as it is written on a keyboard, or null. */
export const keyOf = (name: CommandName): string | null => { const key = infoOf(name).keys?.[0]; return key ? keyText(key) : null; };

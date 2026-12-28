# Characters

Bringing in a character with or without a skeleton, checking it, and putting right joints or bones that were not understood.

## What to bring in

- GLB, glTF, FBX, VRM and DAE can hold a skeleton. OBJ cannot. BVH and VRMA hold only animations.
- Give the ZIP or the whole folder if there is one, so the pictures of the skin come along. For a large pack, use `only` with a word from the name.
- `.blend` files open when Blender is installed on the user's computer, which takes a few seconds. Rigs for animators, such as Rigify's, lose their steering bones on the way.
- Limber cannot open `.ma`, `.max`, `.uasset` or `.unitypackage`. Ask the user to export FBX or GLB from that program.

## With a skeleton

It keeps its own skeleton, so the exported animation fits the user's original character. That is what they need for a game that has this character already.

If the answer says that the bones are not understood, it lists them. Pair them with `pair_bones`: pelvis, head, and for both sides upper arm, lower arm, hand, thigh, calf and foot. The left side is enough if the right has matching names. Then open `Walk_Loop`, take pictures from the front and the left, and check that each limb moves where it should.

An animal on four legs keeps its skeleton too. Its front legs have the names of arms: when you pair bones, shoulder, elbow and wrist of a front leg are upper arm, lower arm and hand. Animations of people do not fit it. For a walk or a gallop, use `make_animal`, and then put the user's animal on the stage: it goes on in that gait.

If the character has animations of its own, `run_command` with `take_animations` copies them to My animations.

## Without a skeleton

Limber stands it up, finds the joints and binds the skin. This can take up to half a minute.

1. Look at the picture that comes back. Each dot has to be inside its joint: elbows in the elbows, hips where the legs meet the body, ankles above the feet.
2. If one is wrong, use `move_joints` with its new place in metres. The other side follows.
3. Open `Walk_Loop`, take a picture with `count: 4`, then something wide such as a dance. Look at armpits and hips: skin that tears or folds there means a joint is out of place.
4. Tell the user which joints Limber was not sure about.

It works for bodies with two arms and two legs. For a model of an animal on four legs, use `import_files` with `as: "four_legged_model"`, or `move_joints` with `four_legs` when it is already in. It gets a walk, a trot and a gallop, kept in My animations. If it looks the wrong way in the picture, use `quarter_turns`. When the user has no model, `make_animal` builds a horse, dog, cat, deer or bear. Other shapes cannot be given a skeleton.

A model works best with arms away from the body and legs apart.

## Pieces

Packs often show every weapon at once. `run_command` with `show_pieces` lists the pieces, and `hide` puts some away. They are left out of exported files too.

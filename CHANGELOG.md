# Changes

## 0.2.0, 2026-12-27

Bringing in your own characters.

- Two ways in: **Rigged character** keeps its skeleton, and **Unrigged model** gets one here. A file that comes the wrong way is noticed, and the right way is offered.
- Skeletons from Mixamo, Unreal, Unity, Reallusion, VRM and Rigify are matched by name, and others by the shape of the body. For the rest, a screen lets you pair the bones, and the answer is remembered.
- New skeletons are made much better: joints are found by fitting a body into the model, all ten fingers bend on their own, and models that lie down, look away or have the wrong size are put right.
- Joints Limber is unsure of are yellow. Hands can be seen close up, and the result can be tried in motion before it is kept.
- Swords, sticks and large hats are kept apart from the body and stay stiff in the hand or on the head.
- ZIP files, whole folders and many files at once, also by dropping or pasting them anywhere on the window, with a report of what came in.
- New kinds of files: glTF, VRM, VRMA, BVH, DAE and USD, compressed GLB files (Draco, Meshopt, KTX2), and TGA, DDS and TIFF pictures.
- A Characters tab with pictures, where you rename, delete, show and hide pieces, and move joints again.
- A [manual](docs/manual/README.md) with numbered pictures.

Work saved with 0.1.0 opens as before.

## 0.1.0, 2026-12-27

The first version.

- Pose characters by hand, with layers, curves, copy and flip
- Change the timing, manner and weight of an animation, and join several into one
- Falls worked out by physics, with getting up again
- Weapons and props in the hands, and first and third person views
- Live steering, recorded as takes
- Sprite sheets in up to eight directions
- Horse, deer, dog, cat and bear, with seven gaits
- Scenes with a cast, camera shots and a storyboard
- Comic pages with panels and balloons, saved as PDF
- GLB, FBX and OBJ import, with a skeleton made for models that have none
- FBX, GLB, WebM and PNG export
- 85 animations and two characters to start from

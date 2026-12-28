# Checking the files in other programs

What is checked by machines, and what a person has to look at.

## By itself

`.github/workflows/engines.yml` writes files for every program (`tools/engines/make.mjs`), opens them in the real program and compares the place of every bone at the start, the middle and the end of each animation with what it is in Limber. In Blender the outline of the body is compared, too. It runs every Monday, on request, and whenever the writing of files changes.

| Program | Versions | What is compared |
|---|---|---|
| Blender | 4.5 and 5.2 (long support), 5.3 | FBX, GLB, BVH and VRMA. Bones within 1 cm, the body within 3 cm, length. |
| Godot | 4.4, 4.8 | GLB. Bones within 2 cm, length, loops, and the script that goes along. |

The same on your own computer:

```sh
npm run engines -- engine-files
blender --background --factory-startup --python-exit-code 1 --python tools/engines/blender.py -- engine-files
```

## By hand: Unity, Unreal, Maya

These need a licence or an account, so nobody has automated them here. Repeat this list for each new version of the program, and write the result below.

Files: `npm run engines -- engine-files`, then folder `01_person_unity`, `02_person_unreal` or `05_person_maya`.

1. The file comes in without an error.
2. The character stands on the floor, 1.8 m tall, and faces the front.
3. The walk moves forward, not backward or sideways. Left and right are not swapped.
4. The feet stay on the floor, and the roll ends where it ends in Limber.
5. Each animation has its name and its length.
6. Unity: the Rig is Humanoid without a warning, the walk has Loop Time on, and it plays on another humanoid character.
7. Unreal: the script runs through, the walk has root motion, and Retarget Animations finds the parts by itself.
8. Maya: the joints can be selected and turned, and the skin follows.

| Program and version | Date | By | Result |
|---|---|---|---|
| Blender 4.5.18, 5.2.6, 5.3.1 | 2026-12-28 | GitHub | Every file opens, all bones in place |
| Godot 4.4.1, 4.8 | 2026-12-28 | GitHub | Every file opens, all bones in place, loops run |
| Unity | | | Not tried yet |
| Unreal Engine | | | Not tried yet |
| Maya | | | Not tried yet |

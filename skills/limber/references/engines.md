# Files for engines and programs

Which file to write for Unreal, Unity, Godot, Blender, Maya and the web, and what to set there.

## Choose the file

| For | `format` | Also |
|---|---|---|
| Unreal, Unity, Maya | `fbx` | |
| Godot, the web, three.js | `glb` | |
| Blender | `glb` | `fbx` works too |
| Only to look at | `webm` | |

- **The project has this character already:** export with `character: false`. That gives the skeleton and the animation alone. It fits only if the character in Limber came from that project, because bones are matched by name.
- **The character is new there:** export it once with the character. Later animations can go without it.
- **Several animations:** name them in `animations`, or use `what: "my_animations"`. They come as separate clips in one file. For Unreal, one file for each animation is the safer way.

## On the spot or travelling

Ask, if the user did not say.

- `in_place: true`: the game moves the character. This is usual for walks and runs.
- Left out: the animation carries the character. On Limber's own characters, and on models that got their skeleton here, the travel is on the bone called `root`. On skeletons without one, such as Mixamo's, it is on the hips.

FBX files are in centimetres and GLB files in metres, with up as Y and the character facing +Z. Programs read this from the file, so scale should stay at 1.

## Unreal Engine

1. Import the FBX. For an animation without its character, choose the existing **Skeleton** in the import options, and leave the mesh out.
2. For travel by the animation, open the Animation Sequence and turn on **Enable Root Motion** in its Asset Details. It needs travel on the root bone.
3. In an Animation Blueprint, **Root Motion Mode** decides which animations use it. For those in a state machine it has to be **Root Motion from Everything**.
4. To use it on another skeleton, such as Unreal's own mannequin, Unreal has to retarget it. It is less work to bring that character into Limber and export from there.

## Unity

1. Put the FBX in the project and select it. On the **Rig** tab choose **Humanoid** for people or **Generic** for animals, then Apply.
2. For more animations of the same character, choose **Copy from Other Avatar** as Avatar Definition and give the first one's Avatar.
3. On the **Animation** tab, turn on **Loop Time** for loops.
4. For a walk on the spot, turn on **Bake into Pose** under Root Transform Position (XZ). Turn it off for travel by the animation.

## Godot

1. Put the GLB in the project. Double-click it for the advanced import settings.
2. An animation whose name begins or ends with `loop` is imported as a loop. Name it so with `save` before you export, or set the loop there.
3. To share animations between characters, select the Skeleton3D there, and under **Retarget** give both a BoneMap with **SkeletonProfileHumanoid**.

## Blender and Maya

- Blender: **File, Import, glTF 2.0**. Each animation comes as an action.
- Maya: **File, Import** with the FBX plug-in switched on. Set the scene to the animation's frames a second first.

## The web

A GLB works in three.js with GLTFLoader and AnimationMixer, and in Babylon.js and model-viewer. Clips keep their names.

## Say this to the user

Files are read back and compared with what is in Limber before you get them. They have not been tried in every version of every program. If something looks wrong there, ask for a picture of it and the program's version.

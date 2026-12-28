# Files for engines and programs

Which file to write for Unreal, Unity, Godot, Blender, Maya, the web and VRM avatars, and what to set there.

## Say where it goes

`export` with `for` picks the kind of file, the size, the direction and the names of the joints.

| `for` | Kind of file | Names of the joints | Several animations |
|---|---|---|---|
| `unity` | fbx | Unity's | In one file |
| `unreal`, `unreal4` | fbx | Unreal's | A file each, and one for the character |
| `godot` | glb | Godot's profile for people | In one file |
| `blender` | glb (fbx and bvh too) | Unchanged | In one file |
| `maya` | fbx (bvh too) | Unchanged | A file each |
| `web` | glb | Unchanged | In one file |
| `vrm` | vrma (bvh too) | VRM's | A file each |
| `video` | mp4 (webm and png too) | | |

- Only characters whose skeleton was made in Limber get other names. Imported ones keep theirs, unless you set `names`. Do that only when the user asks for it.
- **The project has this character already:** export with `character: false`. Names have to match, so this fits only if the character came from that project, or went there from Limber with the same `for`.
- **Several animations:** name them in `animations`, or use `what: "my_animations"`. `one_each` changes whether they share a file.
- **Part of an animation:** `first_frame` and `last_frame`.
- **`helper: true`** also writes a script that sets loops, the rig and root motion in Unity, Unreal or Godot, with the steps for the user. Everything goes into one folder, so give a folder's name as `file`. Use it when the user begins with a new project or is not used to the engine.

## On the spot or travelling

Ask, if the user did not say.

- `in_place: true`: the game moves the character. This is usual for walks and runs.
- Left out: the animation carries the character. On Limber's own characters, and on models that got their skeleton here, the travel is on the root bone. On skeletons without one, such as Mixamo's, it is on the hips.

FBX and BVH files are in centimetres and GLB files in metres, with up as Y and the character facing +Z. Programs read this from the file, so scale should stay at 1.

## Unreal Engine

1. With `helper`: switch on the Python Editor Script Plugin, then **Tools, Execute Python Script** (Unreal 4: **File**) and pick `limber_unreal.py`. If the files hold no character, its skeleton has to be selected in the Content Browser first.
2. By hand: import the character's FBX first. For each animation choose that **Skeleton** and leave the mesh out.
3. For travel by the animation, open the Animation Sequence and turn on **EnableRootMotion** in its Asset Details. In an Animation Blueprint, **Root Motion Mode** decides which animations use it. For those in a state machine it has to be **Root Motion from Everything**.
4. For Unreal's own mannequins, right-click the animation and choose **Retarget Animations**.

## Unity

1. With `helper`: put the whole folder under Assets. The rig, loops and root motion are set by `Editor/LimberImport.cs` on the first import.
2. By hand: select the FBX. On the **Rig** tab choose **Humanoid** for people or **Generic** for animals, then Apply. On the **Animation** tab, turn on **Loop Time** for loops.
3. The character travels through the scene only with **Apply Root Motion** on in its Animator.

## Godot

1. Put the files in the project. Animations that are loops in Limber end in `-loop` in the file. Godot makes them loops by that and takes the ending off again.
2. With `helper`: running `limber_godot.gd` in the script editor (**File, Run**) puts all animations into `animations.res`, a library any AnimationPlayer can load.
3. To share animations with a character from elsewhere, give its Skeleton3D a BoneMap with **SkeletonProfileHumanoid** under **Retarget** in the Advanced Import Settings.

## Blender and Maya

- Blender: **File, Import, glTF 2.0**. Each animation comes as an action.
- Maya: set the scene to the animation's frames a second first, then **File, Import**.

## The web

A GLB works in three.js with GLTFLoader and AnimationMixer, and in Babylon.js and model-viewer. Clips keep their names.

## Say this to the user

Files are read back and compared with what is in Limber before you get them, and the same kinds of file are opened in Blender and Godot by automatic checks. Unity, Unreal and Maya have not been tried in every version. If something looks wrong there, ask for a picture of it and the program's version.

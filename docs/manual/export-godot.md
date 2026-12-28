# From Limber to Godot

[Manual](README.md) / [Getting your animation out](export.md) / Godot

**You need:** a Godot 4 project that is open.

1. In Limber, press **Export**, choose **Godot 4**, and press **Export file**.
2. Unpack the ZIP and copy the folder into your project's folder. Godot brings it in when you go back to its window.
3. Drag the `.glb` file from the FileSystem dock into a 3D scene.
4. Right-click it in the scene and choose **Editable Children**. Then you can reach its **AnimationPlayer**.
5. Choose an animation there and press play. Walks and other loops repeat.

To start an animation from a script:

```gdscript
$Mannequin/AnimationPlayer.play("Walk")
```

## Many animations for several characters

1. Open `limber_godot.gd` from the folder in Godot's script editor.
2. Choose **File, Run**. A file `animations.res` appears beside it, with all animations of the folder.
3. In the AnimationPlayer of another Limber character, choose **Animation, Manage Animations, Load Library**, and pick that file.

The joints are called as in Godot's own profile for people (`Hips`, `LeftUpperArm` and so on). For a character from elsewhere, select its Skeleton3D in the **Advanced Import Settings** and give it a **BoneMap** with **SkeletonProfileHumanoid** under Retarget. Then the same library fits it, too.

## If something looks wrong

| You see | Do this |
|---|---|
| The animation plays only once | Its name in Limber's file ends in `-loop` only when Limber has it as a loop. Set the loop in the Advanced Import Settings instead. |
| The character walks away | Export with **Keep it on the spot** |

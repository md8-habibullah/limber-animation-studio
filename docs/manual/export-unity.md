# From Limber to Unity

[Manual](README.md) / [Getting your animation out](export.md) / Unity

**You need:** a Unity project that is open.

1. In Limber, press **Export** and choose **Unity**. Leave **Add a script that sets it up there** on. Press **Export file**.
2. Unpack the ZIP.
3. Drag the unpacked folder into **Assets** in Unity's Project window.
4. Wait a moment. Unity sets the model to **Humanoid** (an animal to **Generic**), and turns loops on where Limber had them.
5. Drag the model from the Project window into the scene.
6. Click the small arrow beside the model in the Project window. Drag the animation, the one with the triangle, onto the character in the scene.
7. Press Play. The character moves.

## Good to know

- The file `Editor/LimberImport.cs` does the setting up. It works once for each new file, so what you change later stays. One copy in a project is enough, and you can delete it when you don't want it.
- To use an animation on another **Humanoid** character, drag it onto that one. Unity fits it by itself.
- **Travel:** turn on **Apply Root Motion** in the character's Animator if the animation should move it through the scene.
- With **A file for each animation**, files are called `Character@Walk.fbx`. Unity then knows which character they belong to.

## Without the script

1. Turn **Add a script that sets it up there** off, and drag the FBX file into **Assets**.
2. Select it. On the **Rig** tab, set **Animation Type** to **Humanoid** and press **Apply**.
3. On the **Animation** tab, turn on **Loop Time** for walks and other loops, and press **Apply**.

## If something looks wrong

| You see | Do this |
|---|---|
| The character bends oddly | On the **Rig** tab press **Configure**, then **Pose, Enforce T-Pose**, and **Apply** |
| It stops after one step | Turn on **Loop Time** as above |
| It walks away although it should stay | Export again with **Keep it on the spot**, or turn off **Apply Root Motion** |

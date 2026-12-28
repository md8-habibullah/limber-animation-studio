# From Limber to Unreal Engine

[Manual](README.md) / [Getting your animation out](export.md) / Unreal Engine

**You need:** an Unreal project that is open.

## With the script

1. In Unreal, choose **Edit, Plugins**, search for **Python Editor Script Plugin** and switch it on. Unreal asks to start again. This is needed only once.
2. In Limber, press **Export** and choose **Unreal Engine 5** or **Unreal Engine 4**. Leave **Add a script that sets it up there** on. Press **Export file**.
3. Unpack the ZIP.
4. In Unreal 5, choose **Tools, Execute Python Script**. In Unreal 4 it is under **File**. Pick `limber_unreal.py` in the unpacked folder.
5. Open the Content Browser. Everything is in **Content, Limber**, in a folder with the character's name.
6. Double-click an animation to see it move.

Files without the character need a skeleton that is there already. Click that skeleton or its character in the Content Browser before you start the script.

## By hand

1. Drag the character's FBX file into the Content Browser. Leave all settings as they are and press **Import**.
2. Drag the animation files in. Choose the character's **Skeleton** in the window that opens, turn **Import Mesh** off, and press **Import**.
3. For an animation that should move the character, open it and turn on **EnableRootMotion** in Asset Details.

## On Manny, Quinn or another character

Right-click the animation in the Content Browser and choose **Retarget Animations**. Pick the Limber character as the source and yours as the target. The bones of Limber's characters have the same names as Unreal's own, so Unreal finds the parts by itself.

## If something looks wrong

| You see | Do this |
|---|---|
| "Execute Python Script" is missing | The plugin of step 1 is not on yet |
| The script says there is no skeleton | Click the skeleton in the Content Browser first |
| The character slides back after each step | Turn on **EnableRootMotion**, or export with **Keep it on the spot** |

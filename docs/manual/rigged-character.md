# A character that has a skeleton

[Manual](README.md) / A character that has a skeleton

**You will get:** your own character on the stage, moved by any animation in the library. It keeps the skeleton it came with.
**You need:** a character file. GLB, FBX and VRM are the usual ones. Characters from Mixamo, Unreal, Unity, Reallusion, VRoid and Blender's Rigify are known.

Not sure whether your model has a skeleton? Use this way. Limber tells you if it has none.

## Bring it in

![The Characters tab](images/rigged-1-doors.webp)

1. Open the **Characters** tab.
2. Click **Rigged character** (1) and choose the file. If its pictures lie in other files beside it, use **Choose a folder** (2) and choose the whole folder.
3. Limber matches the bones and puts the character on the stage. If something had to be put right, such as its size or the way it faces, a short report says so.

## Use it

![The new character jogging](images/rigged-3-tiles.webp)

4. Its tile (1) has a red frame while it is on the stage. Click another tile to change characters.
5. Open **Library** (3) and click an animation. It now moves your character.

The buttons under the tiles (2) belong to the character on the stage:

| Button | Does |
|---|---|
| Take its animations | Copies the animations in its file to **My animations**. Up to five are copied when you bring it in, and more when you ask for them. |
| Pair its bones | Opens the screen below, to see or change which bone is which |
| Its pieces | Shows and hides parts, such as a helmet or a second weapon |

## If Limber asks "Which bone is which?"

Some skeletons have names that say nothing, such as `piece12`. Then you show Limber the parts of the body. It is asked once for each kind of skeleton and remembered.

![The pairing screen](images/rigged-4-pairing.webp)

1. The part that is asked for has a red line beside it (1). It starts with the hips.
2. Click the white dot in the picture (2) where that part begins. For the upper arm this is the shoulder, and for the lower arm the elbow. You can also choose the bone from the list.
3. Limber goes on to the next part. Once it knows the left side, it fills in the right side where it can.
4. Parts in yellow are still needed. When none is left, press **Use these bones** (3).

Its left is on the right of the picture, because it faces you. The wheel zooms, dragging beside the dots moves the picture, and a double click shows all of it again. For fingers, open **Fingers** at the end of the list and choose the first bone of each.

## If it looks wrong

| You see | Do this |
|---|---|
| "… has no skeleton" | Choose **Give it a skeleton** and go on with [A model without a skeleton](unrigged-model.md) |
| It is gray, or has no pictures on it | The pictures are in other files. Bring in the whole folder or the ZIP. |
| It holds many weapons at once | Open **Its pieces** and untick the ones you don't want |
| An arm or a leg moves like another part | Press **Pair its bones** and correct that part |
| The joints are right but the skin folds badly | That comes from its maker's work. To replace it, bring the file in again under **Unrigged model** and choose **Make a new one**. |

**Next:** [A model without a skeleton](unrigged-model.md)

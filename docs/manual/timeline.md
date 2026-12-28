# The timeline, curves and keys

[Manual](README.md) / The timeline, curves and keys

**You will learn:** how to change when things happen, and how they get from one pose to the next.

The timeline shows the same animation in three ways. **Curves** and **Strips** are hidden while **Simple** is on.

## Keys

![Keys on the timeline](images/timeline-1-keys.webp)

A key (1) says: on this frame, this joint is like this. Limber fills in the rest.

| Do this | To |
|---|---|
| Click the numbers at the top | Go to a frame |
| Press K | Key the picked joints on this frame |
| Click a key | Pick it |
| Drag over empty space | Pick many keys with a box |
| Drag a key | Move it to another frame |
| Hold Alt and drag | Copy it there |
| Press Delete | Delete the picked keys |
| Press Up or Down | Jump to the key before or after |
| Ctrl+C, then Ctrl+V | Copy the picked keys to where the red line is |

The blue bars at the top (2) show when each foot is on the floor.

To choose how it goes on from a key to the next one, pick the key and use the list above the timeline (3):

| Choose | It goes |
|---|---|
| **Smooth** | Slowly, then faster, then slowly |
| **Even** | At one speed |
| **Hold** | Not at all, then jumps |
| **Slow start** | Slowly at first, such as a thing that falls |
| **Slow end** | Fast at first, such as a punch that lands |
| **Past and back** | A little too far, then back |

## Curves

![The curves of one joint](images/timeline-2-curves.webp)

Curves show how one joint turns. Each color is one direction.

1. Pick a joint, then press F3.
2. A dot is a key. Drag it up or down to turn the joint more or less on that frame. No dot there? Go to the frame and press **K** to make one.
3. Press **Moves** to see how the joint moves instead of how it turns.

A smooth line is a smooth movement. A sharp corner is a jerk.

## Strips

![Two animations after each other](images/timeline-3-strips.webp)

Strips put animations one after another.

1. Press F4.
2. Press **Add animation** and choose one. You can also drag one here from the library.
3. Drag a strip (1) to move it. Where two lie over each other, one goes over into the next.
4. Drag its end to cut it shorter.
5. With a strip picked, set its speed, how often it plays, and which part of the body it changes (2).

Press C to cut a strip at the red line. A strip for only a part of the body goes on the row above.

## See less or more

| Do this | To |
|---|---|
| Ctrl and the wheel, or = and - | See fewer or more frames |
| Shift and the wheel | Go along |
| Press 0 | See all frames |
| Press I and O | Play only the frames between here and there. Shift+O plays all again. |

## In-between tools

![The Between tool](images/timeline-4-between.webp)

**Between** makes poses that lie between two keys. Go to a frame between them and drag a slider.

| Slider | Does |
|---|---|
| **Breakdown** | Mixes the key before and the key after |
| **Toward a neighbor** | Moves the pose that is there toward one of them |
| **Ease** | Takes a pose from a little later or earlier on the way. It is there when **Simple** is off. |
| **Push and pull** | Makes what is special about the pose stronger or weaker |
| **Toward the resting pose** | Relaxes it |

Below them:

- **Earlier** and **Later** let the picked joints go ahead or follow. Hands that follow the arms a little later look alive.
- **Hold each pose for** 2, 3 or 4 frames gives the look of drawn animation. It is there when **Simple** is off.
- **Turn into keys** turns an animation with a pose on every frame into a few keys, so you can change it key by key.
- **Clean keys** takes away keys that change nothing.

## Sound

1. Right-click the timeline and choose **Add a sound**. You see its waves in a row of its own.
2. Drag it to where it should begin.
3. Press M to switch it off and on.

Videos you export have the sound in them.

## A video to copy from

Drop a video on the window. It opens in the **Video** tool. Press **Read the movement** there, and then **Show the video beside the character**. The video now plays in a small pane beside the character and follows the red line, so you can pose what you see. **Mirror** turns it round, and **Begins on frame** moves it in time.

**Next:** [A walk made from nothing](walk.md)

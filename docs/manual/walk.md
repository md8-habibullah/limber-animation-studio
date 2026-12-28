# A walk made from nothing

[Manual](README.md) / A walk made from nothing

**You will make:** a walk that repeats, out of five poses.
**You need:** to know how to [move a joint](posing.md).

![The finished walk](images/walk.webp)

A walk is two steps. The second is the first with left and right swapped, so you only make two poses. Limber flips the others.

| Frame | Pose |
|---|---|
| 0 | Step: left foot in front, right foot behind |
| 7 | Passing: the right foot is lifted on its way |
| 15 | Step, flipped |
| 22 | Passing, flipped |
| 30 | The same as frame 0, so that it repeats |

## The first step

![The pose on frame 0](images/walk-1-step.webp)

1. Press N, then **Begin**. The character stands still for 31 frames.
2. Press 2 to see it from the side, and W to move things.
3. Click the left foot and drag the arrow that points forward, by about one foot length.
4. Drag the right foot back by the same.
5. Drag the left hand back and the right hand forward. Arms go against the legs.
6. Press Ctrl+C to copy the pose.

## The other step

7. Click 15 at the top of the timeline. Press Ctrl+Shift+V to paste the pose flipped.
8. Press End, then Ctrl+V. The last frame is now the same as the first.

Press Space to look. The feet slide, but it already walks.

## The passing poses

![The pose on frame 7](images/walk-2-passing.webp)

9. Go to frame 7. Click the right foot and drag the arrow that points up, by about a hand's length.
10. Press Ctrl+C. Go to frame 22 and press Ctrl+Shift+V.

Press Space again. That is a walk.

## Make it better

- Drag the hips up a little on frames 7 and 22, and down on 0, 15 and 30.
- Turn the chest against the hips.
- Pick the hands, open **Between** and press **Later** with 2 frames.
- Open **Weight** if a foot slides. See [Speed, mood, weight and joining](reshape.md#weight).

## The same without a mouse

Every step has keys. This is the first pose:

| Press | It does |
|---|---|
| N, then Enter | Begins a new animation |
| W | Moves instead of turning |
| Ctrl+K, type `left foot`, Enter | Picks the foot |
| Z, type `30`, Enter | Moves it 30 cm forward |
| Ctrl+Shift+M | Goes to the other foot |
| Z, type `-28`, Enter | Moves it 28 cm back |
| Ctrl+C | Copies the pose |

Shift+Right goes ten frames on, and Right goes one. All keys are on [All keys and mouse moves](keys.md).

**Next:** [Speed, mood, weight and joining](reshape.md)

# Posing

Moving parts of the body with `pose`, with settings for common poses that have been tried and look right.

## How it works

`pose` lays a change over the animation. An arm that swings goes on swinging, only from a new place. That is what you want for a lean or a bent back. It is not what you want for a hand that has to stay still.

**To hold something still while the rest moves**, take the part's own movement out first: `reshape` with `arms: 0`, then `pose`. For example a walk with a box: `reshape {arms: 0}`, then `pose` with `whole: true` and both hands put in front of the body.

- `whole: true` with one key changes the animation from start to end. Use it for posture.
- Several keys make a gesture. It fades in over `fade` frames before the first and out after the last.
- Angles (`forward`, `out`, `twist`, `bend`) are best for posture and gestures. Places (`to`, `move`) are best for touching or reaching something.
- `to` measures from the floor under the hips: [to its left, up, forward]. Its right side has numbers below 0 first.
- An arm is about 0.6 m long on a person of 1.75 m. A hand asked to be nearer than that bends the elbow. Work out places from the character's own height, which `get_state` gives.
- `fingers` on `hand_l` or `hand_r` gives the hand a shape: `open`, `relaxed`, `fist`, `point`, `thumb_up` or `peace`. It holds between two keys that both name a shape, also where the animation moves the fingers. On a key that leaves `fingers` out, the fingers are back to what the animation does.
- Moving the `hips` leaves the feet where they are. So `move: [0, -0.3, 0]` bends the knees.

## Poses that work

Tried on Limber's mannequin over `Idle_Loop`. For the left arm, use the same numbers: `out` and `twist` are mirrored already.

| Pose | Parts |
|---|---|
| Hand up, ready to wave | `upper_arm_r` out 45, twist -90; `lower_arm_r` bend 100 |
| Wave | The same on several keys 6 frames apart, with bend going between 80 and 115 |
| Hands on hips | both `upper_arm` out 25, forward -15, twist 50; both `lower_arm` bend 75 |
| Arm straight up | `upper_arm_r` forward 160 |
| Point ahead | `hand_r` to [-0.12, 1.45, 0.8], fingers `point` |
| Thumbs up | `upper_arm_r` forward 30; `lower_arm_r` bend 80; `hand_r` fingers `thumb_up` |
| Look over its left shoulder | `back` twist 20, `neck` twist 20, `head` twist 30 |
| Crouch, looking ahead | `hips` move [0, -0.35, -0.08] and forward 15; `back` forward 10; `head` forward -25 |
| Carry a box while walking | `reshape {arms: 0}` first. Then `hand_l` to [0.17, 1.1, 0.42], `hand_r` to [-0.17, 1.1, 0.42], both with fingers `open` |

## Making it look alive

- Turn the back a third of the way, the neck a third and the head the rest. A head that turns alone looks like an owl.
- Start the head one or two frames before the arm it follows.
- Two arms doing exactly the same thing look like a machine. Give one of them 2 or 3 frames more, or 10 degrees less.
- A change of more than 60 degrees needs at least 6 frames, or it snaps.
- If a pose is right but too much, `edit_layer` with `do: "strength"` and 0.6 is quicker than starting again.

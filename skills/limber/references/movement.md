# Movement that looks right

What makes a walk, a run, a hit, a mood or a fall believable, and the tool and numbers for each.

## Mood and character

| The user asks for | Do |
|---|---|
| tired, sad, hurt | `reshape {manner: "tired"}`. Sadder: add `head_down: 15` and `arms: 0.6` |
| proud, confident | `reshape {manner: "proud"}` |
| happy, young | `reshape {manner: "lively"}` |
| heavy, big, a giant | `reshape {manner: "heavy"}`, then `add_weight {kilograms: 120}`. Large bodies move slowly: `speed: 0.8` |
| sneaking | `reshape {manner: "sneaky"}`, or start from a crouched walk in the library |
| a robot | `reshape {manner: "stiff"}` |
| drunk, dizzy | There is no ready mood. Start from a slow walk, then `pose` the hips and back from side to side with keys that do not repeat evenly |

A mood makes the steps shorter or longer, so the feet slide by 5 to 13 cm. End with `add_weight {stop_sliding: true}`, which brings that down to about 1 cm.

Reshaping can be repeated. Each time adds to the last, so undo before trying another mood.

## Walking and running

- A person walks at about 1.3 m a second and jogs at 3 to 4. `measure` gives the speed. Much more or less with the same steps looks like skating.
- A run has moments with both feet in the air. A walk never has.
- For a game, the animation usually has to stay on the spot: `export` with `in_place: true`. The engine moves the character then, at the speed `measure` gave.
- To walk somewhere, use `run_command` with `walk_path` instead of joining walks by hand.
- For eight directions, run `save_directions` on a walk that goes forward.

## Hits, throws and jumps

- Before a strong move the body goes the other way for a few frames: down before a jump, back before a punch. Library strikes have this. If you cut an animation with `from` and `to`, do not cut it off.
- The hit itself is quick, 2 to 4 frames. After it the body goes a little too far and comes back.
- `add_weight {follow_through: 0.4}` lets the upper body drag behind and swing past. Good on strikes, bad on aiming.
- `add_weight {real_jumps: 1}` gives a jump the height that its time in the air asks for.

## Timing of a part

`reshape` with `keep_rest: true` changes only the frames `from` to `to`, and everything before and after stays:

- Slower into a strike: `{from: 0, to: 12, speed: 0.6, keep_rest: true}`.
- A pause at the top of a jump or a swing: `{from: 14, to: 14, hold: 0.3, keep_rest: true}`.
- A hit that is felt: hold the frame of contact for 0.1 s.
- Lying still after a fall: `{hold: 2}` holds the last frame.

Frames after the change move, so measure again before using frame numbers. A body that stands is never quite still: for more than half a second, join an idle instead of holding.

## Joining

- `join` lines up place and direction by itself. Choose animations that meet in a similar pose, such as a walk and an idle.
- 8 frames of overlap suit most. Use 3 or 4 into a quick move, 12 to 15 between two calm ones.
- After joining, `measure`, then `stop_sliding`.

## From a video

`animate_from_video` reads a person's movement out of an MP4 or WebM file. Use it when the user has a film of what they want.

- It needs the whole body in the picture and a camera that stands still. Say so before the user films something new.
- With several people, `person` says where the right one is in the first picture, and `everyone` reads up to four.
- The answer lists frames on which an arm or leg was hidden. Look at those with `take_picture` and correct them with `pose`.
- If the body leans although the person stood upright, run it again with `camera_down` set to 10 or 15.
- Movement toward the camera is less exact than movement across. Hands may be off by a hand's length.
- `make_keys` afterward gives a few keys that a person can work with.
- Never call it exact. Tell the user which parts were not seen well.

## Faces

- `set_face` puts an expression on a frame. Use `neutral` some frames later, or it stays.
- `blink` and `look_at` make a face alive within one step each. `speak` follows a sound the user has put on the timeline.
- A character without face shapes cannot show expressions. `get_state` says whether it has a face.

## Falls

- Run or walk first, then `fall` on the frame of the hit. The body keeps its speed.
- `push` 1 is a shove, 2.5 a hard hit, 4 an explosion.
- "On his back": `land: "back"`. Pushes close to the one you gave are tried until it does. It gets up only from its back.
- To keep it down, use `get_up: false`.

## Loops

A loop has to end in the pose it began with. After every change to a loop: `add_weight {close_loop: true}` and `measure`.

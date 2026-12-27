# Looking at the result

How to judge an animation with pictures and measurements, and which fault to put right with which tool.

## Pictures

- `take_picture` with `count: 6` shows the whole movement. For a quick movement such as a punch, use `count: 10` or name the frames around the hit.
- Use the side that shows what matters. `left` or `right` for walks, runs, jumps and falls: lean, knees and height show there. `front` for balance, arms and how far apart the feet are. `top` for a path over the floor.
- `close: "hand_r"`, `"feet"` or `"head"` for a grip, foot contact or where it looks.
- `from: "screen"` shows what the user is looking at. Use it when they say "this" or "here".
- The squares on the floor are 25 cm wide. Use them to judge steps and heights.

## What to look for

1. **Balance.** Unless the body is falling or running, its middle is over its feet.
2. **Line.** Head, back and legs make one clear curve in strong poses. A stiff upright back looks like a doll.
3. **Arms and body.** Hands do not go through the hips, chest or legs. This happens most with wide or cartoon characters.
4. **Knees and elbows** bend the right way and are not locked straight on landing.
5. **Head.** It looks where the body is going, or at what the hands do.

## Measurements

`measure` sees what a still picture cannot:

| It says | What it means | What to do |
|---|---|---|
| A foot slides more than 3 cm | It skates over the floor | `add_weight` with `stop_sliding: true` |
| The loop does not close | A jump each time it repeats | `add_weight` with `close_loop: true` |
| A sudden jump on a frame | A part snaps there | Look at the frames around it. A strike may snap. Otherwise `add_weight` with `smooth: 0.3`, or take back the change that caused it |
| A foot goes under the floor | | `pose` with `move` up on that foot, or lift the hips |

Order matters: change the movement first, then `stop_sliding`, then `close_loop`. Every later change can bring a fault back, so measure last.

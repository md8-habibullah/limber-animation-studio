# Sprites, video, storyboards and comics

Drawing an animation as sprites, a video, a storyboard or comic pages.

## Sprites

`make_sprites` draws what is on the stage. For a 2D game seen from the side: `directions: 1`, `camera: 0`. For one seen from above at an angle: `directions: 8`, `camera: 30`. For one seen from straight above: `camera: 75`.

- Use an animation that stays on the spot, or the character walks out of its frame. `add_weight {in_place: true}` does that.
- `every: 3` gives 10 pictures a second from 30 frames. Pixel games often use fewer: `every: 4`.
- The ZIP holds the picture and a JSON list of the frames.

## Video

`export {format: "webm"}`. For a short loop, `times: 3` is nicer to watch. `width: 1920` for full HD. For video editing, `png` gives pictures with a clear background.

## Storyboards

1. `make_shot` once for each picture. Give `people` with place, animation and frame, then the size of the shot.
2. Without `people`, the scene stays and only the camera moves. Use this for the next shot of the same scene.
3. Give each shot a `note` that says what happens.
4. If a shot did not come out well, take it again with `replaces` and its number. Otherwise the old one stays in the storyboard.
5. `run_command` with `save_storyboard` writes a PDF.

Rules that make it readable:

- Begin a scene `wide`, then go nearer.
- Two people who talk: keep the camera on one side of the line between them, or they seem to change places. With `around` from -80 to 80, it stays in front.
- `level: "low"` makes someone powerful, `"high"` makes them small.
- Change size or angle clearly from shot to shot. A small change looks like a mistake.

Place people for a camera at `around: 0`: [to the right of the picture, toward the camera]. `facing: 0` looks at the camera, `90` to the right of the picture. Two people talking stand about 1.2 m apart, one `facing: 90` on the left and one `facing: -90` on the right.

## Comics

Make the shots first, in a drawn `style` such as `dots` or `wash`, with a `ratio` near the shape of the panel. Then `make_comic` with a layout and the numbers of the shots for each page.

- `medium` and `close` fill the panel up to its edge, so a balloon over the head covers it. Put it beside the head, or use `full` where people talk.
- `backdrop: "white"` looks most like print. `desk` is dark.
- Put balloons at the top of a panel, the first speaker on the left. Places run from [0, 0] at the top left of the page to [1, 1] at the bottom right.
- Give `tail` the place of the mouth.
- About 20 words fit in a balloon. Three balloons in a panel are plenty.
- Look at the picture that comes back, since text can cover a face.

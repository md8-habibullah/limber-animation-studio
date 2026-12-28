# The film, the loops and the public page

## Rebuild everything

In one terminal, `npm run dev`. In another:

```sh
npm run pack                # only for the recording of an AI at work
npm run media               # records the app, then draws the loops, stills and film
```

It needs ffmpeg, python3 and Chrome, Edge or Brave (`LIMBER_BROWSER` names the program; without it `~/.local/bin/brave-tool` is used). No package is added for it.

The recordings stay in the folder for temporary files, or in `LIMBER_MEDIA_WORK`. So a change of words or layout does not need a new recording.

| To change | Edit | Then run |
|---|---|---|
| What the app does on screen | `tools/media-shots.mjs` | `node tools/media.mjs shots <name>`, then the two below |
| A loop of the README or the page | `tools/media-stage.html`, `LOOPS` | `node tools/media.mjs loops <name>` |
| The poster or the social preview | `tools/media-stage.html`, `STILLS` | `node tools/media.mjs stills` |
| The film's words, order or length | `tools/media-stage.html`, `scenes` | `node tools/media.mjs film` |
| The music | `tools/music.py` | `node tools/media.mjs film` |
| The page at `/about/` | `site/about/index.html` | nothing to build |

## Where things are

| Path | Holds |
|---|---|
| `docs/media/` | The loops, the poster and the social preview. Written by the tool. |
| `site/` | What is put beside the built app: the page at `about/`, its film and its still pictures, and the files for search engines. |
| `.github/workflows/pages.yml` | Copies `site/`, the pictures and the Barlow fonts into `dist/` after the build. Nothing of this is in `public/`, so none of it is packed into the Windows app or `limber-ai.zip`. |

The film has 15 bars at 90 beats a minute, 40 seconds, and each scene is one or two bars. If you move a scene, move its button in `site/about/index.html` (`data-t`) too. The music is computed by `tools/music.py`: no recordings or samples, so it can be used commercially with the project. The film is set to -16 LUFS.

Recordings show only the app's own CC0 characters. What cannot be recorded here, such as installing on Windows, is drawn and marked "Illustration".

To look at the page as it will be served:

```sh
npm run build
```

then run the copy line of `pages.yml`, and serve `dist/` under `/limber-animation-studio/`.

GitHub does not set the social preview by itself: upload `docs/media/social.png` in the repository's settings, under General, after each change.

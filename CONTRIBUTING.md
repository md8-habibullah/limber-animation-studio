# Working on Limber

Reports, ideas and changes are welcome. For anything large, open an issue first so we can agree on it before you spend time.

## Set it up

You need Node.js 22.12 or newer.

```bash
git clone https://github.com/md8-habibullah/limber-animation-studio.git
cd limber-animation-studio
npm install
npm run dev
```

The app opens at http://127.0.0.1:5190 and reloads when you change a file.

Read [docs/ai/ARCHITECTURE.md](docs/ai/ARCHITECTURE.md) before a first change. It explains the folders, the one data type every tool shares, and the things that are easy to get wrong.

## Check your change

| Command | Does |
|---|---|
| `npm run check` | Checks the types |
| `npm test` | Runs the tests |
| `npm run build` | Makes the files to host, in `dist` |
| `npm run look -- look` | Uses the running app in a hidden browser and saves pictures to the folder `look` |
| `npm run pack` | Builds the program for AI apps and packs the files of a release into `release` |
| `npm run ai` | Uses the packed program as an AI app does, in a hidden browser |
| `npm run manual` | Takes the numbered pictures of the manual again. Needs `ffmpeg` for the moving ones. |

For every push to `main` and every pull request, GitHub runs the first three on Linux and Windows, and `pack` and `ai` on Linux, Windows and macOS.

`npm run look` and `npm run manual` need `npm run dev` running in another terminal, and the path of a Chrome, Edge or Brave program:

```bash
LIMBER_BROWSER=/usr/bin/google-chrome npm run look -- look
```

Add part of a name to run less, such as `npm run look -- look "story|comic"`. On a slow computer, set `LIMBER_AT_ONCE=2` and `LIMBER_SECONDS=200`. It has only been run on Linux.

## Rules

- **Only original code.** Do not copy code, names, logos or styling from another product.
- **Only free material.** Bundled characters, animations and props must be CC0.
- **Nothing leaves the computer.** No accounts, analytics or calls to other servers.
- A tool takes a `Motion` and returns a new one. It never edits another tool's state.
- Add a test in `tests` for anything in `src/core` or `src/labs`.

## Keep these up to date

| When you | Update |
|---|---|
| Add or change a tool | The tab table in `README.md`, and Features in `docs/ai/ARCHITECTURE.md` |
| Add or change a command | `src/commands/list.ts` first, then `src/ui/acts.ts`. If it has a key, `docs/manual/keys.md`. If an AI should use it differently now, `skills/limber`. |
| Add, remove or update a package | Versions in `docs/ai/ARCHITECTURE.md`, and `public/licenses.txt` or `bridge/licenses.txt` |
| Add a character or animation | `public/library/CREDITS.md` |
| Store something new in the browser | `PRIVACY.md`, and the version number in `src/core/store.ts` |
| Change how a screen looks or works | Its page in `docs/manual`, the manual's pictures (`npm run manual`), and the pictures in `docs/images` |
| Read a new kind of file | The tables in `docs/manual/files.md`, and `src/core/bundle.ts` |
| Finish anything a user would notice | `CHANGELOG.md` |
| Finish a stage, or decide something new | `docs/PLAN.md` |

## Make a release

1. Move the notes under "Not released yet" in `CHANGELOG.md` to a new version with today's date.
2. Set the same version with `npm version 0.3.0 --no-git-tag-version`.
3. Commit, push, and wait for the checks to pass.
4. Put the tag `v0.3.0` on that commit and push the tag. GitHub then builds the files, tries them, and makes the release with the notes from `CHANGELOG.md`.

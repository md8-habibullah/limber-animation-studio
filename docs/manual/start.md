# Install and start Limber

[Manual](README.md) / Install and start

**You need:** Windows, macOS or Linux, a current Chrome, Edge or Brave, and the internet for the first time only.

## Install it once

1. Go to [nodejs.org](https://nodejs.org), download the version marked **LTS** and install it. Keep all its settings as they are.
2. Go to [Limber's page](https://github.com/md8-habibullah/limber-animation-studio). Choose the green **Code** button, then **Download ZIP**.
3. Unpack the ZIP. On Windows, right-click it and choose **Extract All**.
4. Open the unpacked folder until you see a file named `package.json`.
5. Open a terminal in that folder. On Windows, click the address bar at the top of the folder window, type `cmd` and press Enter.
6. Type this and press Enter. It takes a while and needs the internet:

   ```bash
   npm install
   ```

## Start it each time

1. Open a terminal in the folder, as in step 5 above.
2. Type this and press Enter:

   ```bash
   npm run dev
   ```

3. Open http://127.0.0.1:5190 in your browser.

Leave the terminal open while you work. To stop Limber, press Ctrl+C in it.

## What you see

![The whole window, with six numbers](images/start.webp)

| | Part | For |
|---|---|---|
| 1 | Tabs | Each tab is a set of tools. **Pose** is the one to begin with. |
| 2 | Library | Ready animations. Beside it are **My animations**, for what you saved, and **Characters**. |
| 3 | Stage | Your character. Drag beside it to look around it, and turn the wheel to come closer. |
| 4 | Timeline | The frames of the animation from left to right. The red line is the frame you see. |
| 5 | Tools | The settings of the tab you are in. |
| 6 | Export | Saves the result for a game engine, a 3D program or as a video. |

## If it doesn't start

| You see | Do this |
|---|---|
| `npm` is not recognized | Install Node.js (step 1 at the top), then open a **new** terminal |
| Running scripts is disabled | You are in PowerShell. Use `cmd` as in step 5. |
| Port 5190 is already in use | Limber is already running in another terminal. Use that one, or close it first. |

More is on [When something goes wrong](trouble.md).

**Next:** [Your first animation in ten steps](first-animation.md)

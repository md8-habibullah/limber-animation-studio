# Install and start Limber

[Manual](README.md) / Install and start

There are three ways. All of them have the same tools.

| Way | Choose it when |
|---|---|
| The app: [Windows](#on-windows), [Mac](#on-a-mac), [Linux](#on-linux) | You want to work with it. It is the easiest, works without internet, and opens Blender's files. |
| [In your browser](#in-your-browser) | You want to look at it first |
| [From its files](#from-its-files) | You want to change Limber itself |

## On Windows

**You need:** Windows 10 or 11, 64-bit, and 500 MB of free space. Nothing else has to be installed.

1. Download [Limber-Setup.exe](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-Setup.exe).
2. Open it. Windows may show a blue box, "Windows protected your PC". Choose **More info**, then **Run anyway**. Windows shows this for every program whose maker has not paid for a signature, and Limber's has not.
3. Wait until Limber opens. It is on your desktop and in the start menu from now on.

Good to know:

- It installs for you alone, so it needs no administrator.
- Your work is stored by itself, a moment after each change. After a crash or a power cut, Limber opens as it was.
- A double-click on a `.limber` project file opens it.
- Files from Blender (`.blend`) open directly, if Blender is installed on the same computer.
- **To update,** press **Ctrl+K**, type *new version* and press Enter. Then press **Look for a new version**. Limber looks for one only when you ask, and it never goes to the internet otherwise.
- **To remove it,** use *Installed apps* in the settings of Windows. What you made stays in `%APPDATA%\Limber`. Delete that folder too if you want it gone.

## On a Mac

**You need:** macOS 13 (Ventura) or newer, and 500 MB of free space.

1. Choose **About This Mac** in the Apple menu. It says which chip your Mac has.
2. Download Limber for an [Apple chip, M1 or newer](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-mac-apple-silicon.dmg), or for an [Intel chip](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-mac-intel.dmg).
3. Open the file, and drag Limber to Applications.
4. Open Limber in Applications. The first time, macOS says it cannot check Limber, and doesn't open it. macOS does this with every app whose maker has not paid to be registered with Apple. Close the message.
5. Open **System Settings**, then **Privacy & Security**. Scroll down, press **Open Anyway** beside Limber, and confirm it. From then on it opens like any other app.

What you make is kept in the hidden folder `.limber` in your home folder. **To update,** look for a new version as on Windows, download it, and drag it to Applications in place of the old one. **To remove it,** drag Limber to the Trash.

## On Linux

**You need:** a 64-bit computer with a desktop, and 500 MB of free space.

| Your Linux | Download | Then |
|---|---|---|
| Ubuntu, Debian, Mint | [Limber-linux-x64.deb](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-x64.deb) | Open it, or run `sudo apt install ./Limber-linux-x64.deb` in its folder. Limber is among your programs from then on. |
| Fedora, Arch, openSUSE and others | [Limber-linux-x64.AppImage](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-x64.AppImage) | Allow it to run: right-click it, choose **Properties**, and tick that it may run as a program, or type `chmod +x Limber-linux-x64.AppImage`. Then open it. Keep the file where it is, because that file is the whole app. |
| The same on an ARM computer | [.deb](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-arm64.deb) or [AppImage](https://github.com/md8-habibullah/limber-animation-studio/releases/latest/download/Limber-linux-arm64.AppImage) | As above |

What you make is kept in the hidden folder `.limber` in your home folder. **To update,** look for a new version as on Windows, and download it. A new `.deb` is installed over the old one, and a new AppImage takes the place of the old file. **To remove it,** run `sudo apt remove limber`, or delete the AppImage.

## In your browser

**You need:** a current Chrome, Edge or Brave.

Open [md8-habibullah.github.io/limber-animation-studio](https://md8-habibullah.github.io/limber-animation-studio/). There is nothing to install, and your files stay on your computer. What you make is kept in this browser, at this address.

## From its files

**You need:** Windows, macOS or Linux, a current Chrome, Edge or Brave, and the internet for the first time only.

Once:

1. Go to [nodejs.org](https://nodejs.org), download the version marked **LTS** and install it. Keep all its settings as they are.
2. Go to [Limber's page](https://github.com/md8-habibullah/limber-animation-studio). Choose the green **Code** button, then **Download ZIP**.
3. Unpack the ZIP. On Windows, right-click it and choose **Extract All**.
4. Open the unpacked folder until you see a file named `package.json`.
5. Open a terminal in that folder. On Windows, click the address bar at the top of the folder window, type `cmd` and press Enter.
6. Type this and press Enter. It takes a while and needs the internet:

   ```bash
   npm install
   ```

Each time:

1. Open a terminal in the folder, as in step 5 above.
2. Type this and press Enter:

   ```bash
   npm run dev
   ```

3. Open http://127.0.0.1:5190 in your browser.

Leave the terminal open while you work. To stop Limber, press Ctrl+C in it.

## The first start

![The welcome, with four ways to begin](images/welcome.webp)

| Choose | And you get |
|---|---|
| **Show me around** | The parts of the screen, one after another. **Next** and **Back** go through them. |
| **Make my first animation** | Seven steps, with a red mark on the button to press |
| **Bring in my character** | The place to import a character, with its steps |
| **Start from a video** | The tool that reads a movement from a film, with its steps |
| **Skip** | Nothing in your way. It isn't shown again. |

Limber remembers the step you are at. If you load the page again or close Limber in the middle, it goes on there. **Help**, at the top, brings all of it back whenever you like.

## What you see

![The whole window, with six numbers](images/start.webp)

| | Part | For |
|---|---|---|
| 1 | Tools | Each icon opens a set of tools. **Pose** is the one to begin with. |
| 2 | Library | Ready animations. Beside it are **My animations** for what you saved, **Poses** and **Characters**. |
| 3 | Stage | Your character. Drag beside it to look around it, and turn the wheel to come closer. |
| 4 | Timeline | The frames of the animation from left to right. The red line is the frame you see. |
| 5 | Settings | What the tool you chose can do. |
| 6 | Export | Saves the result for a game engine, a 3D program or as a video. |

**Simple** at the top is on to begin with. It hides what you don't need yet. Press it when you want to see everything. [Finding your way around the screen](screen.md) explains the rest.

## If it doesn't start

| You see | Do this |
|---|---|
| "Windows protected your PC" | Choose **More info**, then **Run anyway** |
| A Mac says that Limber cannot be opened or checked | Open **System Settings**, **Privacy & Security**, scroll down and press **Open Anyway** |
| The AppImage does nothing when you open it | It is not allowed to run yet. See [On Linux](#on-linux). |
| Your virus scanner holds the installer back | Allow it, or use Limber in your browser. Scanners distrust new programs without a signature. |
| `npm` is not recognized | Install Node.js, then open a **new** terminal |
| Running scripts is disabled | You are in PowerShell. Use `cmd` as in step 5. |
| Port 5190 is already in use | Limber is already running in another terminal. Use that one, or close it first. |

More is on [When something goes wrong](trouble.md).

**Next:** [Your first animation in ten steps](first-animation.md)

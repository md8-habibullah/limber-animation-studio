# Let an AI work in Limber

[Manual](README.md) / Work with an AI

You write to your AI app in your own words, and it does the work in Limber:

> I have a knight in heroes.zip. Put a walk on him, make him look exhausted, and export it for Unreal.

It brings the character in, changes the animation, looks at pictures of the result, corrects it, and writes the file. It can do this while Limber is open, where you watch each change, and also while Limber is closed.

**You need:**

- One of the AI apps below, on the same computer. AI websites in a browser can't reach Limber.
- With Limber's [Windows app](start.md#the-windows-app), nothing else.
- Without it: Edge, Chrome, Brave or Chromium, and [Node.js](https://nodejs.org) 22 or newer, the version marked LTS. The Claude desktop app does without Node.js.

## Set it up

![The box behind the AI button](images/ai-1-box.webp)

The same steps are in Limber itself: press **AI** (1) at the top, choose your app (2), and copy what it shows (3).

| Your AI app | Go to |
|---|---|
| Claude on Windows or Mac | [Claude desktop app](#claude-desktop-app), the easiest |
| Claude Code | [Claude Code](#claude-code) |
| ChatGPT on the desktop, Codex | [ChatGPT and Codex](#chatgpt-and-codex) |
| Cursor | [Cursor](#cursor) |
| Antigravity (`agy`) | [Antigravity](#antigravity) |
| Gemini CLI | [Gemini CLI](#gemini-cli) |
| Ollama, LM Studio and others | [Models on your own computer](#models-on-your-own-computer-and-other-apps) |

**With the Windows app** you need neither Node.js nor a download. Press **AI** in Limber, choose your app, and do what it shows: the steps there already have the right place in them. For the Claude desktop app, a button there saves the extension.

### Claude desktop app

1. Download **limber.mcpb** from the [newest release](https://github.com/md8-habibullah/limber-animation-studio/releases/latest).
2. In Claude, open **Settings**, then **Desktop app**, and press **Manage** beside Extensions. In older versions it is **Settings**, then **Extensions**.
3. Press **Advanced settings**, then **Install Extension**, and choose limber.mcpb.
4. Choose the folders where Limber may read and write your files. If you choose none, it uses a folder called `Limber` in your home folder.
5. Start a new chat and write: *What is open in Limber?*

### For all other apps, first

1. Install [Node.js](https://nodejs.org), if you don't have it. Take the version marked LTS.
2. Download **limber-ai.zip** from the [newest release](https://github.com/md8-habibullah/limber-animation-studio/releases/latest).
3. Unpack it to a place where it can stay, such as `C:\Tools\limber-ai` on Windows or `/home/you/limber-ai` elsewhere.

In the steps below, put your own place in. If it has a space in it, keep the quotation marks.

### Claude Code

1. Run this in a terminal:

   ```
   claude mcp add --scope user limber -- node "C:\Tools\limber-ai\limber.mjs"
   ```

2. Start Claude Code again and write: *What is open in Limber?*

`claude mcp list` shows whether it is connected. `claude mcp remove limber` takes it out.

### ChatGPT and Codex

The ChatGPT desktop app and Codex read the same file.

1. Open the file `%USERPROFILE%\.codex\config.toml` on Windows, or `~/.codex/config.toml` elsewhere. Make it if it is not there.
2. Add this at the end. On Windows, each `\` has to be written twice:

   ```toml
   [mcp_servers.limber]
   command = "node"
   args = ["C:\\Tools\\limber-ai\\limber.mjs"]
   startup_timeout_sec = 30
   tool_timeout_sec = 600
   ```

3. Start the app again and write: *What is open in Limber?*

### Cursor

1. Open the file `%USERPROFILE%\.cursor\mcp.json` on Windows, or `~/.cursor/mcp.json` elsewhere. Make it if it is not there.
2. Put this in. If the file has other servers in it, add only the part called `limber`:

   ```json
   {
     "mcpServers": {
       "limber": { "type": "stdio", "command": "node", "args": ["C:\\Tools\\limber-ai\\limber.mjs"] }
     }
   }
   ```

3. Start Cursor again and write in its chat: *What is open in Limber?*

### Antigravity

1. Run this in a terminal:

   ```
   agy mcp add limber node "C:\Tools\limber-ai\limber.mjs"
   ```

2. Start it again and write: *What is open in Limber?*

### Gemini CLI

Since June 2026, Gemini CLI is for company plans and paid API keys. With a personal Google account, use [Antigravity](#antigravity).

1. Run this in a terminal:

   ```
   gemini mcp add --scope user limber node "C:\Tools\limber-ai\limber.mjs"
   ```

2. Start it again and write: *What is open in Limber?*

### Models on your own computer, and other apps

Ollama runs a model, but it can't use Limber by itself. You need an app between them that knows MCP and can use your Ollama model.

- Most of these apps take the same text as [Cursor](#cursor), in their settings for MCP servers.
- Small models do better with fewer tools. Add `--simple` for them:

  ```json
  { "command": "node", "args": ["C:\\Tools\\limber-ai\\limber.mjs", "--simple"] }
  ```

- If an app wants an address, run `node limber.mjs serve` in the folder. It shows the address and the key to enter, and works until you press Ctrl+C.

Expect less from small models. They have to choose tools and to judge pictures, which many can't do well.

## Watch it work

You don't have to open Limber for an AI to use it. When you want to see it, write *open Limber*, or do this:

1. Open Limber as you always do.
2. Press **AI** at the top, then **Connect**. A small window asks whether this page may connect. Allow it. This is needed only once.
3. Write to your AI app. The changes appear on your screen.

![An AI at work](images/ai-2-work.webp)

While it works, a bar shows what it does (1). **Stop** (2) ends it at once. **Undo** (3) takes its changes back one by one, and each is marked with the name of the AI app.

If an AI made something while Limber was closed, Limber offers to open it the next time.

## Things to ask for

- *What do I have in my folder, and which of these can I animate right away?*
- *mage.glb has no bones. Rig it, make it wave hello, and give me something I can use in Godot.*
- *Make a looping idle for xbot where he slowly looks left, then right. It's for Unity.*
- *Run, then jump, then roll, all in one animation, without the feet sliding.*
- *I need running sprites of the mage in 8 directions, 96 pixels.*
- *Make a guy who walks for two seconds, gets hit hard, and falls on his back. I want a video of it.*
- *The feet slide in my walk.fbx. Fix that and give it back, walking on the spot.*
- *Make a one page comic with 3 panels where two people argue about an open door.*

Three habits give better results:

- **Say what it is for,** such as Unity or a 2D game. The AI then chooses the format and whether the character moves over the floor.
- **Say what you see.** *The left elbow bends too far at the end* helps more than *make it better*.
- **Give it the whole ZIP or folder,** so the pictures of the skin come along.

## What it can and can't do

| | |
|---|---|
| Files | It reads and writes only in the folders you allowed. |
| Your old files | It doesn't write over them. A new file with a taken name gets a number, unless you allow replacing. |
| Deleting | It can't delete a character, an animation or a shot without your click in Limber. |
| Other programs | Nothing from another computer can connect, and of websites only the ones you allowed. A program on this computer could connect if it set out to. On a computer that several people use at the same time, keep the AI connection off. |
| What leaves the computer | Limber sends nothing. Your AI app does: the names, numbers and pictures it asks for go to the company behind it. With a model on your own computer, they stay there. |

It can make mistakes, and it can't judge movement as well as you do. Look at the result before you use it.

## Settings

Write these after `limber.mjs`. In the Claude desktop app, the first two are in the settings of the extension. With Antigravity's `agy`, put `--` between the name and the command: `agy mcp add limber -- node …`.

| Setting | Does |
|---|---|
| `--folder "D:\Game\Models" "D:\Game\Animations"` | The folders for your files. New ones go into the first. |
| `--overwrite` | A new file replaces the one with the same name. |
| `--simple` | Fewer and simpler tools, for small models. |
| `--rest 10` | How many minutes the hidden Limber stays ready without work. It is 5 if left out. |

If your browser is not found, set `LIMBER_BROWSER` to the path of its program.

For Claude Code, everything together looks like this:

```
claude mcp add --scope user limber -- node "C:\Tools\limber-ai\limber.mjs" --folder "D:\Game\Models" --overwrite
```

There is also **limber-skill.zip** in the release, a written guide for the AI. The tools bring the same guide along, so you need it only if your app works with skills and you like to have it there.

## Update or remove it

- **Update:** in the Claude desktop app, install the new limber.mcpb over the old one. For the others, unpack the new limber-ai.zip over the old folder.
- **Remove:** take Limber out of the settings of your AI app, and delete the folder `limber-ai`. What it kept lies in `%APPDATA%\Limber` on Windows and in `~/.limber` elsewhere. Delete that too if you don't need it any more. What you saved in your browser stays.

## If it doesn't work

| You see | Do this |
|---|---|
| The AI says it knows no Limber | Start the AI app again. Then look in its list of MCP servers. |
| `node` is not recognized, or not found | Install [Node.js](https://nodejs.org) and start the AI app again. |
| It needs Chrome, Edge, Brave or Chromium | Install one, or set `LIMBER_BROWSER` to the path of its program. |
| A file is not in a folder Limber may use | Move the file there, or add its folder in the settings. |
| Connect finds nothing | Start your AI app first. Limber connects to the program that the AI app starts. |
| The AI changed something, and you see nothing | Press **AI** in Limber and look whether it says Connected. If not, it worked in the hidden Limber. |

# Privacy

Limber has no account, no analytics and no server on the internet.

- **What you make stays with you.** Files, folders and ZIPs you bring in are read by your own browser and are not uploaded. Addresses inside them are never opened.
- **What is kept.** Animations, characters with their pictures, storyboards and comic pages you save are stored in your browser's database, named `limber`, on your computer. So is your answer to which bone is which, so you are asked only once. Clearing the browser's data for the address removes them.
- **Videos** are read by models that come with Limber and run on your computer. Pictures and faces in them go nowhere.
- **What Limber sends.** Nothing. Once its own files have loaded, the app makes no calls to other servers. Its fonts and animations come with it.
- **The app for Windows, Mac and Linux** keeps the same things in `%APPDATA%\Limber` on Windows, and in the folder `.limber` in your home folder elsewhere. It goes to the internet only when you press **Look for a new version**: it asks this project's page on GitHub for the newest version, and fetches it if you say so. GitHub then sees your IP address, as with any visit.
- **Blender.** When you open a `.blend` file, your own Blender is started out of sight to read it. Scripts inside the file are not run.
- **If someone hosts Limber,** their web host sees ordinary visits, such as your IP address, as with any site. Your work still stays in your browser.

## If you connect an AI app

This is off until you set it up yourself.

- **What the AI app gets.** The names, numbers and pictures it asks for, such as the names of files in the folders you allowed, the measurements of an animation, and pictures of your character. Your AI app sends these to the company behind it, under that company's rules. If the model runs on your own computer, they stay there.
- **What it doesn't get.** Your model files themselves. Limber reads them on this computer and tells the AI app what is in them. Through Limber it can't reach files outside the folders you allowed. If your AI app can open files on its own, that is up to its own settings.
- **What is kept.** So that the open app and the AI see the same things, what you save in Limber is also stored in Limber's own folder: `%APPDATA%\Limber` on Windows, `.limber` in your home folder elsewhere. The key of your installation and the profile of the hidden browser are there too. Deleting that folder removes them.
- **Your browser.** While Limber is closed, the program starts your Edge, Chrome, Brave or Chromium hidden, with an empty profile of its own. It can't see your tabs, history or passwords.
- **Who can connect.** Nothing from another computer, and of websites only the ones you allowed. AI apps on this computer connect with a key. The key keeps websites and other computers out. It does not keep out a program on this computer that sets out to connect, so on a computer that several people use at the same time, keep the AI connection off.

`npm install` downloads the packages Limber is built from. That goes to the npm registry, before the app runs.

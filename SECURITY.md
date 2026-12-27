# Security

The app runs in the browser, so its likeliest risk is a harmful model or project file.

The program for AI apps adds others. This is how they are met:

- **Reach.** It listens on 127.0.0.1 only, never on your network.
- **Keys.** Programs need a key made from a secret that is created at the first start and that only your user account can read. A website needs a key of its own, which it gets after you allow it on a page the program itself shows.
- **Files.** An AI app can read and write only in the folders you allowed. Links that lead out of them are not followed, and nothing is written over unless you allow it.
- **Deleting.** It needs a click in the open app. While Limber is closed, it is refused.
- **Text in files.** Names and texts inside files are passed on as content. An AI app can still be misled by them, so look at what it does with files from strangers.

One limit is known: on a computer that several people use at the same time, another user account could take Limber's port before Limber starts and pretend to be its page. Your files are not open to it, but don't allow a connection you did not ask for.

If you find a weakness, please do not open a public issue. On this repository's **Security** tab, choose **Report a vulnerability**. Only the maintainer sees it. Say what you did, what happened, and attach the file that causes it if there is one.

Fixes go into the newest version only.

# From Limber to Maya

[Manual](README.md) / [Getting your animation out](export.md) / Maya

1. In Maya, choose **Windows, Settings/Preferences, Preferences, Settings**, and set **Time** to the animation's frames a second. Limber's library uses 30. Do this first, since Maya does not change it when it brings a file in.
2. In Limber, press **Export**, choose **Maya**, and press **Export file**.
3. In Maya, choose **File, Import** and pick the FBX file. If FBX is not in the list, switch on `fbxmaya` under **Windows, Settings/Preferences, Plug-in Manager**.
4. Press play at the bottom right.

With several animations, you get a ZIP with a file for each and one for the character, since Maya reads one animation from a file at a time. Import the character first. For the others, set the import option to **Update animation**, so the movement goes onto the character that is there.

Maya has not been tried by the makers of Limber yet, because it needs a paid licence. If something looks wrong, please [report it](https://github.com/md8-habibullah/limber-animation-studio/issues) with your version of Maya.

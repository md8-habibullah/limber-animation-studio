# From Limber to Blender

[Manual](README.md) / [Getting your animation out](export.md) / Blender

1. In Limber, press **Export**, choose **Blender**, and press **Export file**.
2. In Blender, choose **File, Import, glTF 2.0** and pick the `.glb` file.
3. Press the space bar. The character moves.
4. With several animations in the file, open the **Dope Sheet**, switch it to **Action Editor**, and choose one there.

## Good to know

- Names ending in `_l` and `_r` are left and right. Blender knows them, so mirroring a pose works.
- **FBX** works, too: under **More choices**, change the format, then import it with **File, Import, FBX**.
- To send a model from Blender to Limber, choose **File, Export, glTF 2.0** and drop the file on Limber.

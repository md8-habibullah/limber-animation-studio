import { resolve } from "node:path";
import { runnerImport } from "vite";

const packs = process.argv[2];
if (!packs) {
  console.error("Give the folder that holds the unpacked packs: npm run library -- <folder>");
  process.exit(1);
}
const { module } = await runnerImport(resolve("tools/build-library.ts"));
console.log(await module.build(resolve(packs), resolve("public/library")));

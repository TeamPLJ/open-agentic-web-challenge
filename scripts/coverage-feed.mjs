// Public CI has no licensed festival originals. Use only bundled controls to
// exercise all IDs and HTTP boundaries. Never used for recognition or release.
import { copyFile, mkdir } from "node:fs/promises";
import { files } from "../src/platform/compare/manifest.ts";
import { festival, scheduled, festivalEdition } from "./festival.ts";
export async function coverageFeed(resolve) {
  const media = new URL("../dist/coverage-inputs/", import.meta.url);
  await mkdir(media, {recursive:true});
  const names = new Map();
  for (const [index, entry] of [...festival, ...scheduled].entries()) {
    const control = files[index % files.length];
    names.set(entry.media,control);
    for (const ext of entry.service === "VIDEO" ? [".jpg",".mp4"] : [".jpg"]) {
      await copyFile(new URL("../src/platform/media/" + control + ext,import.meta.url),
        new URL(entry.media + ext,media));
    }
  }
  console.log("Coverage fixture: full catalog with repeated classic media. No recognition claims.");
  return { posts:festival, scheduled, edition:festivalEdition, media,
    resolve:(name,quality)=>resolve(names.get(name) ?? name, quality) };
}

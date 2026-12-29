// Optional local rehearsal. No code is imported from the external media or model directories.
import { readFile, mkdir, copyFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildImages } from "./build-comparison.ts";
import { comparisonAssets, digest } from "../src/platform/compare/manifest.ts";
import { models, publicPart } from "../src/desk/investigation/model-versions.ts";
import { festival, scheduled, festivalEdition } from "./festival.ts";

const output = new URL("../dist/expanded/", import.meta.url);
const rows = [...festival, ...scheduled].sort((a,b) => Number(a.postId) - Number(b.postId));
const names = rows.map(row => row.media);

export async function loadFeed() {
  if (!process.env.PLJ_MEDIA_DIR) throw Error("Set PLJ_MEDIA_DIR to the fictional media directory");
  const media = pathToFileURL(resolve(process.env.PLJ_MEDIA_DIR) + "/");
  const hashes = [];
  for (const row of rows) {
    if (!/^m[a-f0-9]{12}$/.test(row.media)) throw Error("Invalid media name");
    const ids = [digest(await readFile(new URL(row.media + ".jpg", media)))];
    if (row.service === "VIDEO") ids.push(digest(await readFile(new URL(row.media + ".mp4", media))));
    hashes.push(ids);
  }
  const edition = "festival-20261228-" + digest(JSON.stringify([festival, scheduled, hashes])).slice(0,16);
  if (edition !== festivalEdition) throw Error("Wrong media edition");
  const manifest = await buildImages(names, media, output);
  return { posts: festival, scheduled, edition, media,
    resolve: comparisonAssets(manifest, id => readFile(new URL(id + ".jpg", output)), names) };
}

export async function stageModels() {
  const root = process.env.PLJ_MODEL_ROOT ?? "dist/desk";
  for (const [name, model] of Object.entries(models)) {
    for (const [index, hash] of model.parts.entries()) {
      const part = publicPart(name, index);
      const source = join(root, part);
      if (digest(await readFile(source)) !== hash) throw Error("Wrong model part for " + name);
      const dest = new URL(part, output);
      await mkdir(new URL(".", dest), { recursive: true });
      await copyFile(source, dest);
    }
  }
}

if (import.meta.main) {
  if (process.env.PLJ_SAMPLES_DIR) {
    const { checkRiley } = await import("./riley-media.mjs");
    checkRiley(true);
    process.env.PLJ_LOCAL_RILEY ??= join(process.env.PLJ_SAMPLES_DIR,"Riley");
  }
  if (!process.env.PLJ_LOCAL_RILEY || !process.env.PLJ_MEDIA_DIR)
    throw Error("The expanded rehearsal requires PLJ_LOCAL_RILEY and PLJ_MEDIA_DIR");
  const { execFileSync } = await import("node:child_process");
  const run = (...args) => execFileSync(process.execPath, args, {stdio:"inherit", env:{...process.env, PLJ_EXPANDED:"1"}});
  run("scripts/build-ocr.ts");
  run("scripts/build-chat.ts", "--local");
  run("scripts/build-comparison.ts");
  run("scripts/local.mjs", "--expanded", ...process.argv.slice(2));
}

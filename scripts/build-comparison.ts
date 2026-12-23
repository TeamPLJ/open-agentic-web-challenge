import { mkdir, readFile, writeFile } from "node:fs/promises";
import { normalizeCopy } from "../src/platform/compare/normalize.ts";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { digest, files, root } from "../src/platform/compare/assets.ts";
import { allowedImage, longestSide } from "../src/platform/compare/contracts.ts";

// These are the existing, synthetic platform fixtures. Keep outside dist/desk.
// One media id may be referenced by different posts or versions.
const manifest: Record<string, { id: string; length: number }> = {};
await mkdir(root, { recursive: true });
for (const name of files) {
  const input = new URL("../src/platform/media/" + name + ".jpg", import.meta.url);
  for (const quality of ["SMALL", "DETAIL"] as const) {
    const size = longestSide[quality];
    const bytes = quality === "SMALL" ? await normalizeCopy(await readFile(input)) :
      await sharp(fileURLToPath(input)).rotate().resize(size, size, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 88, progressive: false }).toBuffer();
    if (!bytes || !allowedImage(bytes, quality)) throw Error("Unexpected comparison output for " + name);
    const id = digest(bytes);
    await writeFile(new URL(id + ".jpg", root), bytes);
    manifest[name + "." + quality] = { id, length: bytes.length };
  }
}
await writeFile(new URL("manifest.json", root), JSON.stringify(manifest));
console.log("Built", Object.keys(manifest).length, "internal comparison images");

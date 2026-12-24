/** Optional private build input paths, in order: YuNet, AuraFace, SFace, SSCD.
 * Never copy user files, license-restricted models or unknown versions into a build. */
import { createHash } from "node:crypto";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { models, partSize, publicPart, type ModelName } from "../src/desk/investigation/model-versions.ts";

const inputs = process.argv.slice(2);
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
if (inputs.length !== 4) throw Error("Expected four local model paths");
const root = new URL("../dist/desk/", import.meta.url);
let parts = 0;
let total = 0;
for (const [index, name] of (Object.keys(models) as ModelName[]).entries()) {
  const expected = models[name];
  if ((await stat(inputs[index])).size !== expected.size) throw Error("Wrong model size for " + name);
  const bytes = await readFile(inputs[index]);
  if (hash(bytes) !== expected.id) throw Error("Wrong model version for " + name);
  for (const [i, digest] of expected.parts.entries()) {
    const slice = bytes.subarray(i * partSize, (i + 1) * partSize);
    if (hash(slice) !== digest) throw Error("Unexpected chunk for " + name);
    const path = new URL(publicPart(name, i), root);
    await mkdir(new URL(".", path), { recursive: true });
    await writeFile(path, slice);
    total += slice.length;
    parts++;
  }
}
console.log("Verified", parts, "model parts and", total, "bytes");

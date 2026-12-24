import { readFile } from "node:fs/promises";
import { comparisonAssets, type Resolve } from "./manifest.ts";
export { files, digest, type Resolve, type Asset } from "./manifest.ts";

export const root = new URL("../../../dist/compare/", import.meta.url);
export function readAssets(manifest: unknown): Resolve {
  return comparisonAssets(manifest, id => readFile(new URL(id + ".jpg", root)));
}

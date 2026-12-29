// Imported only by --check with the reserved localcheck subdomain.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { digest } from "../src/platform/compare/manifest.ts";
import { models, partSize } from "../src/desk/investigation/model-versions.ts";
import { assembleParts, splitModels } from "./build-models.ts";

export function rehearsalModels(root) {
  if (!/^dist\/rehearsal-[a-zA-Z0-9]+$/.test(root) || realpathSync(root) !== resolve(root))
    throw Error("ISOLATED_REHEARSAL_REQUIRED");
  const scratch = mkdtempSync(join(realpathSync(root), "inputs-"));
  try {
    const versions = {}, inputs = [];
    for (const [i, key] of Object.keys(models).entries()) {
      // Include a full 20 MiB chunk and a short tail without any real weights.
      const bytes = Buffer.alloc((i === 1 ? partSize : 0) + 257 + i, 65 + i);
      bytes.write("PLJ REHEARSAL " + key);
      const parts = [];
      for (let offset = 0; offset < bytes.length; offset += partSize)
        parts.push(digest(bytes.subarray(offset, offset + partSize)));
      versions[key] = {size:bytes.length, id:digest(bytes), parts};
      inputs.push(join(scratch, key));
      writeFileSync(inputs.at(-1), bytes, {flag:"wx"});
    }
    const source = join(scratch,"models");
    splitModels(versions, inputs, source);
    const desk = join(realpathSync(root), "desk/public");
    mkdirSync(desk, {recursive:true});
    if (realpathSync(desk) !== desk) throw Error("ISOLATED_REHEARSAL_REQUIRED");
    assembleParts(versions, source, join(desk, "models"));
    return versions;
  } finally { rmSync(scratch, {recursive:true,force:true}); }
}

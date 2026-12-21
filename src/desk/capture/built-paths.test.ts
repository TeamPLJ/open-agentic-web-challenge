import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { builtPaths } from "./recognize-text.ts";

test("the build holds the files the engine is pointed to", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "ocr-build-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("../../../scripts/build-ocr.ts", import.meta.url));
  execFileSync(process.execPath, [script, folder], { stdio: "pipe" });

  const paths = builtPaths(pathToFileURL(`${folder}/`));
  assert.ok(existsSync(new URL(paths.workerPath)), "worker");
  // The names the engine asks for under corePath and langPath.
  for (const simd of ["", "-simd", "-relaxedsimd"]) {
    assert.ok(existsSync(new URL(`tesseract-core${simd}-lstm.wasm.js`, paths.corePath)), simd);
  }
  assert.ok(existsSync(new URL("eng.traineddata.gz", paths.langPath)));
});

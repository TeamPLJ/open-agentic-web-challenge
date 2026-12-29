/** YuNet, AuraFace, SFace, SSCD in that order. Raw inputs stay outside the repository. */
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { models, partSize } from "../src/desk/investigation/model-versions.ts";

type Versions = Record<string, {size: number; id: string; parts: readonly string[]}>;
const project = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const isHash = (id: string) => /^[0-9a-f]{64}$/.test(id);
const directory = (path: string) => {
  if (!lstatSync(path, {throwIfNoEntry:false})?.isDirectory() || realpathSync(path) !== path)
    throw Error("MODEL_DIRECTORY_REQUIRED");
};

function validate(versions: Versions) {
  const seen = new Set<string>();
  for (const {size, id, parts} of Object.values(versions)) {
    if (!Number.isSafeInteger(size) || size < 1 || !isHash(id) || seen.has(id) ||
        parts.length !== Math.ceil(size / partSize) || !parts.every(isHash)) throw Error("INVALID_MODEL_VERSION");
    seen.add(id);
  }
  if (!seen.size) throw Error("EMPTY_MODEL_LIST");
}

function exactFiles(path: string, expected: string[]) {
  directory(path);
  const actual = readdirSync(path);
  if (actual.some(file => !expected.includes(file))) throw Error("UNEXPECTED_MODEL_FILE");
  if (actual.length !== expected.length) throw Error("MISSING_MODEL_FILE");
}

// Both the rehearsal and release use the same splitter and assembler. The
// release entry points below never take a manifest or input directory override.
export function splitModels(versions: Versions, inputs: string[], root: string) {
  validate(versions);
  if (inputs.length !== Object.keys(versions).length) throw Error("WRONG_MODEL_COUNT");
  mkdirSync(root);
  for (const [index, [name, expected]] of Object.entries(versions).entries()) {
    const info = lstatSync(inputs[index]);
    if (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1)) throw Error("MODEL_INPUT_LINK " + name);
    if (!info.isFile() || info.size !== expected.size) throw Error("WRONG_MODEL_SIZE " + name);
    const bytes = readFileSync(inputs[index]);
    if (hash(bytes) !== expected.id) throw Error("WRONG_MODEL_VERSION " + name);
    const dir = join(root, expected.id);
    mkdirSync(dir);
    for (const [i, digest] of expected.parts.entries()) {
      const slice = bytes.subarray(i * partSize, (i + 1) * partSize);
      if (hash(slice) !== digest) throw Error("MODEL_PART_MISMATCH " + name);
      writeFileSync(join(dir, i + ".bin"), slice, {flag:"wx"});
    }
  }
}

export function assembleParts(versions: Versions, source: string, target?: string) {
  validate(versions);
  exactFiles(source, Object.values(versions).map(model => model.id));
  if (target) mkdirSync(target);
  for (const [name, model] of Object.entries(versions)) {
    const dir = join(source, model.id);
    exactFiles(dir, model.parts.map((_, i) => i + ".bin"));
    if (target) mkdirSync(join(target, model.id));
    const combined = createHash("sha256");
    let total = 0;
    for (const [i, digest] of model.parts.entries()) {
      const file = i + ".bin";
      const path = join(dir, file);
      const info = lstatSync(path);
      const expected = Math.min(partSize, model.size - total);
      if (!info.isFile() || info.nlink !== 1 || info.size !== expected) throw Error("MODEL_PART_SIZE " + name);
      const bytes = readFileSync(path);
      if (bytes.length !== expected || hash(bytes) !== digest) throw Error("MODEL_PART_MISMATCH " + name);
      combined.update(bytes);
      total += bytes.length;
      if (target) writeFileSync(join(target, model.id, file), bytes, {flag:"wx"});
    }
    if (total !== model.size || combined.digest("hex") !== model.id) throw Error("MODEL_MISMATCH " + name);
  }
}

const desk = join(project, "dist/desk");
const source = join(desk, "models");
export function assembleReleaseModels(folder: string) {
  assembleParts(models, source, join(folder, "models"));
}

function build(inputs: string[]) {
  if (inputs.length !== 4) throw Error("Expected four local model paths");
  for (const input of inputs) {
    if (!relative(project, realpathSync(input)).startsWith(".." + sep)) throw Error("EXTERNAL_MODEL_REQUIRED");
  }
  for (const path of [dirname(desk), desk]) {
    mkdirSync(path, {recursive:true});
    directory(path);
  }
  const scratch = mkdtempSync(join(desk, ".split-"));
  try {
    const stage = join(scratch, "models");
    splitModels(models, inputs, stage);
    assembleParts(models, stage);
    // Never merge with stale versions or replace a pre-existing user directory.
    if (lstatSync(source, {throwIfNoEntry:false})) assembleParts(models, source);
    else renameSync(stage, source);
    console.log("Verified", Object.keys(models).length, "models");
  } finally { rmSync(scratch, {recursive:true, force:true}); }
}

if (import.meta.main) build(process.argv.slice(2));
